#!/usr/bin/env node
// Submit all AnswerDesk URLs to IndexNow (Bing, ChatGPT Search, Yandex, Seznam, Naver)
// Run AFTER deploying your latest build to Vercel or your custom domain:
//   node scripts/submit-indexnow.js
//   SITE_ORIGIN=https://yourdomain.com node scripts/submit-indexnow.js

'use strict';

const fs = require('fs');
const path = require('path');

const SITE_ORIGIN = (process.env.SITE_ORIGIN || 'https://answerdesk.online').replace(/\/+$/, '');
const HOST = new URL(SITE_ORIGIN).host;
const KEY = 'a7d94f2b8e1c4a6d9b3f5e2c8a1d7f4e';
const KEY_LOCATION = SITE_ORIGIN + '/' + KEY + '.txt';

const sitemap = fs.readFileSync(path.join(__dirname, '..', 'sitemap.xml'), 'utf8');
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/^https?:\/\/[^/]+/, SITE_ORIGIN));

(async () => {
    console.log(`Submitting ${urls.length} URLs for host ${HOST} via IndexNow...`);
    const payload = {
        host: HOST,
        key: KEY,
        keyLocation: KEY_LOCATION,
        urlList: urls
    };
    const res = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload)
    });
    const text = await res.text();
    console.log('IndexNow HTTP status:', res.status, text || 'OK');
    if (!res.ok) process.exit(1);
})();
