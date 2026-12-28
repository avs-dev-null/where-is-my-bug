window.App = window.App || {};

(function (ns) {
  // A conjunction matching a failure must be a projection of that row.
  function findAliases(factors, executed, order) {
    const groups = new Map(), seen = new Set();
    let budget = 1500000, limited = false;
    const failed = executed.filter(e => e.failed);
    function consider(cols, values, kind) {
      if ((budget -= cols.length + 1) < 0) return;
      const key = cols.join(',') + ':' + (kind === 'and' ? values.join(',') : kind);
      if (seen.has(key)) return;
      seen.add(key);
      const parity = kind === 'xor1' ? 1 : 0;
      const predict = kind === 'and'
        ? row => cols.every((i, j) => row[i] === values[j])
        : row => cols.reduce((bit, i) => bit ^ row[i], 0) === parity;
      if ((budget -= executed.length * cols.length) < 0) return;
      const mask = [], hits = [];
      executed.forEach((e, i) => {
        if (predict(e.rowIndices)) {
          mask.push(i);
          if (e.failed) hits.push(i);
        }
      });
      if (!hits.length) return;
      const signature = mask.join(',');
      if (!groups.has(signature)) groups.set(signature, { models: [], errors: failed.length + mask.length - 2 * hits.length, support: mask.length });
      const names = cols.map(i => factors[i].name);
      const label = kind === 'and'
        ? cols.map((i, j) => factors[i].name + '=' + factors[i].values[values[j]].text).join(ns.tr(' И ', ' AND '))
        : kind === 'xor1'
          ? cols.map(i => factors[i].name + '=' + factors[i].values[1].text).join(' XOR ')
          : names.length === 2 ? names[0] + ' = ' + names[1] : ns.tr('чётный паритет: ', 'even parity: ') + names.join(', ');
      groups.get(signature).models.push({ label, predict, kind, order: cols.length, cols, values });
    }
    function enumerate(start, left, cols) {
      if (--budget < 0) return;
      if (!left) {
        if (cols.length > 1 && cols.every(i => factors[i].values.length === 2)) {
          consider(cols, [], 'xor1');
          consider(cols, [], 'xor0');
        }
        for (const e of failed) {
          consider(cols, cols.map(i => e.rowIndices[i]), 'and');
          if (budget < 0 || seen.size >= 10000) { limited = true; break; }
        }
        return;
      }
      for (let i = start; i <= factors.length - left && budget > 0 && !limited; i++) {
        if (!factors[i].disabled) enumerate(i + 1, left - 1, [...cols, i]);
      }
    }
    let completed = 0;
    for (let k = 1; k <= Math.min(order, factors.length) && !limited && budget > 0; k++) {
      enumerate(0, k, []);
      if (!limited && budget > 0) completed = k;
    }
    const ranked = [...groups.values()].sort((a, b) => a.errors - b.errors);
    return { ranked, completed, limited: limited || budget <= 0 };
  }

  function suggest(factors, constraints, rows, executed, order = 2) {
    const { ranked, limited, completed } = findAliases(factors, executed, order);
    const aliases = ranked.filter(g => g.models.length > 1);
    const best = ranked[0];
    const tied = best ? ranked.filter(g => g.errors === best.errors) : [];
    // Поддержка — сколько выполненных строк совпало с правилом; контрпримеры —
    // остальные, по которым правило вообще можно опровергнуть.
    const support = best ? { matched: best.support, other: executed.length - best.support, executed: executed.length } : null;
    // «Точное» правило подтверждаем только если его есть чем проверить:
    // нужен хотя бы один несовпавший пример и хотя бы три наблюдения.
    const confirmed = !!best && best.errors === 0 && support.other >= 1 && executed.length >= 3;
    // Правила перебираются по возрастанию порядка. Все точные совпадения имеют одну сигнатуру.
    const minimumOrder = confirmed ? best.models[0].order : null;
    const result = { limited, completed, best, group: aliases[0], tied, minimumOrder, support, confirmed };
    if (!aliases.length) return result;
    const done = new Set(executed.map(e => e.rowIndices.join(',')));
    const planned = new Map(rows.map((r, i) => [r.join(','), i]));
    const last = executed[executed.length - 1].rowIndices;
    const total = factors.reduce((n, f) => n * f.values.length, 1);
    let remaining = 2000000;
    // Prefer a group with fewer classification errors. A structurally
    // inseparable group should not block the next useful comparison.
    for (const group of aliases) {
      const models = group.models;
      function check(row) {
        remaining -= factors.length * (1 + constraints.length + models.length);
        const key = row.join(',');
        if (done.has(key) || !ns.combinatorics.isRowValid(row, factors, constraints)) return;
        const count = models.reduce((s, h) => s + Number(h.predict(row)), 0);
        const score = count * (models.length - count);
        if (!score) return;
        const cost = row.reduce((s, v, i) => s + (v === last[i] ? 0 : Number(factors[i].weight ?? 1)), 0);
        const index = planned.get(key);
        if (!result.row || score > result.score || (score === result.score && (cost < result.cost ||
            (cost === result.cost && result.index === undefined && index !== undefined)))) {
          Object.assign(result, { group, row, cost, index, score });
        }
      }
      for (const row of rows) {
        if (remaining <= 0) break;
        check(row);
      }
      // Try cheap one-factor controls first, even for huge spaces.
      for (let i = 0; i < factors.length && remaining > 0; i++) {
        for (let v = 0; v < factors[i].values.length && remaining > 0; v++) {
          const row = last.slice();
          row[i] = v;
          check(row);
        }
      }
      let n = 0;
      while (n < total && remaining > 0) {
        let x = n++;
        const row = factors.map(f => {
          const digit = x % f.values.length;
          x = Math.floor(x / f.values.length);
          return digit;
        });
        if (!planned.has(row.join(','))) check(row);
        else remaining -= factors.length;
      }
      if (n < total) result.limited = true;
      if (result.row || remaining <= 0) break;
    }
    if (remaining <= 0) result.limited = true;
    return result;
  }

  function aliasWarning(group, total, depth) {
    const panel = document.createElement('div');
    panel.className = 'alias-warning';
    const type = group.models.some(h => h.kind === 'xor1') ? ns.tr('XOR-алиасинг', 'XOR aliasing')
      : group.models.some(h => h.kind === 'xor0') ? ns.tr('алиасинг совпадений', 'match aliasing') : ns.tr('алиасинг', 'aliasing');
    panel.appendChild(document.createElement('strong')).textContent =
      ns.tr(`⚠ Неразличимые гипотезы (${type}, N ≤ ${depth})`, `⚠ Indistinguishable hypotheses (${type}, N ≤ ${depth})`);
    panel.appendChild(document.createElement('p')).textContent =
      ns.tr('На всех выполненных строках эти гипотезы дают одинаковый прогноз. Выбрать одну по этим данным нельзя.',
        'On all executed rows these hypotheses give the same prediction. One cannot be chosen from this data.');
    for (const model of group.models.slice(0, 5)) {
      const row = panel.appendChild(document.createElement('div'));
      row.className = 'cause-row';
      row.appendChild(document.createElement('span')).textContent = model.label;
      const badge = row.appendChild(document.createElement('span'));
      badge.className = 'cause-badge warn';
      badge.textContent = ns.tr(`Совпадений: ${total - group.errors}/${total}`, `Matches: ${total - group.errors}/${total}`);
    }
    if (group.models.length > 5) panel.append(ns.tr(`Ещё гипотез: ${group.models.length - 5}`, `More hypotheses: ${group.models.length - 5}`));
    return panel;
  }

  const depthByExperiment = new WeakMap();
  function getSearch(factors) {
    const max = Math.min(12, factors.filter(f => !f.disabled).length);
    const manual = depthByExperiment.get(factors);
    return { max, auto: manual == null, depth: Math.min(manual ?? 6, max) };
  }

  function render(out, rows, executed, onDepth, hasCounts = false) {
    const box = document.getElementById('hypothesisControls');
    const report = document.getElementById('hypothesisReport');
    box.replaceChildren();
    report.replaceChildren();
    const hasFailures = executed.some(e => e.failed);
    report.hidden = !hasFailures;
    box.hidden = !hasFailures && !hasCounts;
    const { factors, constraints } = ns.state;
    const search = getSearch(factors);
    if (box.hidden || !search.max) {
      box.hidden = report.hidden = true;
      onDepth?.(search.depth, search.auto);
      return;
    }
    const title = document.createElement('h3');
    title.textContent = hasFailures ? ns.tr('При каких условиях возникает сбой по статусам?', 'Under what conditions do status failures occur?') : ns.tr('Анализ частоты событий', 'Event frequency analysis');
    const selector = document.createElement('select');
    selector.setAttribute('aria-label', ns.tr('Глубина поиска', 'Search depth'));
    selector.add(new Option(ns.tr('Авто', 'Auto'), 'auto'));
    for (let n = 1; n <= search.max; n++) selector.add(new Option('N = ' + n, String(n)));
    selector.value = search.auto ? 'auto' : String(search.depth);
    box.append(title, ns.tr('Глубина поиска:', 'Search depth:'), selector);
    const line = (text, parent = report) => {
      const p = document.createElement('p'); p.textContent = text; parent.appendChild(p);
    };
    function recalculate() {
      report.replaceChildren();
      box.querySelector('#btnClarify')?.remove();
      const { depth, auto } = getSearch(factors);
      onDepth?.(depth, auto);
      if (!hasFailures) return;
      const s = suggest(factors, constraints, rows, executed, depth);
      const notes = document.createElement('div');
      notes.className = 'hypothesis-notes';
      notes.appendChild(document.createElement('strong')).textContent = ns.tr('Как проверяли', 'How it was checked');
      if (auto) line(s.completed ? ns.tr(`Авто: гипотезы проверены до N = ${s.completed} включительно.`, `Auto: hypotheses checked up to N = ${s.completed} inclusive.`) : ns.tr('Авто: проверка первого порядка не завершена.', 'Auto: the first-order check is not complete.'), notes);
      if (executed.length < rows.length) line(ns.tr(`Выполнено ${executed.length} из ${rows.length} строк плана: непроверенные сочетания могут объяснить сбой иначе.`,
        `Executed ${executed.length} of ${rows.length} plan rows: unchecked combinations may explain the failure differently.`), notes);
      const activeFactors = factors.filter(f => !f.disabled).length;
      if (ns.state.coverageMode === 'nwise' && ns.state.nWise < activeFactors) {
        line(ns.tr(`План сокращён (N-wise, N = ${ns.state.nWise}): сочетания из ${ns.state.nWise + 1} и более факторов не гарантированы.`,
          `The plan is reduced (N-wise, N = ${ns.state.nWise}): combinations of ${ns.state.nWise + 1} or more factors are not guaranteed.`), notes);
      }
      if (s.limited) line(ns.tr('Достигнут лимит поиска. Результат частичный.', 'Search limit reached. The result is partial.'), notes);
      if (hasCounts) line(ns.tr('Правила проверены только по явным статусам. Частоты событий рассчитаны отдельно.', 'Rules are checked against explicit statuses only. Event frequencies are computed separately.'), notes);
      const leadingAlias = s.tied.find(g => g.models.length > 1);
      if (s.best && (!leadingAlias || s.tied.length > 1)) {
        const best = document.createElement('div');
        const exact = s.confirmed;
        const almost = !exact && s.best.errors === 0;
        best.className = exact ? 'rule-result rule-exact' : 'rule-result';
        const header = best.appendChild(document.createElement('div'));
        header.className = 'cause-row';
        header.appendChild(document.createElement('strong')).textContent = exact
          ? ns.tr('Условие сбоя: правило совпало со всеми наблюдениями', 'Failure condition: the rule matched all observations')
          : almost ? ns.tr('Правило совпало со всеми наблюдениями, но данных мало для подтверждения', 'The rule matched all observations, but there is too little data to confirm')
          : s.tied.length > 1 ? ns.tr('Несколько правил дали разные прогнозы, но ошибались одинаково часто', 'Several rules gave different predictions but erred equally often') : ns.tr('Ближайшее совпадение', 'Closest match');
        const badge = header.appendChild(document.createElement('span'));
        badge.className = exact ? 'rule-score' : 'cause-badge warn';
        badge.textContent = s.best.errors === 0
          ? ns.tr(`Совпадений: ${executed.length}/${executed.length}`, `Matches: ${executed.length}/${executed.length}`)
          : ns.tr(`Расхождений: ${s.best.errors} из ${executed.length}`, `Discrepancies: ${s.best.errors} of ${executed.length}`);
        const model = s.tied.length === 1 ? s.best.models[0] : null;
        if (model) {
          if (model.kind === 'xor0') best.appendChild(document.createElement('strong')).textContent = model.label;
          else {
            const terms = model.cols.map((col, i) => ({ col, v: model.kind === 'xor1' ? 1 : model.values[i] }));
            best.appendChild(ns.analytics.rankingLabel({ terms }, model.kind === 'xor1' ? 'XOR' : ns.tr('И', 'AND')));
          }
        }
        if (model && model.kind !== 'and') {
          const reduced = ns.state.coverageMode === 'nwise';
          best.appendChild(document.createElement('p')).textContent =
            ns.tr('Правило «совпадают / различаются» — это контраст между значениями, а не сочетание уровней.',
              'The «match / differ» rule is a contrast between values, not a combination of levels.') +
            (reduced ? ns.tr(' Покрытие N-wise его не гарантирует.', ' N-wise coverage does not guarantee it.') : ns.tr(' При полном переборе все сочетания есть в плане — проверьте, что нужные строки действительно выполнены.', ' Under full enumeration all combinations are in the plan — check that the needed rows are actually executed.'));
        }
        if (exact) best.appendChild(document.createElement('p')).textContent = ns.tr('Проверьте правило на новых прогонах, чтобы подтвердить причину сбоя.', 'Verify the rule on new runs to confirm the cause of the failure.');
        else if (almost) best.appendChild(document.createElement('p')).textContent =
          ns.tr(`Подтверждающих строк: ${s.support.matched}, остальных выполненных: ${s.support.other}. Добавьте прогоны с обоими исходами, чтобы проверка стала надёжной.`,
            `Supporting rows: ${s.support.matched}, other executed rows: ${s.support.other}. Add runs with both outcomes to make the check reliable.`);
        report.prepend(best);
      }
      if (leadingAlias) report.prepend(aliasWarning(leadingAlias, executed.length, depth));
      const complexity = document.createElement('p');
      complexity.className = 'hypothesis-complexity';
      const summary = complexity.appendChild(document.createElement('strong'));
      if (s.minimumOrder !== null) {
        summary.textContent = ns.tr(`Минимальный порядок точного правила: ${s.minimumOrder}`, `Minimum order of the exact rule: ${s.minimumOrder}`);

        if (leadingAlias) {
          const simplest = leadingAlias.models.filter(h => h.order === s.minimumOrder);
          if (simplest.length < leadingAlias.models.length) {
            complexity.append(ns.tr(` · простейшие: ${simplest.slice(0, 3).map(h => h.label).join(' / ')}${simplest.length > 3 ? ' …' : ''}`,
              ` · simplest: ${simplest.slice(0, 3).map(h => h.label).join(' / ')}${simplest.length > 3 ? ' …' : ''}`));
          }
        }
      } else if (s.best && s.best.errors === 0) {
        summary.textContent = ns.tr(`Правило найдено при N ≤ ${depth}, но данных мало для подтверждения.`, `The rule was found at N ≤ ${depth}, but there is too little data to confirm.`);
      } else {
        summary.textContent = ns.tr(`Точного правила при N ≤ ${depth} не найдено.`, `No exact rule was found at N ≤ ${depth}.`);
      }
      report.append(complexity);
      if (notes.querySelector('p')) report.append(notes);
      if (!s.group) return;
      report.appendChild(document.createElement('strong')).textContent = ns.tr('Как различить гипотезы', 'How to distinguish the hypotheses');
      if (s.group !== leadingAlias) {
        line(ns.tr('Среди других гипотез также есть совпадающие прогнозы. Следующая проверка относится к этой группе:', 'Other hypotheses also have matching predictions. The next check applies to this group:'));
        report.append(aliasWarning(s.group, executed.length, depth));
      }
      if (!s.row) return line(s.limited ? ns.tr('Разделитель не найден в пределах лимита.', 'No separating row found within the limit.') : ns.tr('Гипотезы неразличимы при текущих ограничениях.', 'The hypotheses are indistinguishable under the current constraints.'));
      line(ns.tr('Проверка: ', 'Check: ') + s.row.map((v, i) => factors[i].name + '=' + factors[i].values[v].text).join(', ') + ns.tr('. Вес перехода от последней заполненной строки: ', '. Transition weight from the last filled row: ') + s.cost + '.');
      const cfg = ns.state.columnsConfig;
      for (const outcome of [true, false]) {
        const label = outcome ? cfg.resultFailLabel : cfg.resultOkLabel;
        line(ns.tr(`Прогноз «${label}»: `, `Prediction «${label}»: `) + s.group.models.filter(h => h.predict(s.row) === outcome).slice(0, 3).map(h => h.label).join(' / '));
      }
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary'; btn.id = 'btnClarify';
      btn.textContent = s.index === undefined ? ns.tr('Добавить уточняющие тесты (+1)', 'Add clarifying tests (+1)') : ns.tr('Перейти к запланированной строке №', 'Go to the planned row #') + (s.index + 1);
      btn.onclick = () => {
        if (s.index !== undefined) {
          const tr = document.querySelectorAll('#planTable tbody tr')[s.index];
          tr.scrollIntoView({ block: 'center' });
          tr.animate([{ outline: '3px solid orange' }, { outline: '3px solid transparent' }], 2500);
          return;
        }
        btn.disabled = true;
        const items = factors.map((f, i) => ({ factorId: f.id, value: f.values[s.row[i]].text }));
        ns.state.mustInclude.push({ id: ns.uid('must'), mode: 'one', items });
        ns.clarify.onAppend();
      };
      box.appendChild(btn);
    }
    selector.onchange = () => {
      if (selector.value === 'auto') depthByExperiment.delete(factors);
      else depthByExperiment.set(factors, Number(selector.value));
      recalculate();
    };
    recalculate();
  }
  ns.clarify = { suggest, render, getSearch };
})(window.App);
