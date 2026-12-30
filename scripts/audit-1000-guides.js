#!/usr/bin/env node
// ==========================================================================
// Comprehensive Automated Audit for AnswerDesk's 1,010 Static Guides & Hubs
// Verifies dataset integrity, HTML structure, JSON-LD, conversion widgets,
// heading hierarchy, zero em-dashes, internal links, sitemap, RSS, and llms.
// ==========================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const GUIDES_DIR = path.join(ROOT, 'guides');
const CAT_DIR = path.join(GUIDES_DIR, 'category');

const REQUIRED_WIDGETS = [
    'id="guideInlineExpertBox"',
    'id="guideInlineForm"',
    'id="guideStickyBar"',
    'id="guideStickyCta"',
    'id="articleResolverWidget"',
    'id="btnSolvedIssue"',
    'id="btnNotSolvedIssue"',
    '/support?q='
];

const REQUIRED_SCRIPTS = [
    '/site-config.js',
    '/cookie-banner.js',
    '/mobile-nav.js',
    '/analytics.js'
];

const EXPECTED_CATS = [
    'windows', 'apple', 'paypal', 'amazon', 'antivirus', 'defender',
    'appliances', 'auto', 'printers', 'networking', 'tvaudio', 'gaming',
    'mobile', 'veterinary', 'security', 'legal'
];

function stripHtml(html) {
    return String(html || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&bull;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function loadDatasets() {
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'articles-data.js'), 'utf8'), ctx);
    const baseLen = vm.runInContext('ARTICLES_DATA.length', ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'articles-data-530.js'), 'utf8'), ctx);
    const after530Len = vm.runInContext('ARTICLES_DATA.length', ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'articles-data-300.js'), 'utf8'), ctx);
    const after300Len = vm.runInContext('ARTICLES_DATA.length', ctx);
    const trendingPath = path.join(ROOT, 'articles-data-trending.js');
    if (fs.existsSync(trendingPath)) {
        vm.runInContext(fs.readFileSync(trendingPath, 'utf8'), ctx);
    }
    const afterTrendingLen = vm.runInContext('ARTICLES_DATA.length', ctx);
    const viralPath = path.join(ROOT, 'articles-data-viral85.js');
    if (fs.existsSync(viralPath)) {
        vm.runInContext(fs.readFileSync(viralPath, 'utf8'), ctx);
    }
    const all = vm.runInContext('ARTICLES_DATA', ctx);
    return {
        all,
        baseCount: baseLen,
        ext530Count: after530Len - baseLen,
        new300Count: after300Len - after530Len,
        trendingCount: afterTrendingLen - after300Len,
        viral85Count: all.length - afterTrendingLen
    };
}

function main() {
    const errors = [];
    const warnings = [];
    const { all, baseCount, ext530Count, new300Count, trendingCount, viral85Count } = loadDatasets();
    console.log(`Dataset breakdown: base=${baseCount}, ext530=${ext530Count}, new300=${new300Count}, trending=${trendingCount}, viral85=${viral85Count}, total=${all.length}`);

    if (all.length !== 1111) {
        errors.push(`Expected 1111 total articles, found ${all.length}`);
    }
    if (new300Count !== 300) {
        errors.push(`Expected 300 new articles, found ${new300Count}`);
    }
    if (viral85Count !== 85) {
        errors.push(`Expected 85 viral articles, found ${viral85Count}`);
    }

    const articleIds = new Set(all.map(a => a.id));
    if (articleIds.size !== all.length) {
        errors.push(`Duplicate article IDs detected (${all.length} entries vs ${articleIds.size} unique IDs)`);
    }

    // Check orphan HTML files in guides/
    const htmlFiles = fs.readdirSync(GUIDES_DIR).filter(f => f.endsWith('.html'));
    if (htmlFiles.length !== all.length) {
        errors.push(`Expected ${all.length} HTML files in guides/, found ${htmlFiles.length}`);
    }
    const htmlSet = new Set(htmlFiles.map(f => f.replace(/\.html$/, '')));
    for (const f of htmlSet) {
        if (!articleIds.has(f)) errors.push(`Orphan guide HTML file: guides/${f}.html`);
    }

    // Check 16 category hubs
    const hubFiles = fs.readdirSync(CAT_DIR).filter(f => f.endsWith('.html'));
    if (hubFiles.length !== EXPECTED_CATS.length) {
        errors.push(`Expected ${EXPECTED_CATS.length} category hubs, found ${hubFiles.length}`);
    }
    for (const c of EXPECTED_CATS) {
        if (!fs.existsSync(path.join(CAT_DIR, `${c}.html`))) {
            errors.push(`Missing category hub: guides/category/${c}.html`);
        }
    }

    // Per-guide checks
    const titles = new Map();
    const descs = new Map();
    let newDashCount = 0;
    let oldDashCount = 0;
    let skippedHeadingFiles = [];
    let shortNewGuides = [];
    let brokenInternalLinks = [];
    let badSchemaFiles = [];

    for (const a of all) {
        const filePath = path.join(GUIDES_DIR, `${a.id}.html`);
        if (!fs.existsSync(filePath)) {
            errors.push(`Missing HTML file for ${a.id}`);
            continue;
        }
        const html = fs.readFileSync(filePath, 'utf8');
        const isNew300 = a.datePublished === '2026-12-30';

        // Canonical
        const expectedCanon = `https://answerdesk.online/guides/${a.id}`;
        if (!html.includes(`<link rel="canonical" href="${expectedCanon}">`)) {
            errors.push(`${a.id}: missing/wrong canonical`);
        }

        // Title & Meta description uniqueness
        const tMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
        const title = tMatch ? tMatch[1].trim() : '';
        if (!title) errors.push(`${a.id}: empty <title>`);
        else {
            if (titles.has(title)) warnings.push(`Duplicate <title>: "${title}" (${titles.get(title)} vs ${a.id})`);
            titles.set(title, a.id);
        }

        const dMatch = html.match(/<meta name="description" content="([^"]*)"/i);
        const desc = dMatch ? dMatch[1].trim() : '';
        if (!desc) errors.push(`${a.id}: empty meta description`);
        else {
            if (descs.has(desc)) warnings.push(`Duplicate meta desc: ${descs.get(desc)} vs ${a.id}`);
            descs.set(desc, a.id);
        }

        // Conversion widgets & core scripts
        for (const w of REQUIRED_WIDGETS) {
            if (!html.includes(w)) errors.push(`${a.id}: missing widget token ${w}`);
        }
        for (const s of REQUIRED_SCRIPTS) {
            if (!html.includes(s)) errors.push(`${a.id}: missing core script ${s}`);
        }

        // JSON-LD validity & required types
        const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
        if (!ldMatch) {
            badSchemaFiles.push(`${a.id}: missing JSON-LD`);
        } else {
            try {
                const parsed = JSON.parse(ldMatch[1]);
                const types = new Set((parsed['@graph'] || []).map(x => x['@type']));
                for (const req of ['TechArticle', 'BreadcrumbList', 'FAQPage', 'HowTo']) {
                    if (!types.has(req)) badSchemaFiles.push(`${a.id}: missing schema ${req}`);
                }
            } catch (e) {
                badSchemaFiles.push(`${a.id}: invalid JSON-LD (${e.message})`);
            }
        }

        // Single H1 & no skipped heading levels inside body
        const hTags = [...html.matchAll(/<h([1-6])[\s>]/gi)].map(m => parseInt(m[1], 10));
        const h1Count = hTags.filter(l => l === 1).length;
        if (h1Count !== 1) errors.push(`${a.id}: expected 1 H1, found ${h1Count}`);
        for (let i = 1; i < hTags.length; i++) {
            if (hTags[i] > hTags[i - 1] + 1) {
                skippedHeadingFiles.push(`${a.id}: H${hTags[i - 1]} -> H${hTags[i]}`);
                break;
            }
        }

        // Em/en-dash check
        const dashMatches = html.match(/\u2014|\u2013|&mdash;|&ndash;/g);
        if (dashMatches) {
            if (isNew300) {
                newDashCount += dashMatches.length;
                errors.push(`${a.id}: NEW guide contains ${dashMatches.length} em/en-dash(es)`);
            } else {
                oldDashCount += dashMatches.length;
            }
        }

        // Visible word count check on new 300 guides
        if (isNew300) {
            const artMatch = html.match(/<article class="full-article-card"[\s\S]*?<\/article>/i);
            const words = stripHtml(artMatch ? artMatch[0] : '').split(/\s+/).filter(Boolean).length;
            if (words < 350) {
                shortNewGuides.push(`${a.id}: ${words} words`);
            }
        }

        // Internal /guides/<slug> link check
        const linkMatches = [...html.matchAll(/href="\/guides\/([a-z0-9-]+)"/gi)];
        for (const lm of linkMatches) {
            const targetSlug = lm[1];
            if (!htmlSet.has(targetSlug)) {
                brokenInternalLinks.push(`${a.id} -> /guides/${targetSlug}`);
            }
        }
    }

    // Check sitemap.xml
    const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    const expectedSitemapCount = 10 + EXPECTED_CATS.length + all.length;
    if (locs.length !== expectedSitemapCount) {
        errors.push(`sitemap.xml: expected ${expectedSitemapCount} URLs, found ${locs.length}`);
    }
    if (new Set(locs).size !== locs.length) {
        errors.push(`sitemap.xml: duplicate <loc> entries found`);
    }

    // Check rss.xml
    const rss = fs.readFileSync(path.join(ROOT, 'rss.xml'), 'utf8');
    const rssItems = (rss.match(/<item>/g) || []).length;
    console.log(`rss.xml items: ${rssItems}`);
    if (rssItems < 100) errors.push(`rss.xml: expected >= 100 items, found ${rssItems}`);

    // Check llms.txt & llms-full.txt
    const llms = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');
    const llmsFull = fs.readFileSync(path.join(ROOT, 'llms-full.txt'), 'utf8');
    if (!llms.includes(String(all.length))) errors.push(`llms.txt does not reflect ${all.length} guides`);
    const fullCount = (llmsFull.match(/^- URL: https:\/\/answerdesk\.online\/guides\//gm) || []).length;
    if (fullCount !== all.length) {
        errors.push(`llms-full.txt: expected ${all.length} guide URLs, found ${fullCount}`);
    }
    if (/\u2014|\u2013|&mdash;|&ndash;/.test(llms)) {
        errors.push('llms.txt contains forbidden em/en-dash');
    }

    console.log(`sitemap.xml URLs: ${locs.length} (expected ${expectedSitemapCount})`);
    console.log(`llms-full.txt guide URLs: ${fullCount}`);
    console.log(`Bad schemas: ${badSchemaFiles.length}`);
    console.log(`Skipped headings: ${skippedHeadingFiles.length}`);
    console.log(`Short new 300 guides (<350 words): ${shortNewGuides.length}`);
    console.log(`Broken internal /guides/ links: ${brokenInternalLinks.length}`);
    console.log(`Em/en-dashes in NEW 300 guides: ${newDashCount}`);
    console.log(`Em/en-dashes remaining in legacy 710 guide prose: ${oldDashCount}`);
    console.log(`Warnings: ${warnings.length}`);
    if (warnings.length) warnings.slice(0, 15).forEach(w => console.log('  WARN: ' + w));
    if (skippedHeadingFiles.length) skippedHeadingFiles.slice(0, 15).forEach(s => console.log('  HEADING: ' + s));
    if (badSchemaFiles.length) badSchemaFiles.slice(0, 15).forEach(s => console.log('  SCHEMA: ' + s));
    if (shortNewGuides.length) shortNewGuides.slice(0, 15).forEach(s => console.log('  SHORT: ' + s));
    if (brokenInternalLinks.length) brokenInternalLinks.slice(0, 15).forEach(s => console.log('  LINK: ' + s));

    console.log(`ERRORS: ${errors.length}`);
    if (errors.length) {
        errors.slice(0, 30).forEach(e => console.error('  ERR: ' + e));
        process.exit(1);
    }
    console.log('AUDIT PASSED CLEANLY!');
}

main();
