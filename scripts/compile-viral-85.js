#!/usr/bin/env node
// ==========================================================================
// Compile & Strictly Validate data/guides-viral-85/*.json -> articles-data-viral85.js
// Confirms exact 85 guides, 0 duplicates vs existing 1,026, 0 em/en-dashes,
// valid avatars, Ads-compliant safety notes, min prose lengths.
// ==========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const BATCH_DIR = path.join(ROOT, 'data', 'guides-viral-85');
const OUT_FILE = path.join(ROOT, 'articles-data-viral85.js');

const VALID_CATEGORIES = new Set([
    'windows', 'apple', 'paypal', 'amazon', 'antivirus', 'defender',
    'appliances', 'auto', 'printers', 'networking', 'tvaudio', 'gaming',
    'mobile', 'veterinary', 'security', 'legal'
]);

function esc(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function loadExisting() {
    const sandbox = { console, window: {} };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'articles-data.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'articles-data-530.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'articles-data-300.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'articles-data-trending.js'), 'utf8'), sandbox);
    return vm.runInContext('ARTICLES_DATA', sandbox);
}

function buildContentHtml(entry) {
    const subLabel = entry.subCategory || entry.categoryLabel || 'Technical Diagnostics';
    const parts = [
        `<div class="ai-direct-answer" itemscope itemtype="https://schema.org/Answer">`,
        `    <div class="ai-answer-badge">&#9889; Quick Expert Answer &bull; ${esc(subLabel)}</div>`,
        `    <p itemprop="text">${esc(entry.directAnswer)}</p>`,
        `</div>`,
        ``,
        `<h2>Step-by-Step Diagnostic &amp; Resolution Protocol</h2>`,
        ``,
        `<div class="kb-step-box">`,
        `    <div class="kb-step-num">Step 1</div>`,
        `    <div class="kb-step-title">Root Cause &amp; Initial Verification</div>`,
        `    <p>${esc(entry.rootCause)}</p>`,
        `</div>`
    ];

    entry.steps.forEach((step, idx) => {
        const stepNum = idx + 2;
        const cmds = Array.isArray(step.commands) ? step.commands.filter(Boolean) : [];
        const cmdHtml = cmds.length > 0
            ? `<div class="kb-code-box">${cmds.map(c => esc(c)).join('<br>')}</div>`
            : '';
        parts.push(
            `<div class="kb-step-box">`,
            `    <div class="kb-step-num">Step ${stepNum}</div>`,
            `    <div class="kb-step-title">${esc(step.title || `Resolution Step ${idx + 1}`)}</div>`,
            `    <p>${esc(step.body || '')}</p>${cmdHtml}`,
            `</div>`
        );
    });

    if (entry.safetyNote) {
        parts.push(
            ``,
            `<div class="kb-warning-box">`,
            `    <strong>&#9888;&#65039; Safety &amp; Verification Note:</strong> ${esc(entry.safetyNote)}`,
            `</div>`
        );
    }
    return parts.join('\n');
}

function main() {
    const existing = loadExisting();
    const existingIds = new Set(existing.map(a => a.id));
    const existingTitles = new Set(existing.map(a => (a.title || '').trim().toLowerCase()));

    const files = fs.readdirSync(BATCH_DIR).filter(f => f.endsWith('.json')).sort();
    const seenIds = new Set();
    const seenTitles = new Set();
    const errors = [];
    const compiled = [];
    const catCounts = {};

    for (const file of files) {
        const raw = fs.readFileSync(path.join(BATCH_DIR, file), 'utf8');
        if (/\u2014|\u2013|&mdash;|&ndash;|â€”|â€“/.test(raw)) {
            errors.push(`${file}: contains forbidden em/en-dash or mojibake`);
        }
        const list = JSON.parse(raw);
        list.forEach((entry, idx) => {
            const ref = `${file}[${idx}] (${entry && entry.id})`;
            if (!entry.id || !/^[a-z0-9-]+$/.test(entry.id)) errors.push(`${ref}: bad id`);
            if (existingIds.has(entry.id)) errors.push(`${ref}: duplicate id vs existing 1,026`);
            if (seenIds.has(entry.id)) errors.push(`${ref}: duplicate id inside viral-85 batch`);
            seenIds.add(entry.id);

            const tl = (entry.title || '').trim().toLowerCase();
            if (!tl || entry.title.length < 20) errors.push(`${ref}: bad title`);
            if (existingTitles.has(tl)) errors.push(`${ref}: duplicate title vs existing 1,026`);
            if (seenTitles.has(tl)) errors.push(`${ref}: duplicate title inside batch`);
            seenTitles.add(tl);

            if (!VALID_CATEGORIES.has(entry.category)) errors.push(`${ref}: bad category ${entry.category}`);
            catCounts[entry.category] = (catCounts[entry.category] || 0) + 1;

            const imgPath = path.join(ROOT, (entry.author && entry.author.img || '').replace(/^\/+/, ''));
            if (!fs.existsSync(imgPath)) errors.push(`${ref}: missing avatar ${entry.author && entry.author.img}`);

            if ((entry.directAnswer || '').trim().length < 160) errors.push(`${ref}: directAnswer too short`);
            if ((entry.rootCause || '').trim().length < 100) errors.push(`${ref}: rootCause too short`);
            if ((entry.snippet || '').trim().length < 60) errors.push(`${ref}: snippet too short`);
            if (!Array.isArray(entry.steps) || entry.steps.length < 2) errors.push(`${ref}: need >=2 steps`);
            else entry.steps.forEach((s, si) => {
                if ((s.body || '').trim().length < 80) errors.push(`${ref}: step[${si}] too short`);
            });
            if (/\b(anydesk|teamviewer|ultraviewer|rustdesk|logmein)\b/i.test(JSON.stringify(entry))) {
                errors.push(`${ref}: mentions forbidden remote-desktop tool`);
            }

            const outObj = {
                id: entry.id,
                title: entry.title.trim(),
                question: (entry.question || entry.title).trim(),
                directAnswer: entry.directAnswer.trim(),
                category: entry.category,
                categoryLabel: entry.categoryLabel,
                subCategory: entry.subCategory,
                readTime: entry.readTime || '4 min read',
                datePublished: entry.datePublished || '2026-12-30',
                author: {
                    name: entry.author.name,
                    role: entry.author.role,
                    img: entry.author.img.replace(/^\/+/, '')
                },
                snippet: entry.snippet.trim(),
                checklist: entry.checklist.map(c => String(c).trim()),
                safetyNote: entry.safetyNote ? String(entry.safetyNote).trim() : '',
                preserveSteps: true,
                content: buildContentHtml(entry)
            };
            if (Array.isArray(entry.faqs) && entry.faqs.length > 0) {
                outObj.faqs = entry.faqs.map(f => ({ q: String(f.q).trim(), a: String(f.a).trim() }));
            }
            compiled.push(outObj);
        });
    }

    if (compiled.length !== 85) {
        errors.push(`Expected exact 85 viral guides, got ${compiled.length}`);
    }

    if (errors.length > 0) {
        console.error(`VALIDATION FAILED (${errors.length}):`);
        errors.forEach(e => console.error('  - ' + e));
        process.exit(1);
    }

    const header = [
        '// ==========================================================================',
        '// AnswerDesk 85 Top Viral High-Pain Guides Dataset (150 -> Top 85 Funnel)',
        '// Generated via scripts/compile-viral-85.js',
        `// Appends cleanly to ARTICLES_DATA (${existing.length} + ${compiled.length} = ${existing.length + compiled.length} total unique guides)`,
        '// ==========================================================================',
        '',
        'const ARTICLES_DATA_VIRAL85 = '
    ].join('\n');

    const footer = [
        ';',
        '',
        "if (typeof ARTICLES_DATA !== 'undefined' && Array.isArray(ARTICLES_DATA)) {",
        '    ARTICLES_DATA.push(...ARTICLES_DATA_VIRAL85);',
        '}',
        ''
    ].join('\n');

    fs.writeFileSync(OUT_FILE, header + JSON.stringify(compiled, null, 2) + footer, 'utf8');
    console.log(`SUCCESS: Compiled ${compiled.length} viral guides -> articles-data-viral85.js`);
    console.log(`Total combined guides: ${existing.length} + ${compiled.length} = ${existing.length + compiled.length}`);
    console.log('Viral-85 by category:', JSON.stringify(catCounts));
}

main();
