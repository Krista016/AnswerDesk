// ===== AnswerDesk GDPR / CCPA Cookie Consent & Google Consent Mode v2 Handler =====
(function () {
    'use strict';

    const STORAGE_KEY = 'answerdesk_cookie_consent';

    function safeGet(k) {
        try { return localStorage.getItem(k) || ''; } catch (_) { return ''; }
    }
    function safeSet(k, v) {
        try { localStorage.setItem(k, v); } catch (_) {}
    }

    // Initialize Google Consent Mode v2 defaults before any ad tag loads
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
        window.gtag = function () { window.dataLayer.push(arguments); };
    }
    const savedInitial = safeGet(STORAGE_KEY);
    const initialState = savedInitial === 'all' ? 'granted' : 'denied';
    window.gtag('consent', 'default', {
        ad_storage: initialState,
        ad_user_data: initialState,
        ad_personalization: initialState,
        analytics_storage: initialState,
        functionality_storage: 'granted',
        security_storage: 'granted',
        wait_for_update: 500
    });

    function applyPlatformConsent(choice) {
        const granted = choice === 'all';
        const state = granted ? 'granted' : 'denied';
        try {
            window.gtag('consent', 'update', {
                ad_storage: state,
                ad_user_data: state,
                ad_personalization: state,
                analytics_storage: state
            });
        } catch (_) {}
        try {
            if (typeof window.fbq === 'function') {
                window.fbq('consent', granted ? 'grant' : 'revoke');
            }
        } catch (_) {}
        try {
            window.uetq = window.uetq || [];
            window.uetq.push('consent', 'update', { ad_storage: state });
        } catch (_) {}
    }

    let bannerRef = null;
    let resizeBound = false;

    function updateBannerOffset() {
        if (!bannerRef || bannerRef.style.display === 'none') return;
        const h = bannerRef.offsetHeight || 96;
        document.documentElement.style.setProperty('--cookie-banner-offset', (h + 16) + 'px');
    }

    function ensureBanner() {
        let banner = document.getElementById('cookieConsentBanner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'cookieConsentBanner';
            banner.className = 'cookie-banner';
            banner.innerHTML = `
                <div class="cookie-text">
                    <strong>We respect your privacy:</strong> We use essential storage for chat functionality, privacy-safe first-party analytics, and optional ad conversion measurement only if you choose Accept All. Manage anytime via <a href="/privacy">Privacy Policy</a>.
                </div>
                <div class="cookie-actions">
                    <button type="button" class="btn-cookie-essential" id="cookieEssentialBtn">Essential Only</button>
                    <button type="button" class="btn-cookie-accept" id="cookieAcceptBtn">Accept All</button>
                </div>
            `;
            document.body.appendChild(banner);
        }
        bannerRef = banner;

        const acceptBtn = document.getElementById('cookieAcceptBtn');
        const essentialBtn = document.getElementById('cookieEssentialBtn');
        if (acceptBtn && !acceptBtn.dataset.adBound) {
            acceptBtn.dataset.adBound = '1';
            acceptBtn.addEventListener('click', function () {
                dismissBanner('all');
            });
        }
        if (essentialBtn && !essentialBtn.dataset.adBound) {
            essentialBtn.dataset.adBound = '1';
            essentialBtn.addEventListener('click', function () {
                dismissBanner('essential');
            });
        }
        return banner;
    }

    function showBanner() {
        if (!document.body) return;
        const banner = ensureBanner();
        banner.style.display = 'flex';
        document.body.classList.add('has-cookie-banner');
        updateBannerOffset();
        if (!resizeBound) {
            resizeBound = true;
            window.addEventListener('resize', updateBannerOffset);
        }
    }

    function dismissBanner(choice) {
        safeSet(STORAGE_KEY, choice);
        if (bannerRef) bannerRef.style.display = 'none';
        if (document.body) document.body.classList.remove('has-cookie-banner');
        document.documentElement.style.removeProperty('--cookie-banner-offset');
        if (resizeBound) {
            resizeBound = false;
            window.removeEventListener('resize', updateBannerOffset);
        }
        applyPlatformConsent(choice);
        window.dispatchEvent(new CustomEvent('answerdesk:consent-changed', { detail: { consent: choice } }));
    }

    function initCookieBanner() {
        const consent = safeGet(STORAGE_KEY);
        if (!consent) {
            showBanner();
        }
    }

    document.addEventListener('click', function (ev) {
        const trigger = ev.target && ev.target.closest ? ev.target.closest('[data-open-cookie-settings]') : null;
        if (!trigger) return;
        ev.preventDefault();
        showBanner();
    });

    window.AnswerDeskConsent = {
        getConsent: function () { return safeGet(STORAGE_KEY); },
        isMarketingAllowed: function () { return safeGet(STORAGE_KEY) === 'all'; },
        openPreferences: showBanner
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initCookieBanner);
    } else {
        initCookieBanner();
    }
})();
