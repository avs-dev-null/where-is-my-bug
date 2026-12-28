(function (ns) {
  ns.initTumblerRules = function () {
    document.getElementById('modeCount').insertAdjacentHTML('beforebegin', `
      <div class="tumbler-rules">
        <label>${ns.tr('Правило для группы', 'Group rule')}<select id="tumblerRule">
          <option value="none">${ns.tr('Без ограничений', 'No restrictions')}</option>
          <option value="exact">${ns.tr('Включено ровно K', 'Exactly K enabled')}</option>
          <option value="min">${ns.tr('Включено не менее K', 'At least K enabled')}</option>
          <option value="max">${ns.tr('Включено не более K', 'At most K enabled')}</option>
          <option value="range">${ns.tr('Включено от минимума до максимума', 'Between minimum and maximum enabled')}</option>
          <option value="sequential">${ns.tr('Последовательно с первого (000, 100, 110, 111)', 'Sequential from the first (000, 100, 110, 111)')}</option>
          <option value="adjacent">${ns.tr('Нельзя включать соседние', 'Adjacent values cannot be enabled')}</option>
        </select></label>
        <label hidden><span id="tumblerKLabel">K</span><input id="tumblerK" type="number" min="0" value="1" required disabled></label>
        <label hidden>${ns.tr('Максимум', 'Maximum')}<input id="tumblerMax" type="number" min="0" value="1" required disabled></label>
      </div>`);
  };

  function batchRule(fields, width) {
    const kind = fields.tumblerRule?.value || 'none';
    const item = (f, value = '1') => ({ factorId: f.id, op: '=', value });
    if (kind === 'none') return { total: 2 ** width, allows: () => true };
    if (kind === 'sequential' || kind === 'adjacent') {
      // A prefix of ones forbids 01; isolated ones forbid 11.
      const first = kind === 'sequential' ? '0' : '1';
      let total = width + 1;
      if (kind === 'adjacent') {
        let previous = 1;
        total = 2;
        for (let i = 2; i <= width; i++) [previous, total] = [total, previous + total];
      }
      return {
        total, allows: bits => !bits.includes(first + '1'),
        buildRules: factors => factors.slice(1).map((f, i) => ({
          id: ns.uid('c'), items: [item(factors[i], first), item(f)]
        }))
      };
    }
    const k = fields.tumblerK.valueAsNumber;
    const minMatches = kind === 'max' ? 0 : k;
    const maxMatches = kind === 'range' ? fields.tumblerMax.valueAsNumber : kind === 'min' ? width : k;
    if (![minMatches, maxMatches].every(n => Number.isInteger(n) && n >= 0 && n <= width) || minMatches > maxMatches) return null;
    // Sum binomial coefficients without visiting the individual modes.
    let total = 0, combinations = 1;
    for (let n = 0; n <= maxMatches; n++) {
      if (n >= minMatches) total += combinations;
      combinations = combinations * (width - n) / (n + 1);
    }
    return {
      total,
      allows(bits) {
        const n = bits.split('1').length - 1;
        return n >= minMatches && n <= maxMatches;
      },
      buildRules: factors => [{ id: ns.uid('c'), items: factors.map(f => item(f)), minMatches, maxMatches }]
    };
  }

  ns.tumblerPreview = function (form) {
    const { tumblerName: name, tumblerStart: start, tumblerCount: count } = form.elements;
    const table = document.getElementById('modeTable');
    const preview = document.getElementById('modePreview');
    const summary = document.getElementById('modeCount');
    const show = document.getElementById('showModes');
    const prev = document.getElementById('prevModes');
    const next = document.getElementById('nextModes');
    const error = document.getElementById('factorError');
    const pageSize = 32;
    let width, offset, confirmed, rule;
    const excluded = new Set();

    function names() {
      return Array.from({ length: width }, (_, i) => name.value.trim() + (start.valueAsNumber + i));
    }

    function manualExclusions() {
      return new Set([...excluded].filter(rule.allows));
    }

    function updateSummary() {
      const total = 2 ** width;
      const allowed = rule.total - manualExclusions().size;
      summary.textContent = ns.tr(`Разрешено ${allowed} из ${total}. Исключено: ${total - allowed}.`, `Allowed ${allowed} of ${total}. Excluded: ${total - allowed}.`);
      error.textContent = allowed ? '' : ns.tr('Оставьте хотя бы один допустимый режим.', 'Keep at least one allowed mode.');
    }

    function render() {
      error.textContent = '';
      table.replaceChildren();
      preview.hidden = show.hidden = true;
      summary.textContent = '';
      rule = null;
      const { tumblerRule: kind, tumblerK: k, tumblerMax: max } = form.elements;
      if (kind) {
        k.parentElement.hidden = k.disabled = !['exact', 'min', 'max', 'range'].includes(kind.value);
        max.parentElement.hidden = max.disabled = kind.value !== 'range';
        k.max = max.max = count.value;
        document.getElementById('tumblerKLabel').textContent = max.disabled ? 'K' : ns.tr('Минимум', 'Minimum');
      }
      if (!count.validity.valid || !start.validity.valid || !name.value.trim()) return;
      if (width !== count.valueAsNumber) {
        width = count.valueAsNumber;
        excluded.clear();
        offset = 0;
        confirmed = false;
      }
      rule = batchRule(form.elements, width);
      if (!rule) {
        error.textContent = ns.tr(`Укажите целые числа от 0 до ${width}. Минимум не должен превышать максимум.`,
          `Enter integers from 0 to ${width}. The minimum must not exceed the maximum.`);
        return;
      }
      updateSummary();
      const total = 2 ** width;
      if (width > 5 && !confirmed) {
        summary.textContent += ns.tr(` Показать по ${pageSize} на странице?`, ` Show ${pageSize} per page?`);
        show.hidden = false;
        return;
      }
      preview.hidden = false;
      const head = table.createTHead().insertRow();
      for (const text of [ns.tr('Разрешён', 'Allowed'), ...names()]) {
        const th = document.createElement('th');
        th.textContent = text;
        head.appendChild(th);
      }
      const body = table.createTBody();
      const end = Math.min(total, offset + pageSize);
      for (let i = offset; i < end; i++) {
        const bits = i.toString(2).padStart(width, '0');
        const row = body.insertRow();
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.value = bits;
        check.setAttribute('aria-label', ns.tr('Разрешить ', 'Allow ') + bits);
        check.disabled = !rule.allows(bits);
        check.checked = !check.disabled && !excluded.has(bits);
        check.onchange = () => {
          if (check.checked) excluded.delete(bits);
          else excluded.add(bits);
          updateSummary();
        };
        row.onclick = e => { if (e.target !== check) check.click(); };
        row.insertCell().appendChild(check);
        for (const bit of bits) row.insertCell().textContent = bit;
      }
      table.parentElement.scrollTop = 0;
      document.getElementById('modePager').hidden = total <= pageSize;
      document.getElementById('modePage').textContent = ns.tr(`${offset + 1}–${end} из ${total}`, `${offset + 1}–${end} of ${total}`);
      prev.disabled = offset === 0;
      next.disabled = end === total;
    }

    show.onclick = () => { confirmed = true; render(); };
    prev.onclick = () => { offset -= pageSize; render(); };
    next.onclick = () => { offset += pageSize; render(); };
    form.elements.tumblerFields.addEventListener('input', e => {
      if (!table.contains(e.target)) render();
    });
    return {
      reset() { width = null; render(); },
      options() {
        if (!name.value.trim()) {
          error.textContent = ns.tr('Укажите имя тумблера.', 'Enter the tumbler name.');
          return null;
        }
        if (!rule) return null;
        const manual = manualExclusions();
        if (manual.size === rule.total) return null;
        return { names: names(), excluded: manual, buildRules: rule.buildRules };
      }
    };
  };
})(window.App);
