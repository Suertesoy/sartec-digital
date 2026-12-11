// GA4 (gtag.js) em Consent Mode v2: padrão negado, update ao aceitar, só dois eventos,
// só em produção, e PostHog anônimo antes do aceite. Toda a rede do Google/PostHog é interceptada.
//   npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSite, newContext, mockCore, runDiagnostic } from './helpers.mjs';

let site;
before(async () => { site = await startSite(); });
after(async () => { await site?.close(); });

const GTAG = 'https://www.googletagmanager.com/gtag/js?id=G-LEDXY02Z15';
const GOOGLE = /googletagmanager\.com|google-analytics\.com|doubleclick\.net|googleadservices\.com/;
const DENIED = { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };

async function open(consent, { path = '/index.html', extraInit } = {}) {
  const ctx = await newContext(site, { consent, extraInit });
  const requests = [];
  await ctx.route(GOOGLE, (r) => { requests.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }); });
  const page = await ctx.newPage();
  await page.goto(`${site.base}${path}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { window.addEventListener('click', (e) => e.preventDefault()); window.__t = 0; const b = Date.now(); Date.now = () => b + window.__t; });
  return { ctx, page, requests };
}
const dl = (page) => page.evaluate(() => (window.dataLayer || []).map((a) => Array.from(a)));
const events = (d) => d.filter((e) => e[0] === 'event');
const wa = (page) => page.evaluate(() => { window.__t += 5000; document.querySelector('.wa-float').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });

test('padrão negado: gtag.js carrega com consent default denied antes do config, sem cookies _ga e sem Ads', async () => {
  const { ctx, page, requests } = await open(null);
  await page.waitForTimeout(200);
  assert.deepEqual(requests, [GTAG]);
  const d = await dl(page);
  assert.deepEqual(d[0], ['consent', 'default', DENIED]);
  const iDefault = d.findIndex((e) => e[1] === 'default');
  const iConfig = d.findIndex((e) => e[0] === 'config');
  assert.ok(iDefault >= 0 && iDefault < iConfig, 'default antes do config');
  assert.equal(d.some((e) => e[1] === 'update'), false, 'sem update sem aceite');
  const cfg = d[iConfig];
  assert.equal(cfg[1], 'G-LEDXY02Z15');
  assert.equal(cfg[2].allow_google_signals, false);
  assert.equal(cfg[2].allow_ad_personalization_signals, false);
  assert.equal(cfg[2].ads_data_redaction, true);
  assert.ok(!JSON.stringify(d).includes('AW-'), 'Google Ads não participa');
  assert.equal(await page.evaluate(() => document.cookie.split(';').filter((c) => /^\s*(_ga|_gcl)/.test(c)).length), 0);
  await ctx.close();
});

test('recusa explícita: segue negado; nenhum update', async () => {
  const { ctx, page } = await open({ analytics: false, advertising: false });
  assert.equal((await dl(page)).some((e) => e[1] === 'update'), false);
  await ctx.close();
});

test('aceite no banner: update para granted (análise e publicidade); revogar volta a denied', async () => {
  const { ctx, page } = await open(null);
  await page.click('#lacConsentBanner [data-act="accept"]');
  let d = await dl(page);
  const up = d.filter((e) => e[1] === 'update').at(-1);
  assert.deepEqual(up[2], { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' });
  await page.click('.consent-footer-link');
  await page.click('#lacConsentModal [data-act="rejectAll"]');
  d = await dl(page);
  assert.deepEqual(d.filter((e) => e[1] === 'update').at(-1)[2], DENIED);
  await ctx.close();
});

test('só análise aceita: analytics_storage granted e ad_storage segue denied', async () => {
  const { ctx, page } = await open({ analytics: true, advertising: false });
  const up = (await dl(page)).filter((e) => e[1] === 'update').at(-1);
  assert.deepEqual(up[2], { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  await ctx.close();
});

test('page_location sem identificadores de clique antes do aceite da publicidade; UTMs preservados', async () => {
  const { ctx, page } = await open(null, { path: '/index.html?utm_source=google&utm_medium=cpc&gclid=TESTE123&gbraid=G1' });
  const cfg = (await dl(page)).find((e) => e[0] === 'config');
  assert.match(cfg[2].page_location, /utm_source=google&utm_medium=cpc/);
  assert.ok(!/gclid|gbraid/.test(cfg[2].page_location), cfg[2].page_location);
  await ctx.close();
});

test('eventos: WhatsApp envia contact_clicked (channel=whatsapp) com ou sem consentimento; telefone e e-mail não vão ao GA4', async () => {
  for (const consent of [null, { analytics: true, advertising: true }]) {
    const { ctx, page } = await open(consent);
    await wa(page);
    await wa(page);
    const ev = events(await dl(page)).filter((e) => e[1] === 'contact_clicked');
    assert.equal(ev.length, 2, 'dois cliques separados no tempo');
    assert.equal(ev[0][2].channel, 'whatsapp');
    assert.deepEqual(Object.keys(ev[0][2]).sort(), ['channel', 'language', 'page', 'position']);
    await page.evaluate(() => { window.__t += 5000; document.querySelector('a[href^="mailto:"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    assert.equal(events(await dl(page)).filter((e) => e[1] === 'contact_clicked').length, 2, 'e-mail não vai ao GA4');
    await ctx.close();
  }
});

test('duplo clique no WhatsApp = 1 evento no GA4', async () => {
  const { ctx, page } = await open(null);
  await page.evaluate(() => { const el = document.querySelector('.wa-float'); for (let i = 0; i < 2; i++) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
  assert.equal(events(await dl(page)).filter((e) => e[1] === 'contact_clicked').length, 1);
  await ctx.close();
});

test('diagnostic_completed: 1 evento só após o Core confirmar, só com o idioma; nenhum dado do diagnóstico', async () => {
  const ctx = await newContext(site, { consent: { analytics: false, advertising: false } });
  await ctx.route(GOOGLE, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  await mockCore(page);
  await page.goto(`${site.base}/diagnostico`, { waitUntil: 'domcontentloaded' });
  assert.equal(events(await dl(page)).filter((e) => e[1] === 'diagnostic_completed').length, 0);
  await runDiagnostic(page);
  await page.waitForTimeout(300);
  const d = await dl(page);
  const ev = events(d).filter((e) => e[1] === 'diagnostic_completed');
  assert.equal(ev.length, 1);
  assert.deepEqual(ev[0][2], { language: 'pt' });
  const blob = JSON.stringify(d);
  for (const pii of ['Zeferino', 'zeferino.pii', '98877', 'Sigilosa', 'optimization']) assert.ok(!blob.includes(pii), pii);
  assert.deepEqual([...new Set(events(d).map((e) => e[1]))], ['diagnostic_completed']);
  await ctx.close();
});

test('nenhum outro evento vai ao GA4 (cliques internos, demo, seções, diagnóstico)', async () => {
  const { ctx, page } = await open({ analytics: true, advertising: true }, { path: '/catalogo-digital' });
  await page.evaluate(() => { window.__t += 5000; document.querySelector('a[href="/diagnostico"], a[href="diagnostico.html"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
  assert.deepEqual(events(await dl(page)).map((e) => e[1]), []);
  await ctx.close();
});

test('Preview, localhost e navegador automatizado sem liberação: nada do GA4', async () => {
  const ctx = await site.browser.newContext();
  const requests = [];
  await ctx.route(GOOGLE, (r) => { requests.push(r.request().url()); return r.abort('failed'); });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'webdriver', { get: () => false }); });
  const page = await ctx.newPage();
  for (const base of [`http://preview-lacabral.test:${site.port}`, site.localBase]) {
    await page.goto(`${base}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => typeof window.dataLayer), 'undefined', base);
  }
  const auto = await newContext(site, { automation: false });
  await auto.route(GOOGLE, (r) => { requests.push(r.request().url()); return r.abort('failed'); });
  const p2 = await auto.newPage();
  await p2.goto(`${site.base}/index.html`, { waitUntil: 'domcontentloaded' });
  assert.equal(await p2.evaluate(() => typeof window.dataLayer), 'undefined', 'webdriver sem liberação');
  assert.deepEqual(requests, []);
  await auto.close();
  await ctx.close();
});

test('tag bloqueada: site, WhatsApp e diagnóstico seguem funcionando', async () => {
  const ctx = await newContext(site, { consent: { analytics: false, advertising: false } });
  const errors = [];
  await ctx.route(GOOGLE, (r) => r.abort('failed'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await mockCore(page);
  await page.goto(`${site.base}/diagnostico`, { waitUntil: 'domcontentloaded' });
  await runDiagnostic(page);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('PostHog anônimo antes do aceite: utm_* da entrada vão; gclid só em memória e só vai com publicidade aceita (google_click_id)', async () => {
  const STUB = () => {
    window.__ph = { inits: [], captures: [], registers: [], unregs: [] };
    window.posthog = {
      __loaded: true, init: (t, c) => window.__ph.inits.push(c), capture: (n, p) => window.__ph.captures.push({ n, p }),
      set_config() {}, reset() {}, opt_in_capturing() {}, has_opted_out_capturing: () => false,
      register: (p) => window.__ph.registers.push(p), unregister: (k) => window.__ph.unregs.push(k),
    };
  };
  const QS = '?utm_source=google&utm_medium=cpc&utm_campaign=catalogos&gclid=TESTE123';
  // Sem aceite: UTMs registrados, nenhum gclid.
  let r = await open(null, { path: `/index.html${QS}`, extraInit: STUB });
  let s = await r.page.evaluate(() => window.__ph);
  assert.equal(s.inits[0].persistence, 'memory');
  assert.deepEqual(s.registers.at(-1), { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'catalogos' });
  assert.ok(!JSON.stringify(s).includes('TESTE123'), 'gclid não sai antes do aceite');
  // Aceite de análise + publicidade no mesmo documento: o gclid passa a seguir como google_click_id.
  await r.page.click('#lacConsentBanner [data-act="accept"]');
  s = await r.page.evaluate(() => window.__ph);
  assert.equal(s.registers.at(-1).google_click_id, 'TESTE123');
  assert.equal(s.registers.at(-1).utm_source, 'google');
  assert.ok(!('gclid' in s.registers.at(-1)));
  await r.ctx.close();
  // Só análise: UTMs, sem gclid.
  r = await open({ analytics: true, advertising: false }, { path: `/index.html${QS}`, extraInit: STUB });
  s = await r.page.evaluate(() => window.__ph);
  assert.ok(!JSON.stringify(s.registers).includes('TESTE123'));
  assert.equal(s.registers.at(-1).utm_campaign, 'catalogos');
  await r.ctx.close();
});
