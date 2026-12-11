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
const SARTEC_URL = 'https://www.sartecpapelaria.com.br/produtos.html'; // único destino autorizado para a Sartec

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
// O GA4 (consent mode, negado por padrão) carrega o gtag.js em produção; é a única chamada externa permitida.
const GA4_LOAD = /^https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-LEDXY02Z15$/;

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
      assert.equal(ev.name, 'diagnostic_cta_clicked');
      // Contrato atual: sem cta_key em diagnostic_cta_clicked (lacuna aberta, ver relatório de mensuração).
      assert.deepEqual(ev.props, { event_layer: 'behavior', language: lang, page: 'catalogo-digital', position }, sel);
    }
    const pescaSel = '.catalog-example--reverse a[target="_blank"]';
    assert.equal(await page.getAttribute(pescaSel, 'href'), I18N[lang].pescaDemoUrl);
    assert.equal(new URL(I18N[lang].pescaDemoUrl).origin, DEMO);
    assert.match(await page.getAttribute(pescaSel, 'rel'), /noopener.*noreferrer/);
    const ev = await click(pescaSel);
    assert.deepEqual([ev.name, ev.props.case_slug, ev.props.position], ['demo_clicked', 'pesca', 'case_list']);
    const sartecSel = '.catalog-example:not(.catalog-example--reverse) a[target="_blank"]';
    assert.equal(await page.getAttribute(sartecSel, 'href'), SARTEC_URL);
    const evS = await click(sartecSel);
    assert.deepEqual([evS.name, evS.props.case_slug, evS.props.demo_host, evS.props.position], ['demo_clicked', 'sartec', 'www.sartecpapelaria.com.br', 'case_list']);
    const names = await page.evaluate(() => window.__ph.captures.map((c) => c.name));
    assert.ok(!names.includes('lead_submitted'));
    await ctx.close();
  });
}

test('Sartec: só a URL aprovada, em nova guia; Pesca em produção continua proibida; ilustração só tem o botão de pausa; links internos', async () => {
  // Exceção autorizada por Lucas: exatamente um destino, só no botão "Ver o projeto". Qualquer outra URL da Sartec falha.
  const sartec = HTML.match(/[^"'\s<>]*sartecpapelaria\.com\.br[^"'\s<>]*/gi) || [];
  assert.deepEqual(sartec, [SARTEC_URL]);
  assert.ok(!/pescadelivery\.vercel\.app/i.test(HTML));
  for (const lang of ['pt', 'en']) {
    const { ctx, page } = await open({ lang });
    const links = await page.$$eval('a[href*="sartecpapelaria"]', (as) => as.map((a) => ({ href: a.href, target: a.target, rel: a.rel, name: a.textContent, inImg: !!a.querySelector('img') })));
    assert.equal(links.length, 1, lang);
    assert.deepEqual([links[0].href, links[0].target, links[0].inImg], [SARTEC_URL, '_blank', false], lang);
    assert.match(links[0].rel, /noopener/);
    assert.match(links[0].rel, /noreferrer/);
    assert.equal(links[0].name.trim(), I18N[lang].catSartecBtn + I18N[lang].catOpensNewTab, lang);
    assert.match(I18N[lang].catOpensNewTab, lang === 'pt' ? /nova guia/ : /new tab/);
    assert.equal(await page.$$eval('img[src*="sartecpapelaria"], a[href*="sartecpapelaria"] img', (e) => e.length), 0);
    const img = await page.$eval('.catalog-shot', (i) => ({ src: i.getAttribute('src'), alt: i.alt }));
    assert.equal(img.src, 'assets/case-sartec-produtos-desktop.jpg');
    assert.equal(img.alt, I18N[lang].catSartecShotAlt);
    assert.ok(fs.existsSync(path.join(ROOT, img.src)));
    assert.equal(await page.locator('.catalog-example:not(.catalog-example--reverse) figcaption').textContent(), I18N[lang].catSartecCaption);
    await ctx.close();
  }
  const { ctx, page } = await open();
  assert.equal(await page.$$eval('.catalog-demo :is(a, button, input, [tabindex])', (e) => e.length), 0);
  assert.equal(await page.getAttribute('.catalog-demo', 'aria-hidden'), 'true');
  assert.equal(await page.$$eval('.catalog-mock :is(a, input, [tabindex])', (e) => e.length), 0);
  assert.equal(await page.$$eval('.catalog-mock button', (e) => e.length), 1);
  assert.ok(await page.isVisible('.catalog-mock figcaption'));
  assert.ok(await page.isVisible('.catalog-mock__badge'));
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

// ── Demonstração do hero, grade atrás do texto, destaque e hierarquia ──────
const classesOf = (page) => page.$eval('.catalog-demo', (d) => d.className);

test('demo do hero: identificada, quatro produtos, controle de pausa por teclado, pausa fora da tela, sem rede nem eventos', async () => {
  for (const lang of ['pt', 'en']) {
    const { ctx, page, core, errors } = await open({ lang, consent: { analytics: true, advertising: false }, extraInit: STUB });
    const external = [];
    ctx.on('request', (r) => { if (!/^(http:\/\/(lacabral\.test|127\.0\.0\.1)|data:)/.test(r.url()) && !/fonts\.(googleapis|gstatic)\.com/.test(r.url()) && !GA4_LOAD.test(r.url())) external.push(r.url()); });
    assert.equal(await page.textContent('.catalog-mock__badge'), I18N[lang].catMockBadge);
    assert.equal(I18N[lang].catMockBadge, lang === 'pt' ? 'Exemplo ilustrativo' : 'Illustrative example');
    const names = await page.$$eval('.catalog-demo__card span', (e) => e.map((x) => x.textContent));
    assert.deepEqual(names, ['P1', 'P2', 'P3', 'P4'].map((k) => I18N[lang]['catMock' + k]));
    assert.equal(await page.$eval('.catalog-sr[data-i18n="catMockSr"]', (e) => e.textContent), I18N[lang].catMockSr);
    assert.ok(await page.isVisible('.catalog-demo__toggle'));

    // Liga sozinha (hero na tela) e percorre todas as etapas em ~12 s.
    await page.waitForFunction(() => document.querySelector('.catalog-demo').classList.contains('is-live'));
    const seen = new Set();
    const t0 = Date.now();
    while (Date.now() - t0 < 12600 && seen.size < 9) {
      (await classesOf(page)).split(' ').filter((c) => /^is-s[1-9]$/.test(c)).forEach((c) => seen.add(c));
      await page.waitForTimeout(100);
    }
    assert.deepEqual([...seen].sort(), ['is-s1', 'is-s2', 'is-s3', 'is-s4', 'is-s5', 'is-s6', 'is-s7', 'is-s8', 'is-s9']);

    // Pausa por teclado (foco + Enter/Espaço) e retomada.
    await page.focus('.catalog-demo__toggle');
    await page.keyboard.press('Space');
    assert.equal(await page.getAttribute('.catalog-demo__toggle', 'aria-pressed'), 'true');
    assert.equal(await page.isVisible('.catalog-demo__toggle-play'), true);
    const frozen = await classesOf(page);
    await page.waitForTimeout(900);
    assert.equal(await classesOf(page), frozen, 'pausada não avança');
    await page.keyboard.press('Enter');
    assert.equal(await page.getAttribute('.catalog-demo__toggle', 'aria-pressed'), 'false');

    // Fora da tela: não avança; ao voltar, retoma.
    await page.evaluate(() => document.getElementById('faq').scrollIntoView({ behavior: 'instant' }));
    await page.waitForTimeout(500);
    const away = await classesOf(page);
    await page.waitForTimeout(1200);
    assert.equal(await classesOf(page), away, 'fora da tela não avança');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(2600);
    assert.notEqual(await classesOf(page), away, 'voltou à tela e retomou');

    // A demo é só apresentação: nenhum evento de medição, Funnel Core ou serviço externo.
    const names2 = await page.evaluate(() => window.__ph.captures.map((c) => c.name));
    assert.ok(names2.every((n) => n === 'demo_completed') && names2.length <= 1, names2.join()); // só o alcance da jornada, nunca contato, diagnóstico ou lead
    assert.deepEqual(core, []);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('demo do hero: movimento reduzido e sem JavaScript mostram composição estática com a proposta', async () => {
  const reduced = await site.browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  await reduced.addInitScript(() => { window.__LAC_ALLOW_AUTOMATION__ = true; });
  const noJs = await site.browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  for (const [ctx, label] of [[reduced, 'movimento reduzido'], [noJs, 'sem JS']]) {
    const page = await ctx.newPage();
    await page.goto(`${site.base}/catalogo-digital`, { waitUntil: 'load' });
    await page.waitForTimeout(600);
    assert.equal(await page.$eval('.catalog-demo', (d) => d.classList.contains('is-live')), false, label);
    assert.equal(await page.isVisible('.catalog-demo__toggle'), false, `${label}: sem botão inútil`);
    assert.ok(await page.isVisible('.catalog-mock__badge'), label);
    assert.ok(await page.isVisible('.catalog-demo__static-list'), label);
    assert.equal(await page.$$eval('.catalog-demo__card', (c) => c.filter((x) => x.getBoundingClientRect().height > 0).length), 4, label);
    // Só o painel de produtos aparece; os demais ficam transparentes.
    const opac = await page.$$eval('.catalog-demo__panel', (p) => p.map((x) => getComputedStyle(x).opacity));
    assert.deepEqual(opac, ['1', '0', '0', '0'], label);
    const anim = await page.$$eval('.catalog-demo *', (els) => els.filter((e) => getComputedStyle(e).animationName !== 'none').length);
    assert.equal(anim, 0, `${label}: nada animado`);
  }
  await reduced.close();
  await noJs.close();
});

test('quadriculado: some só atrás dos blocos de texto, com borda suave; a malha das seções continua', async () => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const { ctx, page } = await open({ viewport });
    const info = await page.evaluate(() => {
      const blocks = [...document.querySelectorAll('[data-grid-occlude], [data-grid-scrim]')];
      const scrims = blocks.map((el) => {
        const cs = getComputedStyle(el, '::before');
        return { id: el.className || el.tagName, mask: cs.maskImage || cs.webkitMaskImage, comp: cs.maskComposite || cs.webkitMaskComposite, z: cs.zIndex, pos: cs.position, bg: cs.backgroundColor };
      });
      const sections = [...document.querySelectorAll('main > section.chapter-grid')].map((s) => getComputedStyle(s, '::before').backgroundImage);
      const text = ['h1', '.catalog-hero__desc', '.catalog-format p', '.catalog-step p', '.faq-q', '.catalog-custom__body p'].map((q) => {
        const el = document.querySelector(q);
        return el && !!el.closest('[data-grid-occlude], [data-grid-scrim]');
      });
      return { n: blocks.length, scrims, sections, text, overflow: document.documentElement.scrollWidth };
    });
    assert.ok(info.n >= 15, `blocos de texto marcados: ${info.n}`);
    for (const sc of info.scrims) {
      assert.ok(sc.mask && sc.mask !== 'none' && sc.mask.includes('linear-gradient'), `máscara suave em ${sc.id}`);
      assert.equal(sc.pos, 'absolute');
      assert.equal(sc.z, '-1');
      assert.notEqual(sc.bg, 'rgba(0, 0, 0, 0)');
    }
    assert.deepEqual(info.text, info.text.map(() => true), 'todo texto principal está sobre um bloco sem malha');
    assert.equal(info.sections.length, 7);
    for (const bg of info.sections) assert.ok(bg.includes('linear-gradient'), 'a malha estática de cada seção permanece');
    assert.ok(info.overflow <= viewport.width, `sem rolagem horizontal: ${info.overflow}`);
    await ctx.close();
  }
});

test('benefício comercial em destaque (PT e EN), sem percentual nem ganho garantido; Pesca sem legenda e com aviso', async () => {
  for (const lang of ['pt', 'en']) {
    const d = I18N[lang];
    assert.equal(d.catHighlightTitle, lang === 'pt' ? 'Menos tempo em atendimento' : 'Less time on customer service');
    assert.ok(!/[0-9%]|garant|guarant|sempre|always|zero/i.test(d.catHighlightText), d.catHighlightText);
    assert.match(d.catHighlightText, lang === 'pt' ? /pode reduzir perguntas repetidas/ : /can cut down on repeated questions/);
    const { ctx, page } = await open({ lang });
    assert.equal(await page.textContent('.catalog-highlight h3'), d.catHighlightTitle);
    assert.equal(await page.textContent('.catalog-highlight p'), d.catHighlightText);
    const hl = await page.$eval('.catalog-highlight', (e) => ({ bg: getComputedStyle(e).backgroundColor, inList: !!e.closest('.catalog-benefits') }));
    assert.equal(hl.inList, false);
    assert.equal(hl.bg, 'rgb(23, 24, 26)');
    assert.equal(await page.$$eval('.catalog-benefits > li', (l) => l.length), 3);

    // Pesca: sem legenda abaixo das capturas; aviso de dados fictícios visível ao lado do botão; destino por idioma.
    assert.equal(await page.$$eval('.catalog-example--reverse figcaption', (e) => e.length), 0);
    assert.ok(await page.isVisible('#catalogDemoNotice'));
    assert.equal(await page.textContent('#catalogDemoNotice'), d.catPescaNotice);
    assert.equal(await page.getAttribute('.catalog-example--reverse a[target="_blank"]', 'aria-describedby'), 'catalogDemoNotice');
    assert.equal(await page.getAttribute('.catalog-example--reverse a[target="_blank"]', 'href'), d.pescaDemoUrl);
    await ctx.close();
  }
});

test('hierarquia nas provas: selos viram texto, botões das provas preenchidos, diagnóstico e case em texto; verde só no WhatsApp', async () => {
  const { ctx, page } = await open();
  const st = await page.evaluate(() => {
    const g = (q) => { const cs = getComputedStyle(document.querySelector(q)); return { bg: cs.backgroundColor, border: cs.borderTopWidth, radius: cs.borderTopLeftRadius }; };
    return {
      badge: [...document.querySelectorAll('.catalog-badge')].map((b) => { const cs = getComputedStyle(b); return [cs.backgroundColor, cs.borderTopWidth, cs.borderTopLeftRadius, b.tagName]; }),
      solid: [...document.querySelectorAll('#exemplos .catalog-btn-solid')].map((b) => getComputedStyle(b).backgroundColor),
      caseLink: g('.catalog-example--reverse .catalog-link'),
      diag: g('.cta-final__wa-link'),
      greenFills: [...document.querySelectorAll('main .btn, main .catalog-link, #exemplos a')].filter((a) => getComputedStyle(a).backgroundColor === 'rgb(34, 197, 94)').map((a) => a.getAttribute('data-wa-key')),
    };
  });
  assert.equal(st.badge.length, 2);
  for (const b of st.badge) assert.deepEqual(b, ['rgba(0, 0, 0, 0)', '0px', '0px', 'SPAN'], 'selo sem fundo, borda ou raio');
  assert.deepEqual(st.solid, ['rgb(244, 242, 236)', 'rgb(244, 242, 236)']);
  for (const l of [st.caseLink, st.diag]) assert.deepEqual([l.bg, l.border], ['rgba(0, 0, 0, 0)', '0px']);
  assert.equal(await page.$$eval('#exemplos .btn', (b) => b.length), 2);
  assert.ok(st.greenFills.every((k) => k === 'waCatalogo'), `verde só no WhatsApp: ${st.greenFills}`);
  await ctx.close();

  // Celular: barra persistente (verde) e botões das provas (papel) convivem sem sobreposição.
  const m = await open({ consent: { analytics: false, advertising: false }, viewport: MOBILE });
  for (const sel of ['.catalog-example:not(.catalog-example--reverse) .catalog-btn-solid', '.catalog-example--reverse .catalog-btn-solid']) {
    await m.page.locator(sel).scrollIntoViewIfNeeded();
    await m.page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); window.scrollBy(0, b.top - 300); }, sel);
    await m.page.waitForTimeout(400);
    const [btn, bar] = await Promise.all([m.page.locator(sel).boundingBox(), m.page.locator('.wa-float').boundingBox()]);
    assert.equal(await barState(m.page), 'visible');
    assert.ok(btn.y + btn.height < bar.y, `botão da prova acima da barra: ${btn.y + btn.height} < ${bar.y}`);
    assert.ok(btn.height >= 44);
  }
  await m.ctx.close();
});

// ── Mensuração: section_viewed (#exemplos) e demo_completed (jornada do hero) ──
// Relógio falso do Playwright: cada ciclo de ~12 s da demonstração roda sem esperar de verdade.
const ACCEPT_A = { analytics: true, advertising: false };
async function openClock(opts = {}) {
  const ctx = await newContext(site, { consent: ACCEPT_A, extraInit: STUB, ...opts });
  const page = await ctx.newPage();
  const core = [];
  const external = [];
  ctx.on('request', (r) => {
    const u = r.url();
    if (u.includes('/api/funnel/')) core.push(u);
    if (!/^(http:\/\/(lacabral\.test|127\.0\.0\.1)|data:)/.test(u) && !/fonts\.(googleapis|gstatic)\.com/.test(u) && !GA4_LOAD.test(u)) external.push(u);
  });
  await page.clock.install();
  await page.goto(`${site.base}/catalogo-digital`, { waitUntil: 'load' });
  await page.waitForTimeout(400); // o IntersectionObserver entrega o estado inicial
  await page.clock.pauseAt(new Date(Date.now() + 10 * 60 * 1000)); // daqui em diante só runFor avança o tempo
  return { ctx, page, core, external };
}
const run = (page, ms) => page.clock.runFor(ms);
const caps = (page, name) => page.evaluate((n) => window.__ph.captures.filter((c) => c.name === n), name);
const show = (page, id) => page.evaluate((i) => document.getElementById(i).scrollIntoView({ behavior: 'instant', block: 'start' }), id).then(() => page.waitForTimeout(350));
const top = (page) => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })).then(() => page.waitForTimeout(350));
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

for (const [lang, viewport] of [['pt', { width: 1280, height: 800 }], ['en', { width: 1280, height: 800 }], ['pt', MOBILE]]) {
  test(`section_viewed (${lang} ${viewport.width}px): 50% da seção ou da tela, por 1 s, uma vez por carregamento, só com consentimento`, async () => {
    const { ctx, page, core, external } = await openClock({ lang, viewport });
    await run(page, 2000);
    assert.deepEqual(await caps(page, 'section_viewed'), [], 'fora da tela: nada');

    // Menos de 1 s na tela e sai: não conta.
    await show(page, 'exemplos');
    await run(page, 600);
    assert.deepEqual(await caps(page, 'section_viewed'), []);
    await top(page);
    await run(page, 1500);
    assert.deepEqual(await caps(page, 'section_viewed'), [], 'saiu antes de 1 s');

    // 1 s seguido na tela: conta, com as propriedades mínimas.
    await show(page, 'exemplos');
    await run(page, 1200);
    const ev = await caps(page, 'section_viewed');
    assert.equal(ev.length, 1);
    assert.deepEqual(ev[0].props, { event_layer: 'behavior', language: lang, page: 'catalogo-digital', section_id: 'examples' });

    // Voltar, rolar e ficar de novo: nenhum evento a mais.
    for (let i = 0; i < 3; i++) { await top(page); await show(page, 'exemplos'); await run(page, 1500); }
    assert.equal((await caps(page, 'section_viewed')).length, 1, 'uma vez por carregamento');
    // É alcance, não lead: nenhum outro tipo de evento além do possível demo_completed.
    const names = await page.evaluate(() => [...new Set(window.__ph.captures.map((c) => c.name))]);
    assert.ok(names.every((n) => ['section_viewed', 'demo_completed'].includes(n)), names.join());
    assert.deepEqual(core, []);
    assert.deepEqual(external, []);
    await ctx.close();
  });
}

test('section_viewed: aba oculta não conta; sem consentimento nada sai; aceite depois, com a seção na tela, conta uma vez', async () => {
  const a = await openClock();
  await show(a.page, 'exemplos');
  await setHidden(a.page, true);
  await run(a.page, 3000);
  assert.deepEqual(await caps(a.page, 'section_viewed'), [], 'aba oculta');
  await setHidden(a.page, false);
  await run(a.page, 1200);
  assert.equal((await caps(a.page, 'section_viewed')).length, 1);
  await a.ctx.close();

  // Sem aceite a medição é anônima: o evento sai uma vez (PostHog em memória, sem cookie).
  const r = await openClock({ consent: REJECT });
  await show(r.page, 'exemplos');
  await run(r.page, 4000);
  assert.equal((await caps(r.page, 'section_viewed')).length, 1, 'recusado: anônimo, uma vez');
  await r.ctx.close();

  const n = await openClock({ consent: null });
  await show(n.page, 'exemplos');
  await run(n.page, 4000);
  assert.equal((await caps(n.page, 'section_viewed')).length, 1, 'sem decisão: anônimo, uma vez');
  await n.page.click('#lacConsentBanner [data-act="accept"]');
  await n.page.waitForTimeout(300);
  await run(n.page, 1500);
  assert.equal((await caps(n.page, 'section_viewed')).length, 1, 'o aceite não repete o evento');
  await run(n.page, 3000);
  assert.equal((await caps(n.page, 'section_viewed')).length, 1);
  await n.ctx.close();
});

async function cycleOf(page) { // roda um ciclo inteiro e limpo a partir do começo de um ciclo
  await run(page, 12100);
}

test('demo_completed: ciclo inteiro e limpo com o hero na tela dispara uma vez, com as propriedades mínimas', async () => {
  for (const lang of ['pt', 'en']) {
    const { ctx, page, core, external } = await openClock({ lang });
    await run(page, 11000);
    assert.deepEqual(await caps(page, 'demo_completed'), [], 'antes de completar o ciclo');
    await run(page, 1500);
    const ev = await caps(page, 'demo_completed');
    assert.equal(ev.length, 1, lang);
    assert.deepEqual(ev[0].props, { event_layer: 'behavior', language: lang, page: 'catalogo-digital', demo_id: 'catalog_order_journey' });
    await run(page, 40000);
    assert.equal((await caps(page, 'demo_completed')).length, 1, 'uma vez por carregamento');
    assert.deepEqual(core, []);
    assert.deepEqual(external, []);
    await ctx.close();
  }
});

test('demo_completed: pausa, aba oculta ou hero fora da tela no meio do ciclo anulam só aquele ciclo', async () => {
  const cases = [
    ['pausa do usuário', async (p) => {
      await run(p, 5000);
      await p.click('.catalog-demo__toggle');
      await run(p, 3000);
      await p.click('.catalog-demo__toggle');
    }],
    ['aba oculta', async (p) => {
      await run(p, 4000);
      await setHidden(p, true);
      await run(p, 3000);
      await setHidden(p, false);
    }],
    ['hero fora da tela', async (p) => {
      await run(p, 4000);
      await show(p, 'faq');
      await run(p, 3000);
      await top(p);
    }],
  ];
  for (const [label, interrupt] of cases) {
    const { ctx, page } = await openClock();
    await interrupt(page);
    await run(page, 9500); // fecha o ciclo interrompido
    assert.deepEqual(await caps(page, 'demo_completed'), [], `${label}: o ciclo interrompido não conta`);
    await cycleOf(page); // o ciclo seguinte, limpo, conta
    assert.equal((await caps(page, 'demo_completed')).length, 1, `${label}: o ciclo limpo seguinte conta`);
    await ctx.close();
  }
});

test('demo_completed: anônimo sem aceite (sem repetir no aceite); movimento reduzido e sem JavaScript não disparam', async () => {
  const r = await openClock({ consent: REJECT });
  await run(r.page, 40000);
  assert.ok((await caps(r.page, 'demo_completed')).length >= 1, 'recusado: a medição anônima registra o ciclo');
  await r.ctx.close();

  // Sem decisão: mede anônimo; o aceite no meio não quebra nem duplica o mesmo ciclo.
  const n = await openClock({ consent: null });
  await run(n.page, 25000);
  const before = (await caps(n.page, 'demo_completed')).length;
  assert.ok(before >= 1);
  await n.page.click('#lacConsentBanner [data-act="accept"]');
  await n.page.waitForTimeout(300);
  await run(n.page, 25000);
  assert.ok((await caps(n.page, 'demo_completed')).length >= before);
  await n.ctx.close();

  const reduced = await site.browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  await reduced.addInitScript(([key]) => {
    window.__LAC_ALLOW_AUTOMATION__ = true;
    localStorage.setItem(key, JSON.stringify({ v: 1, analytics: true, advertising: false, ts: Date.now() }));
  }, ['lac_consent_v1']);
  await reduced.addInitScript(STUB);
  await reduced.route(/posthog\.com|googletagmanager\.com|google-analytics\.com|doubleclick\.net|fonts\.(googleapis|gstatic)\.com/, (x) => x.abort('failed'));
  const rp = await reduced.newPage();
  await rp.clock.install();
  await rp.goto(`${site.base}/catalogo-digital`, { waitUntil: 'load' });
  await rp.waitForTimeout(400);
  await run(rp, 40000);
  assert.equal(await rp.$eval('.catalog-demo', (d) => d.classList.contains('is-live')), false);
  assert.deepEqual(await rp.evaluate(() => window.__ph.captures.filter((c) => c.name === 'demo_completed')), []);
  await reduced.close();

  // Sem JavaScript: a animação nem liga; não há como emitir.
  const noJs = await site.browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
  const jp = await noJs.newPage();
  const reqs = [];
  noJs.on('request', (q) => reqs.push(q.url()));
  await jp.goto(`${site.base}/catalogo-digital`);
  assert.equal(await jp.$eval('.catalog-demo', (d) => d.classList.contains('is-live')), false);
  assert.ok(reqs.every((u) => !/posthog|\/api\/funnel\//.test(u)));
  await noJs.close();
});

// ── Home: serviço "Catálogo digital", navegação de ida e volta e atribuição ──
async function openHome(opts = {}) {
  const ctx = await newContext(site, opts);
  const page = await ctx.newPage();
  const core = [];
  ctx.on('request', (r) => { if (r.url().includes('/api/funnel/')) core.push(r.url()); });
  await page.route('**/api/funnel/**', (r) => r.abort());
  await page.route(/\/diagnostico/, (r) => r.abort()); // nunca abrir o diagnóstico nos testes
  await page.goto(`${site.base}${opts.path || '/index.html'}`, { waitUntil: 'load' });
  return { ctx, page, core };
}

for (const lang of ['pt', 'en']) {
  test(`home (${lang}): card Catálogo digital no padrão dos serviços, link para /catalogo-digital, foco por teclado, sem sobra de layout`, async () => {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 700 }]) {
      const { ctx, page, core } = await openHome({ lang, viewport, consent: { analytics: true, advertising: false }, extraInit: STUB });
      const d = I18N[lang];
      assert.equal(await page.textContent('#servico-catalogo h3'), d.territoryCatalogTitle);
      assert.equal(await page.textContent('#servico-catalogo p'), d.territoryCatalogDesc);
      assert.equal(await page.textContent('#servico-catalogo .territory__link'), d.territoryCatalogLink);
      assert.ok(!/[0-9%]|garant|guarant/i.test(d.territoryCatalogDesc), 'sem números, percentuais ou promessas');
      assert.equal(await page.getAttribute('#servico-catalogo .territory__link', 'href'), '/catalogo-digital');
      // Mesmo padrão: reaproveita as classes dos territórios e fica dentro da seção de serviços.
      const same = await page.$eval('#servico-catalogo', (a) => ({
        inSection: !!a.closest('#territorios'),
        classes: ['territory__card', 'territory__plate', 'territory__visual'].every((c) => !!a.querySelector('.' + c)),
        font: getComputedStyle(a.querySelector('h3')).fontFamily === getComputedStyle(document.querySelector('.territory--web h3')).fontFamily,
      }));
      assert.deepEqual(same, { inSection: true, classes: true, font: true });
      // As quatro frentes e o scrollytelling não mudam.
      assert.equal(await page.$$eval('#territoriesScrollTrack .territory', (e) => e.length), 4);
      assert.equal(await page.$$eval('#territoriesScrollTrack #servico-catalogo', (e) => e.length), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${viewport.width}px sem rolagem horizontal`);
      assert.ok((await page.locator('#servico-catalogo .territory__link').boundingBox()).height >= 44);

      // Teclado: o link recebe foco, mostra o anel de foco e Enter leva ao catálogo.
      await page.locator('#servico-catalogo .territory__link').focus();
      assert.equal(await page.evaluate(() => document.activeElement.className), 'territory__link');
      assert.notEqual(await page.$eval('#servico-catalogo .territory__link', (a) => getComputedStyle(a).outlineStyle), 'none');
      await Promise.all([page.waitForURL(/\/catalogo-digital$/), page.keyboard.press('Enter')]);
      assert.equal(await page.textContent('h1'), d.catHeroTitle);
      // Logo: volta à home em um clique, e a home leva de novo ao catálogo em um clique.
      await Promise.all([page.waitForURL(/\/index\.html$/), page.click('a.brand')]);
      await Promise.all([page.waitForURL(/\/catalogo-digital$/), page.click('#servico-catalogo .territory__link')]);
      assert.deepEqual(core, [], 'home e catálogo não chamam o Funnel Core');
      await ctx.close();
    }
  });
}

const CARD = '#servico-catalogo .territory__link';
const noNav = (page) => page.evaluate(() => window.addEventListener('click', (e) => e.preventDefault()));
const allCaps = (page) => page.evaluate(() => window.__ph.captures.map((c) => ({ name: c.name, props: c.props })));

test('internal_cta_clicked: só o card da home está marcado (link_id=catalog)', async () => {
  const { ctx, page } = await openHome({ consent: ACCEPT_A, extraInit: STUB });
  assert.deepEqual(await page.$$eval('[data-track-link]', (l) => l.map((a) => [a.getAttribute('data-track-link'), a.getAttribute('href')])), [['catalog', '/catalogo-digital']]);
  await ctx.close();
  for (const p of ['solucoes.html', 'catalogo-digital.html']) {
    assert.ok(!/data-track-link/.test(read(p)), p + ' sem marcação');
  }
});

for (const lang of ['pt', 'en']) {
  test('internal_cta_clicked (' + lang + '): com consentimento de analytics, um clique primário gera um evento com as propriedades certas e uma só vez na janela de 1,2 s', async () => {
    const { ctx, page, core } = await openHome({ lang, consent: ACCEPT_A, extraInit: STUB });
    await noNav(page);
    await page.click(CARD);
    await page.click(CARD);
    await page.keyboard.press('Enter'); // foco no link: clique sintético, ainda dentro da janela
    const ev = (await allCaps(page)).filter((c) => c.name === 'internal_cta_clicked');
    assert.equal(ev.length, 1, 'janela de 1,2 s');
    assert.deepEqual(ev[0].props, { event_layer: 'behavior', language: lang, page: 'home', position: 'home_services', link_id: 'catalog' });
    // Fora da janela, um novo clique conta de novo.
    await page.evaluate(() => { const n = Date.now; Date.now = () => n() + 2000; });
    await page.click(CARD);
    assert.equal((await allCaps(page)).filter((c) => c.name === 'internal_cta_clicked').length, 2);
    // Nunca é lead nem conversão: nenhum outro evento, nenhuma chamada ao Core.
    assert.deepEqual([...new Set((await allCaps(page)).map((c) => c.name))].filter((n) => n !== 'internal_cta_clicked' && n !== 'section_viewed'), []);
    assert.deepEqual(core, []);
    await ctx.close();
  });
}

test('internal_cta_clicked: sem aceite de analytics sai anônimo (PostHog em memória), sem Core', async () => {
  for (const consent of [REJECT, { analytics: false, advertising: true }]) {
    const { ctx, page, core } = await openHome({ consent, extraInit: STUB });
    await noNav(page);
    await page.click(CARD);
    await page.waitForTimeout(100);
    const ev = (await allCaps(page)).filter((c) => c.name === 'internal_cta_clicked');
    assert.equal(ev.length, 1);
    assert.deepEqual(ev[0].props, { event_layer: 'behavior', language: 'pt', page: 'home', position: 'home_services', link_id: 'catalog' });
    assert.deepEqual(core, []);
    await ctx.close();
  }
});

test('internal_cta_clicked: clique com modificador ou botão do meio não dispara', async () => {
  const { ctx, page } = await openHome({ consent: ACCEPT_A, extraInit: STUB });
  await noNav(page);
  for (const m of ['Control', 'Meta', 'Shift', 'Alt']) await page.click(CARD, { modifiers: [m] });
  await page.click(CARD, { button: 'middle' });
  await page.click(CARD, { button: 'right' });
  await page.waitForTimeout(100);
  assert.deepEqual((await allCaps(page)).filter((c) => c.name === 'internal_cta_clicked'), []);
  await page.click(CARD); // o clique primário continua valendo depois
  assert.equal((await allCaps(page)).filter((c) => c.name === 'internal_cta_clicked').length, 1);
  await ctx.close();
});

test('internal_cta_clicked: sem query string, gclid ou UTMs nas propriedades, mesmo entrando com eles; WhatsApp e diagnóstico seguem iguais; 0 chamadas ao Funnel Core', async () => {
  const QS = 'utm_source=google&utm_medium=cpc&gclid=TESTE123';
  const { ctx, page, core } = await openHome({ consent: { analytics: true, advertising: true }, extraInit: STUB, path: '/index.html?' + QS });
  await noNav(page);
  await page.click(CARD);
  const all = await allCaps(page);
  const ev = all.find((c) => c.name === 'internal_cta_clicked');
  assert.deepEqual(Object.keys(ev.props).sort(), ['event_layer', 'language', 'link_id', 'page', 'position']);
  assert.ok(!/gclid|utm_|\?|https?:|\/catalogo/i.test(JSON.stringify(ev.props)), JSON.stringify(ev.props));
  // Os CTAs existentes mantêm seus eventos e propriedades.
  await page.evaluate(() => { document.querySelector('a[href="/diagnostico"], a[href="diagnostico.html"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
  await page.evaluate(() => { document.querySelector('a[href^="https://wa.me/"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
  const names = (await allCaps(page)).map((c) => c.name);
  assert.ok(names.includes('diagnostic_cta_clicked') && names.includes('contact_clicked'));
  assert.equal(names.filter((n) => n === 'internal_cta_clicked').length, 1);
  assert.deepEqual(core, []);
  await ctx.close();
});

test('Soluções: o item de menu aponta para solucoes.html e, de lá, dois links levam a /catalogo-digital (caminho de dois cliques, não link direto do menu)', async () => {
  const { ctx, page } = await openHome({});
  assert.equal(await page.getAttribute('nav a[href="solucoes.html"]', 'href'), 'solucoes.html');
  assert.equal(await page.$('nav a[href="/catalogo-digital"]'), null, 'o menu não tem link direto para o catálogo');
  await Promise.all([page.waitForURL(/\/solucoes\.html$/), page.click('nav a[href="solucoes.html"]')]);
  assert.equal(await page.$$eval('a.catalog-inline-link[href="/catalogo-digital"]', (l) => l.length), 1);
  await Promise.all([page.waitForURL(/\/catalogo-digital$/), page.click('a.catalog-inline-link[href="/catalogo-digital"]')]);
  assert.ok(await page.textContent('h1'));
  await ctx.close();
});

test('atribuição: gclid e UTMs da entrada no catálogo seguem disponíveis após ir à home e voltar (mecanismo atual, sem alteração)', async () => {
  const QUERY = 'utm_source=google&utm_medium=cpc&utm_campaign=catalogos&utm_term=catalogo+digital&gclid=TESTE123';
  const payload = (page) => page.evaluate(() => window.LAC_ATTRIBUTION.getSessionPayload());
  const stored = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('lac_attribution_v1')));

  // Com consentimento de publicidade: UTMs e gclid.
  const a = await openHome({ consent: { analytics: false, advertising: true }, path: `/catalogo-digital?${QUERY}` });
  const want = { landingUrl: '/catalogo-digital?utm_source=google&utm_medium=cpc&utm_campaign=catalogos&utm_term=catalogo%20digital&gclid=TESTE123', referrer: null };
  assert.deepEqual(await payload(a.page), want, 'no catálogo, na entrada');
  await Promise.all([a.page.waitForURL(/\/index\.html$/), a.page.click('a.brand')]);
  assert.deepEqual(await payload(a.page), want, 'na home (URL sem parâmetros)');
  await Promise.all([a.page.waitForURL(/\/catalogo-digital$/), a.page.click('#servico-catalogo .territory__link')]);
  assert.deepEqual(await payload(a.page), want, 'de volta ao catálogo (URL sem parâmetros)');
  const rec = await stored(a.page);
  assert.equal(rec.path, '/catalogo-digital');
  assert.equal(rec.ads.gclid, 'TESTE123');
  assert.equal(rec.campaign.utm_campaign, 'catalogos');
  assert.deepEqual(a.core, [], 'nenhuma chamada ao Funnel Core');
  await a.ctx.close();

  // Só análise: UTMs ficam, gclid nunca é gravado.
  const b = await openHome({ consent: { analytics: true, advertising: false }, path: `/catalogo-digital?${QUERY}` });
  await Promise.all([b.page.waitForURL(/\/index\.html$/), b.page.click('a.brand')]);
  await Promise.all([b.page.waitForURL(/\/catalogo-digital$/), b.page.click('#servico-catalogo .territory__link')]);
  const pb = await payload(b.page);
  assert.ok(pb.landingUrl.startsWith('/catalogo-digital?utm_source=google') && !pb.landingUrl.includes('gclid'), pb.landingUrl);
  assert.equal(JSON.stringify(await stored(b.page)).includes('TESTE123'), false);
  await b.ctx.close();

  // Sem consentimento: nada é gravado; só o path.
  const c = await openHome({ consent: { analytics: false, advertising: false }, path: `/catalogo-digital?${QUERY}` });
  await Promise.all([c.page.waitForURL(/\/index\.html$/), c.page.click('a.brand')]);
  assert.equal(await stored(c.page), null);
  assert.deepEqual(await payload(c.page), { landingUrl: '/index.html', referrer: null });
  await c.ctx.close();
});
