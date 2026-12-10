/* Catálogo digital: jornada de pedido ilustrativa do hero.
 *
 * Só liga a animação (classe is-live) e o botão de pausa. Sem este script, ou com
 * prefers-reduced-motion, a página mostra a composição estática do CSS.
 *
 * Nada aqui envia pedido, abre serviço externo ou grava dado: é só apresentação.
 * A animação roda ~12 s em ciclo, pausa fora da tela, com a aba oculta e quando a
 * pessoa aperta o botão (teclado ou toque).
 *
 * Medição: ao fim de um ciclo INTEIRO e limpo (sem pausa, sem a demonstração sair
 * da tela, sem a aba ficar oculta) chama LAC_TRACK.demoCompleted, que envia no
 * máximo um demo_completed por carregamento e só com consentimento de análise.
 * Com movimento reduzido ou sem JavaScript a animação não liga e nada é enviado.
 */
(function () {
  'use strict';

  var root = document.getElementById('catalogDemo');
  if (!root) return;
  var demo = root.querySelector('.catalog-demo');
  var toggle = root.querySelector('.catalog-demo__toggle');
  if (!demo || !toggle) return;

  var TOTAL = 12000;
  // Instantes (ms) em que cada etapa começa; is-s1 … is-s9 são cumulativas.
  var STEPS = [1000, 2200, 2900, 4200, 5200, 6200, 7400, 9400, 10000];
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  var elapsed = 0;
  var last = 0;
  var raf = 0;
  var live = false;
  var userPaused = false;
  var inView = false;
  var cycleClean = true; // nenhuma interrupção desde o início do ciclo atual

  function apply(t) {
    var n = 0;
    for (var i = 0; i < STEPS.length; i++) if (t >= STEPS[i]) n = i + 1;
    for (var k = 1; k <= STEPS.length; k++) demo.classList.toggle('is-s' + k, k <= n);
  }

  function running() {
    return live && inView && !userPaused && !document.hidden;
  }

  function frame(now) {
    raf = 0;
    if (!running()) return;
    elapsed += Math.min(now - last, 100); // aba em segundo plano não faz a animação "pular"
    last = now;
    if (elapsed >= TOTAL) {
      elapsed -= TOTAL;
      if (cycleClean) completed();
      cycleClean = true; // o próximo ciclo começa limpo
    }
    apply(elapsed);
    raf = requestAnimationFrame(frame);
  }

  function completed() {
    try {
      if (window.LAC_TRACK && window.LAC_TRACK.demoCompleted) window.LAC_TRACK.demoCompleted('catalog_order_journey');
    } catch (_) { /* medição nunca interrompe a página */ }
  }

  function sync() {
    var on = running();
    // Pausa, aba oculta ou demonstração fora da tela no meio do ciclo: esse ciclo não conta.
    if (!on && live && elapsed > 0) cycleClean = false;
    demo.classList.toggle('is-paused', live && !on);
    if (on && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!on && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function start() {
    if (live) return;
    live = true;
    elapsed = 0;
    cycleClean = true;
    apply(0);
    demo.classList.add('is-live');
    toggle.hidden = false;
    sync();
  }

  function stop() {
    live = false;
    userPaused = false;
    elapsed = 0;
    cycleClean = true;
    toggle.setAttribute('aria-pressed', 'false');
    toggle.hidden = true;
    demo.classList.remove('is-live', 'is-paused');
    apply(-1); // volta à composição estática
    sync();
  }

  toggle.addEventListener('click', function () {
    userPaused = !userPaused;
    toggle.setAttribute('aria-pressed', userPaused ? 'true' : 'false');
    sync();
  });

  document.addEventListener('visibilitychange', sync);

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      inView = entries[entries.length - 1].isIntersecting;
      sync();
    }, { threshold: 0.25 }).observe(demo);
  } else {
    inView = true;
  }

  function onMotionPref() {
    if (reduce && reduce.matches) stop(); else start();
  }
  if (reduce) {
    if (reduce.addEventListener) reduce.addEventListener('change', onMotionPref);
    else if (reduce.addListener) reduce.addListener(onMotionPref);
  }
  onMotionPref();
})();
