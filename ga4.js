/* Google Analytics 4 (gtag.js) em Consent Mode v2 — mensuração, SEM Google Ads.
 *
 * Funcionamento:
 *  - carrega o gtag.js já na primeira visita, com o consentimento PADRÃO NEGADO
 *    (analytics_storage, ad_storage, ad_user_data, ad_personalization = denied).
 *    Negado, o GA4 não grava cookies nem identifica o visitante: mede sessões de
 *    forma anônima (pings sem cookies, IP anonimizado pelo próprio GA4);
 *  - ao aceitar o aviso, atualiza o consentimento: análise → analytics_storage;
 *    publicidade → ad_storage, ad_user_data, ad_personalization. Revogar volta a
 *    negado e remove os cookies _ga, _ga_ID e _gcl_;
 *  - ads_data_redaction ligado e identificadores de clique de anúncios removidos
 *    da URL enviada enquanto a publicidade não estiver aceita (gclid fica só em
 *    memória no navegador até o aceite); sem sinais do Google (allow_google_signals
 *    e personalização de anúncios desligados); sem enhanced conversions;
 *  - só dois eventos vão ao GA4, ambos vindos da tracking.js (uma vez por interação,
 *    sem dados pessoais): contact_clicked (channel=whatsapp) e diagnostic_completed;
 *  - só mede no domínio de produção (site-env.js): nunca em Preview, localhost,
 *    file: nem em navegador automatizado; falha fechada se site-env.js não carregar;
 *  - a falha ou o bloqueio da tag nunca impede o site (tudo em try/catch);
 *  - não usa o Google Ads (google-tag.js continua desativado) e não é conversão.
 */
(function () {
  'use strict';

  var MEASUREMENT_ID = 'G-LEDXY02Z15';
  var ID_RE = /^G-[A-Z0-9]{6,12}$/;
  var EVENTS = { contact_clicked: ['channel', 'page', 'position', 'language'], diagnostic_completed: ['language'] };
  var SAFE = /^[A-Za-z0-9_.-]{1,64}$/;
  var CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'dclid', 'gclsrc', 'gad_source', 'gad_campaignid', 'msclkid', 'ttclid', 'twclid', 'wbraid', '_gl'];

  var DENIED = { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };

  var loaded = false;

  function blockedEnvironment() {
    return !(window.LAC_ENV && window.LAC_ENV.measurementAllowed());
  }

  function gtag() { window.dataLayer.push(arguments); }

  function snapshot() {
    try { return window.LAC_CONSENT ? window.LAC_CONSENT.get() : {}; } catch (_) { return {}; }
  }

  function consentState(c) {
    return {
      analytics_storage: c.analytics ? 'granted' : 'denied',
      ad_storage: c.advertising ? 'granted' : 'denied',
      ad_user_data: c.advertising ? 'granted' : 'denied',
      ad_personalization: c.advertising ? 'granted' : 'denied',
    };
  }

  // URL sem identificadores de clique (a menos que a publicidade já esteja aceita).
  function pageLocation(allowAds) {
    try {
      var u = new URL(location.href);
      if (!allowAds) CLICK_IDS.forEach(function (k) { u.searchParams.delete(k); });
      u.hash = '';
      return u.toString();
    } catch (_) { return location.origin + location.pathname; }
  }

  function clearCookies() {
    try {
      document.cookie.split(';').forEach(function (c) {
        var name = c.split('=')[0].trim();
        if (/^(_ga|_gid|_gat|_gcl_)/.test(name)) {
          document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
          document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=' + location.hostname;
        }
      });
    } catch (_) { /* no-op */ }
  }

  function load() {
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    var c = snapshot();
    gtag('consent', 'default', DENIED);
    var now = consentState(c);
    // Visitante que já aceitou antes: o update vem logo após o default, antes da config.
    if (c.analytics || c.advertising) gtag('consent', 'update', now);
    gtag('js', new Date());
    gtag('config', MEASUREMENT_ID, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      ads_data_redaction: true,
      url_passthrough: false,
      page_location: pageLocation(!!c.advertising),
    });
    try {
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(MEASUREMENT_ID);
      s.onerror = function () { /* bloqueador: o site segue sem o GA4 */ };
      document.head.appendChild(s);
    } catch (_) { /* best-effort */ }
  }

  var last = null;
  function onConsent(c) {
    try {
      if (!loaded) return;
      var next = JSON.stringify(consentState(c || {}));
      if (next === last) return;
      var revoked = last !== null && (/"analytics_storage":"denied"/.test(next) && /"analytics_storage":"granted"/.test(last) || /"ad_storage":"denied"/.test(next) && /"ad_storage":"granted"/.test(last));
      last = next;
      gtag('consent', 'update', consentState(c || {}));
      if (revoked) clearCookies();
    } catch (_) { /* no-op */ }
  }

  // Envia um evento permitido; parâmetros só da allowlist e só identificadores curtos.
  function event(name, props) {
    try {
      var allow = EVENTS[name];
      if (!loaded || !allow) return false;
      var params = {};
      allow.forEach(function (k) {
        var v = props && props[k];
        if (typeof v === 'string' && SAFE.test(v)) params[k] = v;
      });
      if (name === 'contact_clicked' && params.channel !== 'whatsapp') return false;
      gtag('event', name, params);
      return true;
    } catch (_) { return false; }
  }

  window.LAC_GA4 = { event: event, isLoaded: function () { return loaded; } };

  try {
    if (ID_RE.test(MEASUREMENT_ID) && !blockedEnvironment()) {
      load();
      last = JSON.stringify(consentState(snapshot()));
      if (window.LAC_CONSENT) window.LAC_CONSENT.subscribe(onConsent);
    }
  } catch (_) { /* no-op */ }
})();
