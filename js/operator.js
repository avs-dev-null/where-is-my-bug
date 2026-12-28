(function (ns) {
  let toolbar, panel, paper, printButton;
  let compareButton, leftKey, rightKey;
  let weighted = false;

  function node(parent, tag, text, className) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (className) el.className = className;
    parent.append(el);
    return el;
  }

  function button(parent, text, action, disabled = false) {
    const el = node(parent, 'button', text, 'btn btn-sm');
    el.type = 'button';
    el.disabled = disabled;
    el.onclick = action;
    return el;
  }

  function labels() {
    const c = ns.state.columnsConfig;
    return [c.resultOkLabel || 'OK', c.resultFailLabel || 'FAIL', c.resultSkipLabel || '-'];
  }

  function level(i, value) {
    const v = ns.state.factors[i].values[value];
    return (v.neg ? '~ ' : '') + v.text;
  }

  function describe(row, previous) {
    return row.map((v, i) => (previous && previous[i] !== v ? 'Δ ' : '') +
      ns.state.factors[i].name + ': ' + level(i, v)).join(' · ');
  }

  function printPlan() {
    const { currentRows, description, columnsConfig } = ns.state;
    paper.replaceChildren();
    node(paper, 'h2', ns.tr('План испытаний · опытов: ', 'Test plan · runs: ') + currentRows.length);
    if (description) node(paper, 'p', description);
    node(paper, 'p', ns.tr('Оператор: ________________________   Дата: ______________   Δ — изменение к предыдущему опыту',
      'Operator: ________________________   Date: ______________   Δ — change from the previous run'));
    const { factors } = ns.state;
    const grouped = factors.length > 6;
    const table = node(paper, 'table');
    const head = table.createTHead().insertRow();
    node(head, 'th', '№', 'op-number');
    for (const name of grouped ? [ns.tr('Настройки', 'Settings')] : factors.map(f => f.name)) node(head, 'th', name);
    node(head, 'th', ns.tr('Результат', 'Result'), 'op-result');
    if (columnsConfig.showStats) node(head, 'th', ns.tr('Событий / попыток', 'Events / attempts'), 'op-count');
    node(head, 'th', columnsConfig.showStats && columnsConfig.showSamples ? ns.tr('Замеры и заметки', 'Measurements and notes') : ns.tr('Заметки', 'Notes'), 'op-notes');
    const body = table.createTBody();
    const choices = labels().map(s => '□ ' + s).join('  ');
    currentRows.forEach((row, i) => {
      const tr = body.insertRow();
      const previous = currentRows[i - 1];
      node(tr, 'td', i + 1);
      if (grouped) node(tr, 'td', describe(row, previous));
      else row.forEach((v, col) => {
        const changed = previous && previous[col] !== v;
        node(tr, 'td', (changed ? 'Δ ' : '') + level(col, v), changed ? 'op-changed' : '');
      });
      node(tr, 'td', choices);
      if (columnsConfig.showStats) node(tr, 'td', '___ / ___');
      tr.insertCell();
    });
    window.print();
  }

  function init() {
    if (toolbar) return;
    toolbar = document.createElement('div');
    toolbar.id = 'operatorToolbar';
    document.getElementById('gridTools').after(toolbar);
    const bar = document.getElementById('gridActions');
    compareButton = button(bar, ns.tr('Сравнить опыты', 'Compare runs'), () => {
      panel.hidden = !panel.hidden;
      render();
    });
    compareButton.setAttribute('aria-controls', 'operatorPanel');
    printButton = button(document.querySelector('.export-group'), ns.tr('План для печати / PDF', 'Plan for print / PDF'), printPlan);
    panel = node(toolbar, 'div');
    panel.id = 'operatorPanel';
    panel.hidden = true;
    paper = node(document.body, 'section');
    paper.id = 'operatorPaper';
    window.addEventListener('afterprint', () => paper.replaceChildren());
  }

  function picker(parent, title, runs, selected, choose) {
    const label = node(parent, 'label', title + ' ');
    const select = node(label, 'select');
    runs.forEach(({ result }, i) => select.add(new Option(ns.tr(`№ ${i + 1} · ${result || 'без результата'}`, `№ ${i + 1} · ${result || 'no result'}`), i)));
    select.value = selected;
    select.onchange = () => {
      choose(runs[select.selectedIndex].key);
      render();
    };
  }

  function valid(row) {
    const { factors, constraints } = ns.state;
    return factors.every((f, i) => {
      const v = f.values[row[i]];
      if (!v || v.disabled) return false;
      if (f.disabled) return row[i] === f.values.findIndex(x => !x.disabled);
      return !f.lockedId || v.id === f.lockedId;
    }) && ns.combinatorics.isRowValid(row, factors, constraints);
  }

  function differences(a, b) {
    return a.reduce((cols, v, i) => {
      if (v !== b[i]) cols.push(i);
      return cols;
    }, []);
  }

  function cost(cols) {
    return cols.reduce((sum, i) => sum + (parseInt(ns.state.factors[i].weight, 10) || 1), 0);
  }

  function missing(a, b, controls) {
    const { factors, currentRows, mustInclude } = ns.state;
    const seen = new Set(currentRows.map(row => row.join(',')));
    const checks = [];
    function consider(row) {
      const key = row.join(',');
      if (seen.has(key) || !valid(row)) return;
      seen.add(key);
      // Mandatory rules identify levels by text, not by index.
      const items = factors.map((f, i) => ({ factorId: f.id, value: f.values[row[i]].text }));
      if (items.some((item, i) => factors[i].values.findIndex(v => v.text === item.value) !== row[i])) return;
      if (mustInclude.some(rule => items.every(item => rule.items.some(x =>
        x.factorId === item.factorId && x.value === item.value)))) return;
      checks.push({ row, items });
    }
    if (controls) {
      factors.forEach((f, i) => {
        if (f.disabled || f.lockedId) return;
        f.values.forEach((v, j) => {
          if (v.disabled || j === a[i]) return;
          const row = a.slice();
          row[i] = j;
          consider(row);
        });
      });
    } else {
      const row = a.slice();
      for (const i of differences(a, b)) {
        row[i] = b[i];
        consider(row.slice());
      }
    }
    return checks;
  }

  function preview(parent, a, b, controls) {
    parent.replaceChildren();
    const checks = missing(a, b, controls);
    if (!checks.length) {
      node(parent, 'p', ns.tr('Нет недостающих допустимых проверок.', 'No missing allowed checks.'));
      return;
    }
    const list = node(parent, 'ol');
    checks.forEach(c => node(list, 'li', describe(c.row, a)));
    button(parent, ns.tr(`Добавить в обязательные (${checks.length})`, `Add to mandatory (${checks.length})`), () => {
      const fresh = missing(a, b, controls);
      if (JSON.stringify(fresh) !== JSON.stringify(checks)) return render();
      for (const { items } of fresh) ns.state.mustInclude.push({ id: ns.uid('must'), mode: 'one', items });
      ns.refresh('append');
      ns.toast(ns.tr('Добавлено обязательных проверок: ', 'Mandatory checks added: ') + fresh.length);
    });
  }

  function compare(runs) {
    const [ok, fail] = labels();
    let i = runs.findIndex(r => r.key === leftKey);
    if (i < 0) i = Math.max(0, runs.findIndex(r => r.result === fail));
    let j = runs.findIndex(r => r.key === rightKey);
    if (j < 0) j = (i + 1) % runs.length;
    const a = runs[i], b = runs[j];
    leftKey = a.key;
    rightKey = b.key;
    const nav = node(panel, 'div', null, 'btn-group');
    picker(nav, ns.tr('А', 'A'), runs, i, key => { leftKey = key; });
    picker(nav, ns.tr('Б', 'B'), runs, j, key => { rightKey = key; });
    const label = node(nav, 'label');
    const box = node(label, 'input');
    box.type = 'checkbox';
    box.checked = weighted;
    box.onchange = () => { weighted = box.checked; };
    label.append(ns.tr(' Учитывать веса', ' Take weights into account'));
    button(nav, ns.tr(`Ближайший «${ok}» к А`, `Nearest «${ok}» to A`), () => {
      let best = Infinity, match;
      for (const run of runs) {
        if (run === a || run.result !== ok || !valid(run.row)) continue;
        const cols = differences(a.row, run.row);
        const distance = weighted ? cost(cols) : cols.length;
        if (distance < best) { best = distance; match = run; }
      }
      if (!match) return ns.toast(ns.tr(`Нет допустимого опыта «${ok}»`, `No allowed run «${ok}»`));
      rightKey = match.key;
      render();
    }, a.result !== fail || !valid(a.row));
    if (a.result !== fail) node(panel, 'small', ns.tr(`Для поиска выберите в А опыт «${fail}».`, `To search, select a «${fail}» run in A.`));
    const cols = differences(a.row, b.row);
    node(panel, 'strong', ns.tr(`А → Б · различий: ${cols.length} · вес переключений: ${cost(cols)}`,
      `A → B · differences: ${cols.length} · switch weight: ${cost(cols)}`));
    cols.forEach(k => node(panel, 'div', `${ns.state.factors[k].name}: ${level(k, a.row[k])} → ${level(k, b.row[k])}`));
    const actions = node(panel, 'div', null, 'btn-group');
    const results = node(panel, 'div');
    button(actions, ns.tr('Промежуточные А → Б по порядку факторов', 'Intermediate A → B in factor order'), () => preview(results, a.row, b.row, false), cols.length < 2);
    button(actions, ns.tr('Контроли: одно изменение от А', 'Controls: one change from A'), () => preview(results, a.row, b.row, true));
  }

  function render() {
    if (!toolbar) return;
    const { currentRows, factors, rowData } = ns.state;
    compareButton.setAttribute('aria-expanded', String(!panel.hidden));
    printButton.disabled = !currentRows.length;
    panel.replaceChildren();
    if (panel.hidden) return;
    if (!currentRows.length) return node(panel, 'span', ns.tr('План пуст.', 'The plan is empty.'));
    const runs = currentRows.map(row => {
      const key = ns.getRowKey(row, factors);
      return { row, key, result: rowData[key]?.result || '' };
    });
    compare(runs);
  }

  ns.operator = { init, render, relabel() {
    if (compareButton) compareButton.textContent = ns.tr('Сравнить опыты', 'Compare runs');
    if (printButton) printButton.textContent = ns.tr('План для печати / PDF', 'Plan for print / PDF');
  } };
})(window.App);
