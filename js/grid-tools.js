(function (ns) {
  'use strict';

  let table, bar, search, status, count;
  let rows = [], visible = [], labels = [], preset, data;
  let anchor, active, dragging = false;
  const changed = new Map();
  const cellOf = target => target.closest('td[data-field]');
  const editor = td => td.querySelector('input, textarea') || td;
  const cell = p => visible[p.r]?.cells[p.c];
  const point = td => ({ r: Number(td.parentNode.dataset.gridIndex), c: Number(td.dataset.gridCol) });
  const same = (a, b) => a && b && a.r === b.r && a.c === b.c;

  function read(td) {
    const field = editor(td);
    return field === td ? ns.state.rowData[td.parentNode.dataset.rowKey].result || '' : field.value;
  }

  function bounds(a, b) {
    return { top: Math.min(a.r, b.r), bottom: Math.max(a.r, b.r),
      left: Math.min(a.c, b.c), right: Math.max(a.c, b.c) };
  }

  function each(rect, fn) {
    for (let r = rect.top; r <= rect.bottom; r++) {
      for (let c = rect.left; c <= rect.right; c++) fn(visible[r].cells[c], r, c);
    }
  }

  function select(a, b = a, focus = false) {
    if (active) {
      each(bounds(anchor, active), td => td.classList.remove('grid-selected'));
      cell(active).classList.remove('grid-active');
    }
    anchor = a;
    active = b;
    if (!b) return;
    each(bounds(a, b), td => td.classList.add('grid-selected'));
    const td = cell(b);
    td.classList.add('grid-active');
    if (focus) {
      const input = editor(td);
      input.focus();
      input.select?.();
    }
  }

  // Поиск с масками: * — любая последовательность, ? — один символ.
  // Без масок работает обычное вхождение подстроки.
  function searchMatcher(query) {
    if (!query) return () => true;
    if (!query.includes('*') && !query.includes('?')) {
      return text => text.includes(query);
    }
    const escaped = query.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    const pattern = new RegExp(escaped, 'i');
    return text => pattern.test(text);
  }

  function filter() {
    select(null);
    const query = search.value.trim().toLowerCase();
    const matches = searchMatcher(query);
    const mode = status.value;
    visible = [];
    for (const row of rows) {
      const { tr, cells } = row;
      const result = ns.state.rowData[tr.dataset.rowKey].result || '';
      const match = !mode || (mode === 'empty' ? !result : result === labels[Number(mode)]);
      const kind = bar.querySelector('#gridKind').value;
      if ((kind === 'anomaly' && !tr.matches('.row-stat-high,.row-stat-low') && !tr.querySelector('.sample-alert')) ||
          (kind === 'negative' && !tr.querySelector('.cell-negative')) ||
          (kind === 'required' && !row.required)) {
        tr.hidden = true;
        continue;
      }
      tr.hidden = !match || !matches(row.text);
      if (!tr.hidden) {
        tr.dataset.gridIndex = visible.length;
        visible.push(row);
      }
    }
    count.textContent = ns.tr(`Показано: ${visible.length} из ${rows.length}`, `Shown: ${visible.length} of ${rows.length}`);
  }

  function render() {
    if (!bar) return;
    anchor = active = null;
    dragging = false;
    const cfg = ns.state.columnsConfig;
    labels = [cfg.resultOkLabel || 'OK', cfg.resultFailLabel || 'FAIL', cfg.resultSkipLabel || '-'];
    const mode = status.value;
    status.replaceChildren(new Option(ns.tr('Все статусы', 'All statuses'), ''), new Option(ns.tr('Без статуса', 'No status'), 'empty'),
      ...labels.map((label, i) => new Option(label, i)));
    status.disabled = !cfg.showResult;
    status.value = cfg.showResult ? mode : '';
    if (preset !== ns.activePreset || data !== ns.state.rowData) {
      preset = ns.activePreset;
      data = ns.state.rowData;
      changed.clear();
      search.value = status.value = bar.querySelector('#gridKind').value = '';
    }
    const axes = new Map(ns.state.factors.map((f, i) => [f.id, i]));
    rows = Array.from(table.querySelectorAll('tbody tr[data-row-key]'), (tr, index) => {
      const cells = Array.from(tr.querySelectorAll('td[data-field]'));
      cells.forEach((td, i) => {
        td.dataset.gridCol = i;
        if (changed.get(tr.dataset.rowKey)?.has(td.dataset.field)) td.classList.add('grid-changed');
      });
      const factors = Array.from(tr.cells).slice(0, ns.state.factors.length + 1)
        .map(td => td.textContent).join(' ').toLowerCase();
      // Конкатенация данных строки для поиска: настройки и значения всех ячеек.
      const text = (factors + ' ' + cells.map(td => read(td)).join(' ')).toLowerCase();
      const required = ns.state.mustInclude.some(rule => rule.items.every(item => {
        const col = axes.get(item.factorId);
        return ns.state.factors[col]?.values[ns.state.currentRows[index][col]]?.text === item.value;
      }));
      return { tr, cells, factors, text, required };
    });
    filter();
  }

  function mark(td) {
    const key = td.parentNode.dataset.rowKey;
    if (!changed.has(key)) changed.set(key, new Set());
    changed.get(key).add(td.dataset.field);
    td.classList.add('grid-changed');
  }

  function normalize(field, value) {
    const text = value.trim();
    if (field === 'result') {
      if (!text) return '';
      const key = text.toLowerCase();
      const exact = labels.find(label => label.toLowerCase() === key);
      if (exact) return exact;
      return labels[['ok|ок|1|+|да', 'fail|ошибка|2|нет', 'skip|пропуск|3|-'].findIndex(group => group.split('|').includes(key))];
    }
    if (field === 'repro' || field === 'total') {
      if (!text) return '';
      if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) return undefined;
      return text;
    }
    return field === 'samples' ? value : value.replace(/[\r\n]/g, ' ');
  }

  // The refresh owns the single save. Never dispatch a change event per cell.
  function apply(rect, source, clipped = false) {
    let edits = 0, invalid = 0;
    const first = { r: rect.top, c: rect.left };
    const last = { r: rect.bottom, c: rect.right };
    const startKey = visible[first.r].tr.dataset.rowKey;
    const endKey = visible[last.r].tr.dataset.rowKey;
    each(rect, (td, r, c) => {
      const raw = source(r, c);
      if (raw === undefined) return;
      const field = td.dataset.field;
      const value = normalize(field, raw);
      if (value === undefined) { invalid++; return; }
      const record = ns.state.rowData[td.parentNode.dataset.rowKey];
      const custom = field.startsWith('custom:');
      const target = custom ? (record.custom ||= []) : record;
      const key = custom ? Number(field.slice(7)) : field;
      if ((target[key] ?? '') === value && read(td) === value) return;
      target[key] = value;
      mark(td);
      edits++;
    });
    if (edits) {
      ns.refresh(false);
      first.r = visible.findIndex(row => row.tr.dataset.rowKey === startKey);
      last.r = visible.findIndex(row => row.tr.dataset.rowKey === endKey);
    }
    if (cell(first) && cell(last)) select(first, last, true);
    if (invalid || clipped) ns.toast(ns.tr(`Изменено: ${edits}. Некорректных значений: ${invalid}.` + (clipped ? ' Данные за границами таблицы пропущены.' : ''),
      `Changed: ${edits}. Invalid values: ${invalid}.` + (clipped ? ' Data beyond the table was skipped.' : '')));
  }

  // Excel quotes fields containing line breaks, tabs or doubled quotes.
  function parseTSV(text) {
    const matrix = [[]];
    let value = '', quoted = false;
    text = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"' && quoted) {
        if (text[i + 1] === '"') { value += ch; i++; }
        else quoted = false;
      } else if (ch === '"' && !value) quoted = true;
      else if (!quoted && (ch === '\t' || ch === '\n')) {
        matrix.at(-1).push(value);
        value = '';
        if (ch === '\n') matrix.push([]);
      } else value += ch;
    }
    if (quoted) return null;
    matrix.at(-1).push(value);
    return matrix;
  }

  function paste(e) {
    const td = cellOf(e.target);
    if (!td || !e.clipboardData) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    if (!active) select(point(td));
    // Текстовые заметки принимают переносы строк как есть — как Excel в одной ячейке.
    const note = td.dataset.field === 'samples' || /^(comment|link|custom:)/.test(td.dataset.field);
    if (same(anchor, active) && note && !text.includes('\t')) return;
    e.preventDefault();
    const matrix = parseTSV(text);
    if (!matrix) return ns.toast(ns.tr('Незакрытая кавычка при вставке.', 'Unclosed quote while pasting.'));
    const rect = bounds(anchor, active);
    const width = matrix.reduce((n, row) => Math.max(n, row.length), 0);
    if (matrix.length === 1 && width === 1) return apply(rect, () => matrix[0][0]);
    rect.bottom = Math.min(visible.length - 1, rect.top + matrix.length - 1);
    rect.right = Math.min(visible[0].cells.length - 1, rect.left + width - 1);
    apply(rect, (r, c) => matrix[r - rect.top][c - rect.left],
      rect.bottom + 1 < rect.top + matrix.length || rect.right + 1 < rect.left + width);
  }

  function copy(e) {
    if (!active || !e.clipboardData || !cellOf(e.target)) return;
    if (same(anchor, active) && e.target.selectionStart !== e.target.selectionEnd) return;
    const lines = [];
    each(bounds(anchor, active), (td, r, c) => {
      if (c === Math.min(anchor.c, active.c)) lines.push([]);
      const text = read(td);
      lines.at(-1).push(/["\t\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text);
    });
    e.preventDefault();
    e.clipboardData.setData('text/plain', lines.map(line => line.join('\t')).join('\r\n'));
  }

  function keydown(e) {
    const td = cellOf(e.target);
    if (!td || e.isComposing || e.defaultPrevented) return;
    if (!active) select(point(td));
    const { key, shiftKey: shift } = e;
    const ctrl = e.ctrlKey || e.metaKey;
    const rect = bounds(anchor, active);
    const single = same(anchor, active);
    const lastCol = visible[0].cells.length - 1;
    const lastRow = visible.length - 1;
    if (ctrl && e.code === 'KeyD') {
      e.preventDefault();
      const from = rect.top === rect.bottom ? rect.top - 1 : rect.top;
      if (from < 0) return;
      return apply(rect, (r, c) => r === from ? undefined : read(visible[from].cells[c]));
    }
    if (ctrl && e.code === 'KeyA' && (!single || e.target === td || shift)) {
      e.preventDefault();
      return select({ r: 0, c: 0 }, { r: lastRow, c: lastCol }, true);
    }
    if (key === 'Escape') {
      e.preventDefault();
      return select(active);
    }
    if (key === 'Delete' || (key === 'Backspace' && (!single || td.dataset.field === 'result'))) {
      e.preventDefault();
      return apply(rect, () => '');
    }
    if (/^[123]$/.test(key) && (e.altKey || td.dataset.field === 'result')) {
      if (visible[0].cells[0].dataset.field !== 'result') return;
      e.preventDefault();
      rect.left = rect.right = 0;
      return apply(rect, () => labels[Number(key) - 1]);
    }
    if (e.altKey) return;
    if (single && e.target.matches('textarea') && !ctrl && key !== 'Tab') {
      // Enter всегда добавляет строку, а по уже многострочному полю стрелки ходят по тексту.
      // Однострочное поле ведёт себя как обычный ввод: стрелки из краёв уходят в таблицу.
      if (key === 'Enter' || e.target.value.includes('\n')) return;
    }
    let { r, c } = active;
    const extend = shift && key.startsWith('Arrow');
    switch (key) {
      case 'ArrowUp': r = ctrl ? 0 : r - 1; break;
      case 'ArrowDown': r = ctrl ? lastRow : r + 1; break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const right = key === 'ArrowRight';
        if (single && !ctrl && !shift && e.target.matches('input[type=text], textarea') &&
            e.target.selectionStart === e.target.selectionEnd &&
            e.target.selectionStart !== (right ? e.target.value.length : 0)) return;
        c = ctrl ? (right ? lastCol : 0) : c + (right ? 1 : -1);
        break;
      }
      case 'Enter':
        if (e.target.matches('button')) return;
        r += shift ? -1 : 1;
        break;
      case 'Tab':
        c += shift ? -1 : 1;
        if (c > lastCol) { r++; c = 0; }
        if (c < 0) { r--; c = lastCol; }
        if (r < 0 || r > lastRow) return;
        break;
      default: return;
    }
    e.preventDefault();
    const next = { r: Math.max(0, Math.min(lastRow, r)), c: Math.max(0, Math.min(lastCol, c)) };
    const start = extend ? anchor : next;
    // Blurring an edited counter can synchronously rebuild the entire table.
    if (!same(next, active)) e.target.blur();
    if (cell(start) && cell(next)) select(start, next, true);
  }

  function barMarkup() {
    return `<input type="search" aria-label="${ns.tr('Поиск по таблице', 'Search the table')}" placeholder="${ns.tr('Поиск по таблице', 'Search the table')}">
      <select aria-label="${ns.tr('Фильтр по статусу', 'Filter by status')}"></select>
      <select id="gridKind" aria-label="${ns.tr('Тип строки', 'Row type')}"><option value="">${ns.tr('Все строки', 'All rows')}</option><option value="anomaly">${ns.tr('Подсвеченные аномалии', 'Highlighted anomalies')}</option><option value="negative">${ns.tr('Аварийные значения', 'Fault values')}</option><option value="required">${ns.tr('Обязательные проверки', 'Mandatory checks')}</option></select>
      <div id="gridActions" class="btn-group"><button type="button" class="btn btn-sm">${ns.tr('Сбросить фильтры', 'Reset filters')}</button></div><output></output>
      <label><input type="checkbox" id="gridSwitches" checked>${ns.tr('Переключения факторов', 'Factor switches')}</label>
      <label><input type="checkbox" id="gridHighlight">${ns.tr('Подсветить правки', 'Highlight edits')}</label>
      <details><summary aria-controls="gridHelp">${ns.tr('Клавиши таблицы', 'Table shortcuts')}</summary></details>
      <div id="gridHelp" class="grid-help">
      ${ns.tr('Shift + щелчок или стрелки — выделить диапазон. Ctrl+Shift+A — все видимые ячейки.', 'Shift + click or the arrows — select a range. Ctrl+Shift+A — all visible cells.')}
      ${ns.tr('Ctrl+C / Ctrl+V — копировать / вставить из Excel. Ctrl+D — заполнить вниз. Delete — очистить.', 'Ctrl+C / Ctrl+V — copy / paste from Excel. Ctrl+D — fill down. Delete — clear.')}
      ${ns.tr('Tab — вправо, Enter — вниз, с Shift — обратно. Esc — снять выделение диапазона.', 'Tab — right, Enter — down, with Shift — back. Esc — clear the range selection.')}
      ${ns.tr('1 / 2 / 3 — выбрать статус по порядку кнопок, с Alt — из любой колонки.', '1 / 2 / 3 — pick a status in button order, with Alt — from any column.')}
      ${ns.tr('Фильтры не меняют расчёты и экспорт.', 'Filters do not change the calculations or the export.')}</div>`;
  }

  function wireBar() {
    search = bar.querySelector('input');
    status = bar.querySelector('select');
    count = bar.querySelector('output');
    const kind = bar.querySelector('#gridKind');
    search.oninput = status.onchange = kind.onchange = filter;
    bar.querySelector('button').onclick = () => { search.value = status.value = kind.value = ''; filter(); };
    const highlight = bar.querySelector('#gridHighlight');
    const switches = bar.querySelector('#gridSwitches');
    highlight.checked = table.classList.contains('grid-highlight');
    switches.checked = !table.classList.contains('grid-no-switches');
    highlight.onchange = e => table.classList.toggle('grid-highlight', e.target.checked);
    switches.onchange = e => table.classList.toggle('grid-no-switches', !e.target.checked);
  }

  function init() {
    if (bar) return;
    table = document.getElementById('planTable');
    if (!table) return;
    bar = document.createElement('div');
    bar.id = 'gridTools';
    bar.innerHTML = barMarkup();
    (table.closest('.table-wrapper') || table).before(bar);
    wireBar();
    table.addEventListener('focusin', e => {
      const td = cellOf(e.target);
      if (td && !same(active, point(td))) select(point(td));
    });
    table.addEventListener('mousedown', e => {
      const td = cellOf(e.target);
      if (!td || e.button !== 0) return;
      if (anchor && e.shiftKey) {
        e.preventDefault();
        select(anchor, point(td), true);
      } else {
        select(point(td));
        dragging = !e.target.closest('button');
        if (td === e.target) editor(td).focus();
      }
    });
    table.addEventListener('mouseover', e => {
      const td = cellOf(e.target);
      if (td && dragging && e.buttons === 1 && !same(active, point(td))) select(anchor, point(td));
    });
    document.addEventListener('mouseup', () => { dragging = false; });
    table.addEventListener('click', e => {
      const td = cellOf(e.target);
      if (!td) return;
      if (e.shiftKey && active) { e.stopPropagation(); return; }
      const button = e.target.closest('.res-opt-btn');
      if (button) {
        e.stopPropagation();
        const p = point(td);
        const value = read(td) === button.textContent ? '' : button.textContent;
        apply(bounds(p, p), () => value);
      }
    }, true);
    table.addEventListener('input', e => {
      const td = cellOf(e.target);
      if (td) mark(td);
    });
    table.addEventListener('keydown', keydown);
    table.addEventListener('paste', paste);
    table.addEventListener('copy', copy);
  }

  ns.gridTools = { init, render, relabel() {
    if (!bar) return;
    const open = bar.querySelector('details')?.open;
    bar.innerHTML = barMarkup();
    if (open) bar.querySelector('details').open = true;
    wireBar();
    render();
  }, updateAlerts() {
    if (bar?.querySelector('#gridKind').value === 'anomaly') filter();
  } };
})(window.App);
