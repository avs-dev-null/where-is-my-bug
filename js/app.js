window.App = window.App || {};

(function (ns) {
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function fallbackCopy(text, okMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(okMsg);
  }

  function copyToClipboard(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(okMsg))
        .catch(() => fallbackCopy(text, okMsg));
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const exampleSelect = document.getElementById('exampleSelect');
  const presetSelect = document.getElementById('presetSelect');

  function syncSelection(value) {
    exampleSelect.value = value.startsWith('builtin:') ? value : '';
    presetSelect.value = value.startsWith('user:') ? value : '';
    // Кнопки работы с пресетами видны, только когда выбран пресет.
    const chosen = presetSelect.value ? 'inline-flex' : 'none';
    document.getElementById('btnDeletePreset').style.display = chosen;
    document.getElementById('btnDeleteAllPresets').style.display = chosen;
  }

  function renderPresetDropdown(selectedValue) {
    const catalog = ns.getExampleCatalog();
    exampleSelect.replaceChildren(new Option(ns.tr('— Выбрать пример —', '— Choose an example —'), ''));

    let exampleNumber = 1;
    for (const { label, keys } of catalog.groups) {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const key of keys) {
        const ex = catalog.examples[key];
        group.appendChild(new Option(`${exampleNumber++}. ${ex.title}`, ns.examplePresetId(key)));
      }
      exampleSelect.appendChild(group);
    }

    const userPresets = ns.getUserPresets();
    presetSelect.disabled = !userPresets.length;
    const placeholder = userPresets.length
      ? ns.tr('— Выбрать пресет —', '— Choose a preset —')
      : ns.tr('— Нет пресетов —', '— No presets —');
    presetSelect.replaceChildren(new Option(placeholder, ''));
    if (userPresets.length) {
      const grpUser = document.createElement('optgroup');
      grpUser.label = ns.tr(`Сохранённые пресеты (${userPresets.length}/1000)`,
        `Saved presets (${userPresets.length}/1000)`);
      userPresets.forEach((p, i) => {
        grpUser.appendChild(new Option(`${i + 1}. ★ ${p.name}`, 'user:' + p.id));
      });
      presetSelect.appendChild(grpUser);
    }
    syncSelection(selectedValue);
  }
  const descriptionField = document.getElementById('experimentDescription');

  function resizeDescription() {
    descriptionField.style.height = 'auto';
    const borders = descriptionField.offsetHeight - descriptionField.clientHeight;
    descriptionField.style.height = (descriptionField.scrollHeight + borders) + 'px';
  }

  function maxNWise() {
    const active = ns.state.factors.filter(f => !f.disabled).length;
    return Math.max(2, Math.min(12, active || 2));
  }

  function syncControlsFromState() {
    descriptionField.value = ns.state.description || '';
    resizeDescription();
    const info = ns.state.caseInfo;
    document.getElementById('exampleDescription').textContent = ns.state.description || '';
    const panel = document.getElementById('exampleInfo');
    panel.hidden = !info;
    if (info) {
      document.getElementById('exampleProblem').textContent = info.problem;
      document.getElementById('exampleInput').textContent = ns.tr('Исходные данные: ', 'Input data: ') + info.input;
      document.getElementById('exampleAnswer').textContent = [info.method, info.truth, info.expected].filter(Boolean).join(' ');
    }
    document.getElementById('btnRestoreExample').hidden = !ns.activePreset.startsWith('builtin:');
    const cardNWise = document.getElementById('cardModeNWise');
    const cardFull = document.getElementById('cardModeFull');
    const nWiseInp = document.getElementById('nWiseValue');
    const sortSel = document.getElementById('sortMode');
    const shuffleBtn = document.getElementById('btnShuffle');
    const descEl = document.getElementById('sortModeDesc');

    if (cardNWise) cardNWise.classList.toggle('active', ns.state.coverageMode === 'nwise');
    if (cardFull) cardFull.classList.toggle('active', ns.state.coverageMode === 'full');
    if (nWiseInp) {
      const maxN = maxNWise();
      nWiseInp.max = String(maxN);
      if (ns.state.nWise > maxN) ns.state.nWise = maxN;
      nWiseInp.value = ns.state.nWise;
    }
    if (sortSel) sortSel.value = ns.state.sortMode;
    if (shuffleBtn) {
      shuffleBtn.style.display = ns.state.sortMode === 'random' ? 'inline-flex' : 'none';
    }

    const sortDescriptions = {
      weighted_gray: ns.tr('Учитывает целочисленные веса факторов: тяжёлые настройки (прошивка, питание, стенд) меняются минимальное число раз.', 'Takes the integer factor weights into account: heavy settings (firmware, power, rig) change the fewest times.'),
      gray: ns.tr('Для полного перебора строит рефлексивный код Грэя (ровно 1 изменение за шаг). Для N-wise выстраивает цепочку с минимальным числом переключений.', 'For full enumeration it builds a reflected Gray code (exactly 1 change per step). For N-wise it builds a chain with the fewest switches.'),
      lex: ns.tr('Классический прямой перебор комбинаций по порядку без минимизации переключений.', 'Classic sequential enumeration of combinations in order without minimizing switches.'),
      random: ns.tr('Случайная перестановка строк эксперимента для исключения систематической погрешности.', 'Random permutation of experiment rows to avoid systematic bias.')
    };
    if (descEl) descEl.textContent = sortDescriptions[ns.state.sortMode] || '';

    const cfg = ns.state.columnsConfig;
    document.getElementById('sampleOptions').hidden = !cfg.showStats;
    const map = {
      chkColResult: cfg.showResult,
      chkColStats: cfg.showStats,
      chkColSamples: cfg.showSamples,
      chkColComment: cfg.showComment,
      chkColLink: cfg.showLink
    };
    Object.entries(map).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el) el.checked = !!val;
    });
  }

  let previousAxes = [];
  let conflicts = [];
  let planError = '';

  function recalculateAndRender(recomputePlan) {
    const factors = ns.state.factors;
    const constraints = ns.state.constraints;

    ns.prepareRecords();
    if (recomputePlan === 'restore') {
      planError = '';
      conflicts = ns.state._lastStats?.conflicts || [];
      previousAxes = factors.map(f => ({ id: f.id, levels: f.values.map(v => v.id) }));
    } else if (recomputePlan || !ns.state.currentRows.length) {
      const full = ns.state.coverageMode === 'full';
      let sorted = [];
      let rawTotal = 0, validTotal = null;
      conflicts = [];
      planError = '';
      try {
        // Keep the existing experimental design when only its presentation changes.
        const preserve = recomputePlan === 'reorder' || recomputePlan === 'append';
        let pinned = ns.getPinnedRows();
        if (preserve && ns.state.currentRows.length) {
          const axes = factors.map(f => {
            const col = previousAxes.findIndex(a => a.id === f.id);
            const indices = new Map(f.values.map((v, i) => [v.id, i]));
            return { col, map: previousAxes[col].levels.map(id => indices.get(id)) };
          });
          pinned = ns.state.currentRows.map(row => axes.map(a => a.map[row[a.col]]));
        }
        const plan = ns.combinatorics.generateNWise(factors, full ? factors.length : ns.state.nWise,
          constraints, ns.state.mustInclude, pinned);
        ({ rawTotal, validTotal, conflicts } = plan);
        if (plan.rows.length > 5000 || plan.rows.length * factors.length > 60000) {
          throw new Error(ns.tr('План слишком велик для таблицы. Уменьшите N, число уровней или область обязательных тестов.', 'The plan is too large for the table. Reduce N, the number of levels, or the scope of the mandatory tests.'));
        }
        sorted = preserve ? plan.rows : ns.combinatorics.sortRows(plan.rows, factors,
          ns.state.sortMode, full && rawTotal > 0 && rawTotal === validTotal);
      } catch (err) {
        planError = err.message;
      }
      previousAxes = factors.map(f => ({ id: f.id, levels: f.values.map(v => v.id) }));
      ns.state.currentRows = sorted;
      ns.state._lastStats = {
        shown: sorted.length, validTotal, rawTotal, conflicts,
        switches: ns.combinatorics.countSwitches(sorted),
        weightCost: ns.combinatorics.totalWeightCost(sorted, factors)
      };
    }

    ns.factorsUI.renderFactors(recalculateAndRender);
    ns.factorTools.render();
    ns.factorsUI.renderConstraints(recalculateAndRender);
    ns.factorsUI.renderMustInclude(recalculateAndRender, conflicts);
    ns.factorsUI.renderColumnsConfig(recalculateAndRender);
    syncControlsFromState();

    ns.tableUI.renderSummary(ns.state._lastStats || {
      shown: ns.state.currentRows.length,
      validTotal: ns.state.currentRows.length,
      rawTotal: ns.state.currentRows.length,
      switches: ns.combinatorics.countSwitches(ns.state.currentRows),
      weightCost: ns.combinatorics.totalWeightCost(ns.state.currentRows, factors)
    });

    if (planError) document.getElementById('summaryBar').textContent = planError;
    else if (ns.state._lastStats?.rawTotal && ns.state._lastStats.validTotal === 0) {
      document.getElementById('summaryBar').textContent = ns.tr('План пуст: ограничения исключают все комбинации.', 'The plan is empty: the constraints exclude all combinations.');
    }
    ns.tableUI.renderTable(ns.state.currentRows, () => {
      ns.saveCurrentState();
      recalculateAndRender(false);
    });

    ns.operator.render();
    ns.analytics.renderAnalytics(ns.state.currentRows);
    ns.saveCurrentState();
  }
  ns.clarify.onAppend = () => recalculateAndRender('append');

  function bindEvents() {
    document.getElementById('btnAddFactor').addEventListener('click', () => {
      const factor = {
        id: ns.uid('f'),
        name: ns.tr('Фактор ', 'Factor ') + (ns.state.factors.length + 1),
        weight: 1,
        critical: false,
        values: []
      };
      ns.factorsUI.confirmAddFactors([factor], () => {
        ns.state.factors.push(factor);
        recalculateAndRender(true);
      });
    });

    document.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return;
      const dialog = e.target.closest?.('dialog');
      if (!dialog) return;
      const form = dialog.querySelector('form');
      const submit = form?.querySelector('[type=submit], button:not([type])');
      if (!submit || submit.disabled) return;
      e.preventDefault();
      if (form.requestSubmit) form.requestSubmit(submit);
      else submit.click();
    });

    // Оглавление слева: переход к разделу без анимации.
    for (const button of document.querySelectorAll('#toc button[data-target]')) {
      button.addEventListener('click', () => {
        const section = document.getElementById(button.dataset.target);
        if (!section) return;
        if (section.classList.contains('folded')) section.querySelector('.section-fold')?.click();
        section.scrollIntoView({ block: 'start' });
        section.focus?.({ preventScroll: true });
      });
    }

    window.addEventListener('resize', resizeDescription);
    descriptionField.oninput = e => {
      resizeDescription();
      ns.state.description = e.target.value;
      document.getElementById('exampleDescription').textContent = ns.state.description;
      ns.saveCurrentState();
    };
    const dialog = document.getElementById('factorDialog');
    const form = document.getElementById('factorForm');
    const error = document.getElementById('factorError');
    const tumblers = ns.tumblerPreview(form);
    function openFactorDialog(range) {
      form.reset();
      error.textContent = '';
      document.getElementById('factorDialogTitle').textContent = range ? ns.tr('Значения с шагом', 'Values with step') : ns.tr('N-тумблер', 'N-tumbler');
      for (const group of form.querySelectorAll('fieldset')) {
        group.disabled = group.hidden = (group.id === 'rangeFields') !== range;
      }
      dialog.classList.toggle('tumbler-dialog', !range);
      if (!range) tumblers.reset();
      dialog.showModal();
      form.querySelector('input:enabled').select();
    }
    document.getElementById('btnAddTumbler').onclick = () => openFactorDialog(false);
    document.getElementById('btnAddRange').onclick = () => openFactorDialog(true);
    document.getElementById('cancelFactor').onclick = () => dialog.close();
    form.onsubmit = e => {
      e.preventDefault();
      const fields = form.elements;
      if (fields.rangeFields.disabled) {
        const options = tumblers.options();
        if (!options) return;
        ns.factorsUI.addNTumblers(options, recalculateAndRender);
      } else if (!ns.factorsUI.addRangeFactor(fields.rangeName.value, fields.rangeStart.value,
        fields.rangeEnd.value, fields.rangeStep.value, recalculateAndRender)) {
        error.textContent = ns.tr('Проверьте диапазон: не более 100 различных значений с точностью до 4 знаков.', 'Check the range: no more than 100 distinct values accurate to 4 digits.');
        return;
      }
      dialog.close();
    };

    document.getElementById('btnAddConstraint').addEventListener('click', () => {
      if (ns.state.factors.length < 2) {
        showToast(ns.tr('Для ограничения нужно минимум 2 фактора', 'A constraint requires at least 2 factors'));
        return;
      }
      const f1 = ns.state.factors[0];
      const f2 = ns.state.factors[1];
      ns.state.constraints.push({
        id: ns.uid('c'),
        items: [
          { factorId: f1.id, op: '=', value: f1.values[0].text },
          { factorId: f2.id, op: '=', value: f2.values[0].text }
        ]
      });
      recalculateAndRender(true);
    });

    const colToggles = [
      ['chkColResult', 'showResult'],
      ['chkColStats', 'showStats'],
      ['chkColSamples', 'showSamples'],
      ['chkColComment', 'showComment'],
      ['chkColLink', 'showLink']
    ];
    colToggles.forEach(([id, prop]) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', e => {
          ns.state.columnsConfig[prop] = e.target.checked;
          recalculateAndRender(false);
        });
      }
    });

    document.getElementById('btnAddCustomCol').addEventListener('click', () => {
      const name = prompt(ns.tr('Название новой колонки:', 'Name of the new column:'), ns.tr('Лог стенда', 'Rig log'));
      if (!name || !name.trim()) return;
      ns.state.columnsConfig.customCols.push(name.trim());
      recalculateAndRender(false);
    });

    document.getElementById('btnClearTable').addEventListener('click', () => {
      if (!confirm(ns.tr('Очистить все результаты, выборки и комментарии, включая скрытые строки? План и факторы сохранятся.', 'Clear all results, samples and comments, including hidden rows? The plan and factors will be kept.'))) return;
      ns.state.rowData = {};
      recalculateAndRender(false);
      showToast(ns.tr('Данные таблицы очищены', 'Table data cleared'));
    });

    document.getElementById('cardModeNWise').addEventListener('click', () => {
      if (ns.state.coverageMode !== 'nwise') {
        ns.state.coverageMode = 'nwise';
        recalculateAndRender(true);
      }
    });

    document.getElementById('cardModeFull').addEventListener('click', () => {
      if (ns.state.coverageMode !== 'full') {
        ns.state.coverageMode = 'full';
        recalculateAndRender(true);
      }
    });

    document.getElementById('nWiseValue').addEventListener('change', e => {
      ns.state.nWise = Math.min(maxNWise(), Math.max(2, parseInt(e.target.value, 10) || 2));
      e.target.value = ns.state.nWise;
      if (ns.state.coverageMode !== 'nwise') {
        ns.state.coverageMode = 'nwise';
      }
      recalculateAndRender(true);
    });

    document.getElementById('sortMode').addEventListener('change', e => {
      ns.state.sortMode = e.target.value;
      recalculateAndRender(true);
    });

    document.getElementById('btnShuffle').addEventListener('click', () => recalculateAndRender(true));
    document.getElementById('btnRunAnalysis').addEventListener('click', () => {
      ns.analytics.renderAnalytics(ns.state.currentRows);
      showToast(ns.tr('Анализ обновлён', 'Analysis refreshed'));
    });
    function changeExperiment(e) {
      const val = e.target.value;
      syncSelection(val);
      if (!val) { ns.activePreset = ''; recalculateAndRender(false); return; }
      document.querySelector('#exampleInfo details').open = false;
      if (location.hash) history.replaceState(null, '', location.pathname);
      if (val.startsWith('builtin:')) {
        const { lang, key } = { lang: val.slice(8).startsWith('en:') ? 'en' : 'ru', key: val.slice(8).replace(/^en:/, '') };
        const ex = ns.getExampleCatalog(lang).examples[key];
        if (ex && ns.openExample(val) !== false) {
          recalculateAndRender(true);
          showToast(planError || ns.tr('Загружен пример: ', 'Example loaded: ') + ex.title);
        }
      } else if (val.startsWith('user:')) {
        const p = ns.getUserPresets().find(item => item.id === val.slice(5));
        if (p) {
          ns.applyPresetData(p.data, val);
          recalculateAndRender(true);
          showToast(ns.tr('Загружен пресет: ', 'Preset loaded: ') + p.name);
        }
      }
    }
    exampleSelect.addEventListener('change', changeExperiment);
    presetSelect.addEventListener('change', changeExperiment);

    document.getElementById('btnRestoreExample').onclick = () => {
      const restore = document.getElementById('restoreDialog');
      restore.showModal();
      restore.onclose = () => {
        if (restore.returnValue !== 'restore') return;
        restore.returnValue = '';
        ns.openExample(ns.activePreset, true);
        recalculateAndRender(true);
        showToast(ns.tr('Исходный пример восстановлен', 'The original example was restored'));
      };
    };
    document.getElementById('btnExportPresets').onclick = () => {
      try {
        const bundle = ns.exportPresets();
        if (!bundle.presets.length) return showToast(ns.tr('Сначала сохраните пресет', 'Save a preset first'));
        downloadFile(JSON.stringify(bundle, null, 2), 'experiment_presets.json', 'application/json');
      } catch (e) { showToast(e.message); }
    };
    const batch = document.getElementById('presetsInput');
    document.getElementById('btnImportPresets').onclick = () => batch.click();
    batch.onchange = async () => {
      const file = batch.files[0];
      if (!file) return;
      try {
        const count = ns.importPresets(JSON.parse(await file.text()));
        renderPresetDropdown(ns.activePreset);
        showToast(ns.tr('Импортировано: ' + count + '. Существующие пресеты не заменены.', 'Imported: ' + count + '. Existing presets were not replaced.'));
      } catch (e) {
        showToast(e.name === 'QuotaExceededError' ? ns.tr('Для набора недостаточно места в браузере', 'Not enough browser space for the bundle') : ns.tr('Ошибка импорта: ', 'Import error: ') + e.message);
      } finally { batch.value = ''; }
    };

    document.getElementById('btnDeleteAllPresets').addEventListener('click', () => {
      const total = ns.getUserPresets().length;
      const dialog = document.createElement('dialog');
      dialog.className = 'rule-dialog';
      dialog.setAttribute('aria-labelledby', 'deleteAllTitle');
      dialog.innerHTML = `
        <h2 id="deleteAllTitle">${ns.tr('Удалить все пресеты', 'Delete all presets')}</h2>
        <p>${ns.tr(`Будут удалены все сохранённые пресеты (${total}) и правки встроенных примеров. Данные таблицы на экране сохранятся. Действие необратимо.`,
          `Every saved preset (${total}) and every modification of built-in examples will be removed. The table on screen stays as is. This cannot be undone.`)}</p>
        <label>${ns.tr('Введите слово delete для подтверждения', 'Type delete to confirm')}
          <input type="text" id="deleteAllWord" autocomplete="off" spellcheck="false"></label>
        <div class="rule-actions">
          <button type="button" class="btn" id="deleteAllCancel">${ns.tr('Отмена', 'Cancel')}</button>
          <button type="button" class="btn btn-danger" id="deleteAllConfirm" disabled>${ns.tr('Удалить все', 'Delete all')}</button>
        </div>`;
      document.body.append(dialog);
      dialog.onclose = () => dialog.remove();
      const word = dialog.querySelector('#deleteAllWord');
      const confirm = dialog.querySelector('#deleteAllConfirm');
      word.oninput = () => { confirm.disabled = word.value.trim().toLowerCase() !== 'delete'; };
      word.onkeydown = e => {
        if (e.key !== 'Enter') return;
        // PreventDefault: иначе после закрытия диалога Enter «дожимает» кнопку,
        // на которую вернулся фокус, и окно открывается заново.
        e.preventDefault();
        if (!confirm.disabled) confirm.click();
      };
      dialog.querySelector('#deleteAllCancel').onclick = () => dialog.close();
      confirm.onclick = () => {
        const removed = ns.deleteAllPresets();
        dialog.close();
        renderPresetDropdown('');
        showToast(ns.tr(`Удалено записей пресетов: ${removed}.`, `Preset records removed: ${removed}.`));
      };
      dialog.showModal();
      word.focus();
    });

    document.getElementById('btnDeletePreset').addEventListener('click', () => {
      const val = presetSelect.value;
      if (!val.startsWith('user:')) return;
      const id = val.slice(5);
      const preset = ns.getUserPresets().find(p => p.id === id);
      if (!preset) return;
      if (!confirm(ns.tr(`Удалить сохранённый пресет «${preset.name}»?`, `Delete the saved preset «${preset.name}»?`))) return;
      ns.deleteUserPreset(id);
      renderPresetDropdown('');
      showToast(ns.tr('Пресет удалён', 'Preset deleted'));
    });

    document.getElementById('btnSavePreset').addEventListener('click', () => {
      const name = prompt(ns.tr('Название пресета (хранится до 1000 слотов в браузере):', 'Preset name (up to 1000 slots are stored in the browser):'), ns.tr('Мой стенд', 'My rig'));
      if (!name) return;
      const saved = ns.saveUserPreset(name);
      if (!saved) {
        showToast(ns.tr('Ошибка: превышен лимит памяти браузера (localStorage)', 'Error: browser (localStorage) memory limit exceeded'));
        return;
      }
      const created = saved.find(p => p.name === name.trim()) || saved[saved.length - 1];
      renderPresetDropdown(created ? 'user:' + created.id : '');
      syncControlsFromState();
      showToast(ns.tr('Пресет сохранён с результатами', 'Preset saved with the results'));
    });

    document.getElementById('btnShareUrl').addEventListener('click', async () => {
      const hash = await ns.io.encodeStateToUrlHash();
      const fullUrl = location.origin + location.pathname + hash;
      history.replaceState(null, '', hash);
      if (fullUrl.length > 8000) {
        copyToClipboard(fullUrl, ns.tr(`Ссылка скопирована (${fullUrl.length} симв. — для больших таблиц надёжнее JSON)`, `Link copied (${fullUrl.length} chars — JSON is more reliable for large tables)`));
      } else {
        copyToClipboard(fullUrl, ns.tr('Сжатая ссылка (с данными таблицы) скопирована', 'Compressed link (with the table data) copied'));
      }
    });

    document.getElementById('btnCopyJira').addEventListener('click', () => {
      copyToClipboard(ns.io.formatJira(ns.state.currentRows), ns.tr('Таблица JIRA скопирована', 'JIRA table copied'));
    });
    document.getElementById('btnCopyMd').addEventListener('click', () => {
      copyToClipboard(ns.io.formatMarkdown(ns.state.currentRows), ns.tr('Markdown-таблица скопирована', 'Markdown table copied'));
    });
    document.getElementById('btnCopyCsv').addEventListener('click', () => {
      copyToClipboard(ns.io.formatCsv(ns.state.currentRows), ns.tr('CSV скопирован в буфер', 'CSV copied to the clipboard'));
    });
    document.getElementById('btnDownloadCsv').addEventListener('click', () => {
      downloadFile('\uFEFF' + ns.io.formatCsv(ns.state.currentRows), 'experiment_plan.csv', 'text/csv;charset=utf-8');
    });
    document.getElementById('btnDownloadJson').addEventListener('click', () => {
      downloadFile(JSON.stringify(ns.state, null, 2), 'experiment_plan.json', 'application/json');
    });

    const fileInput = document.getElementById('fileInput');
    document.getElementById('btnImportFile').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        if (file.name.toLowerCase().endsWith('.json')) {
          try {
            const parsed = JSON.parse(text);
            if (parsed.format === 'experiment-presets') return showToast(ns.tr('Используйте «Импортировать набор пресетов»', 'Use «Import a preset bundle»'));
            ns.applyPresetData(parsed);
            renderPresetDropdown('');
            recalculateAndRender(true);
            showToast(ns.tr('JSON импортирован', 'JSON imported'));
          } catch (err) {
            showToast(ns.tr('Ошибка чтения JSON', 'Error reading JSON'));
          }
        } else {
          const parsedCsv = ns.io.parseCsv(text);
          if (parsedCsv) {
            ns.applyPresetData(parsedCsv);
            renderPresetDropdown('');
            recalculateAndRender(true);
            showToast(ns.tr('CSV импортирован', 'CSV imported'));
          } else {
            showToast(ns.tr('Не удалось распознать структуру CSV', 'Could not recognize the CSV structure'));
          }
        }
        fileInput.value = '';
      };
      reader.readAsText(file, 'utf-8');
    });

    document.getElementById('btnReset').addEventListener('click', () => {
      ns.resetState();
      history.replaceState(null, '', location.pathname);
      renderPresetDropdown('');
      recalculateAndRender(true);
      showToast(ns.tr('Сброшено до пустого шаблона', 'Reset to an empty template'));
    });
  }

  function bindLanguage() {
    const mark = () => {
      document.querySelectorAll('.lang-switch [data-lang]').forEach(button => {
        button.classList.toggle('active', button.dataset.lang === ns.lang);
        button.setAttribute('aria-pressed', String(button.dataset.lang === ns.lang));
      });
    };
    document.querySelectorAll('.lang-switch [data-lang]').forEach(button => {
      button.addEventListener('click', () => ns.setLanguage(button.dataset.lang));
    });
    ns.onLanguageChange = () => {
      mark();
      ns.gridTools?.relabel?.();
      ns.inputTools?.relabel?.();
      ns.ruleTools?.relabel?.();
      ns.operator?.relabel?.();
      ns.themeRelabel?.();
      // Открытый встроенный пример перезагружаем из каталога нового языка
      // (черновики разделены по языку: builtin:<key> и builtin:en:<key>).
      const active = ns.activePreset;
      const key = active.startsWith('builtin:') ? active.slice(8).replace(/^en:/, '') : null;
      if (key) {
        if (ns.openExample(ns.examplePresetId(key)) === false) renderPresetDropdown('');
      } else {
        renderPresetDropdown(active);
      }
      recalculateAndRender(true);
    };
    ns.refreshShell = () => { ns.applyLanguage(); mark(); };
    mark();
  }

  async function init() {
    ns.onStorageError = showToast;
    ns.applyLanguage();
    ns.loadCurrentState();
    if (location.hash) {
      const fromUrl = await ns.io.decodeStateFromUrlHash(location.hash);
      if (fromUrl && Array.isArray(fromUrl.factors)) {
        ns.applyPresetData(fromUrl);
      }
    }
    renderPresetDropdown(ns.activePreset);
    ns.refresh = recalculateAndRender;
    ns.toast = showToast;
    bindEvents();
    bindLanguage();
    ns.inputTools.init();
    ns.ruleTools.init();
    ns.gridTools.init();
    ns.operator.init();
    ns.workspace.init(resizeDescription);
    recalculateAndRender(true);
  }

  document.addEventListener('DOMContentLoaded', init);
})(window.App);
