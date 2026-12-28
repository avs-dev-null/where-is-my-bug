(function (ns) {
  'use strict';

  const directions = new WeakMap();
  const percent = x => `${Math.round(1000 * x) / 10}%`;
  const number = e => `№${e.rowIdx + 1}`;

  function wilson(k, n) {
    const z = 1.96, center = k + z * z / 2;
    const delta = z * Math.sqrt(k * (1 - k / n) + z * z / 4);
    return [(center - delta) / (n + z * z), (center + delta) / (n + z * z)];
  }

  // Build observed projections only. Each level retains the best rate among
  // all its subsets, so a redundant rule cannot hide behind a weaker parent.
  function rank(executed, columns, depth, fail, targets) {
    const base = targets / executed.length;
    const root = { terms: [], rows: executed, best: base, rate: base };
    let previous = new Map([['', root]]), budget = 1000000, checked = 0;
    const signatures = new Map();
    let limited = false;
    search: for (let size = 1; size <= depth && previous.size; size++) {
      const next = new Map();
      for (const parent of previous.values()) {
        if (parent.best === 1) continue;
        const start = parent.terms.length ? parent.terms[size - 2].pos + 1 : 0;
        for (let pos = start; pos <= columns.length - 1; pos++) {
          const col = columns[pos], groups = new Map();
          if ((budget -= parent.rows.length) < 0) { limited = true; break search; }
          for (const e of parent.rows) {
            const value = e.rowIndices[col];
            if (!groups.has(value)) groups.set(value, { rows: [], hits: 0 });
            const group = groups.get(value);
            group.rows.push(e);
            if (e.failed === fail) group.hits++;
          }
          for (const [value, group] of groups) {
            if (!group.hits) continue;
            if (checked >= 12000 || (budget -= size * size) < 0) { limited = true; break search; }
            checked++;
            const terms = parent.terms.concat({ pos, col, value, key: `${col}:${value}` });
            const keys = terms.map(t => t.key);
            const parents = terms.map((_, i) => previous.get(keys.filter((_, j) => j !== i).join(',')));
            // A missing projection was pruned because it contains a pure rule.
            if (parents.some(p => !p)) continue;
            const best = Math.max(...parents.map(p => p.best));
            const rate = group.hits / group.rows.length;
            const rule = { ...group, terms, rate, best: Math.max(best, rate) };
            next.set(keys.join(','), rule);
            if (rate <= best) continue;
            rule.without = parents.map(p => p.rate);
            rule.interval = wilson(rule.hits, rule.rows.length);
            const signature = rule.rows.map(e => e.rowIdx).join(',');
            const same = signatures.get(signature);
            if (same) same.aliases.push(terms);
            else signatures.set(signature, { ...rule, aliases: [] });
          }
        }
      }
      previous = next;
    }
    const rules = Array.from(signatures.values()).sort((a, b) =>
      Number(b.rate === 1) - Number(a.rate === 1) || b.interval[0] - a.interval[0] ||
      b.hits - a.hits || a.terms.length - b.terms.length);
    return { rules, limited, checked };
  }

  // Compare only pairs identical outside the changed factor, including
  // disabled columns. Cache each column's opposite outcomes for the shortlist.
  function controls(executed, factors, fail) {
    const indexes = new Map();
    let budget = 500000;
    return (rule, col) => {
      const key = e => e.rowIndices.map((v, i) => i === col ? '' : v).join(',');
      if (!indexes.has(col)) {
        if ((budget -= executed.length * factors.length) < 0) return ns.tr('лимит проверки', 'check limit');
        const index = new Map();
        for (const e of executed) if (e.failed !== fail) index.set(key(e), e);
        indexes.set(col, index);
      }
      for (const e of rule.rows) {
        if (e.failed !== fail) continue;
        if ((budget -= factors.length) < 0) return ns.tr('лимит проверки', 'check limit');
        const other = indexes.get(col).get(key(e));
        if (other) return `${number(e)} → ${number(other)}`;
      }
      return ns.tr('нет пары с обратным исходом', 'no pair with the opposite outcome');
    };
  }

  function render(rows, res, glmResult, depth) {
    const box = document.getElementById('minimalRanking');
    if (!box) return;
    box.replaceChildren();
    box.hidden = !res.executed.length;
    if (box.hidden) return;
    const { factors, columnsConfig: cfg } = ns.state;
    const columns = factors.flatMap((f, i) => f.disabled ? [] : [i]);
    const limit = Math.min(columns.length, 12, Math.max(1, Math.floor(depth) || 2));
    const add = (parent, tag, text) => {
      const el = document.createElement(tag);
      el.textContent = text;
      parent.append(el);
      return el;
    };
    const header = add(box, 'header', '');
    add(header, 'h3', ns.tr(`Минимальные сочетания · N ≤ ${limit}`, `Minimal combinations · N ≤ ${limit}`));
    const select = add(add(header, 'label', ns.tr('Направление: ', 'Direction: ')), 'select', '');
    for (const [value, label] of [['FAIL', cfg.resultFailLabel], ['OK', cfg.resultOkLabel]]) {
      select.add(new Option(label && label !== value ? `${value} · ${label}` : value, value));
    }
    select.value = directions.get(factors) || 'FAIL';
    const report = add(box, 'div', '');
    const line = text => add(report, 'p', text);
    const term = t => `${factors[t.col].name}=${factors[t.col].values[t.value].text}`;
    const label = terms => terms.map(term).join(ns.tr(' И ', ' AND '));
    const executed = res.executed;
    function update() {
      report.replaceChildren();
      const fail = select.value === 'FAIL';
      const targets = executed.filter(e => e.failed === fail).length;
      if (!columns.length) return line(ns.tr('Нет включённых факторов.', 'No enabled factors.'));

      const space = factors.reduce((n, f) => n * ns.combinatorics.availableLevels(f).length, 1);
      if (executed.length < rows.length || executed.length < space) {
        line(ns.tr(`Неполное покрытие: выполнено ${executed.length}/${rows.length} строк плана. Не все сочетания проверены или допустимы; эффекты могут быть неразличимы.`,
          `Incomplete coverage: ${executed.length}/${rows.length} plan rows executed. Not all combinations are checked or allowed; effects may be indistinguishable.`));
      }
      if (!targets || targets === executed.length) return line(ns.tr('Для сравнения нужны оба исхода: OK и FAIL.', 'Comparison requires both outcomes: OK and FAIL.'));
      const { rules, limited, checked } = rank(executed, columns, limit, fail, targets);
      line(ns.tr(`${select.value}: ${targets}/${executed.length} строк · проверено сочетаний: ${checked} · показано ${Math.min(5, rules.length)} из ${rules.length}.`,
        `${select.value}: ${targets}/${executed.length} rows · combinations checked: ${checked} · showing ${Math.min(5, rules.length)} of ${rules.length}.`));
      if (limited || depth > 12) line(ns.tr('Достигнут лимит поиска. Рейтинг и проверка совпадений частичные.', 'Search limit reached. Ranking and match checking are partial.'));
      if (!rules.length) return line(ns.tr('Сочетаний с повышенной долей выбранного исхода не найдено.', 'No combinations with an increased share of the selected outcome found.'));
      const control = controls(executed, factors, fail);
      const list = add(report, 'ol', '');
      for (const rule of rules.slice(0, 5)) {
        const item = add(list, 'li', '');
        add(item, 'strong', label(rule.terms));
        const misses = rule.rows.filter(e => e.failed !== fail);
        const examples = misses.slice(0, 3).map(number).join(', ');
        add(item, 'div', ns.tr(`Поддержка: ${rule.rows.length}/${executed.length} · доля ${select.value}: ${rule.hits}/${rule.rows.length} (${percent(rule.rate)}) · охват: ${rule.hits}/${targets} · контрпримеры: ${misses.length}${examples ? ` (${examples})` : ''}`,
          `Support: ${rule.rows.length}/${executed.length} · share ${select.value}: ${rule.hits}/${rule.rows.length} (${percent(rule.rate)}) · coverage: ${rule.hits}/${targets} · counterexamples: ${misses.length}${examples ? ` (${examples})` : ''}`));
        add(item, 'div', ns.tr(`${misses.length ? 'Гипотеза с исключениями' : 'Минимально на этих данных'} · 95% ДИ Уилсона: ${rule.interval.map(percent).join('–')}${rule.hits === 1 ? ' · всего одно наблюдение цели' : ''}`,
          `${misses.length ? 'Hypothesis with exceptions' : 'Minimal on this data'} · 95% Wilson CI: ${rule.interval.map(percent).join('–')}${rule.hits === 1 ? ' · only one target observation' : ''}`));
        if (rule.aliases.length) add(item, 'div', ns.tr(`Неразличимы на выполненных строках: ${rule.aliases.slice(0, 2).map(label).join('; ')}${rule.aliases.length > 2 ? '…' : ''}`,
          `Indistinguishable on executed rows: ${rule.aliases.slice(0, 2).map(label).join('; ')}${rule.aliases.length > 2 ? '…' : ''}`));
        const details = add(item, 'details', '');
        add(details, 'summary', ns.tr('Минимальность и контрольные пары', 'Minimality and control pairs'));
        rule.terms.forEach((t, i) => add(details, 'div', ns.tr(`Без «${term(t)}»: ${percent(rule.without[i])} · контроль: ${control(rule, t.col)}`,
          `Without «${term(t)}»: ${percent(rule.without[i])} · control: ${control(rule, t.col)}`)));
        const anomalies = rule.rows.filter(e => glmResult?.rowAnomalies?.get(e.rowIdx)?.significant);
        if (anomalies.length) add(details, 'div', ns.tr(`Значимые отклонения от GLM: ${anomalies.length} из ${rule.rows.length}.`,
          `Significant deviations from GLM: ${anomalies.length} of ${rule.rows.length}.`));
      }
      line(ns.tr('Доля выше, чем у любого подмножества условий. Сначала правила без исключений, затем по нижней границе ДИ. Контроль меняет только один фактор. ДИ по строкам не учитывает отбор правил; связь не доказывает причину.',
        'The share is higher than for any subset of conditions. First rules without exceptions, then by the lower CI bound. The control changes only one factor. Row-wise CI ignores rule selection; association does not prove cause.'));
    }
    select.onchange = () => { directions.set(factors, select.value); update(); };
    update();
  }

  ns.minimal = { render };
})(window.App);
