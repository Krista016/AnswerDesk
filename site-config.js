// AnswerDesk Dynamic Site Configuration & Contact Routing Client
(function () {
    const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

    let cachedConfig = null;
    let loadPromise = null;

    function cleanStr(val, maxLen) {
        if (typeof val !== 'string') return '';
        return val.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen || 200);
    }

    function normalizePhone(raw) {
        const str = cleanStr(raw || '', 40);
        if (!str) {
            return { valid: false, digits: '', e164: '', telUri: '', display: '' };
        }
        const hasPlus = str.startsWith('+');
        const digits = str.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) {
            return { valid: false, digits, e164: '', telUri: '', display: str };
        }
        let e164;
        let display;
        if (hasPlus) {
            e164 = '+' + digits;
            if (digits.length === 11 && digits.startsWith('1')) {
                display = '1-' + digits.slice(1, 4) + '-' + digits.slice(4, 7) + '-' + digits.slice(7);
            } else {
                display = str;
            }
        } else if (digits.length === 10) {
            e164 = '+1' + digits;
            display = '(' + digits.slice(0, 3) + ') ' + digits.slice(3, 6) + '-' + digits.slice(6);
        } else if (digits.length === 11 && digits.startsWith('1')) {
            e164 = '+' + digits;
            display = '1-' + digits.slice(1, 4) + '-' + digits.slice(4, 7) + '-' + digits.slice(7);
        } else {
            e164 = '+' + digits;
            display = str;
        }
        return { valid: true, digits, e164, telUri: 'tel:' + e164, display };
    }

    function normalizeEmail(raw) {
        const str = cleanStr(raw || '', 160).toLowerCase();
        if (!str || !EMAIL_REGEX.test(str)) return { valid: false, email: '' };
        return { valid: true, email: str };
    }

    function matchCategory(config, categoryKeyOrQuery) {
        const cats = Array.isArray(config && config.categories) ? config.categories : [];
        const q = cleanStr(String(categoryKeyOrQuery || ''), 120).toLowerCase();
        if (!q || q === 'master' || q === 'unidentified') return null;

        const exact = cats.find(c => c.enabled !== false && String(c.key || '').toLowerCase() === q);
        if (exact) return exact;

        for (let i = 0; i < cats.length; i++) {
            const cat = cats[i];
            if (cat.enabled === false) continue;
            const kws = Array.isArray(cat.keywords) ? cat.keywords : [];
            if (kws.some(kw => kw && (q === kw || q.indexOf(kw) !== -1))) {
                return cat;
            }
        }
        return null;
    }

    function resolvePhone(categoryKeyOrQuery, configOverride) {
        const cfg = configOverride || cachedConfig;
        if (!cfg || !cfg.phone || cfg.phone.enabled === false) {
            return {
                dialable: false,
                source: cfg && cfg.phone && cfg.phone.enabled === false ? 'disabled' : 'none',
                display: '',
                telUri: '',
                e164: '',
                categoryKey: null,
                categoryLabel: ''
            };
        }

        const master = normalizePhone(cfg.phone.masterNumber || '');
        const masterDisplay = cleanStr(cfg.phone.masterDisplay || '', 40) || master.display;

        if (master.valid && cfg.phone.masterOverrideAll) {
            return {
                dialable: true,
                source: 'master_override',
                display: masterDisplay,
                telUri: master.telUri,
                e164: master.e164,
                categoryKey: null,
                categoryLabel: ''
            };
        }

        const cat = matchCategory(cfg, categoryKeyOrQuery);
        if (cat && cat.phone) {
            const catPhone = normalizePhone(cat.phone);
            if (catPhone.valid) {
                return {
                    dialable: true,
                    source: 'category',
                    display: catPhone.display,
                    telUri: catPhone.telUri,
                    e164: catPhone.e164,
                    categoryKey: cat.key,
                    categoryLabel: cat.label
                };
            }
        }

        if (master.valid) {
            return {
                dialable: true,
                source: 'master_fallback',
                display: masterDisplay,
                telUri: master.telUri,
                e164: master.e164,
                categoryKey: cat ? cat.key : null,
                categoryLabel: cat ? cat.label : ''
            };
        }

        return {
            dialable: false,
            source: 'none',
            display: '',
            telUri: '',
            e164: '',
            categoryKey: cat ? cat.key : null,
            categoryLabel: cat ? cat.label : ''
        };
    }

    function resolveEmail(sectionKey, configOverride) {
        const cfg = configOverride || cachedConfig;
        if (!cfg || !cfg.email) {
            return { available: false, email: '', mailtoUri: '', source: 'none' };
        }
        const key = cleanStr(String(sectionKey || ''), 60).toLowerCase();
        const master = normalizeEmail(cfg.email.masterEmail || '');

        if (master.valid && cfg.email.masterOverrideAll) {
            return { available: true, email: master.email, mailtoUri: 'mailto:' + master.email, source: 'master_override' };
        }

        const secRaw = (cfg.email.sections && cfg.email.sections[key]) || '';
        const secNorm = normalizeEmail(secRaw);
        if (secNorm.valid) {
            return { available: true, email: secNorm.email, mailtoUri: 'mailto:' + secNorm.email, source: 'section' };
        }

        const cat = matchCategory(cfg, key);
        if (cat && cat.email) {
            const catNorm = normalizeEmail(cat.email);
            if (catNorm.valid) {
                return { available: true, email: catNorm.email, mailtoUri: 'mailto:' + catNorm.email, source: 'category' };
            }
        }

        if (master.valid) {
            return { available: true, email: master.email, mailtoUri: 'mailto:' + master.email, source: 'master_fallback' };
        }

        return { available: false, email: '', mailtoUri: '', source: 'none' };
    }

    function hydratePage(config) {
        const cfg = config || cachedConfig;
        if (!cfg) return;

        // Hydrate [data-contact-email]
        document.querySelectorAll('[data-contact-email]').forEach(el => {
            const section = el.getAttribute('data-contact-email') || 'general';
            const fallbackText = el.getAttribute('data-fallback-text') || 'Submit Support Form';
            const fallbackHref = el.getAttribute('data-fallback-href') || '/contact';
            const resolved = resolveEmail(section, cfg);

            if (resolved.available) {
                if (el.tagName === 'A') {
                    el.setAttribute('href', resolved.mailtoUri);
                }
                if (el.getAttribute('data-preserve-label') !== 'true') {
                    el.textContent = resolved.email;
                }
                el.classList.remove('is-unconfigured');
            } else {
                if (el.tagName === 'A') {
                    el.setAttribute('href', fallbackHref);
                }
                if (el.getAttribute('data-preserve-label') !== 'true') {
                    el.textContent = fallbackText;
                }
                el.classList.add('is-unconfigured');
            }
        });

        // Hydrate [data-contact-phone]
        document.querySelectorAll('[data-contact-phone]').forEach(el => {
            const key = el.getAttribute('data-contact-phone') || 'master';
            const fallbackText = el.getAttribute('data-fallback-text') || 'Live Chat Available 24/7';
            const fallbackHref = el.getAttribute('data-fallback-href') || '/support';
            const resolved = resolvePhone(key, cfg);

            if (resolved.dialable) {
                if (el.tagName === 'A') {
                    el.setAttribute('href', resolved.telUri);
                }
                const targetSpan = el.querySelector('[data-phone-text]') || el;
                targetSpan.textContent = resolved.display;
                el.style.display = '';
                el.classList.remove('is-unconfigured');
            } else {
                const hideIfEmpty = el.getAttribute('data-hide-empty') === 'true';
                if (hideIfEmpty) {
                    el.style.display = 'none';
                } else {
                    if (el.tagName === 'A') {
                        el.setAttribute('href', fallbackHref);
                    }
                    const targetSpan = el.querySelector('[data-phone-text]') || el;
                    targetSpan.textContent = fallbackText;
                    el.classList.add('is-unconfigured');
                }
            }
        });

        // Hydrate [data-legal-entity]
        if (cfg.business && cfg.business.legalEntityName) {
            document.querySelectorAll('[data-legal-entity]').forEach(el => {
                el.textContent = cfg.business.legalEntityName;
            });
        }

        // Hydrate [data-pricing-summary]
        if (cfg.business && cfg.business.pricingSummary) {
            document.querySelectorAll('[data-pricing-summary]').forEach(el => {
                el.textContent = cfg.business.pricingSummary;
            });
        }

        // Hydrate [data-contact-address]
        if (cfg.business && cfg.business.officeAddress) {
            document.querySelectorAll('[data-contact-address]').forEach(el => {
                el.textContent = cfg.business.officeAddress;
            });
        }

        // Hydrate [data-contact-hours]
        if (cfg.business && cfg.business.hoursLabel) {
            document.querySelectorAll('[data-contact-hours]').forEach(el => {
                el.textContent = cfg.business.hoursLabel;
            });
        }

        // Inject Meta domain verification tag dynamically if configured
        const metaVerify = cfg.ads && cleanStr(cfg.ads.metaDomainVerification || '', 72);
        if (metaVerify && /^[a-z0-9]{10,64}$/i.test(metaVerify) && !document.querySelector('meta[name="facebook-domain-verification"]')) {
            const mv = document.createElement('meta');
            mv.setAttribute('name', 'facebook-domain-verification');
            mv.setAttribute('content', metaVerify);
            document.head.appendChild(mv);
        }

        // Initialize consent-gated ad conversion tags
        initAdTags(cfg);

        // Update ContactPage JSON-LD dynamically if present
        const schemaEl = document.getElementById('contactPageSchema');
        if (schemaEl) {
            try {
                const data = JSON.parse(schemaEl.textContent);
                if (data && data.mainEntity) {
                    const supEmail = resolveEmail('support', cfg);
                    const masterPhone = resolvePhone('master', cfg);
                    if (supEmail.available) {
                        data.mainEntity.email = supEmail.email;
                    } else {
                        delete data.mainEntity.email;
                    }
                    if (masterPhone.dialable) {
                        data.mainEntity.telephone = masterPhone.e164;
                    } else {
                        delete data.mainEntity.telephone;
                    }
                    schemaEl.textContent = JSON.stringify(data, null, 2);
                }
            } catch (_) {}
        }
    }

    function fetchConfig() {
        if (loadPromise) return loadPromise;
        loadPromise = fetch('/api/config', { cache: 'no-store' })
            .then(res => {
                if (!res.ok) throw new Error('Config HTTP ' + res.status);
                return res.json();
            })
            .then(json => {
                if (json && json.success && json.data) {
                    cachedConfig = json.data;
                    if (document.readyState === 'loading') {
                        document.addEventListener('DOMContentLoaded', () => hydratePage(cachedConfig));
                    } else {
                        hydratePage(cachedConfig);
                    }
                    window.dispatchEvent(new CustomEvent('answerdesk:config-ready', { detail: cachedConfig }));
                    return cachedConfig;
                }
                return null;
            })
            .catch(() => null);
        return loadPromise;
    }

    const ready = fetchConfig();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            if (cachedConfig) hydratePage(cachedConfig);
        });
    }

    let adTagsState = {
        googleLoaded: false,
        metaLoaded: false,
        bingLoaded: false,
        tiktokLoaded: false,
        consentListenerBound: false
    };

    function isMarketingConsentGranted() {
        try {
            if (window.AnswerDeskConsent && typeof window.AnswerDeskConsent.isMarketingAllowed === 'function') {
                return window.AnswerDeskConsent.isMarketingAllowed();
            }
            return localStorage.getItem('answerdesk_cookie_consent') === 'all';
        } catch (_) {
            return false;
        }
    }

    function appendExternalScript(src) {
        const s = document.createElement('script');
        s.async = true;
        s.src = src;
        document.head.appendChild(s);
    }

    function getSanitizedAds(cfg) {
        const a = (cfg && cfg.ads && typeof cfg.ads === 'object') ? cfg.ads : {};
        return {
            googleAdsId: /^AW-\d{6,15}$/i.test(a.googleAdsId || '') ? String(a.googleAdsId).toUpperCase() : '',
            googleCallLabel: /^[A-Za-z0-9_-]{4,40}$/.test(a.googleCallLabel || '') ? String(a.googleCallLabel) : '',
            googleChatLabel: /^[A-Za-z0-9_-]{4,40}$/.test(a.googleChatLabel || '') ? String(a.googleChatLabel) : '',
            googleCallbackLabel: /^[A-Za-z0-9_-]{4,40}$/.test(a.googleCallbackLabel || '') ? String(a.googleCallbackLabel) : '',
            metaPixelId: /^\d{8,20}$/.test(a.metaPixelId || '') ? String(a.metaPixelId) : '',
            bingUetId: /^\d{6,15}$/.test(a.bingUetId || '') ? String(a.bingUetId) : '',
            tiktokPixelId: /^[A-Za-z0-9]{10,32}$/.test(a.tiktokPixelId || '') ? String(a.tiktokPixelId) : ''
        };
    }

    function initAdTags(cfg) {
        const ads = getSanitizedAds(cfg);
        const hasAny = Boolean(ads.googleAdsId || ads.metaPixelId || ads.bingUetId || ads.tiktokPixelId);
        if (!hasAny) return;

        // Google Ads (Consent Mode v2 aware: respects denied default set by cookie-banner.js)
        if (ads.googleAdsId && !adTagsState.googleLoaded) {
            adTagsState.googleLoaded = true;
            window.dataLayer = window.dataLayer || [];
            if (typeof window.gtag !== 'function') {
                window.gtag = function () { window.dataLayer.push(arguments); };
            }
            appendExternalScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ads.googleAdsId));
            window.gtag('js', new Date());
            window.gtag('config', ads.googleAdsId);
        }

        const marketingOk = isMarketingConsentGranted();

        // Meta Pixel (strictly consent-gated)
        if (ads.metaPixelId && marketingOk && !adTagsState.metaLoaded) {
            adTagsState.metaLoaded = true;
            if (typeof window.fbq !== 'function') {
                const n = function () {
                    n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
                };
                if (!window._fbq) window._fbq = n;
                n.push = n;
                n.loaded = true;
                n.version = '2.0';
                n.queue = [];
                window.fbq = n;
                appendExternalScript('https://connect.facebook.net/en_US/fbevents.js');
            }
            window.fbq('consent', 'grant');
            window.fbq('init', ads.metaPixelId);
            window.fbq('track', 'PageView');
        }

        // Microsoft / Bing UET (strictly consent-gated)
        if (ads.bingUetId && marketingOk && !adTagsState.bingLoaded) {
            adTagsState.bingLoaded = true;
            window.uetq = window.uetq || [];
            window.uetq.push('consent', 'update', { ad_storage: 'granted' });
            const uetScript = document.createElement('script');
            uetScript.async = true;
            uetScript.src = 'https://bat.bing.com/bat.js';
            uetScript.onload = function () {
                try {
                    if (typeof window.UET === 'function') {
                        window.uetq = new window.UET({ ti: ads.bingUetId, enableAutoSpaTracking: true, q: window.uetq });
                        window.uetq.push('pageLoad');
                    }
                } catch (_) {}
            };
            document.head.appendChild(uetScript);
        }

        // TikTok Pixel (strictly consent-gated)
        if (ads.tiktokPixelId && marketingOk && !adTagsState.tiktokLoaded) {
            adTagsState.tiktokLoaded = true;
            (function (w, d, t) {
                w.TiktokAnalyticsObject = t;
                const ttq = w[t] = w[t] || [];
                ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie'];
                ttq.setAndDefer = function (obj, m) {
                    obj[m] = function () { obj.push([m].concat(Array.prototype.slice.call(arguments, 0))); };
                };
                for (let i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
                ttq.load = function (e) {
                    ttq._i = ttq._i || {};
                    ttq._i[e] = [];
                    ttq._i[e]._u = 'https://analytics.tiktok.com/i18n/pixel/events.js';
                    ttq._t = ttq._t || {};
                    ttq._t[e] = +new Date();
                    appendExternalScript('https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=' + encodeURIComponent(e) + '&lib=' + t);
                };
                ttq.load(ads.tiktokPixelId);
                ttq.page();
            })(window, document, 'ttq');
        }

        if (!adTagsState.consentListenerBound) {
            adTagsState.consentListenerBound = true;
            window.addEventListener('answerdesk:consent-changed', function (ev) {
                if (ev && ev.detail && ev.detail.consent === 'all' && cachedConfig) {
                    initAdTags(cachedConfig);
                }
            });
        }
    }

    function trackAdConversion(eventType, meta) {
        const ads = getSanitizedAds(cachedConfig);
        if (!ads.googleAdsId && !ads.metaPixelId && !ads.bingUetId && !ads.tiktokPixelId) return;

        const m = (meta && typeof meta === 'object') ? meta : {};
        const cat = cleanStr(m.category || 'general', 40) || 'general';
        const eventId = 'ad_' + eventType + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
        const marketingOk = isMarketingConsentGranted();

        // Google Ads (Consent Mode v2 handles storage gating automatically)
        if (ads.googleAdsId && typeof window.gtag === 'function') {
            let label = '';
            let method = 'form';
            if (eventType === 'call_click') { label = ads.googleCallLabel; method = 'phone'; }
            else if (eventType === 'chat_start') { label = ads.googleChatLabel; method = 'chat'; }
            else if (eventType === 'contact_submit') { label = ads.googleCallbackLabel; method = m.form || 'contact'; }
            if (label) {
                window.gtag('event', 'conversion', { send_to: ads.googleAdsId + '/' + label, transaction_id: eventId });
            }
            window.gtag('event', 'generate_lead', { event_category: cat, method: method });
        }

        if (!marketingOk) return;

        // Meta Pixel
        if (ads.metaPixelId && typeof window.fbq === 'function') {
            if (eventType === 'call_click') {
                window.fbq('track', 'Contact', { content_category: cat, content_name: 'call_click' }, { eventID: eventId });
            } else if (eventType === 'chat_start') {
                window.fbq('track', 'Lead', { content_category: cat, content_name: 'live_chat_start' }, { eventID: eventId });
            } else if (eventType === 'contact_submit') {
                window.fbq('track', 'Lead', { content_category: cat, content_name: m.form || 'contact_form' }, { eventID: eventId });
            }
        }

        // Microsoft / Bing UET
        if (ads.bingUetId && Array.isArray(window.uetq)) {
            if (eventType === 'call_click') {
                window.uetq.push('event', 'contact', { event_category: cat, event_label: 'call_click' });
            } else if (eventType === 'chat_start' || eventType === 'contact_submit') {
                window.uetq.push('event', 'submit_lead_form', { event_category: cat, event_label: eventType });
            }
        }

        // TikTok Pixel
        if (ads.tiktokPixelId && window.ttq && typeof window.ttq.track === 'function') {
            if (eventType === 'call_click') {
                window.ttq.track('Contact', { content_category: cat });
            } else if (eventType === 'chat_start' || eventType === 'contact_submit') {
                window.ttq.track('SubmitForm', { content_category: cat, description: eventType });
            }
        }
    }

    window.AnswerDeskAds = {
        trackConversion: trackAdConversion
    };

    window.AnswerDeskConfig = {
        ready,
        getConfig: () => cachedConfig,
        getCategories: () => (cachedConfig && Array.isArray(cachedConfig.categories) ? cachedConfig.categories : []),
        resolvePhone: (catKey) => resolvePhone(catKey, cachedConfig),
        resolveEmail: (sectionKey) => resolveEmail(sectionKey, cachedConfig),
        normalizePhone,
        hydratePage: () => hydratePage(cachedConfig),
        refresh: () => {
            loadPromise = null;
            return fetchConfig();
        }
    };
})();
