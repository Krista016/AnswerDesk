'use strict';

const { isAuthenticated, sendJson } = require('./_store.js');

const INDEXNOW_KEY = 'a7d94f2b8e1c4a6d9b3f5e2c8a1d7f4e';
const SITE_HOST = 'answerdesk.online';

module.exports = async function handler(req, res) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
        return sendJson(res, 405, { success: false, error: 'Method not allowed' });
    }

    const auth = await isAuthenticated(req);
    if (!auth.configured || !auth.ok) {
        return sendJson(res, 401, { success: false, error: 'Authentication required' });
    }

    try {
        const smRes = await fetch(`https://${SITE_HOST}/sitemap.xml`);
        if (!smRes.ok) {
            return sendJson(res, 502, { success: false, error: `Could not fetch sitemap.xml (${smRes.status})` });
        }
        const xml = await smRes.text();
        const urlList = [];
        const locRegex = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
        let match;
        while ((match = locRegex.exec(xml)) !== null) {
            if (match[1].startsWith(`https://${SITE_HOST}`)) {
                urlList.push(match[1]);
            }
        }
        if (!urlList.length) {
            return sendJson(res, 400, { success: false, error: 'No URLs found in sitemap.xml' });
        }

        // IndexNow accepts up to 10,000 URLs per POST
        const payload = JSON.stringify({
            host: SITE_HOST,
            key: INDEXNOW_KEY,
            keyLocation: `https://${SITE_HOST}/${INDEXNOW_KEY}.txt`,
            urlList: urlList.slice(0, 10000)
        });
        const rssUrl = `https://${SITE_HOST}/rss.xml`;
        const webSubBody = `hub.mode=publish&hub.url=${encodeURIComponent(rssUrl)}`;

        const endpoints = [
            {
                name: 'IndexNow Global',
                url: 'https://api.indexnow.org/indexnow',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: payload,
                isIndexNow: true
            },
            {
                name: 'Bing IndexNow Direct',
                url: 'https://www.bing.com/indexnow',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: payload,
                isIndexNow: true
            },
            {
                name: 'Google WebSub Hub',
                url: 'https://pubsubhubbub.appspot.com/',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: webSubBody,
                isIndexNow: false
            }
        ];

        const settled = await Promise.allSettled(
            endpoints.map(async (ep) => {
                const resp = await fetch(ep.url, {
                    method: 'POST',
                    headers: ep.headers,
                    body: ep.body
                });
                const ok = resp.ok || resp.status === 202 || resp.status === 204;
                return { name: ep.name, status: resp.status, ok, isIndexNow: ep.isIndexNow };
            })
        );

        const channels = settled.map((result, idx) => {
            if (result.status === 'fulfilled') {
                return { name: result.value.name, status: result.value.status, ok: result.value.ok };
            }
            return { name: endpoints[idx].name, status: 0, ok: false, error: result.reason?.message || 'Request failed' };
        });

        const indexNowResults = settled
            .filter(r => r.status === 'fulfilled' && r.value.isIndexNow)
            .map(r => r.value);
        const anyIndexNowOk = indexNowResults.some(r => r.ok);
        const primaryStatus = indexNowResults[0]?.status || channels[0]?.status || 502;

        if (!anyIndexNowOk) {
            return sendJson(res, 502, {
                success: false,
                status: primaryStatus,
                error: 'All IndexNow endpoints failed',
                channels
            });
        }

        return sendJson(res, 200, {
            success: true,
            submittedCount: Math.min(urlList.length, 10000),
            status: primaryStatus,
            engine: 'IndexNow (Bing, Copilot, ChatGPT Search, Yandex, Seznam) + Google WebSub',
            channels
        });
    } catch (err) {
        return sendJson(res, 500, { success: false, error: err.message });
    }
};
