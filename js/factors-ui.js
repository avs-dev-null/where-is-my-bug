window.App = window.App || {};

(function (ns) {
  function bindInsertion(container, handleSelector, items, onChange) {
    let source = null;
    let left, right;

    function clearEdges() {
      left?.classList.remove('insert-after');
      right?.classList.remove('insert-before');
      left = right = null;
    }

    function finish() {
      clearEdges();
      source?.classList.remove('dragging');
      source = null;
    }

    // Учитываем промежутки и переносы строк сетки и flex-контейнера.
    function insertionIndex(e) {
      let best = Infinity;
      let index = 0;
      Array.from(container.children).forEach((child, i) => {
        const r = child.getBoundingClientRect();
        const dx = Math.max(r.left - e.clientX, e.clientX - r.right, 0);
        const dy = Math.max(r.top - e.clientY, e.clientY - r.bottom, 0);
        const distance = dx * dx + dy * dy;
        if (distance < best) {
          best = distance;
          index = e.clientX < r.left + r.width / 2 ? i : i + 1;
        }
      });
      return index;
    }

    container.ondragstart = e => {
      if (!e.target.matches(handleSelector)) return;
      source = e.target.parentElement;
      source.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-planner-move', handleSelector);
    };
    container.ondragover = e => {
      if (!source) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const index = insertionIndex(e);
      clearEdges();
      left = container.children[index - 1];
      right = container.children[index];
      if (left === source || right === source) return;
      left?.classList.add('insert-after');
      right?.classList.add('insert-before');
    };
    container.ondragleave = e => {
      if (!container.contains(e.relatedTarget)) clearEdges();
    };
    container.ondragend = finish;
    container.ondrop = e => {
      if (!source) return;
      e.preventDefault();
      const from = Array.prototype.indexOf.call(container.children, source);
      const boundary = insertionIndex(e);
      const to = boundary > from ? boundary - 1 : boundary;
      finish();
      if (from < 0 || from === to) return;
      const [item] = items.splice(from, 1);
      items.splice(to, 0, item);
      onChange('reorder');
    };
  }

  function parseSemicolonValues(raw) {
    return raw
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)
      .map(text => {
        if (text.startsWith('~')) {
          return { text: text.slice(1).trim() || '~', neg: true };
        }
        return { text, neg: false };
      });
  }

  function renderFactors(onUpdate) {
    const grid = document.getElementById('factorsGrid');
    if (!grid) return;
    grid.innerHTML = '';
    bindInsertion(grid, '.drag-handle', ns.state.factors, onUpdate);

    if (!ns.state.factors.length) {
      grid.innerHTML = ns.tr('<div class="hint-inline">Список факторов пуст. Нажмите <strong>«+ Добавить фактор»</strong>, <strong>«+ N-тумблер»</strong> или <strong>«+ Значения с шагом»</strong>.</div>',
        '<div class="hint-inline">The factor list is empty. Click <strong>«+ Add factor»</strong>, <strong>«+ N-tumbler»</strong> or <strong>«+ Values with step»</strong>.</div>');
      return;
    }

    ns.state.factors.forEach((factor, fIdx) => {
      const card = document.createElement('div');
      card.className = 'factor-card' + (factor.critical ? ' critical' : '');
      card.dataset.fidx = fIdx;

      // Левая сетчатая грань для перетаскивания фактора
      const handle = document.createElement('div');
      handle.className = 'drag-handle';
      handle.title = ns.tr('Перетащите, чтобы изменить порядок факторов', 'Drag to change the order of factors');
      handle.draggable = true;

      // Шапка карточки: Имя, Вес (float), Кнопка ⚡, Удалить
      const header = document.createElement('div');
      header.className = 'factor-header';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'factor-name';
      nameInput.dataset.focus = 'name';
      nameInput.value = factor.name;
      nameInput.placeholder = ns.tr('Название фактора', 'Factor name');
      nameInput.addEventListener('change', () => {
        factor.name = nameInput.value.trim() || (ns.tr('Фактор ', 'Factor ') + (fIdx + 1));
        onUpdate(false);
      });

      const weightBox = document.createElement('label');
      weightBox.className = 'weight-box';
      weightBox.title = ns.tr('Вес (сложность) переключения фактора для взвешенного кода Грэя', 'Weight (difficulty) of switching the factor for the weighted Gray code');
      weightBox.innerHTML = ns.tr('<span>Вес:</span>', '<span>Weight:</span>');

      const weightInput = document.createElement('input');
      weightInput.type = 'number';
      weightInput.step = '1';
      weightInput.min = '1';
      weightInput.dataset.focus = 'weight';
      weightInput.value = Math.round(factor.weight) || 1;
      weightInput.addEventListener('change', () => {
        const val = parseInt(weightInput.value, 10);
        factor.weight = isNaN(val) || val < 1 ? 1 : val;
        weightInput.value = factor.weight;
        onUpdate(true);
      });
      weightBox.appendChild(weightInput);

      const boltBtn = document.createElement('button');
      boltBtn.type = 'button';
      boltBtn.className = 'bolt-btn' + (factor.critical ? ' active' : '');
      boltBtn.textContent = '⚡';
      boltBtn.title = ns.tr('Критичный фактор: 100% покрытие сочетаний среди отмеченных ⚡', 'Critical factor: 100% combination coverage among the ones marked ⚡');
      boltBtn.addEventListener('click', () => {
        factor.critical = !factor.critical;
        onUpdate(true);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = '✕';
      delBtn.title = ns.tr('Удалить фактор', 'Delete factor');
      delBtn.addEventListener('click', () => {
        ns.state.factors.splice(fIdx, 1);
        removeDependentTests(factor.id);
        ns.state.constraints = ns.state.constraints.filter(c =>
          c.items.every(it => ns.state.factors.some(f => f.id === it.factorId))
        );
        onUpdate(true);
      });

      header.append(nameInput, weightBox, boltBtn, delBtn);
      // Значения фактора (chips с Drag-and-Drop)
      const valuesWrap = document.createElement('div');
      valuesWrap.className = 'values-wrap';
      bindInsertion(valuesWrap, '.val-drag-handle', factor.values, onUpdate);

      factor.values.forEach((valObj, vIdx) => {
        const chip = document.createElement('div');
        chip.className = 'value-chip' + (valObj.neg ? ' negative' : '');

        const vHandle = document.createElement('div');
        vHandle.className = 'val-drag-handle';
        vHandle.title = ns.tr('Перетащите для изменения порядка значений', 'Drag to change the order of values');
        vHandle.draggable = true;

        const vInput = document.createElement('input');
        vInput.type = 'text';
        vInput.dataset.focus = 'value:' + vIdx;
        vInput.value = valObj.text;
        vInput.addEventListener('change', () => {
          const oldText = valObj.text;
          const nextText = vInput.value.trim() || oldText;
          valObj.text = nextText;
          ns.state.constraints.concat(ns.state.mustInclude || []).forEach(c => {
            c.items.forEach(it => {
              if (it.factorId === factor.id && it.value === oldText) {
                it.value = nextText;
              }
            });
          });
          onUpdate(true);
        });

        const negBtn = document.createElement('button');
        negBtn.type = 'button';
        negBtn.className = 'chip-action' + (valObj.neg ? ' neg-active' : '');
        negBtn.textContent = '~';
        negBtn.title = ns.tr('Аварийное/негативное значение (не более 1 такого на строку)', 'Fault/negative value (no more than 1 per row)');
        negBtn.addEventListener('click', () => {
          valObj.neg = !valObj.neg;
          onUpdate(true);
        });

        const remValBtn = document.createElement('button');
        remValBtn.type = 'button';
        remValBtn.className = 'chip-action';
        remValBtn.textContent = '×';
        remValBtn.title = ns.tr('Удалить значение', 'Delete value');
        remValBtn.addEventListener('click', () => {
          factor.values.splice(vIdx, 1);
          if (!factor.values.some(v => v.text === valObj.text)) {
            removeDependentTests(factor.id, valObj.text);
          }
          onUpdate(true);
        });

        chip.append(vHandle, negBtn, vInput, remValBtn);
        valuesWrap.appendChild(chip);
      });

      // Быстрое добавление через ";" с сохранением фокуса по Enter
      const addBox = document.createElement('div');
      addBox.className = 'add-val-box';

      const addInput = document.createElement('input');
      addInput.type = 'text';
      addInput.placeholder = ns.tr('Добавить через ; (напр. 10; 20; ~99)', 'Add separated by ; (e.g. 10; 20; ~99)');
      addInput.dataset.factorId = factor.id;
      addInput.dataset.focus = 'add';

      const commitNewValues = (keepFocus) => {
        const parsed = parseSemicolonValues(addInput.value);
        if (!parsed.length) return;
        const apply = () => {
          parsed.forEach(p => {
            if (!factor.values.some(existing => existing.text === p.text)) {
              factor.values.push(p);
            }
          });
          addInput.value = '';
          onUpdate(true);
          if (keepFocus) {
            const nextEl = document.querySelector(`.add-val-box input[data-factor-id="${factor.id}"]`);
            if (nextEl) nextEl.focus();
          }
        };
        // Первые значения включают фактор в план: ключи строк меняются, поэтому спрашиваем.
        if (!factor.values.length) ns.factorsUI.confirmAddFactors([factor], apply, parsed);
        else apply();
      };

      addInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitNewValues(true);
        }
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-sm';
      addBtn.textContent = '+';
      addBtn.addEventListener('click', () => commitNewValues(true));

      addBox.append(addInput, addBtn);
      card.append(handle, header, valuesWrap, addBox);

      // Обход по Tab внутри карточки: имя → вес → значения → поле добавления.
      // На краях отдаём переход браузеру (к соседней карточке).
      card.addEventListener('keydown', e => {
        if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
        const order = [nameInput, weightInput, ...valuesWrap.querySelectorAll('.value-chip input'), addInput];
        const index = order.indexOf(e.target);
        if (index === -1) return;
        const target = order[index + (e.shiftKey ? -1 : 1)];
        if (!target) return;
        e.preventDefault();
        // change при потере фокуса может перерисовать карточку — ищем поле заново.
        const wanted = target.dataset.focus;
        e.target.blur();
        const fresh = grid.children[fIdx];
        if (!fresh) return;
        const map = { name: '.factor-name', weight: '.weight-box input', add: '.add-val-box input' };
        const selector = map[wanted] || `.value-chip input[data-focus="${wanted}"]`;
        fresh.querySelector(selector)?.focus();
      });
      grid.appendChild(card);
    });
  }
  function renderConstraints(onUpdate) {
    const list = document.getElementById('constraintsList');
    if (!list) return;
    list.innerHTML = '';

    if (!ns.state.constraints.length) {
      list.innerHTML = ns.tr('<span class="hint-inline">Ограничений нет. Нажмите «+ Добавить правило», чтобы исключить невозможные комбинации факторов.</span>',
        '<span class="hint-inline">There are no constraints. Click «+ Add rule» to exclude impossible factor combinations.</span>');
      return;
    }

    ns.state.constraints.forEach((c, cIdx) => {
      const row = document.createElement('div');
      row.className = 'constraint-item';
      if (c.minMatches != null) {
        const names = c.items.map(item => ns.state.factors.find(f => f.id === item.factorId)?.name);
        const count = c.minMatches === c.maxMatches ? ns.tr(`ровно ${c.minMatches}`, `exactly ${c.minMatches}`) : ns.tr(`от ${c.minMatches} до ${c.maxMatches}`, `from ${c.minMatches} to ${c.maxMatches}`);
        row.append(ns.tr(`Включено ${count} из ${names.length}: ${names.join(', ')}`, `Enabled ${count} of ${names.length}: ${names.join(', ')}`));
        const remove = document.createElement('button');
        remove.className = 'btn btn-danger btn-sm';
        remove.textContent = ns.tr('Удалить', 'Delete');
        remove.onclick = () => { ns.state.constraints.splice(cIdx, 1); onUpdate(true); };
        row.append(remove);
        list.append(row);
        return;
      }
      row.innerHTML = ns.tr('<strong>Исключить, если:</strong>', '<strong>Exclude if:</strong>');

      c.items.forEach((item, itemIdx) => {
        if (itemIdx > 0) {
          const andSpan = document.createElement('span');
          andSpan.textContent = ns.tr(' И ', ' AND ');
          andSpan.style.fontWeight = '600';
          row.appendChild(andSpan);
        }

        const fSelect = document.createElement('select');
        ns.state.factors.forEach(f => {
          const opt = document.createElement('option');
          opt.value = f.id;
          opt.textContent = f.name;
          if (f.id === item.factorId) opt.selected = true;
          fSelect.appendChild(opt);
        });

        const currentFactor = ns.state.factors.find(f => f.id === item.factorId) || ns.state.factors[0];
        if (currentFactor) item.factorId = currentFactor.id;

        const vSelect = document.createElement('select');
        if (currentFactor) {
          if (!currentFactor.values.some(v => v.text === item.value)) {
            item.value = currentFactor.values[0].text;
          }
          currentFactor.values.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v.text;
            opt.textContent = v.text;
            if (v.text === item.value) opt.selected = true;
            vSelect.appendChild(opt);
          });
        }

        fSelect.addEventListener('change', () => {
          item.factorId = fSelect.value;
          const nf = ns.state.factors.find(f => f.id === item.factorId);
          item.value = nf && nf.values.length ? nf.values[0].text : '';
          onUpdate(true);
        });

        vSelect.addEventListener('change', () => {
          item.value = vSelect.value;
          onUpdate(true);
        });

        const opSelect = document.createElement('select');
        opSelect.style.fontWeight = '600';
        opSelect.title = ns.tr('Оператор сравнения (числа сравниваются математически, строки — по порядку значений)', 'Comparison operator (numbers are compared mathematically, strings by the order of values)');
        ['=', '!=', '<', '>', '<=', '>='].forEach(opSymbol => {
          const opt = document.createElement('option');
          opt.value = opSymbol;
          opt.textContent = opSymbol;
          if ((item.op || '=') === opSymbol) opt.selected = true;
          opSelect.appendChild(opt);
        });
        opSelect.addEventListener('change', () => {
          item.op = opSelect.value;
          onUpdate(true);
        });

        row.append(fSelect, opSelect, vSelect);
      });

      const addTermBtn = document.createElement('button');
      addTermBtn.type = 'button';
      addTermBtn.className = 'btn btn-sm';
      addTermBtn.textContent = ns.tr('+ И', '+ AND');
      addTermBtn.title = ns.tr('Добавить условие в правило', 'Add a condition to the rule');
      addTermBtn.disabled = c.items.length >= ns.state.factors.length;
      addTermBtn.addEventListener('click', () => {
        const usedIds = new Set(c.items.map(i => i.factorId));
        const nextF = ns.state.factors.find(f => !usedIds.has(f.id)) || ns.state.factors[0];
        if (nextF) {
          c.items.push({ factorId: nextF.id, value: nextF.values[0].text });
          onUpdate(true);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = ns.tr('Удалить', 'Delete');
      delBtn.addEventListener('click', () => {
        ns.state.constraints.splice(cIdx, 1);
        onUpdate(true);
      });

      row.append(addTermBtn, delBtn);
      list.appendChild(row);
    });
  }

  function removeDependentTests(factorId, value) {
    // Снятие одного условия могло бы расширить тест с режимом «все».
    ns.state.mustInclude = (ns.state.mustInclude || []).filter(test =>
      !test.items.some(it => it.factorId === factorId && (value === undefined || it.value === value))
    );
  }

  function renderMustInclude(onChange, conflicts = []) {
    const list = document.getElementById('mustIncludeList');
    const add = document.getElementById('btnAddMustInclude');
    if (!list || !add) return;
    const { factors } = ns.state;
    const tests = ns.state.mustInclude ||= [];
    const first = factors.find(f => f.values.length);
    add.disabled = !first;
    add.title = first ? '' : ns.tr('Добавьте фактор со значениями', 'Add a factor with values');
    add.onclick = () => {
      if (!first) return;
      tests.push({
        id: ns.uid('must'),
        items: [{ factorId: first.id, value: first.values[0].text }],
        mode: 'one'
      });
      onChange(true);
    };

    list.replaceChildren();
    tests.forEach((test, index) => {
      const row = document.createElement('div');
      row.className = 'constraint-item must-include-item';
      function field(title) {
        const label = document.createElement('label');
        const select = document.createElement('select');
        label.append(title, select);
        row.appendChild(label);
        return select;
      }

      factors.forEach(factor => {
        const item = test.items.find(it => it.factorId === factor.id);
        const select = field(factor.name);
        const any = new Option(ns.tr('Любое', 'Any'), '');
        any.disabled = !!item && test.items.length === 1;
        select.add(any);
        factor.values.forEach(v => select.add(new Option(v.text, v.text)));
        select.value = item ? item.value : '';
        select.onchange = () => {
          if (!select.value) {
            test.items = test.items.filter(it => it !== item);
          } else if (item) {
            item.value = select.value;
          } else {
            test.items.push({ factorId: factor.id, value: select.value });
          }
          onChange(true);
        };
      });

      const mode = field(ns.tr('Дополнения', 'Completions'));
      mode.add(new Option(ns.tr('Одно допустимое', 'One allowed'), 'one'));
      mode.add(new Option(ns.tr('Все допустимые', 'All allowed'), 'all'));
      mode.value = test.mode;
      mode.disabled = test.items.length === factors.length;
      mode.onchange = () => {
        test.mode = mode.value;
        onChange(true);
      };
      if (conflicts.includes(test.id)) {
        row.classList.add('conflict');
        row.append(ns.tr('Конфликт: нет допустимой комбинации', 'Conflict: no allowed combination'));
      }
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-danger btn-sm';
      del.textContent = '✕';
      del.title = ns.tr('Удалить обязательный тест', 'Delete the mandatory test');
      del.onclick = () => {
        tests.splice(index, 1);
        onChange(true);
      };
      row.appendChild(del);
      list.appendChild(row);
    });
  }

  function renderColumnsConfig(onUpdate) {
    const cfg = ns.state.columnsConfig;
    const statusBar = document.getElementById('resultStatusConfig');
    const resultBulk = document.getElementById('resultBulkActions');
    const statsBar = document.getElementById('statsConfigGrid');
    const statsBulk = document.getElementById('statsBulkActions');
    const customList = document.getElementById('customColsList');

    if (statusBar) {
      statusBar.innerHTML = '';
      if (resultBulk) resultBulk.innerHTML = '';
      statusBar.style.marginTop = cfg.showResult ? '12px' : '0';
      if (cfg.showResult) {
        const okLbl = cfg.resultOkLabel || 'OK';
        const failLbl = cfg.resultFailLabel || 'FAIL';
        const skipLbl = cfg.resultSkipLabel || '-';

        const fields = [
          { label: ns.tr('Имя колонки статуса', 'Status column name'), key: 'resultColName', def: ns.tr('Статус', 'Status') },
          { label: ns.tr('Имя корректного результата', 'Name of the correct result'), key: 'resultOkLabel', def: 'OK' },
          { label: ns.tr('Имя некорректного результата', 'Name of the incorrect result'), key: 'resultFailLabel', def: 'FAIL' },
          { label: ns.tr('Имя пропущенного результата', 'Name of the skipped result'), key: 'resultSkipLabel', def: '-' }
        ];

        fields.forEach(f => {
          const box = document.createElement('label');
          box.className = 'status-field';
          const title = document.createElement('span');
          title.textContent = f.label;
          const inp = document.createElement('input');
          inp.type = 'text';
          inp.value = cfg[f.key] != null ? cfg[f.key] : f.def;
          inp.addEventListener('change', () => {
            const oldVal = cfg[f.key];
            const nextVal = inp.value.trim() || f.def;
            cfg[f.key] = nextVal;
            if (f.key !== 'resultColName' && oldVal && oldVal !== nextVal) {
              Object.values(ns.state.rowData).forEach(rec => {
                if (rec && rec.result === oldVal) rec.result = nextVal;
              });
            }
            onUpdate(false);
          });
          box.append(title, inp);
          statusBar.appendChild(box);
        });

        // Динамические кнопки массовой установки статуса для всех строк таблицы

        const applyBulkResult = (targetVal) => {
          const factors = ns.state.factors;
          ns.state.currentRows.forEach(rowIndices => {
            const key = ns.tableUI.getRowKey(rowIndices, factors);
            if (!ns.state.rowData[key]) {
              ns.state.rowData[key] = { result: '', repro: '', total: '', comment: '', link: '', custom: [] };
            }
            ns.state.rowData[key].result = targetVal;
          });
          onUpdate(false);
        };

        if (resultBulk) {
          const swap = document.createElement('button');
          swap.type = 'button';
          swap.id = 'btnSwapResults';
          swap.className = 'btn btn-sm';
          swap.textContent = ns.tr(`Поменять местами ${okLbl} ↔ ${failLbl}`, `Swap ${okLbl} ↔ ${failLbl}`);
          swap.title = ns.tr('Только статусы текущего плана. Счётчики и пропуски не меняются.', 'Only the statuses of the current plan. Counters and skips are unchanged.');
          swap.disabled = new Set([okLbl, failLbl, skipLbl]).size !== 3;
          swap.onclick = () => {
            for (const row of ns.state.currentRows) {
              const rec = ns.state.rowData[ns.getRowKey(row, ns.state.factors)];
              if (rec?.result === okLbl) rec.result = failLbl;
              else if (rec?.result === failLbl) rec.result = okLbl;
            }
            onUpdate(false);
          };
          resultBulk.appendChild(swap);
          [
            { label: ns.tr(`Установить все в ${okLbl}`, `Set all to ${okLbl}`), val: okLbl },
            { label: ns.tr(`Установить все в ${failLbl}`, `Set all to ${failLbl}`), val: failLbl },
            { label: ns.tr(`Установить все в ${skipLbl}`, `Set all to ${skipLbl}`), val: skipLbl },
            { label: ns.tr('Снять все', 'Clear all'), val: '' }
          ].forEach(item => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-sm';
            btn.textContent = item.label;
            btn.addEventListener('click', () => applyBulkResult(item.val));
            resultBulk.appendChild(btn);
          });
        }
      }
    }

    if (statsBar) {
      statsBar.innerHTML = '';
      if (statsBulk) statsBulk.replaceChildren(document.getElementById('sampleOptions'));
      statsBar.style.marginTop = cfg.showStats ? '12px' : '0';
      if (cfg.showStats) {
        const reproColName = cfg.statsReproColName || ns.tr('Воспроизвелось', 'Reproduced');
        const totalColName = cfg.statsTotalColName || ns.tr('Попыток', 'Attempts');

        const boxRepro = document.createElement('label');
        boxRepro.className = 'status-field';
        boxRepro.innerHTML = ns.tr('<span>Имя колонки воспроизведений</span>', '<span>Name of the reproductions column</span>');
        const inpRepro = document.createElement('input');
        inpRepro.type = 'text';
        inpRepro.value = reproColName;
        inpRepro.addEventListener('change', () => {
          cfg.statsReproColName = inpRepro.value.trim() || ns.tr('Воспроизвелось', 'Reproduced');
          onUpdate(false);
        });
        boxRepro.appendChild(inpRepro);

        const boxTotal = document.createElement('label');
        boxTotal.className = 'status-field';
        boxTotal.innerHTML = ns.tr('<span>Имя колонки попыток</span>', '<span>Name of the attempts column</span>');
        const inpTotal = document.createElement('input');
        inpTotal.type = 'text';
        inpTotal.value = totalColName;
        inpTotal.addEventListener('change', () => {
          cfg.statsTotalColName = inpTotal.value.trim() || ns.tr('Попыток', 'Attempts');
          onUpdate(false);
        });
        boxTotal.appendChild(inpTotal);

        const boxAlpha = document.createElement('label');
        boxAlpha.className = 'status-field';
        boxAlpha.innerHTML = ns.tr('<span>Уровень значимости (α)</span>', '<span>Significance level (α)</span>');
        const inpAlpha = document.createElement('input');
        inpAlpha.type = 'number';
        inpAlpha.step = '0.01';
        inpAlpha.min = '0.0001';
        inpAlpha.max = '0.5';
        inpAlpha.value = cfg.alpha != null ? cfg.alpha : 0.05;
        inpAlpha.addEventListener('change', () => {
          const v = parseFloat(inpAlpha.value);
          cfg.alpha = isNaN(v) || v <= 0 || v >= 1 ? 0.05 : v;
          inpAlpha.value = cfg.alpha;
          onUpdate(false);
        });
        boxAlpha.appendChild(inpAlpha);

        statsBar.append(boxRepro, boxTotal, boxAlpha);

        // Динамические кнопки массового заполнения счётчиков

        const applyBulkStat = (fieldKey, colTitle, defaultHint) => {
          const raw = prompt(ns.tr(`Введите значение для колонки «${colTitle}» во всех строках:`, `Enter the value for the «${colTitle}» column in all rows:`), defaultHint);
          if (raw === null) return;
          const num = parseInt(raw.trim(), 10);
          if (isNaN(num) || num < 0) return;
          const factors = ns.state.factors;
          ns.state.currentRows.forEach(rowIndices => {
            const key = ns.tableUI.getRowKey(rowIndices, factors);
            if (!ns.state.rowData[key]) {
              ns.state.rowData[key] = { result: '', repro: '', total: '', comment: '', link: '', custom: [] };
            }
            ns.state.rowData[key][fieldKey] = String(num);
          });
          onUpdate(false);
        };

        const exportWrap = document.createElement('label');
        exportWrap.className = 'toggle-chip';

        const chkExportStats = document.createElement('input');
        chkExportStats.type = 'checkbox';
        chkExportStats.checked = cfg.exportStatsInTable === true;
        chkExportStats.addEventListener('change', () => {
          cfg.exportStatsInTable = chkExportStats.checked;
          onUpdate(false);
        });
        exportWrap.append(chkExportStats, document.createTextNode(ns.tr(' Добавить колонку расчёта отклонений', ' Add a deviation calculation column')));
        if (statsBulk) {
          const btnAllRepro = document.createElement('button');
          btnAllRepro.type = 'button';
          btnAllRepro.className = 'btn btn-sm';
          btnAllRepro.textContent = ns.tr(`Установить все «${reproColName}» = ...`, `Set all «${reproColName}» = ...`);
          btnAllRepro.addEventListener('click', () => applyBulkStat('repro', reproColName, '0'));

          const btnAllTotal = document.createElement('button');
          btnAllTotal.type = 'button';
          btnAllTotal.className = 'btn btn-sm';
          btnAllTotal.textContent = ns.tr(`Установить все «${totalColName}» = ...`, `Set all «${totalColName}» = ...`);
          btnAllTotal.addEventListener('click', () => applyBulkStat('total', totalColName, '100'));

          statsBulk.prepend(exportWrap);
          statsBulk.append(btnAllRepro, btnAllTotal);
        }
      }
    }

    if (customList) {
      customList.textContent = cfg.customCols.length ? ns.tr('Доп. колонки:', 'Extra columns:') : '';
      cfg.customCols.forEach((colName, idx) => {
        const chip = document.createElement('div');
        chip.className = 'toggle-chip';

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = colName;
        inp.style.width = '120px';
        inp.style.padding = '2px 5px';
        inp.addEventListener('change', () => {
          cfg.customCols[idx] = inp.value.trim() || (ns.tr('Колонка ', 'Column ') + (idx + 1));
          onUpdate(false);
        });

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'chip-action';
        del.textContent = '×';
        del.addEventListener('click', () => {
          cfg.customCols.splice(idx, 1);
          onUpdate(false);
        });

        chip.append(inp, del);
        customList.appendChild(chip);
      });
    }
  }


  // Генератор N-тумблеров (до 4)
  function addNTumblers({ names, excluded, buildRules }, onUpdate) {
    const factors = names.map(name => ({
      id: ns.uid('sw'), name, weight: 1, critical: false,
      values: [{ text: '0', neg: false }, { text: '1', neg: false }]
    }));
    ns.state.factors.push(...factors);
    if (buildRules) ns.state.constraints.push(...buildRules(factors));
    for (const bits of excluded) {
      ns.state.constraints.push({
        id: ns.uid('c'),
        items: factors.map((f, i) => ({ factorId: f.id, op: '=', value: bits[i] }))
      });
    }
    onUpdate(true);
  }

  // Генератор значений с шагом (Старт; Конец; Шаг)
  function addRangeFactor(name, start, end, step, onUpdate) {
    const s = parseFloat(start);
    const e = parseFloat(end);
    const st = Math.abs(parseFloat(step));
    if (![s, e, st].every(Number.isFinite) || st < 0.0001 || Math.abs(e - s) / st >= 100 - 1e-9) return false;

    const values = [];
    const dir = e >= s ? 1 : -1;
    let cur = s;
    let guard = 0;

    while ((dir === 1 ? cur <= e + 1e-9 : cur >= e - 1e-9) && guard < 100) {
      const rounded = Math.round(cur * 10000) / 10000;
      if (!Number.isFinite(rounded) || values.at(-1)?.text === String(rounded)) return false;
      values.push({ text: String(rounded), neg: false });
      cur += dir * st;
      guard++;
    }
    if (!values.length) return false;

    ns.state.factors.push({
      id: ns.uid('rng'),
      name: (name || '').trim() || (ns.tr('Параметр ', 'Parameter ') + (ns.state.factors.length + 1)),
      weight: 5.0,
      critical: false,
      values
    });
    onUpdate(true);
    return true;
  }

  // Добавление фактора пересобирает план, а ключ строки содержит все факторы, поэтому
  // прежние результаты перестают совпадать со строками. Спрашиваем заранее и, при желании,
  // переносим их на выбранный уровень нового фактора.
  function migrateRecords(factor, value) {
    ns.prepareRecords();
    const records = ns.state.rowData;
    const others = ns.state.factors.filter(f => f.id !== factor.id);
    for (const [key, rec] of Object.entries(records)) {
      if (!key.startsWith('v2:') || !ns.hasRecordData(rec)) continue;
      let pairs;
      try { pairs = JSON.parse(key.slice(3)); } catch (e) { continue; }
      if (!Array.isArray(pairs) || pairs.length !== others.length) continue;
      const ids = pairs.map(pair => pair[0]);
      if (ids.includes(factor.id) || !others.every(f => ids.includes(f.id))) continue;
      const next = pairs.concat([[factor.id, value.id]])
        .sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
      const moved = 'v2:' + JSON.stringify(next);
      if (!ns.hasRecordData(records[moved])) records[moved] = rec;
      delete records[key];
    }
  }

  function confirmAddFactors(added, apply, pending = []) {
    const filled = Object.values(ns.state.rowData || {}).filter(rec => ns.hasRecordData(rec));
    const single = added.length === 1 ? added[0] : null;
    const values = (single && single.values.length) ? single.values : (single ? pending : []);
    // Пока у фактора нет значений, ключи строк не меняются — спрашивать нечего.
    if (!filled.length || !values.length) return apply();
    const dialog = document.createElement('dialog');
    dialog.className = 'rule-dialog';
    dialog.setAttribute('aria-labelledby', 'factorMigrateTitle');
    dialog.innerHTML = `
      <h2 id="factorMigrateTitle">${ns.tr('Новый фактор и заполненные результаты', 'New factor and filled results')}</h2>
      <p>${ns.tr('Заполнено строк: ', 'Filled rows: ')}<strong>${filled.length}</strong>${ns.tr('. После добавления фактора план пересобирается, и прежние результаты перестанут совпадать со строками, пока фактор включён. Данные не удаляются.', '. After the factor is added the plan is rebuilt, and the previous results will no longer match the rows while the factor is enabled. The data is not deleted.')}</p>
      <label>${ns.tr('Перенести их на уровень нового фактора', 'Move them to a level of the new factor')}<select id="factorMigrateValue"></select></label>
      <div class="rule-actions">
        <button type="button" class="btn" id="factorMigrateCancel">${ns.tr('Отмена', 'Cancel')}</button>
        <button type="button" class="btn" id="factorMigrateKeep">${ns.tr('Оставить без переноса', 'Keep without moving')}</button>
        <button type="button" class="btn btn-primary" id="factorMigrateMove">${ns.tr('Перенести', 'Move')}</button>
      </div>`;
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    const select = dialog.querySelector('#factorMigrateValue');
    values.forEach(value => select.add(new Option(value.text, value.id || value.text)));
    dialog.querySelector('#factorMigrateCancel').onclick = () => dialog.close();
    dialog.querySelector('#factorMigrateKeep').onclick = () => { dialog.close(); apply(); };
    dialog.querySelector('#factorMigrateMove').onclick = () => {
      const index = select.selectedIndex;
      dialog.close();
      apply();
      const value = single.values[index] || values[index];
      if (value?.id) {
        migrateRecords(single, value);
        ns.refresh(true);
      }
    };
    dialog.showModal();
  }

  ns.factorsUI = {
    renderFactors,
    renderConstraints,
    renderMustInclude,
    renderColumnsConfig,
    addNTumblers,
    addRangeFactor,
    confirmAddFactors,
    migrateRecords
  };
})(window.App);
