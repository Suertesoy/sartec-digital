// Página /catalogo-digital: metadados, PT/EN, CTAs, demonstração, barra mobile e layout.
//   npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { startSite, newContext, ROOT } from './helpers.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HTML = read('catalogo-digital.html');
const CANONICAL = 'https://lacabral.vercel.app/catalogo-digital';
const DEMO = 'https://pescadelivery-env-demo-suertesoys-projects.vercel.app';

function loadI18n() {
  const src = read('script.js');
  const start = src.indexOf('const I18N');
  const end = src.indexOf('\n};', start) + 3;
  return vm.runInNewContext(`${src.slice(start, end)}\nI18N;`);
}
const I18N = loadI18n();

let site;
before(async () => { site = await startSite(); });
after(async () => { await site?.close(); });

const STUB = () => {
  window.__ph = { captures: [] };
  window.posthog = {
    __loaded: true,
    init() {},
    capture: (name, props) => window.__ph.captures.push({ name, props }),
    opt_out_capturing() {}, opt_in_capturing() {}, has_opted_out_capturing: () => false,
  };
};
const REJECT = { analytics: false, advertising: false };

async function open(opts = {}) {
  const ctx = await newContext(site, { consent: REJECT, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  const core = [];
  page.on('pageerror', (e) => errors.push(e.message));
  ctx.on('request', (r) => { if (r.url().includes('/api/funnel/')) core.push(r.url()); });
  await page.goto(`${site.base}/catalogo-digital`, { waitUntil: 'load' });
  return { ctx, page, errors, core };
}

test('rota na Vercel, metadados, canonical, um h1 e sem noindex', () => {
  const { rewrites } = JSON.parse(read('vercel.json'));
  assert.ok(rewrites.some((r) => r.source === '/catalogo-digital' && r.destination === '/catalogo-digital.html'));
  assert.ok(!/noindex/i.test(HTML));
  assert.equal([...HTML.matchAll(/<h1\b/g)].length, 1);
  assert.ok(HTML.includes(`<link rel="canonical" href="${CANONICAL}" />`));
  const meta = (name) => HTML.match(new RegExp(`(?:name|property)="${name}" content="([^"]*)"`))[1];
  assert.equal(meta('og:url'), CANONICAL);
  assert.equal(meta('description'), I18N.pt.catMetaDesc);
  for (const n of ['og:description', 'twitter:description']) assert.equal(meta(n), I18N.pt.catMetaDesc, n);
  for (const n of ['og:title', 'twitter:title']) assert.equal(meta(n), I18N.pt.catDocTitle, n);
  assert.equal(I18N.pt.catDocTitle, 'Catálogo digital sob medida — L A Cabral');
  assert.equal(I18N.en.catDocTitle, 'Custom digital catalog — L A Cabral');
  assert.ok(meta('og:image') === read('case-pesca.html').match(/property="og:image" content="([^"]*)"/)[1]);
});

test('chaves "cat" em PT e EN; texto PT do HTML idêntico ao I18N', async () => {
  const keys = (d) => Object.keys(d).filter((k) => /^cat[A-Z]/.test(k)).sort();
  assert.deepEqual(keys(I18N.pt), keys(I18N.en));
  for (const k of keys(I18N.pt)) assert.ok(I18N.pt[k] && I18N.en[k], k);

  // Sem JavaScript: o que está no HTML é exatamente o PT do dicionário.
  const ctx = await site.browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(`${site.base}/catalogo-digital`);
  const { texts, attrs } = await page.evaluate(() => ({
    texts: [...document.querySelectorAll('[data-i18n]')].map((el) => [el.dataset.i18n, el.textContent]),
    attrs: [...document.querySelectorAll('[data-i18n-attr]')].flatMap((el) => el.dataset.i18nAttr.split(';').map((p) => {
      const [attr, key] = p.split(':').map((s) => s.trim());
      return [key, el.getAttribute(attr)];
    })),
  }));
  for (const [k, v] of [...texts, ...attrs]) assert.equal(v, I18N.pt[k], k);
  const used = new Set([...texts, ...attrs].map(([k]) => k));
  for (const k of keys(I18N.pt)) if (k !== 'catCrossLink') assert.ok(used.has(k), `chave sem uso na página: ${k}`);
  await ctx.close();
});

test('oito seções na ordem e EN aplicado sem sobras em PT', async () => {
  const { ctx, page, errors } = await open({ lang: 'en' });
  const ids = await page.$$eval('main > section, body > section', (s) => s.map((x) => x.id));
  assert.deepEqual(ids, ['abertura', 'formatos', 'exemplos', 'beneficios', 'personalizacao', 'metodo', 'faq', 'contato']);
  const left = await page.$$eval('[data-i18n]', (els) => els.map((el) => [el.dataset.i18n, el.textContent]));
  for (const [k, v] of left) assert.equal(v, I18N.en[k], k);
  assert.equal(await page.title(), I18N.en.catDocTitle);
  assert.deepEqual(errors, []);
  await ctx.close();
});

const EXPECTED = [
  ['.catalog-hero__actions a[data-wa-key]', 'waCatalogo', 'hero'],
  ['#formatos .catalog-format:nth-child(1) a', 'waCatalogoConhecer', 'format_option'],
  ['#formatos .catalog-format:nth-child(2) a', 'waCatalogoOrcamento', 'format_option'],
  ['#formatos .catalog-format:nth-child(3) a', 'waCatalogoComprar', 'format_option'],
  ['#contato a[data-wa-key]', 'waCatalogo', 'final_cta'],
  ['.wa-float', 'waCatalogo', 'floating'],
];

for (const lang of ['pt', 'en']) {
  test(`CTAs (${lang}): mensagem, cta_key, posição e página; diagnóstico e demo`, async () => {
    const { ctx, page } = await open({ lang, consent: { analytics: true, advertising: false }, extraInit: STUB });
    const config = await page.evaluate(() => window.LAC_CONTACT.config.messages);
    await page.evaluate(() => {
      window.addEventListener('click', (e) => e.preventDefault());
      window.__t = 0;
      const base = Date.now();
      Date.now = () => base + window.__t;
    });
    const click = (sel) => page.evaluate((s) => {
      window.__t += 5000;
      document.querySelector(s).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      return window.__ph.captures.at(-1);
    }, sel);

    assert.equal(await page.$$eval('a[href^="https://wa.me/"]', (a) => a.length), EXPECTED.length);
    for (const [sel, key, position] of EXPECTED) {
      const href = await page.getAttribute(sel, 'href');
      assert.equal(new URL(href).searchParams.get('text'), config[lang][key], sel);
      const ev = await click(sel);
      assert.equal(ev.name, 'contact_clicked');
      assert.deepEqual([ev.props.page, ev.props.cta_key, ev.props.position, ev.props.channel], ['catalogo-digital', key, position, 'whatsapp'], sel);
    }
    for (const [sel, position] of [['.mid-page-cta a', 'mid_page'], ['.cta-final__wa-link', 'final_cta']]) {
      assert.equal(await page.getAttribute(sel, 'href'), '/diagnostico');
      const ev = await click(sel);
      assert.deepEqual([ev.name, ev.props.position], ['diagnostic_cta_clicked', position]);
    }
    const demoSel = '#exemplos a[target="_blank"]';
    assert.equal(await page.getAttribute(demoSel, 'href'), I18N[lang].pescaDemoUrl);
    assert.equal(new URL(I18N[lang].pescaDemoUrl).origin, DEMO);
    assert.match(await page.getAttribute(demoSel, 'rel'), /noopener.*noreferrer/);
    const ev = await click(demoSel);
    assert.deepEqual([ev.name, ev.props.case_slug], ['demo_clicked', 'pesca']);
    const names = await page.evaluate(() => window.__ph.captures.map((c) => c.name));
    assert.ok(!names.includes('lead_submitted'));
    await ctx.close();
  });
}

test('sem link para a loja da Sartec nem para a Pesca em produção; ilustração não é focável; links internos', async () => {
  assert.ok(!/sartecpapelaria\.com\.br/i.test(HTML));
  assert.ok(!/pescadelivery\.vercel\.app/i.test(HTML));
  const { ctx, page } = await open();
  assert.equal(await page.$$eval('.catalog-mock :is(a, button, input, [tabindex])', (e) => e.length), 0);
  assert.ok(await page.isVisible('.catalog-mock figcaption'));
  for (const [file, count] of [['solucoes.html', 2], ['case-pesca.html', 1]]) {
    assert.equal([...read(file).matchAll(/href="\/catalogo-digital"/g)].length, count, file);
  }
  // O link do FAQ de soluções só entra na ordem de foco com a pergunta aberta.
  await page.goto(`${site.base}/solucoes.html`, { waitUntil: 'load' });
  assert.equal(await page.isVisible('.catalog-faq-link'), false);
  await page.locator('.faq-item:has(.catalog-faq-link) .faq-q').click();
  await page.waitForSelector('.catalog-faq-link', { state: 'visible' });
  await ctx.close();
});

test('carregar e percorrer a página não chama /api/funnel/', async () => {
  const { ctx, page, core, errors } = await open({ consent: null });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(800);
  assert.deepEqual(core, []);
  assert.deepEqual(errors, []);
  await ctx.close();
});

const MOBILE = { width: 390, height: 844 };
const barState = (page) => page.$eval('.wa-float', (a) => getComputedStyle(a).visibility);
async function expectBar(page, visibility, why) {
  await page.waitForFunction((v) => getComputedStyle(document.querySelector('.wa-float')).visibility === v, visibility, { timeout: 4000 })
    .catch(() => assert.fail(`barra deveria estar ${visibility}: ${why}`));
}
const scrollTo = (page, sel) => page.evaluate((s) => document.querySelector(s).scrollIntoView({ behavior: 'instant' }), sel);

test('barra mobile: hero, banner, aceite, recusa, preferências, menu, CTA final e rodapé', async () => {
  for (const choice of ['accept', 'reject']) {
    const { ctx, page } = await open({ consent: null, viewport: MOBILE });
    await page.waitForSelector('#lacConsentBanner', { state: 'visible' });
    assert.equal(await barState(page), 'hidden', 'no hero');
    await scrollTo(page, '#beneficios');
    await page.waitForTimeout(300);
    assert.equal(await barState(page), 'hidden', 'banner aberto');
    await page.click(`#lacConsentBanner [data-act="${choice}"]`);
    await expectBar(page, 'visible', `depois de ${choice}`);
    // Hero recém-saído, encostado no topo (atrás do header): a barra já aparece.
    await scrollTo(page, '#formatos');
    await page.waitForTimeout(300);
    assert.equal(await barState(page), 'visible', 'início dos formatos');

    const box = await page.locator('.wa-float').boundingBox();
    assert.ok(box.height >= 44 && box.width >= 340 && box.y + box.height <= MOBILE.height, JSON.stringify(box));
    assert.ok(await page.isVisible('.catalog-float__label'));

    await page.evaluate(() => window.LAC_CONSENT.openPreferences());
    await expectBar(page, 'hidden', 'preferências abertas');
    await page.keyboard.press('Escape');
    await expectBar(page, 'visible', 'preferências fechadas');

    await page.click('#burger');
    await expectBar(page, 'hidden', 'menu aberto');
    await page.click('#burger');
    await expectBar(page, 'visible', 'menu fechado');

    await scrollTo(page, '#contato');
    await expectBar(page, 'hidden', 'CTA final na tela');
    // Fora da ordem de foco enquanto oculta.
    assert.equal(await page.evaluate(() => { const a = document.querySelector('.wa-float'); a.focus(); return document.activeElement === a; }), false);
    await scrollTo(page, '.footer');
    await expectBar(page, 'hidden', 'rodapé na tela');
    await scrollTo(page, '#abertura');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectBar(page, 'hidden', 'de volta ao hero');
    await ctx.close();
  }
});

test('desktop mantém o botão redondo; sem JavaScript o link continua funcionando', async () => {
  const { ctx, page } = await open();
  const box = await page.locator('.wa-float').boundingBox();
  assert.ok(box.width <= 62 && box.height <= 62, JSON.stringify(box));
  assert.equal(await barState(page), 'visible');
  assert.equal(await page.isVisible('.catalog-float__label'), false);
  await ctx.close();

  const noJs = await site.browser.newContext({ javaScriptEnabled: false, viewport: MOBILE });
  const p = await noJs.newPage();
  await p.goto(`${site.base}/catalogo-digital`);
  assert.ok(await p.isVisible('.wa-float'));
  assert.match(await p.getAttribute('.wa-float', 'href'), /^https:\/\/wa\.me\/5548991830112\?text=/);
  await noJs.close();
});

for (const lang of ['pt', 'en']) {
  test(`hero 390x844 (${lang}): título e botão principal sem rolar, com o banner aberto`, async () => {
    const { ctx, page } = await open({ lang, consent: null, viewport: MOBILE });
    await page.waitForSelector('#lacConsentBanner', { state: 'visible' });
    await page.evaluate(() => document.fonts.ready);
    const top = (await page.locator('#lacConsentBanner .consent__inner').boundingBox()).y;
    for (const sel of ['.catalog-hero h1', '.catalog-hero__actions .btn--primary']) {
      const b = await page.locator(sel).boundingBox();
      assert.ok(b.y >= 76 && b.y + b.height <= top, `${sel}: termina em ${Math.round(b.y + b.height)}, banner começa em ${Math.round(top)}`);
    }
    await ctx.close();
  });
}

test('sem rolagem horizontal em 320, 360, 390, 768 e 1280px; alvos de toque >= 44px', async () => {
  for (const lang of ['pt', 'en']) {
    for (const width of [320, 360, 390, 768, 1280]) {
      const { ctx, page } = await open({ lang, viewport: { width, height: 800 } });
      const { doc, small } = await page.evaluate(() => ({
        doc: document.documentElement.scrollWidth,
        small: [...document.querySelectorAll('main a, main button, #contato a, .wa-float')]
          .filter((el) => el.getBoundingClientRect().height < 44)
          .map((el) => el.textContent.trim().slice(0, 40)),
      }));
      assert.ok(doc <= width, `${lang} ${width}px: largura ${doc}`);
      assert.deepEqual(small, [], `${lang} ${width}px: alvos pequenos`);
      await ctx.close();
    }
  }
});
