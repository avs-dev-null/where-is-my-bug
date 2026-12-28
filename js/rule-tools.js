(function (ns) {
  const byId = id => document.getElementById(id);
  const condition = (factor, value, op = '=') => ({ factorId: factor.id, op, value });
  const pairKey = items => JSON.stringify(items.map(i => JSON.stringify([i.factorId, i.op || '=', i.value])).sort());
  const isPair = c => c.items.length === 2 && c.minMatches == null && c.maxMatches == null;

  function open(matrix) {
    const { constraints } = ns.state;
    const factors = ns.state.factors.filter(f => f.values.length);
    if (factors.length < 2) return ns.toast(ns.tr('Нужны два фактора со значениями.', 'Two factors with values are required.'));
    const dialog = document.createElement('dialog');
    dialog.className = 'rule-dialog';
    dialog.setAttribute('aria-labelledby', 'ruleTitle');
    dialog.innerHTML = `
      <h2 id="ruleTitle">${matrix ? ns.tr('Матрица совместимости', 'Compatibility matrix') : ns.tr('Шаблоны ограничений', 'Constraint templates')}</h2>
      <label id="ruleKindLabel">${ns.tr('Шаблон', 'Template')}<select id="ruleKind">
        <option value="forbid">${ns.tr('Нельзя вместе', 'Must not be together')}</option>
        <option value="require">${ns.tr('Если первое, то обязательно второе', 'If the first, then the second is required')}</option>
        <option value="either">${ns.tr('Хотя бы одно из двух', 'At least one of the two')}</option>
        <option value="xor">${ns.tr('Ровно одно из двух', 'Exactly one of the two')}</option>
        <option value="both">${ns.tr('Только вместе или ни одно', 'Both together or neither')}</option>
      </select></label>
      <div class="rule-fields">
        <label>${matrix ? ns.tr('Строки', 'Rows') : ns.tr('Первый фактор', 'First factor')}<select id="ruleA"></select></label>
        <label>${matrix ? ns.tr('Столбцы', 'Columns') : ns.tr('Второй фактор', 'Second factor')}<select id="ruleB"></select></label>
        <label>${ns.tr('Первое значение', 'First value')}<select id="ruleValueA"></select></label>
        <label>${ns.tr('Второе значение', 'Second value')}<select id="ruleValueB"></select></label>
      </div>
      <p id="ruleSummary" aria-live="polite"></p>
      <div class="rule-scroll"><table id="ruleMatrix"></table></div>
      <div class="rule-actions">
        <button class="btn" id="ruleCancel">${ns.tr('Отмена', 'Cancel')}</button>
        <button class="btn btn-primary" id="ruleApply">${matrix ? ns.tr('Применить', 'Apply') : ns.tr('Добавить', 'Add')}</button>
      </div>`;
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    byId('ruleCancel').onclick = () => dialog.close();
    const a = byId('ruleA'), b = byId('ruleB');
    const va = byId('ruleValueA'), vb = byId('ruleValueB');
    const kind = byId('ruleKind'), summary = byId('ruleSummary'), table = byId('ruleMatrix');
    kind.parentElement.hidden = va.parentElement.hidden = vb.parentElement.hidden = matrix;
    table.parentElement.hidden = !matrix;
    for (const select of [a, b]) factors.forEach((f, i) => select.add(new Option(f.name, i)));
    b.selectedIndex = 1;
    const existing = new Set(constraints.filter(isPair).map(c => pairKey(c.items)));
    const additions = new Map(), removals = new Set();

    function template() {
      additions.clear();
      const left = factors[a.value], right = factors[b.value];
      const x = `«${left.name}» = «${va.value}»`, y = `«${right.name}» = «${vb.value}»`;
      const descriptions = {
        forbid: ns.tr(`Нельзя одновременно: ${x} и ${y}.`, `Must not be simultaneous: ${x} and ${y}.`),
        require: ns.tr(`Если ${x}, то ${y}.`, `If ${x}, then ${y}.`),
        either: ns.tr(`Нужно хотя бы одно: ${x} или ${y}. Можно оба.`, `At least one is needed: ${x} or ${y}. Both are allowed.`),
        xor: ns.tr(`Нужно ровно одно: ${x} или ${y}.`, `Exactly one is needed: ${x} or ${y}.`),
        both: ns.tr(`Условия ${x} и ${y} должны выполняться вместе или не выполняться оба.`, `Conditions ${x} and ${y} must both hold or both fail.`)
      };
      summary.textContent = descriptions[kind.value];
      function forbid(opA, opB) {
        const items = [condition(left, va.value, opA), condition(right, vb.value, opB)];
        const key = pairKey(items);
        if (!existing.has(key)) additions.set(key, items);
      }
      if (['forbid', 'xor'].includes(kind.value)) forbid('=', '=');
      if (['either', 'xor'].includes(kind.value)) forbid('!=', '!=');
      if (['require', 'both'].includes(kind.value)) forbid('=', '!=');
      if (kind.value === 'both') forbid('!=', '=');
    }

    function drawMatrix(left, right) {
      summary.textContent = ns.tr('Галочка разрешает пару. Снимите её, чтобы запретить сочетание. Здесь показаны только прямые запреты пар; остальные правила действуют отдельно.',
        'A check mark allows the pair. Clear it to forbid the combination. Only direct pair forbiddances are shown here; other rules act separately.');
      table.replaceChildren();
      const head = table.createTHead().insertRow();
      for (const text of [left.name + ' / ' + right.name, ...right.values.map(v => v.text)]) {
        head.appendChild(document.createElement('th')).textContent = text;
      }
      const body = table.createTBody();
      for (const x of left.values) {
        const row = body.insertRow();
        row.appendChild(document.createElement('th')).textContent = x.text;
        for (const y of right.values) {
          const items = [condition(left, x.text), condition(right, y.text)];
          const key = pairKey(items);
          const check = document.createElement('input');
          check.type = 'checkbox';
          check.setAttribute('aria-label', ns.tr(`Разрешить ${left.name}: ${x.text}, ${right.name}: ${y.text}`, `Allow ${left.name}: ${x.text}, ${right.name}: ${y.text}`));
          check.checked = existing.has(key) ? removals.has(key) : !additions.has(key);
          check.onchange = () => {
            if (existing.has(key)) {
              if (check.checked) removals.add(key);
              else removals.delete(key);
            } else if (check.checked) additions.delete(key);
            else additions.set(key, items);
          };
          row.insertCell().appendChild(document.createElement('label')).append(check);
        }
      }
    }

    function chooseFactors(changed) {
      const other = changed === a ? b : a;
      if (a.value === b.value) other.selectedIndex = changed.selectedIndex === 0 ? 1 : 0;
      if (matrix) return drawMatrix(factors[a.value], factors[b.value]);
      for (const [select, values] of [[a, va], [b, vb]]) {
        if (values.dataset.factor === select.value) continue;
        values.dataset.factor = select.value;
        values.replaceChildren(...factors[select.value].values.map(v => new Option(v.text, v.text)));
      }
      template();
    }
    a.onchange = b.onchange = e => chooseFactors(e.target);
    va.onchange = vb.onchange = kind.onchange = template;
    byId('ruleApply').onclick = () => {
      dialog.close();
      if (!additions.size && !removals.size) return ns.toast(matrix ? ns.tr('Нет изменений', 'No changes') : ns.tr('Такое правило уже есть', 'Such a rule already exists'));
      if (removals.size) ns.state.constraints = constraints.filter(c => !isPair(c) || !removals.has(pairKey(c.items)));
      const removed = constraints.length - ns.state.constraints.length;
      for (const items of additions.values()) ns.state.constraints.push({ id: ns.uid('c'), items });
      ns.refresh(true);
      ns.toast(ns.tr(`Добавлено правил: ${additions.size}. Удалено: ${removed}.`, `Rules added: ${additions.size}. Removed: ${removed}.`));
    };
    chooseFactors(a);
    dialog.showModal();
  }

  function openMust() {
    const factors = ns.state.factors.filter(f => f.values.length);
    if (!factors.length) return ns.toast(ns.tr('Добавьте фактор со значениями.', 'Add a factor with values.'));
    ns.state.mustInclude ||= [];
    const dialog = document.createElement('dialog');
    dialog.className = 'rule-dialog';
    dialog.setAttribute('aria-labelledby', 'mustTitle');
    dialog.innerHTML = `
      <h2 id="mustTitle">${ns.tr('Правило обязательных тестов', 'Mandatory test rule')}</h2>
      <p class="hint-inline">${ns.tr('Отметьте значения, которые обязательно должны попасть в план. Незаданные факторы дополняются автоматически.', 'Mark the values that must appear in the plan. Unspecified factors are filled in automatically.')}</p>
      <div id="mustConditions"></div>
      <button type="button" class="btn btn-sm" id="mustAddCondition">${ns.tr('+ Ещё условие', '+ Another condition')}</button>
      <label id="mustModeLabel">${ns.tr('Дополнения', 'Completions')}<select id="mustMode">
        <option value="one">${ns.tr('Одно допустимое', 'One allowed')}</option>
        <option value="all">${ns.tr('Все допустимые', 'All allowed')}</option>
      </select></label>
      <p id="mustSummary" aria-live="polite"></p>
      <div class="rule-actions">
        <button class="btn" id="mustCancel">${ns.tr('Отмена', 'Cancel')}</button>
        <button class="btn btn-primary" id="mustApply">${ns.tr('Добавить', 'Add')}</button>
      </div>`;
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    const box = byId('mustConditions'), modeSel = byId('mustMode'), summary = byId('mustSummary');
    const conds = [{ factorId: factors[0].id, value: factors[0].values[0].text }];

    function validate() {
      const ids = conds.map(c => c.factorId);
      if (new Set(ids).size !== ids.length) return ns.tr('Один фактор можно задать только один раз.', 'Each factor can be set only once.');
      if (conds.some(c => !c.value)) return ns.tr('Выберите значение для каждого условия.', 'Choose a value for each condition.');
      return '';
    }

    function update() {
      const error = validate();
      byId('mustModeLabel').hidden = conds.length === factors.length;
      const parts = conds.map(c => {
        const factor = factors.find(f => f.id === c.factorId) || c.factorId;
        return `«${factor.name}» = «${c.value}»`;
      });
      summary.textContent = error || (conds.length === factors.length
        ? ns.tr(`Добавить в план: ${parts.join(' и ')}. Такому набору соответствует ровно одна строка.`,
            `Add to the plan: ${parts.join(' and ')}. Exactly one row corresponds to this set.`)
        : ns.tr(`Добавить в план: ${parts.join(' и ')}. Остальные факторы: ${modeSel.value === 'all' ? 'все допустимые' : 'одно допустимое'} дополнение.`,
            `Add to the plan: ${parts.join(' and ')}. Other factors: ${modeSel.value === 'all' ? 'all allowed' : 'one allowed'} completion.`));
      byId('mustApply').disabled = !!error;
    }

    function draw() {
      box.replaceChildren();
      conds.forEach((cond, index) => {
        const row = document.createElement('div');
        row.className = 'must-cond';
        const fLabel = document.createElement('label');
        fLabel.append(ns.tr('Фактор', 'Factor'));
        const fSel = document.createElement('select');
        factors.forEach(f => {
          const option = new Option(f.name, f.id);
          option.disabled = conds.some((c, j) => j !== index && c.factorId === f.id);
          fSel.add(option);
        });
        fSel.value = cond.factorId;
        fSel.onchange = () => {
          cond.factorId = fSel.value;
          cond.value = factors.find(f => f.id === cond.factorId).values[0].text;
          draw();
        };
        fLabel.append(fSel);
        const vLabel = document.createElement('label');
        vLabel.append(ns.tr('Значение', 'Value'));
        const vSel = document.createElement('select');
        (factors.find(f => f.id === cond.factorId)).values.forEach(v => vSel.add(new Option(v.text, v.text)));
        vSel.value = cond.value;
        vSel.onchange = () => { cond.value = vSel.value; update(); };
        vLabel.append(vSel);
        row.append(fLabel, vLabel);
        if (conds.length > 1) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'btn btn-danger btn-sm';
          del.textContent = '✕';
          del.title = ns.tr('Убрать условие', 'Remove condition');
          del.onclick = () => { conds.splice(index, 1); draw(); };
          row.append(del);
        }
        box.append(row);
      });
      update();
    }

    byId('mustAddCondition').onclick = () => {
      const used = new Set(conds.map(c => c.factorId));
      const free = factors.find(f => !used.has(f.id));
      if (!free) return ns.toast(ns.tr('Все факторы уже заданы.', 'All factors are already set.'));
      conds.push({ factorId: free.id, value: free.values[0].text });
      draw();
    };
    modeSel.onchange = update;
    byId('mustCancel').onclick = () => dialog.close();
    byId('mustApply').onclick = () => {
      const error = validate();
      if (error) return ns.toast(error);
      ns.state.mustInclude.push({
        id: ns.uid('must'),
        items: conds.map(c => ({ factorId: c.factorId, value: c.value })),
        mode: modeSel.value
      });
      dialog.close();
      ns.refresh(true);
      ns.toast(ns.tr('Обязательный тест добавлен.', 'Mandatory test added.'));
    };
    draw();
    dialog.showModal();
  }

  function init() {
    if (byId('btnRuleMatrix')) return;
    const add = byId('btnAddConstraint');
    const group = document.createElement('div');
    group.className = 'btn-group header-actions';
    add.before(group);
    group.innerHTML = `<button type="button" class="btn btn-sm" id="btnRuleMatrix">${ns.tr('Матрица совместимости', 'Compatibility matrix')}</button>
      <button type="button" class="btn btn-sm" id="btnRuleTemplates">${ns.tr('Шаблоны ограничений', 'Constraint templates')}</button>`;
    group.append(add);
    byId('btnRuleMatrix').onclick = () => open(true);
    byId('btnRuleTemplates').onclick = () => open(false);
    const addMust = byId('btnAddMustInclude');
    if (addMust) {
      const group = document.createElement('div');
      group.className = 'btn-group must-actions';
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'btnMustTemplate';
      button.className = 'btn btn-sm';
      button.textContent = ns.tr('+ Правило обязательных тестов', '+ Mandatory test rule');
      button.onclick = () => openMust();
      addMust.before(group);
      group.append(button, addMust);
    }
    ns.initTumblerRules();
  }
  ns.ruleTools = { init, relabel() {
    const matrix = byId('btnRuleMatrix');
    const templates = byId('btnRuleTemplates');
    if (matrix) matrix.textContent = ns.tr('Матрица совместимости', 'Compatibility matrix');
    if (templates) templates.textContent = ns.tr('Шаблоны ограничений', 'Constraint templates');
    const must = byId('btnMustTemplate');
    if (must) must.textContent = ns.tr('+ Правило обязательных тестов', '+ Mandatory tests rule');
  } };
})(window.App);
