(function (ns) {
  'use strict';
  // Матрица смешения факторов: показывает пары, которые на выполненной части
  // плана нельзя разделить — значение одного однозначно задаёт значение другого.

  function inseparable(columnA, columnB) {
    const forward = new Map(), backward = new Map();
    for (let i = 0; i < columnA.length; i++) {
      const a = columnA[i], b = columnB[i];
      if (forward.has(a) && forward.get(a) !== b) return false;
      if (backward.has(b) && backward.get(b) !== a) return false;
      forward.set(a, b);
      backward.set(b, a);
    }
    return true;
  }

  function render(rows, res) {
    const host = document.getElementById('factorMatrix');
    if (!host) return;
    host.replaceChildren();
    const factors = ns.state.factors;
    // «Выполненные» — строки с настоящим исходом (статус или счётчики),
    // а не с одним комментарием: иначе все сочетания выглядят проверенными.
    const observed = new Set([
      ...(res?.executed || []).map(e => e.rowIdx),
      ...(res?.statistics || []).map(e => e.rowIdx)
    ]);
    const executed = rows.filter((_, index) => observed.has(index));
    if (factors.length < 2 || executed.length < 2) {
      host.hidden = true;
      return;
    }
    const columns = factors.map((_, i) => executed.map(row => row[i]));
    const distinct = columns.map(column => new Set(column).size);
    const pairs = [];
    let found = 0;
    for (let i = 0; i < factors.length; i++) {
      for (let j = i + 1; j < factors.length; j++) {
        // Постоянный фактор нечего разделять — отмечаем отдельно, не как пару.
        if (distinct[i] < 2 || distinct[j] < 2) continue;
        if (inseparable(columns[i], columns[j])) {
          pairs.push([i, j]);
          found++;
        }
      }
    }
    host.hidden = false;

    const title = document.createElement('h3');
    title.textContent = ns.tr('Матрица смешения факторов', 'Factor confounding matrix');
    const hint = document.createElement('p');
    hint.className = 'hint-text';
    hint.textContent = ns.tr(`Учтено наблюдений: ${executed.length} из ${rows.length}. ` + (found
      ? 'Отмеченные «✕» пары на выполненных строках неразличимы: меняя одно, вы всегда меняете и другое. Выводы о них совместные. Развязать поможет прогон, где значения расходятся.'
      : 'Неразличимых пар на выполненных строках не обнаружено: значения каждого фактора встречаются с разными значениями остальных.'),
      `Considered observations: ${executed.length} of ${rows.length}. ` + (found
        ? 'The marked «✕» pairs are indistinguishable on the executed rows: changing one always changes the other. Conclusions about them are joint. A run where the values diverge will untangle them.'
        : 'No indistinguishable pairs found on the executed rows: each factor\u2019s values occur together with different values of the others.'));

    const table = document.createElement('table');
    table.className = 'factor-matrix';
    table.setAttribute('aria-label', ns.tr('Матрица смешения факторов', 'Factor confounding matrix'));
    const head = table.createTHead().insertRow();
    head.appendChild(document.createElement('th')).textContent = ns.tr('Фактор', 'Factor');
    factors.forEach(factor => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = factor.name;
      head.appendChild(th);
    });
    const body = table.createTBody();
    const marks = new Set(pairs.map(([i, j]) => `${i}:${j}`));
    factors.forEach((factor, i) => {
      const row = body.insertRow();
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = factor.name;
      row.appendChild(th);
      factors.forEach((_, j) => {
        const cell = row.insertCell();
        if (i === j) { cell.textContent = '—'; cell.className = 'fm-self'; return; }
        const key = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (marks.has(key)) {
          cell.textContent = '✕';
          cell.className = 'fm-bad';
          cell.title = ns.tr(`«${factor.name}» и «${factors[j].name}» неразличимы на выполненных строках`,
            `«${factor.name}» and «${factors[j].name}» are indistinguishable on the executed rows`);
        }
      });
    });
    const constant = factors.filter((_, i) => distinct[i] < 2).map(f => f.name);
    const note = document.createElement('p');
    note.className = 'hint-text';
    if (constant.length) note.textContent = ns.tr('Без вариаций на выполненных строках (разделять нечего): ', 'No variation on the executed rows (nothing to separate): ') + constant.join(', ') + '.';

    host.append(title, hint, table, note);
    if (!constant.length) note.remove();
  }

  ns.factorMatrix = { render };
})(window.App);
