(function (ns) {
  const choice = { split: '' };
  const number = { format: (value, digits = 3) => ns.num(value, digits) };
  const colors = ['#367bea', '#e08026', '#0d9980', '#a36bdf', '#e34f76', '#839b24', '#169bbb', '#ae7154'];

  function add(parent, tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    parent.append(el);
    return el;
  }

  function svg(parent, tag, attrs, text) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text != null) el.textContent = text;
    parent.append(el);
    return el;
  }

  function interaction(panel, x, y, grid, scale, label) {
    if (y.values.length > colors.length) {
      add(panel, 'p', ns.tr('Для графика выберите не более 8 уровней по строкам.', 'Choose no more than 8 levels across rows for the chart.'));
      return;
    }
    const width = Math.max(420, 110 + x.values.length * 98);
    const chart = svg(panel, 'svg', { viewBox: `0 0 ${width} 218`, role: 'img', 'aria-label': label });
    chart.style.minWidth = width + 'px';
    const px = i => 88 + (i + 0.5) * (width - 98) / x.values.length;
    for (let i = 0; i <= 4; i++) {
      const top = 178 - i * 40;
      svg(chart, 'line', { x1: 88, x2: width - 10, y1: top, y2: top, stroke: 'var(--border)' });
      svg(chart, 'text', { x: 80, y: top + 4, 'text-anchor': 'end' }, scale.format(scale.min + scale.span * i / 4));
    }
    x.values.forEach(({ text }, i) => {
      const tick = svg(chart, 'text', { x: px(i), y: 202, 'text-anchor': 'middle' }, text.length > 12 ? text.slice(0, 11) + '…' : text);
      svg(tick, 'title', {}, text);
    });
    grid.forEach((row, j) => {
      const group = svg(chart, 'g', { fill: colors[j] });
      let previous;
      row.forEach((cell, i) => {
        if (!Number.isFinite(cell.value)) {
          previous = null;
          return;
        }
        const cx = px(i), cy = 178 - 160 * scale.position(cell.value);
        if (previous) svg(group, 'line', { ...previous, x2: cx, y2: cy, stroke: colors[j], 'stroke-width': 2 });
        svg(svg(group, 'circle', { cx, cy, r: 4 }), 'title', {}, cell.title);
        previous = { x1: cx, y1: cy };
      });
    });
  }

  function draw(out, rows, res, glm, x, y, split, metric, label) {
    out.replaceChildren();
    const levels = split ? split.values : [null];
    if (levels.length > 8 || x.values.length > 32 || y.values.length > 32 ||
        levels.length * x.values.length * y.values.length > 512 || rows.length > 50000) {
      add(out, 'p', ns.tr('Слишком большой график: до 50 000 строк плана, 32 уровней на ось, 8 срезов и 512 ячеек. Выберите другие факторы или уберите разбиение.',
        'Chart too large: up to 50 000 plan rows, 32 levels per axis, 8 splits and 512 cells. Choose other factors or remove the split.'));
      return;
    }
    const grids = levels.map(() => y.values.map(() => x.values.map(() => ({ sum: 0, n: 0 }))));
    const cellFor = row => grids[split ? row[split.index] : 0]?.[row[y.index]]?.[row[x.index]];
    const sample = metric === 'mean' || metric === 'sd';
    const rate = ['binary', 'rate', 'expected'].includes(metric);
    if (sample || metric === 'plan') {
      for (const row of rows) {
        const cell = cellFor(row);
        if (!cell) continue;
        if (!sample) { cell.n++; continue; }
        const rec = ns.state.rowData[ns.getRowKey(row, ns.state.factors)];
        const s = ns.samples.describe(rec?.samples);
        if (!s.n) continue;
        // Merge sample moments, including variation between row means.
        const delta = s.mean - cell.sum;
        cell.m2 = (cell.m2 || 0) + (s.variance || 0) * (s.n - 1) + delta * delta * cell.n * s.n / (cell.n + s.n);
        cell.n += s.n;
        cell.sum += delta * s.n / cell.n;
      }
    } else {
      const binary = metric === 'binary' || metric === 'executed';
      for (const e of binary ? res.executed : res.statistics) {
        const cell = cellFor(e.rowIndices);
        if (!cell) continue;
        if (metric === 'expected') {
          const obs = glm.rowAnomalies.get(e.rowIdx);
          if (!obs) continue;
          cell.sum += obs.pExpected * obs.n;
          cell.n += obs.n;
        } else if (metric === 'rate' || metric === 'attempts') {
          cell.sum += e.repro;
          cell.n += e.attempts;
        } else {
          cell.sum += Number(e.failed);
          cell.n++;
        }
      }
    }
    const cells = grids.flat(2);
    for (const c of cells) {
      if (!c.n || (metric === 'sd' && c.n < 2)) continue;
      if (rate) c.value = 100 * c.sum / c.n;
      else if (metric === 'mean') c.value = c.sum;
      else if (metric === 'sd') c.value = Math.sqrt(c.m2 / (c.n - 1));
      else c.value = c.n;
    }
    const values = cells.map(c => c.value).filter(Number.isFinite);
    if (!values.length) {
      add(out, 'p', ns.tr('Нет данных для выбранного показателя.', 'No data for the selected metric.'));
      return;
    }
    let min = sample ? Math.min(...values) : 0;
    let max = rate ? 100 : Math.max(...values);
    if (min === max) { min--; max++; }
    const format = v => number.format(v) + (rate ? '%' : '');
    const position = v => (v - min) / (max - min);
    const key = add(out, 'div', null, 'plot-key');
    key.append(label + ': ' + format(min));
    add(key, 'span', null, 'plot-ramp');
    key.append(format(max) + ns.tr(' · — нет данных', ' · — no data'));
    const panels = add(out, 'div', null, 'plot-panels');
    grids.forEach((grid, k) => {
      const panel = add(panels, 'section');
      const caption = split ? split.name + ': ' + levels[k].text : y.name + ' × ' + x.name;
      add(panel, 'h4', caption);
      const table = add(add(panel, 'div', null, 'plot-scroll'), 'table');
      table.setAttribute('aria-label', caption + ' · ' + label);
      const head = table.createTHead().insertRow();
      add(head, 'th', y.name + ' ↓ / ' + x.name + ' →');
      x.values.forEach(v => add(head, 'th', v.text).scope = 'col');
      const body = table.createTBody();
      grid.forEach((row, j) => {
        const tr = body.insertRow();
        const th = add(tr, 'th', y.values[j].text);
        th.scope = 'row';
        if (grid.length <= colors.length) th.style.borderLeft = '5px solid ' + colors[j];
        row.forEach((cell, i) => {
          const td = tr.insertCell();
          if (!Number.isFinite(cell.value)) { td.textContent = '—'; return; }
          const t = position(cell.value);
          td.style.backgroundColor = `hsl(214 68% ${96 - 62 * t}%)`;
          td.style.color = t > 0.65 ? '#fff' : '#081931';
          td.textContent = format(cell.value);
          const detail = rate ? `${number.format(cell.sum)}/${cell.n}` : sample ? `n = ${cell.n}` : '';
          if (detail) add(td, 'small', detail);
          cell.title = td.title = `${x.values[i].text} · ${y.values[j].text}: ${format(cell.value)} ${detail}`;
        });
      });
      add(panel, 'h4', ns.tr('График взаимодействия', 'Interaction chart'));
      interaction(add(panel, 'div', null, 'plot-scroll'), x, y, grid, { min, span: max - min, format, position }, `${caption} · ${label}`);
    });
  }

  function render(rows, res, glm) {
    const root = document.getElementById('plots');
    if (!root) return;
    const factors = ns.state.factors.map((f, index) => ({ ...f, index })).filter(f => !f.disabled && f.values.length);
    const open = root.querySelector('details')?.open ?? true;
    root.replaceChildren();
    root.hidden = factors.length < 2 || !rows.length;
    if (root.hidden) return;
    const box = add(root, 'details');
    box.open = open;
    add(box, 'summary', ns.tr('Тепловая карта и график взаимодействия', 'Heatmap and interaction chart'));
    const controls = add(box, 'div', null, 'plot-controls');
    const out = add(box, 'div');
    const metrics = new Map();
    const cfg = ns.state.columnsConfig;
    if (cfg.showSamples && cfg.showStats) {
      metrics.set('mean', ns.tr('Среднее измерений', 'Mean of measurements'));
      metrics.set('sd', ns.tr('Стандартное отклонение', 'Standard deviation'));
    }
    if (res.totalAttempts || cfg.showStats) {
      metrics.set('rate', ns.tr('Воспроизводимость', 'Reproducibility'));
      metrics.set('attempts', ns.tr('Число попыток', 'Number of attempts'));
    }
    if (glm?.rowAnomalies?.size) metrics.set('expected', ns.tr('Ожидаемая доля по GLM', 'Expected share by GLM'));
    if (res.executed.length || cfg.showResult) {
      metrics.set('binary', ns.tr('Доля строк со сбоем', 'Share of failing rows'));
      metrics.set('executed', ns.tr('Строк с бинарной оценкой', 'Rows with a binary verdict'));
    }
    metrics.set('plan', ns.tr('Строк в плане', 'Rows in the plan'));
    const defaultMetric = res.totalAttempts ? 'rate' : metrics.has('mean') ? 'mean' :
      res.executed.length ? 'binary' : 'plan';
    let metric = metrics.has(choice.metric) ? choice.metric : defaultMetric;

    const byId = new Map(factors.map(f => [f.id, f]));
    const names = factors.map(f => [f.id, f.name]);
    const axes = ['x', 'y', 'split'];
    const selects = {};
    function select(key, title, options) {
      const el = selects[key] = add(add(controls, 'label', title), 'select');
      el.name = key;
      for (const [id, name] of options) el.add(new Option(name, id));
      el.onchange = () => {
        if (key === 'metric') metric = el.value;
        else {
          const other = axes.find(a => choice[a] === el.value);
          if (other && el.value) choice[other] = choice[key];
        }
        choice[key] = el.value;
        update();
      };
    }
    select('x', ns.tr('Столбцы (X)', 'Columns (X)'), names);
    select('y', ns.tr('Строки и линии', 'Rows and lines'), names);
    select('split', ns.tr('Разбить по', 'Split by'), [['', ns.tr('Без разбиения', 'No split')], ...names]);
    select('metric', ns.tr('Показатель', 'Metric'), metrics);
    function update() {
      if (!byId.has(choice.split) || factors.length < 3) choice.split = '';
      for (const a of ['x', 'y']) {
        if (!byId.has(choice[a])) choice[a] = factors.find(f => !axes.some(k => choice[k] === f.id)).id;
      }
      for (const key of axes) selects[key].value = choice[key];
      selects.metric.value = metric;
      for (const opt of selects.split.options) opt.disabled = !!opt.value && [choice.x, choice.y].includes(opt.value);
      selects.split.disabled = factors.length < 3;
      if (box.open) draw(out, rows, res, glm, byId.get(choice.x), byId.get(choice.y), byId.get(choice.split), metric, metrics.get(metric));
    }
    box.ontoggle = () => { if (box.open && !out.childElementCount) update(); };
    update();
  }
  ns.plots = { render };
})(window.App);
