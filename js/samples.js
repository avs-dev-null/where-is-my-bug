(function (ns) {
  'use strict';
  // Описательные метрики берём из simple-statistics (локальная сборка в js/vendor,
  // глобал `ss`). Небольшие запасные реализации оставлены на случай отсутствия сборки.
  const ss = window.ss || {};
  const method = name => (typeof ss[name] === 'function' ? ss[name] : null);

  function localQuantile(sorted, p) {
    const pos = (sorted.length - 1) * p;
    const i = Math.floor(pos);
    return sorted[i] + (pos - i) * (sorted[Math.ceil(pos)] - sorted[i]);
  }
  const sum = values => values.reduce((total, value) => total + value, 0);
  const quantileSorted = method('quantileSorted') || localQuantile;
  const meanOf = method('mean') || (values => sum(values) / values.length);
  const medianOf = method('median') || (values => quantileSorted(values, 0.5));
  const minOf = method('min') || (values => values[0]);
  const maxOf = method('max') || (values => values[values.length - 1]);
  const varianceOf = method('sampleVariance')
    || (values => (sum(values.map(v => (v - meanOf(values)) ** 2))) / (values.length - 1));
  const sdOf = method('sampleStandardDeviation') || (values => Math.sqrt(varianceOf(values)));

  function fences(sorted) {
    if (sorted.length < 5) return null;
    const q1 = quantileSorted(sorted, 0.25), q3 = quantileSorted(sorted, 0.75);
    const margin = 1.5 * (q3 - q1);
    return { low: q1 - margin, high: q3 + margin };
  }

  // Разбор строки с измерениями. NaN и подобные токены — ошибка ввода, не число.
  function parse(text) {
    const values = [];
    for (const token of text.split(/[,;\s]+/)) {
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) {
        return { error: ns.tr('Не число: ', 'Not a number: ') + token.slice(0, 32) };
      }
      values.push(Number(token));
    }
    return { values };
  }

  function describe(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return {};
    const parsed = parse(text);
    if (parsed.error) return { error: parsed.error };
    const values = parsed.values;
    const mean = meanOf(values);
    if (!Number.isFinite(mean)) return { error: ns.tr('Слишком большие числа', 'Numbers too large') };
    values.sort((a, b) => a - b);
    const n = values.length;
    const variance = n > 1 ? varianceOf(values) : null;
    if (variance !== null && !Number.isFinite(variance)) return { error: ns.tr('Слишком большие числа', 'Numbers too large') };
    const sd = variance === null ? null : sdOf(values);
    const bounds = fences(values);
    const outliers = bounds ? values.filter(x => x < bounds.low || x > bounds.high) : [];
    return { n, mean, variance, sd,
      median: medianOf(values), min: minOf(values), max: maxOf(values), outliers };
  }

  const fmt = x => x == null ? '—' : ns.num(x, 6);
  function render(rows) {
    const report = document.getElementById('sampleReport');
    if (!report) return;
    const cfg = ns.state.columnsConfig;
    report.hidden = !cfg.showStats || !cfg.showSamples;
    if (report.hidden) return;
    const cells = document.querySelectorAll('#planTable .sample-summary');
    const stats = rows.map(row => describe(ns.state.rowData[ns.getRowKey(row, ns.state.factors)]?.samples));
    const valid = stats.filter(s => s.n);
    const bounds = fences(valid.map(s => s.mean).sort((a, b) => a - b));
    const spreadBounds = fences(valid.filter(s => s.n >= 5).map(s => s.sd).sort((a, b) => a - b));
    const flagged = [], invalid = [];
    stats.forEach((s, i) => {
      const cell = cells[i];
      if (!cell) return;
      const unusual = s.n && bounds && (s.mean < bounds.low || s.mean > bounds.high);
      const notes = [];
      if (s.error) invalid.push(i + 1);
      if (unusual) notes.push(ns.tr(`Нетипичное среднее: ${fmt(s.mean)}`, `Unusual mean: ${fmt(s.mean)}`));
      if (s.n >= 5 && spreadBounds && s.sd > spreadBounds.high) {
        notes.push(ns.tr(`Повышенный разброс: σ = ${fmt(s.sd)}`, `Increased spread: σ = ${fmt(s.sd)}`));
      }
      if (s.outliers?.length) notes.push(ns.tr('Выбросы: ' + s.outliers.slice(0, 4).map(fmt).join(', ') + (s.outliers.length > 4 ? ' …' : ''),
        'Outliers: ' + s.outliers.slice(0, 4).map(fmt).join(', ') + (s.outliers.length > 4 ? ' …' : '')));
      if (notes.length) flagged.push(`#${i + 1} · ${notes.join(' · ')}`);
      cell.classList.toggle('sample-alert', !!s.error || notes.length > 0);
      cell.textContent = s.n ? [`${s.n} · ${fmt(s.mean)} · ${fmt(s.variance)} · ${fmt(s.sd)}`,
        ns.tr(`Медиана ${fmt(s.median)} · ${fmt(s.min)} … ${fmt(s.max)}`, `Median ${fmt(s.median)} · ${fmt(s.min)} … ${fmt(s.max)}`), ...notes].join('\n') : s.error || '—';
    });
    report.textContent = ns.tr(`Числовые выборки: ${valid.length} из ${rows.length} строк. Измерений: ${valid.reduce((total, s) => total + s.n, 0)}. ` +
      (invalid.length ? `Ошибки ввода в строках: ${invalid.join(', ')}. ` : '') +
      (flagged.length ? `Возможные аномалии: ${flagged.length}.` : ''),
      `Numeric samples: ${valid.length} of ${rows.length} rows. Measurements: ${valid.reduce((total, s) => total + s.n, 0)}. ` +
      (invalid.length ? `Input errors in rows: ${invalid.join(', ')}. ` : '') +
      (flagged.length ? `Possible anomalies: ${flagged.length}.` : ''));
    for (const message of flagged.slice(0, 10)) {
      const line = document.createElement('div');
      line.className = 'cause-row';
      line.textContent = message;
      report.appendChild(line);
    }
    const hint = document.createElement('div');
    hint.className = 'hint-text';
    hint.textContent = ns.tr((flagged.length > 10 ? 'Показаны первые 10 строк, остальные отмечены в таблице. ' : '') +
      'При ≥5 измерениях ищем выбросы внутри строки. При ≥5 строках сравниваем средние без взвешивания. ' +
      'Повышенный разброс ищем среди ≥5 строк с ≥5 измерениями в каждой, сравнивая стандартные отклонения. ' +
      'Границы: Q1−1,5×IQR и Q3+1,5×IQR. Дисперсия рассчитана с делителем n−1. Это признаки для проверки, а не доказательство причины.',
      (flagged.length > 10 ? 'Showing the first 10 rows, the rest are marked in the table. ' : '') +
      'With ≥5 measurements we look for outliers within a row. With ≥5 rows we compare means without weighting. ' +
      'Increased spread is looked for among ≥5 rows with ≥5 measurements each, comparing standard deviations. ' +
      'Bounds: Q1−1.5×IQR and Q3+1.5×IQR. Variance is computed with the n−1 divisor. These are flags to check, not proof of cause.');
    report.appendChild(hint);
    ns.gridTools?.updateAlerts();
  }
  ns.samples = { describe, render, parse, quantile: quantileSorted };
})(window.App);
