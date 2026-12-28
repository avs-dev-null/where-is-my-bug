(function (ns) {
  'use strict';
  // Полоска покрытия: зелёная — опыты в плане, оранжевая штриховка — сэкономлено
  // N-wise оптимизацией, красная штриховка — исключено ограничениями.
  const number = { format: value => ns.num(value, 0) };

  function build(host, percent) {
    const title = document.createElement('span');
    title.className = 'coverage-title';
    title.textContent = ns.tr(`Покрытие (${percent}%)`, `Coverage (${percent}%)`);
    const track = document.createElement('div');
    track.className = 'coverage-track';
    track.tabIndex = 0;
    track.setAttribute('role', 'img');
    const parts = {};
    for (const [key, cls] of [['covered', 'cov-plan'], ['saved', 'cov-saved'], ['forbidden', 'cov-forbidden']]) {
      parts[key] = track.appendChild(document.createElement('span'));
      parts[key].className = 'coverage-part ' + cls;
    }
    const tip = document.createElement('div');
    tip.className = 'coverage-tip';
    tip.hidden = true;
    const show = () => { tip.hidden = false; };
    const hide = () => { tip.hidden = true; };
    track.onmouseenter = show;
    track.onmouseleave = hide;
    track.onfocus = show;
    track.onblur = hide;
    host.replaceChildren(title, track, tip);
    return { track, parts, tip };
  }

  function render(stats = {}) {
    const host = document.getElementById('coverageBar');
    if (!host) return;
    const rawTotal = Number(stats.rawTotal);
    const shown = Number(stats.shown) || 0;
    if (!Number.isFinite(rawTotal) || rawTotal <= 0) {
      host.hidden = true;
      return;
    }
    const known = stats.validTotal !== null && stats.validTotal !== undefined && Number.isFinite(Number(stats.validTotal));
    const valid = known ? Math.min(Number(stats.validTotal), rawTotal) : rawTotal;
    const covered = Math.min(shown, valid);
    const saved = Math.max(0, valid - covered);
    const forbidden = Math.max(0, rawTotal - valid);
    const percent = Math.round(100 * covered / rawTotal);

    const { track, parts, tip } = build(host, percent);
    host.hidden = false;
    const share = part => 100 * part / rawTotal;
    for (const [key, value] of Object.entries({ covered, saved, forbidden })) {
      parts[key].style.width = share(value) + '%';
      parts[key].hidden = value <= 0;
    }
    track.setAttribute('aria-label', ns.tr(`Покрытие: ${covered} из ${rawTotal} опытов (${percent}%)`,
      `Coverage: ${covered} of ${rawTotal} runs (${percent}%)`));
    track.title = '';

    const line = (text, cls) => {
      const row = document.createElement('div');
      if (cls) row.className = cls;
      row.textContent = text;
      tip.appendChild(row);
    };
    tip.replaceChildren();
    line(ns.tr(`Опытов в плане: ${number.format(covered)} из ${number.format(rawTotal)} возможных (${percent}%).`,
      `Runs in the plan: ${number.format(covered)} of ${number.format(rawTotal)} possible (${percent}%).`));
    if (saved > 0) line(ns.tr(`Сокращено оптимизацией (N-wise): ${number.format(saved)}.`,
      `Reduced by optimization (N-wise): ${number.format(saved)}.`), 'cov-note-saved');
    if (forbidden > 0) line(ns.tr(`Исключено ограничениями: ${number.format(forbidden)}.`,
      `Excluded by constraints: ${number.format(forbidden)}.`), 'cov-note-forbidden');
    if (!known) line(ns.tr('Число допустимых конфигураций не подсчитано: показано без красной доли.', 'The number of allowed configurations was not counted: shown without the red share.'));
  }

  ns.coverage = { render };
})(window.App);
