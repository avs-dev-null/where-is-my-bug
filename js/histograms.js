(function (ns) {
  'use strict';
  // Гистограммы числовых выборок. Показываются только там, где выборки заданы.
  const MAX_ROWS = 12;

  function bins(values, count) {
    const min = values[0], max = values[values.length - 1];
    const span = max - min;
    const counts = new Array(count).fill(0);
    if (!span) {
      counts[0] = values.length;
      return { counts, min, max, span };
    }
    for (const value of values) {
      const index = Math.min(count - 1, Math.floor((value - min) / span * count));
      counts[index]++;
    }
    return { counts, min, max, span };
  }

  function label(row) {
    return ns.state.factors.map((factor, i) => factor.values[row[i]]?.text).filter(Boolean).join(' · ');
  }

  function render(rows) {
    const host = document.getElementById('histograms');
    if (!host) return;
    const cfg = ns.state.columnsConfig;
    const show = cfg.showStats && cfg.showSamples;
    host.hidden = !show;
    host.replaceChildren();
    if (!show) return;
    const factors = ns.state.factors;
    const data = [];
    rows.forEach((row, index) => {
      const parsed = ns.samples.parse(String(ns.state.rowData[ns.getRowKey(row, factors)]?.samples ?? '').trim());
      if (parsed.error || !parsed.values?.length) return;
      const values = parsed.values.slice().sort((a, b) => a - b);
      data.push({ index, values, stats: ns.samples.describe(values.join(' ')) });
    });
    if (!data.length) return;

    const title = document.createElement('h3');
    title.textContent = ns.tr('Гистограммы выборок', 'Histograms of samples');
    const hint = document.createElement('p');
    hint.className = 'hint-text';
    hint.textContent = ns.tr('Распределение измерений внутри каждой строки. Число столбцов зависит от размаха. ' +
      (data.length > MAX_ROWS ? `Показаны первые ${MAX_ROWS} строк с выборками.` : ''),
      'Distribution of measurements within each row. The number of bars depends on the range. ' +
      (data.length > MAX_ROWS ? `Showing the first ${MAX_ROWS} rows with samples.` : ''));
    const grid = document.createElement('div');
    grid.className = 'hist-grid';
    const fmt = value => ns.num(value, 6);

    data.slice(0, MAX_ROWS).forEach(({ index, values, stats }) => {
      const card = document.createElement('div');
      card.className = 'hist-card';
      const head = card.appendChild(document.createElement('strong'));
      head.textContent = `#${index + 1}`;
      head.appendChild(document.createElement('small')).textContent = label(rows[index]);
      const count = Math.max(4, Math.min(10, Math.ceil(Math.log2(values.length)) + 1));
      const dist = bins(values, count);
      const bars = card.appendChild(document.createElement('div'));
      bars.className = 'hist-bars';
      const top = Math.max(...dist.counts);
      for (const amount of dist.counts) {
        const bar = document.createElement('span');
        bar.className = 'hist-bar'; 
        bar.style.height = amount ? `${Math.max(6, 100 * amount / top)}%` : '2%';
        bar.title = `${amount}`;
        bars.appendChild(bar);
      }
      const axis = card.appendChild(document.createElement('div'));
      axis.className = 'hist-axis';
      axis.textContent = `${fmt(dist.min)} … ${fmt(dist.max)}`;
      axis.appendChild(document.createElement('small')).textContent = ns.tr(`медиана ${fmt(stats.median)}`, `median ${fmt(stats.median)}`);
      grid.appendChild(card);
    });

    host.append(title, hint, grid);
  }

  ns.histograms = { render };
})(window.App);
