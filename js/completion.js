(function (ns) {
  'use strict';
  // Полоска выполнения: какая доля строк плана заполнена данными. Зелёная часть —
  // заполненные строки, остальное — фон. Если включены и бинарная классификация,
  // и статистика, полной считается только строка с обоими полями.
  const number = { format: value => ns.num(value, 0) };

  const isDigits = value => typeof value === 'string'
    ? /^\d+$/.test(value.trim())
    : Number.isSafeInteger(value);

  function hasCounts(rec) {
    if (!rec) return false;
    const k = isDigits(rec.repro) ? Number(rec.repro) : null;
    const n = isDigits(rec.total) ? Number(rec.total) : null;
    return k !== null && n !== null && n > 0 && k >= 0 && k <= n;
  }

  function hasStatus(rec, cfg) {
    if (!rec) return false;
    const skip = (cfg.resultSkipLabel || '-').trim().toUpperCase();
    const value = (rec.result || '').trim();
    return !!value && value.toUpperCase() !== skip;
  }

  function hasSamples(rec) {
    const parsed = ns.samples?.parse(String(rec?.samples ?? '').trim());
    return !!parsed && !parsed.error && parsed.values.length > 0;
  }

  function build(host, percent) {
    const title = document.createElement('span');
    title.className = 'coverage-title';
    title.textContent = ns.tr(`Выполнение (${percent}%)`, `Completion (${percent}%)`);
    const track = document.createElement('div');
    track.className = 'coverage-track';
    track.tabIndex = 0;
    track.setAttribute('role', 'img');
    const filled = track.appendChild(document.createElement('span'));
    filled.className = 'coverage-part cov-plan';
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
    return { track, filled, tip };
  }

  function render(rows) {
    const host = document.getElementById('completionBar');
    if (!host) return;
    const cfg = ns.state.columnsConfig || {};
    const needBinary = !!cfg.showResult;
    const needStats = !!cfg.showStats;
    if ((!needBinary && !needStats) || !rows.length) {
      host.hidden = true;
      return;
    }
    let binary = 0, stats = 0, done = 0;
    for (const row of rows) {
      const rec = ns.state.rowData[ns.getRowKey(row, ns.state.factors)];
      const status = needBinary && hasStatus(rec, cfg);
      const measured = needStats && (hasCounts(rec) || hasSamples(rec));
      if (status) binary++;
      if (measured) stats++;
      if ((!needBinary || status) && (!needStats || measured)) done++;
    }
    const percent = Math.round(100 * done / rows.length);
    const { track, filled, tip } = build(host, percent);
    host.hidden = false;
    filled.style.width = percent + '%';
    track.setAttribute('aria-label', ns.tr(`Выполнение: ${done} из ${rows.length} строк (${percent}%)`,
      `Completion: ${done} of ${rows.length} rows (${percent}%)`));

    const line = text => tip.appendChild(document.createElement('div')).textContent = text;
    tip.replaceChildren();
    const total = number.format(rows.length);
    if (needBinary && needStats) {
      line(ns.tr(`Заполнено строк: ${number.format(done)} из ${total} (${percent}%).`,
        `Rows filled: ${number.format(done)} of ${total} (${percent}%).`));
      line(ns.tr(`Бинарных: ${number.format(binary)} из ${total}.`, `Binary: ${number.format(binary)} of ${total}.`));
      line(ns.tr(`Статистических: ${number.format(stats)} из ${total}.`, `Statistical: ${number.format(stats)} of ${total}.`));
      line(ns.tr('Полное выполнение требует заполнить оба поля.', 'Full completion requires filling in both fields.'));
    } else if (needBinary) {
      line(ns.tr(`Заполнено строк: ${number.format(done)} из ${total} (${percent}%) — бинарная классификация.`,
        `Rows filled: ${number.format(done)} of ${total} (${percent}%) — binary classification.`));
    } else {
      line(ns.tr(`Заполнено строк: ${number.format(done)} из ${total} (${percent}%) — статистические данные.`,
        `Rows filled: ${number.format(done)} of ${total} (${percent}%) — statistical data.`));
    }
  }

  ns.completion = { render };
})(window.App);
