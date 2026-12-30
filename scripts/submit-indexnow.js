#!/usr/bin/env node
// Submit all AnswerDesk URLs to IndexNow (Bing, ChatGPT Search, Copilot, DuckDuckGo, Yahoo, Yandex, Seznam, Naver)
// and notify WebSub hubs (Google PubSubHubbub & Superfeedr) of the updated RSS feed.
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
const RSS_URL = SITE_ORIGIN + '/rss.xml';

const sitemap = fs.readFileSync(path.join(__dirname, '..', 'sitemap.xml'), 'utf8');
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/^https?:\/\/[^/]+/, SITE_ORIGIN));

(async () => {
    console.log(`Pinging discovery endpoints for ${urls.length} URLs (${HOST}) and feed ${RSS_URL}...`);
    const indexNowPayload = JSON.stringify({
        host: HOST,
        key: KEY,
        keyLocation: KEY_LOCATION,
        urlList: urls.slice(0, 10000)
    });
    const webSubBody = 'hub.mode=publish&hub.url=' + encodeURIComponent(RSS_URL);

    const targets = [
        {
            name: 'IndexNow Global (Bing, ChatGPT Search, Copilot, DuckDuckGo, Yahoo, Yandex, Seznam, Naver)',
            url: 'https://api.indexnow.org/indexnow',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: indexNowPayload,
            required: true
        },
        {
            name: 'Bing IndexNow Direct (Bing & ChatGPT Search)',
            url: 'https://www.bing.com/indexnow',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: indexNowPayload,
            required: true
        },
        {
            name: 'Yandex IndexNow Direct',
            url: 'https://yandex.com/indexnow',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: indexNowPayload,
            required: false
        },
        {
            name: 'Google WebSub Hub (PubSubHubbub)',
            url: 'https://pubsubhubbub.appspot.com/',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: webSubBody,
            required: false
        },
        {
            name: 'Superfeedr WebSub Hub',
            url: 'https://pubsubhubbub.superfeedr.com/',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: webSubBody,
            required: false
        }
    ];

    let indexNowGlobalOk = false;
    let bingDirectOk = false;

    for (const target of targets) {
        try {
            const res = await fetch(target.url, {
                method: 'POST',
                headers: target.headers,
                body: target.body
            });
            const text = (await res.text().catch(() => '')).trim().replace(/\s+/g, ' ').slice(0, 160);
            const ok = res.ok || res.status === 202 || res.status === 204;
            console.log(`[${ok ? 'OK' : 'FAIL'}] ${target.name} -> ${target.url} | HTTP ${res.status} ${text || 'OK'}`);
            if (target.url === 'https://api.indexnow.org/indexnow' && ok) indexNowGlobalOk = true;
            if (target.url === 'https://www.bing.com/indexnow' && ok) bingDirectOk = true;
        } catch (err) {
            console.log(`[ERR] ${target.name} -> ${target.url} | ${err.message}`);
        }
    }

    if (!indexNowGlobalOk && !bingDirectOk) {
        console.error('Both api.indexnow.org and www.bing.com/indexnow failed.');
        process.exit(1);
    }
})();
