#!/usr/bin/env node
// ==========================================================================
// Compile & Strictly Validate data/guides-300/*.json -> articles-data-300.js
// Generates clean HTML content matching articles-data-530.js conventions
// with zero em-dashes/en-dashes, zero duplicates, and full AEO/GEO metadata.
// ==========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const BATCH_DIR = path.join(ROOT, 'data', 'guides-300');
const OUT_FILE = path.join(ROOT, 'articles-data-300.js');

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
        const stepTitle = typeof step === 'object' ? (step.title || `Resolution Step ${idx + 1}`) : `Resolution Step ${idx + 1}`;
        const stepBody = typeof step === 'object' ? (step.body || step.text || '') : String(step);
        const cmds = Array.isArray(step.commands) ? step.commands.filter(Boolean) : [];
        const cmdHtml = cmds.length > 0
            ? `<div class="kb-code-box">${cmds.map(c => esc(c)).join('<br>')}</div>`
            : '';

        parts.push(
            `<div class="kb-step-box">`,
            `    <div class="kb-step-num">Step ${stepNum}</div>`,
            `    <div class="kb-step-title">${esc(stepTitle)}</div>`,
            `    <p>${esc(stepBody)}</p>${cmdHtml}`,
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

function validateRemotePolicy(entry, ref, errors) {
    const text = JSON.stringify(entry);
    // Catch any endorsement of remote-desktop support apps
    const forbiddenRe = /\b(anydesk|teamviewer|ultraviewer|rustdesk|logmein|ammyy|supremo)\b/i;
    if (forbiddenRe.test(text)) {
        const isWarning = /\b(never|do not|don't|avoid|scam|fake|uninstall|block|warning|danger)\b/i.test(text);
        if (!isWarning) {
            errors.push(`${ref}: mentions remote-desktop tool without anti-scam warning`);
        }
    }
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
        const full = path.join(BATCH_DIR, file);
        const raw = fs.readFileSync(full, 'utf8');

        // Zero em-dash / en-dash / mojibake check
        const dashMatches = raw.match(/\u2014|\u2013|&mdash;|&ndash;|â€”|â€“/g);
        if (dashMatches) {
            errors.push(`${file}: contains ${dashMatches.length} forbidden em/en-dash or mojibake token(s)`);
        }

        const list = JSON.parse(raw);
        if (!Array.isArray(list)) {
            errors.push(`${file}: expected JSON array`);
            continue;
        }

        list.forEach((entry, idx) => {
            const ref = `${file}[${idx}] (${entry && entry.id})`;

            if (!entry.id || !/^[a-z0-9-]+$/.test(entry.id)) {
                errors.push(`${ref}: invalid or missing slug id`);
            }
            if (existingIds.has(entry.id)) {
                errors.push(`${ref}: duplicate id vs existing 710 dataset`);
            }
            if (seenIds.has(entry.id)) {
                errors.push(`${ref}: duplicate id inside 300 batch`);
            }
            seenIds.add(entry.id);

            const normTitle = (entry.title || '').trim().toLowerCase();
            if (!normTitle || entry.title.length < 20) {
                errors.push(`${ref}: missing or too-short title`);
            }
            if (existingTitles.has(normTitle)) {
                errors.push(`${ref}: duplicate title vs existing 710 dataset`);
            }
            if (seenTitles.has(normTitle)) {
                errors.push(`${ref}: duplicate title inside 300 batch`);
            }
            seenTitles.add(normTitle);

            if (!VALID_CATEGORIES.has(entry.category)) {
                errors.push(`${ref}: invalid category "${entry.category}"`);
            }
            catCounts[entry.category] = (catCounts[entry.category] || 0) + 1;

            if (!entry.author || !entry.author.name || !entry.author.role || !entry.author.img) {
                errors.push(`${ref}: missing author metadata`);
            } else {
                const imgPath = path.join(ROOT, entry.author.img.replace(/^\/+/, ''));
                if (!fs.existsSync(imgPath)) {
                    errors.push(`${ref}: missing author avatar file ${entry.author.img}`);
                }
            }

            if ((entry.directAnswer || '').trim().length < 160) {
                errors.push(`${ref}: directAnswer length ${(entry.directAnswer || '').length} < 160`);
            }
            if ((entry.rootCause || '').trim().length < 100) {
                errors.push(`${ref}: rootCause length ${(entry.rootCause || '').length} < 100`);
            }
            if ((entry.snippet || '').trim().length < 60) {
                errors.push(`${ref}: snippet length ${(entry.snippet || '').length} < 60`);
            }

            if (!Array.isArray(entry.checklist) || entry.checklist.length < 2) {
                errors.push(`${ref}: checklist must have >= 2 items`);
            } else {
                entry.checklist.forEach((c, ci) => {
                    if (/\.\.\.\s*$/.test(String(c || '').trim())) {
                        errors.push(`${ref}: truncated checklist item [${ci}]`);
                    }
                });
            }

            if (!Array.isArray(entry.steps) || entry.steps.length < 2) {
                errors.push(`${ref}: steps must have >= 2 items`);
            } else {
                entry.steps.forEach((s, si) => {
                    const body = typeof s === 'object' ? (s.body || s.text || '') : String(s);
                    if (body.trim().length < 80) {
                        errors.push(`${ref}: step[${si}] body length ${body.trim().length} < 80`);
                    }
                });
            }

            validateRemotePolicy(entry, ref, errors);

            const contentHtml = buildContentHtml(entry);
            const compiledEntry = {
                id: entry.id,
                title: entry.title.trim(),
                question: (entry.question || entry.title).trim(),
                directAnswer: entry.directAnswer.trim(),
                category: entry.category,
                categoryLabel: entry.categoryLabel,
                subCategory: entry.subCategory,
                readTime: entry.readTime || '5 min read',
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
                content: contentHtml
            };

            if (Array.isArray(entry.faqs) && entry.faqs.length > 0) {
                compiledEntry.faqs = entry.faqs
                    .filter(f => f && f.q && f.a)
                    .map(f => ({ q: String(f.q).trim(), a: String(f.a).trim() }));
            }

            compiled.push(compiledEntry);
        });
    }

    if (compiled.length !== 300) {
        errors.push(`Expected exact 300 compiled articles, got ${compiled.length}`);
    }

    if (errors.length > 0) {
        console.error(`VALIDATION FAILED with ${errors.length} error(s):`);
        errors.forEach(e => console.error('  - ' + e));
        process.exit(1);
    }

    const header = [
        '// ==========================================================================',
        '// AnswerDesk 300 Trending & High-Pain Troubleshooting Guides Dataset',
        '// Generated from data/guides-300/*.json via scripts/compile-300-articles.js',
        `// Appends cleanly to ARTICLES_DATA (${existing.length} + ${compiled.length} = ${existing.length + compiled.length} total unique guides)`,
        '// ==========================================================================',
        '',
        'const ARTICLES_DATA_300 = '
    ].join('\n');

    const footer = [
        ';',
        '',
        "if (typeof ARTICLES_DATA !== 'undefined' && Array.isArray(ARTICLES_DATA)) {",
        '    ARTICLES_DATA.push(...ARTICLES_DATA_300);',
        '}',
        ''
    ].join('\n');

    fs.writeFileSync(OUT_FILE, header + JSON.stringify(compiled, null, 2) + footer, 'utf8');

    console.log(`SUCCESS: Compiled ${compiled.length} guides -> articles-data-300.js`);
    console.log(`Total combined guides: ${existing.length} + ${compiled.length} = ${existing.length + compiled.length}`);
    console.log('New guides by category:', JSON.stringify(catCounts));
}

main();
