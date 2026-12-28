(function (App) {
  'use strict';

  const templates = {
    'Да / Нет': ['Да', 'Нет'],
    'Включение': ['Вкл', 'Выкл'],
    'Двоичный': ['0', '1'],
    'Логический': ['true', 'false'],
    'Уровень': ['Низкий', 'Средний', 'Высокий'],
    'Режим': ['Авто', 'Ручной', 'Выкл'],
    'Размер': ['XS', 'S', 'M', 'L', 'XL'],
    'Браузер': ['Chrome', 'Firefox', 'Safari', 'Edge'],
    'ОС': ['Windows', 'Linux', 'macOS', 'Android', 'iOS'],
    'Сеть': ['Wi-Fi', '4G', '5G', '~Нет связи'],
    'Ввод': ['Допустимый', '~Пустой', '~Неверный формат', '~Слишком длинный']
  };

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  // Quoted spreadsheet cells may contain tabs, line breaks and doubled quotes.
  function records(text, tsv) {
    const rows = [];
    let row = [], cell = '', quoted = false, closed = false;
    text = text.replace(/\r\n?/g, '\n') + '\n';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += c; i++; }
        else { quoted = false; closed = true; }
      } else if (c === '\n' || (tsv ? c === '\t' : row.length ? ',;'.includes(c) : c === ':')) {
        row.push(cell.trim());
        cell = '';
        closed = false;
        if (c === '\n') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else if (!tsv && !row.length && !cell.trim() && c === '#') {
        i = text.indexOf('\n', i) - 1;
      } else if (c === '"' && !closed && (!cell.trim() || (!tsv && cell.trim() === '~'))) {
        quoted = true;
      } else {
        check(!closed || !c.trim(), App.tr('После кавычек нужен разделитель.', 'A separator is required after the quotes.'));
        cell += c;
      }
    }
    check(!quoted, App.tr('Не закрыты двойные кавычки.', 'Unclosed double quotes.'));
    return rows;
  }

  function parse(text, tsv, transpose) {
    check(text.length <= 100000, App.tr('Вставьте не более 100 000 символов.', 'Paste no more than 100 000 characters.'));
    let rows = records(text, tsv);
    if (tsv && !transpose) {
      const columns = [];
      rows.forEach((row, i) => row.forEach((cell, j) => {
        if (!cell) return;
        if (!columns[j]) columns[j] = [rows[0][j]];
        if (i) columns[j].push(cell);
      }));
      rows = columns.filter(Boolean);
    }
    check(rows.length, App.tr('Введите хотя бы один фактор.', 'Enter at least one factor.'));
    return rows.map(([name, ...cells], i) => {
      const where = App.tr(`${tsv && !transpose ? 'Столбец' : 'Строка'} ${i + 1}`, `${tsv && !transpose ? 'Column' : 'Row'} ${i + 1}`);
      check(name, `${where}: ` + App.tr('укажите имя фактора.', 'specify the factor name.'));
      check(tsv || cells.length, `${where}: ` + App.tr('после имени нужно двоеточие.', 'a colon is required after the name.'));
      const values = cells.filter(Boolean).map(cell => {
        const neg = cell.startsWith('~');
        const text = neg ? cell.slice(1).trim() : cell;
        check(text, `${where}: ` + App.tr('после ~ нужно значение.', 'a value is required after ~.'));
        return { text, neg };
      });
      check(values.length, `${where}: ` + App.tr('нет значений.', 'there are no values.'));
      return { name, values };
    });
  }

  const fields = {
    start: [App.tr('Начало', 'Start'), 1], end: [App.tr('Конец', 'End'), 10], step: [App.tr('Шаг', 'Step'), 1], count: [App.tr('Число точек', 'Number of points'), 5],
    ratio: [App.tr('Множитель', 'Multiplier'), 2], center: [App.tr('Номинал', 'Nominal'), 100], delta: [App.tr('Отклонение ±', 'Deviation ±'), 1],
    percent: [App.tr('Отклонение ±, %', 'Deviation ±, %'), 10], base: [App.tr('Основание', 'Base'), 2], exponent: [App.tr('Первая степень', 'First power'), 0]
  };
  const sequences = {
    linear: [App.tr('Линейная · по шагу', 'Linear · by step'), 'start end step'],
    geometric: [App.tr('Геометрическая прогрессия', 'Geometric progression'), 'start ratio count'],
    even: [App.tr('Равномерная · по числу точек', 'Uniform · by number of points'), 'start end count'],
    nominal: [App.tr('Номинал ± отклонение', 'Nominal ± deviation'), 'center delta'],
    percent: [App.tr('Номинал ± процент', 'Nominal ± percent'), 'center percent'],
    boundaries: [App.tr('Границы и соседи', 'Bounds and neighbors'), 'start end delta'],
    powers: [App.tr('Степени основания', 'Powers of the base'), 'base exponent count'],
    log: [App.tr('Логарифмическая шкала', 'Logarithmic scale'), 'start end count']
  };

  function generate(kind, params) {
    const { start, end, step, count, ratio, center, delta, percent, base, exponent } = params;
    if (count !== undefined) check(Number.isInteger(count) && count >= 2 && count <= 100,
      App.tr('Число точек — целое от 2 до 100.', 'Number of points must be an integer from 2 to 100.'));
    const series = fn => Array.from({ length: count }, (_, i) => fn(i));
    let numbers;
    switch (kind) {
      case 'linear': {
        check(step !== 0 && start !== end, App.tr('Задайте разные границы и ненулевой шаг.', 'Set different bounds and a nonzero step.'));
        const steps = Math.floor(Math.abs((end - start) / step) + 1e-10);
        check(steps < 100, App.tr('Допустимо не более 100 значений.', 'At most 100 values are allowed.'));
        check(steps > 0, App.tr('Шаг больше диапазона.', 'The step is larger than the range.'));
        numbers = Array.from({ length: steps + 1 }, (_, i) => start + Math.sign(end - start) * Math.abs(step) * i);
        break;
      }
      case 'geometric':
        check(start && ratio > 0 && ratio !== 1, App.tr('Начало не равно нулю, множитель положительный и не равен 1.', 'The start is nonzero, the multiplier is positive and not equal to 1.'));
        numbers = series(i => start * ratio ** i);
        break;
      case 'even':
      case 'log': {
        check(start !== end, App.tr('Границы должны различаться.', 'The bounds must differ.'));
        const log = kind === 'log';
        check(!log || (start > 0 && end > 0), App.tr('Для логарифмов нужны положительные границы.', 'Logarithms require positive bounds.'));
        const a = log ? Math.log(start) : start, b = log ? Math.log(end) : end;
        numbers = series(i => {
          if (!i || i === count - 1) return i ? end : start;
          const x = a + (b - a) * i / (count - 1);
          return log ? Math.exp(x) : x;
        });
        break;
      }
      case 'nominal':
      case 'percent': {
        const d = kind === 'percent' ? Math.abs(center) * percent / 100 : delta;
        check(d > 0, App.tr('Отклонение должно быть положительным.', 'The deviation must be positive.'));
        numbers = [center - d, center, center + d];
        break;
      }
      case 'boundaries':
        check(start < end && delta > 0, App.tr('Начало должно быть меньше конца, отклонение — больше нуля.', 'The start must be less than the end, and the deviation — greater than zero.'));
        numbers = [start - delta, start, start + delta, end - delta, end, end + delta].sort((a, b) => a - b);
        break;
      case 'powers':
        check(base > 0 && base !== 1 && Number.isInteger(exponent), App.tr('Нужно положительное основание ≠ 1 и целая степень.', 'A positive base ≠ 1 and an integer power are required.'));
        numbers = series(i => base ** (exponent + i));
        break;
    }
    const result = numbers.map(n => {
      check(Number.isFinite(n), App.tr('Число вне допустимого диапазона.', 'The number is outside the allowed range.'));
      return String(Number(n.toPrecision(12)));
    });
    check(kind === 'boundaries' || new Set(result).size === result.length, App.tr('Значения совпадают при точности 12 значащих цифр.', 'The values coincide at 12 significant digits of precision.'));
    return result;
  }

  // Copy only changed axes; existing levels retain their IDs, flags and records.
  function plan(input, mode, dedup) {
    const factors = mode === 'replace' ? [] : App.state.factors.slice();
    const key = name => name.trim().toLowerCase();
    const names = new Map(), changed = new Map();
    factors.forEach((f, i) => names.set(key(f.name), names.has(key(f.name)) ? -1 : i));
    let skipped = 0;
    for (const { name, values } of input) {
      let label = name, index = mode === 'merge' ? names.get(key(name)) : undefined;
      check(index !== -1, App.tr(`Несколько факторов «${name}». Перейдите к добавлению или уточните имя.`, `Several factors «${name}». Switch to adding or clarify the name.`));
      if (index === undefined) {
        for (let n = 2; names.has(key(label)); n++) label = `${name} (${n})`;
        index = factors.length;
        names.set(key(label), index);
        factors.push({ name: label, weight: 5, critical: false, values: [] });
      }
      if (!changed.has(index)) {
        const old = factors[index];
        factors[index] = { ...old, values: old.values.slice() };
        changed.set(index, new Set(old.values.map(v => v.text)));
      }
      const seen = changed.get(index);
      for (const v of values) {
        if (dedup && seen.has(v.text)) { skipped++; continue; }
        seen.add(v.text);
        factors[index].values.push(v);
        check(factors[index].values.length <= 100, App.tr(`«${name}»: допустимо до 100 значений.`, `«${name}»: up to 100 values are allowed.`));
      }
      check(changed.size <= 100, App.tr('За один раз можно ввести до 100 факторов.', 'At most 100 factors can be entered at once.'));
    }
    return { factors, affected: Array.from(changed.keys(), i => factors[i]), skipped };
  }

  function init() {
    if (document.getElementById('btnInputTools')) return;
    const button = document.createElement('button');
    button.id = 'btnInputTools';
    button.type = 'button';
    button.className = 'btn btn-sm';
    button.textContent = App.tr('+ Быстрый ввод', '+ Quick input');
    document.getElementById('btnAddRange').before(button);
    const dialog = document.createElement('dialog');
    dialog.id = 'inputTools';
    dialog.setAttribute('aria-labelledby', 'itTitle');
    dialog.innerHTML = `<form>
      <h2 id="itTitle">${App.tr('Быстрый ввод факторов', 'Quick factor input')}</h2>
      <div class="it-row">
        <label>${App.tr('Источник', 'Source')}<select name="source">
          <option value="auto">${App.tr('Текст / таблица · авто', 'Text / table · auto')}</option><option value="pict">${App.tr('Текст PICT', 'PICT text')}</option>
          <option value="tsv">${App.tr('Excel / LibreOffice (TSV)', 'Excel / LibreOffice (TSV)')}</option><option value="template">${App.tr('Типовые значения', 'Typical values')}</option>
          <option value="sequence">${App.tr('Числовой ряд', 'Number sequence')}</option>
        </select></label>
        <label>${App.tr('Действие', 'Action')}<select name="mode"><option value="append">${App.tr('Добавить новые факторы', 'Add new factors')}</option>
          <option value="merge">${App.tr('Объединить по имени', 'Merge by name')}</option><option value="replace">${App.tr('Заменить все факторы', 'Replace all factors')}</option></select></label>
      </div>
      <section id="itPaste">
        <textarea name="data" rows="6" aria-label="${App.tr('Факторы и значения', 'Factors and values')}" spellcheck="false" placeholder="${App.tr('Цвет: Красный, Синий, ~Неизвестный&#10;Размер: S, M, L', 'Color: Red, Blue, ~Unknown&#10;Size: S, M, L')}"></textarea>
        <small id="itSyntax">${App.tr('Имя: значение, значение. Разделители — запятая или точка с запятой. В кавычках: «&quot;1,5&quot;». ~ — негативное значение. # в начале строки — комментарий.', 'Name: value, value. Separators — a comma or a semicolon. In quotes: «&quot;1,5&quot;». ~ — a negative value. # at the start of a line — a comment.')}</small>
        <label id="itTranspose"><input type="checkbox" name="transpose"> ${App.tr('Транспонировать (имена в первом столбце, а не в первой строке)', 'Transpose (names in the first column, not the first row)')}</label>
      </section>
      <section id="itBuild">
        <div class="it-row"><label>${App.tr('Имя фактора', 'Factor name')}<input name="factor" placeholder="${App.tr('Например, Давление', 'For example, Pressure')}"></label>
          <label id="itTemplates">${App.tr('Шаблон', 'Template')}<select name="template"></select></label>
          <label id="itSequences">${App.tr('Последовательность', 'Sequence')}<select name="sequence"></select></label>
        </div>
        <div class="it-row" id="itNumbers"></div>
      </section>
      <label><input type="checkbox" name="dedup" checked> ${App.tr('Пропускать повторы значений (по тексту, сохранять первое)', 'Skip duplicate values (by text, keep the first)')}</label>
      <small id="itHint"></small>
      <strong>${App.tr('Предпросмотр · изменяемые факторы', 'Preview · changed factors')}</strong>
      <pre id="itPreview"></pre><div id="itStatus" role="status"></div>
      <div class="it-actions"><button type="button" class="btn" name="cancel">${App.tr('Отмена', 'Cancel')}</button>
        <button type="submit" class="btn btn-primary">${App.tr('Применить', 'Apply')}</button></div>
    </form>`;
    document.body.append(dialog);
    const $ = id => dialog.querySelector('#it' + id);
    const form = dialog.querySelector('form'), f = form.elements;
    const submit = form.querySelector('[type=submit]');
    const templateLabels = {
      'Да / Нет': 'Yes / No', 'Включение': 'On / Off', 'Двоичный': 'Binary', 'Логический': 'Boolean',
      'Уровень': 'Level', 'Режим': 'Mode', 'Размер': 'Size', 'Браузер': 'Browser', 'ОС': 'OS',
      'Сеть': 'Network', 'Ввод': 'Input'
    };
    for (const name of Object.keys(templates)) f.template.add(new Option(App.tr(name, templateLabels[name]), name));
    for (const [kind, [title]] of Object.entries(sequences)) f.sequence.add(new Option(title, kind));
    for (const [name, [title, value]] of Object.entries(fields)) {
      const label = document.createElement('label'), input = document.createElement('input');
      input.name = name;
      input.defaultValue = value;
      input.inputMode = 'decimal';
      label.append(title, input);
      $('Numbers').append(label);
    }

    function preview() {
      const source = f.source.value, mode = f.mode.value;
      const seq = source === 'sequence', build = seq || source === 'template';
      const tsv = source === 'tsv' || (source === 'auto' && f.data.value.includes('\t'));
      $('Paste').hidden = build;
      $('Build').hidden = !build;
      $('Templates').hidden = seq;
      $('Sequences').hidden = $('Numbers').hidden = !seq;
      $('Syntax').hidden = tsv;
      $('Transpose').hidden = !tsv;
      $('Hint').textContent = {
        append: App.tr('При совпадении имён к новому имени добавится номер.', 'When names coincide, a number is appended to the new name.'),
        merge: App.tr('Имена сравниваются без учёта регистра. Существующие значения остаются.', 'Names are compared case-insensitively. Existing values are kept.'),
        replace: App.tr('Будут удалены прежние факторы, ограничения, обязательные тесты и результаты.', 'Previous factors, constraints, mandatory tests and results will be deleted.')
      }[mode];
      $('Hint').classList.toggle('it-warning', mode === 'replace');
      const active = sequences[f.sequence.value][1].split(' ');
      for (const name of Object.keys(fields)) f[name].parentElement.hidden = !active.includes(name);
      try {
        let input;
        if (build) {
          const params = {};
          if (seq) for (const name of active) {
            const raw = f[name].value.trim().replace(',', '.');
            check(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) && Number.isFinite(+raw),
              App.tr(`«${fields[name][0]}»: введите число.`, `«${fields[name][0]}»: enter a number.`));
            params[name] = +raw;
          }
          const cells = seq ? generate(f.sequence.value, params) : templates[f.template.value];
          const name = f.factor.value.trim() || (seq ? App.tr('Параметр', 'Parameter') : f.template.value);
          f.factor.placeholder = name;
          input = [{ name, values: cells.map(s => ({ text: s.replace(/^~/, ''), neg: s.startsWith('~') })) }];
        } else input = parse(f.data.value, tsv, f.transpose.checked);
        const result = plan(input, mode, f.dedup.checked);
        $('Preview').textContent = result.affected.map(axis => `${axis.name} (${axis.values.length}): ` +
          axis.values.map(v => (v.neg ? '~' : '') + (/[",;\n\t]/.test(v.text) ? JSON.stringify(v.text) : v.text)).join(', ')).join('\n');
        $('Status').textContent = App.tr(`Факторов в плане: ${result.factors.length}. Пропущено повторов: ${result.skipped}.`,
          `Factors in the plan: ${result.factors.length}. Duplicates skipped: ${result.skipped}.`);
        $('Status').classList.remove('it-warning');
        submit.disabled = false;
        return result;
      } catch (error) {
        $('Preview').textContent = '';
        $('Status').textContent = error.message;
        $('Status').classList.add('it-warning');
        submit.disabled = true;
      }
    }

    button.onclick = () => {
      form.reset();
      preview();
      dialog.showModal();
      f.data.focus();
    };
    f.cancel.onclick = () => dialog.close();
    form.oninput = preview;
    form.onsubmit = event => {
      event.preventDefault();
      const result = preview();
      if (!result) return;
      if (f.mode.value === 'replace') {
        if (!confirm($('Hint').textContent + App.tr(' Продолжить?', ' Continue?'))) return;
        Object.assign(App.state, { constraints: [], mustInclude: [], rowData: {}, currentRows: [] });
      }
      const fresh = result.factors.filter(axis => !App.state.factors.some(f => f.id === axis.id));
      for (const axis of result.affected) if (!axis.id) axis.id = App.uid('f');
      const mode = f.mode.value;
      dialog.close();
      App.factorsUI.confirmAddFactors(mode === 'replace' ? [] : fresh, () => {
        App.state.factors = result.factors;
        App.refresh(true);
        App.toast(App.tr(`Ввод завершён. Факторов в плане: ${result.factors.length}.`, `Input complete. Factors in the plan: ${result.factors.length}.`));
      });
    };
  }

  App.inputTools = { init, relabel() {
    const button = document.getElementById('btnInputTools');
    if (button) button.textContent = App.tr('+ Быстрый ввод', '+ Quick input');
  } };
})(window.App = window.App || {});
