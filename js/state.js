window.App = window.App || {};

(function (ns) {
  const PRESETS_STORAGE_KEY = 'pict_planner_user_presets_v1';
  const CURRENT_STATE_KEY = 'pict_planner_current_state_v1';

  const BUILTIN_EXAMPLES = {
    sandwich: {
      title: 'Бутерброд: почему невкусно?',
      description: 'Найдите пару ингредиентов, из-за которой дегустатору не нравится бутерброд независимо от хлеба и начинки. В невкусном рецепте уберите красный лук, затем верните его и замените кетчуп майонезом. Если оба изменения по отдельности исправляют вкус, дело в сочетании, а не в одном ингредиенте.',
      caseInfo: {
        kind: 'logic', problem: 'Какая пара ингредиентов всегда портит бутерброд?',
        input: 'Дегустатор попробовал 32 рецепта и каждому поставил оценку «Вкусно» или «Невкусно».', method: 'Проверьте каждое условие заменой одного ингредиента.',
        truth: 'Дегустатору не нравится кетчуп вместе с красным луком.',
        expected: 'У этой пары 8 из 8 оценок «Невкусно» (100%), у любой другой — не более 4 из 8 (50%).'
      },
      factors: [
        {
          id: 's1',
          name: 'Хлеб',
          weight: 10,
          critical: false,
          values: [
            { text: 'Белый', neg: false },
            { text: 'Чёрный', neg: false }
          ]
        },
        {
          id: 's2',
          name: 'Начинка',
          weight: 5,
          critical: false,
          values: [
            { text: 'Сыр', neg: false },
            { text: 'Колбаса', neg: false }
          ]
        },
        {
          id: 's3',
          name: 'Соус',
          weight: 1,
          critical: false,
          values: [
            { text: 'Кетчуп', neg: false },
            { text: 'Майонез', neg: false }
          ]
        },
        { id: 's4', name: 'Маринованный огурец', weight: 1, critical: false, values: [{ text: 'Нет', neg: false }, { text: 'Есть', neg: false }] },
        { id: 's5', name: 'Красный лук', weight: 1, critical: false, values: [{ text: 'Нет', neg: false }, { text: 'Есть', neg: false }] }
      ],
      constraints: [],
      coverageMode: 'full',
      nWise: 2,
      sortMode: 'weighted_gray'
    },
    browser: {
      title: 'Ошибка работы браузера',
      description: 'В учебном журнале Chrome сравните Wi-Fi и Slow 3G с ускорением и без него. Зависание возникает только при сочетании медленной сети и ускорения. Проверьте, что попарный план не совмещает обрыв пакета с переполнением хранилища: два сбоя сразу помешали бы локализовать причину. Сравните результат с другими браузерами.',
      factors: [
        { id: 'b1', name: 'Движок / Браузер', weight: 15, critical: true, values: [{ text: 'Chrome 130', neg: false }, { text: 'Firefox 132', neg: false }, { text: 'Safari 18', neg: false }] },
        { id: 'b2', name: 'Сеть', weight: 5, critical: false, values: [{ text: 'Wi-Fi 5GHz', neg: false }, { text: 'Slow 3G', neg: false }, { text: 'Обрыв пакета', neg: true }] },
        { id: 'b3', name: 'Hardware Accel', weight: 8, critical: true, values: [{ text: 'Вкл', neg: false }, { text: 'Выкл', neg: false }] },
        { id: 'b4', name: 'LocalStorage', weight: 2, critical: false, values: [{ text: 'Пустой', neg: false }, { text: 'Переполнен (5MB)', neg: true }] }
      ],
      constraints: [],
      coverageMode: 'nwise',
      nWise: 2,
      sortMode: 'weighted_gray'
    },
    thermal: {
      title: 'Ошибка работы термоустановки',
      description: 'На учебном стенде сравните 60 и 80 °C при открытом и закрытом клапане: при 80 °C без охлаждения срабатывает защита. Найдите запрет на 110 °C с закрытым клапаном. Отсутствие этой строки означает ограничение плана, а не успешное испытание. Проверьте также, что перегрев и обрыв датчика не моделируются вместе.',
      factors: [
        { id: 't1', name: 'Уставка нагрева (°C)', weight: 30, critical: true, values: [{ text: '40', neg: false }, { text: '60', neg: false }, { text: '80', neg: false }, { text: '110 (перегрев)', neg: true }] },
        { id: 't2', name: 'Клапан охлаждения', weight: 4, critical: true, values: [{ text: 'Открыт', neg: false }, { text: 'Закрыт', neg: false }] },
        { id: 't3', name: 'Датчик PT100', weight: 12, critical: false, values: [{ text: 'Канал А', neg: false }, { text: 'Обрыв линии', neg: true }] },
        { id: 't4', name: 'Режим ПИД', weight: 2, critical: false, values: [{ text: 'Авто', neg: false }, { text: 'Ручной', neg: false }] }
      ],
      constraints: [
        { id: 'tc1', items: [{ factorId: 't1', value: '110 (перегрев)' }, { factorId: 't2', value: 'Закрыт' }] }
      ],
      coverageMode: 'nwise',
      nWise: 2,
      sortMode: 'weighted_gray'
    },
    mechanical: {
      title: 'Ошибка работы механического устройства',
      description: 'При нормальной смазке и выключенном концевике сравните 500 и 3000 об/мин без нагрузки и с 25 кг. В учебной модели вибрация появляется только при совместном росте скорости и нагрузки. Сравните обычный и взвешенный порядок по числу смен смазки: её замена дороже переключения концевика.',
      factors: [
        { id: 'm1', name: 'Обороты вала (об/мин)', weight: 10, critical: true, values: [{ text: '500', neg: false }, { text: '1500', neg: false }, { text: '3000', neg: false }] },
        { id: 'm2', name: 'Смазка редуктора', weight: 40, critical: false, values: [{ text: 'Норма', neg: false }, { text: 'Дефицит масла', neg: true }] },
        { id: 'm3', name: 'Нагрузка на шток', weight: 20, critical: true, values: [{ text: '0 кг', neg: false }, { text: '25 кг', neg: false }, { text: '60 кг (перегруз)', neg: true }] },
        { id: 'm4', name: 'Концевик SW1', weight: 1, critical: false, values: [{ text: '0', neg: false }, { text: '1', neg: false }] }
      ],
      constraints: [],
      coverageMode: 'nwise',
      nWise: 2,
      sortMode: 'weighted_gray'
    }
  };

  // Начальное состояние — пустой эксперимент: ни одного примера не открыто.
  function createDefaultState() {
    return {
      description: '',
      factors: [],
      constraints: [],
      mustInclude: [],
      coverageMode: 'full',
      nWise: 2,
      sortMode: 'weighted_gray',
      columnsConfig: {
        showResult: true,
        resultColName: ns.tr('Статус', 'Status'),
        resultOkLabel: 'OK',
        resultFailLabel: 'FAIL',
        resultSkipLabel: '-',
        showStats: false,
        showSamples: false,
        exportStatsInTable: false,
        statsReproColName: ns.tr('Воспроизвелось', 'Reproduced'),
        statsTotalColName: ns.tr('Попыток', 'Attempts'),
        alpha: 0.05,
        correctionMethod: 'holm',
        showComment: true,
        showLink: false,
        customCols: []
      },
      rowData: {}, // rowKey -> { result, repro, total, comment, link, image, custom: [] }
      currentRows: []
    };
  }

  ns.BUILTIN_EXAMPLES = BUILTIN_EXAMPLES;
  ns.state = createDefaultState();

  ns.uid = function (prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 8);
  };

  function ensureLevelIds(factor) {
    const seen = new Set();
    for (const level of factor.values) {
      while (!level.id || seen.has(level.id)) level.id = ns.uid('level');
      seen.add(level.id);
    }
  }

  // Порядок столбцов и подписи уровней не входят в идентичность опыта.
  ns.getRowKey = function (row, factors) {
    const pairs = row.map((index, i) => {
      const factor = factors[i];
      if (!factor.values[index].id) ensureLevelIds(factor);
      return [factor.id, factor.values[index].id];
    });
    pairs.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    return 'v2:' + JSON.stringify(pairs);
  };

  ns.hasRecordData = function (rec) {
    const filled = v => v != null && String(v).trim() !== '';
    return !!rec && ([rec.result, rec.repro, rec.total, rec.samples, rec.comment, rec.link, rec.image].some(filled)
      || (Array.isArray(rec.custom) && rec.custom.some(filled)));
  };

  // Старый формат: factorId=текст||factorId=текст, в любом порядке.
  function legacyRow(key, factors) {
    const row = factors.map(() => -1);
    let rest = key + '||';
    while (rest) {
      const eq = rest.indexOf('=');
      if (eq < 1) return null;
      const id = rest.slice(0, eq);
      const i = factors.findIndex(f => String(f.id) === id);
      if (i < 0 || row[i] !== -1) return null;
      rest = rest.slice(eq + 1);
      // Текст мог содержать сам разделитель. Не угадываем при неоднозначности.
      const values = factors[i].values;
      for (let j = 0; j < values.length; j++) {
        if (!rest.startsWith(values[j].text + '||')) continue;
        if (row[i] !== -1) return null;
        row[i] = j;
      }
      if (row[i] === -1) return null;
      rest = rest.slice(String(values[row[i]].text).length + 2);
    }
    return row.includes(-1) ? null : row;
  }

  ns.prepareRecords = function () {
    const { factors } = ns.state;
    if (!Array.isArray(ns.state.mustInclude)) ns.state.mustInclude = [];
    const records = ns.state.rowData || (ns.state.rowData = {});
    factors.forEach(ensureLevelIds);
    for (const oldKey of Object.keys(records)) {
      if (oldKey.startsWith('v2:')) continue;
      const row = legacyRow(oldKey, factors);
      if (!row) continue;
      const key = ns.getRowKey(row, factors);
      if (ns.hasRecordData(records[key]) && ns.hasRecordData(records[oldKey])) continue;
      if (!ns.hasRecordData(records[key])) records[key] = records[oldKey];
      delete records[oldKey];
    }
  };

  ns.getPinnedRows = function () {
    const { factors, rowData } = ns.state;
    if (!factors.length) return [];
    const indices = factors.map(f => new Map(f.values.map((v, i) => [v.id, i])));
    const rows = [];
    for (const [key, rec] of Object.entries(rowData)) {
      if (!key.startsWith('v2:') || !ns.hasRecordData(rec)) continue;
      let levels;
      try {
        levels = new Map(JSON.parse(key.slice(3)));
      } catch (e) { continue; }
      if (levels.size !== factors.length) continue;
      const row = factors.map((f, i) => indices[i].get(levels.get(f.id)));
      if (!row.includes(undefined)) rows.push(row);
    }
    return rows;
  };

  ns.prepareRecords();

  let lastSnapshot = null;
  ns.activePreset = '';

  function snapshot() {
    const { currentRows, _lastStats, ...data } = ns.state;
    data.rowData = Object.fromEntries(Object.entries(data.rowData).filter(([, rec]) => ns.hasRecordData(rec)));
    return data;
  }

  ns.saveCurrentState = function ({ loading = false } = {}) {
    try {
      const data = snapshot();
      if (!loading) ns.workspace?.record(data);
      if (ns.activePreset) {
        const serialized = JSON.stringify(data);
        if (lastSnapshot !== null && serialized !== lastSnapshot) {
          const list = readPresets();
          const builtin = ns.activePreset.startsWith('builtin:');
          const id = builtin ? ns.activePreset : ns.activePreset.slice(5);
          const entry = list.find(p => p.id === id);
          if (entry) Object.assign(entry, { data, updatedAt: Date.now() });
          else if (builtin) {
            const { lang, key } = exampleBody(id);
            const title = ns.getExampleCatalog(lang).examples[key]?.title || key;
            list.push({ id, name: title, data, updatedAt: Date.now() });
          }
          else throw new Error(ns.tr('Пресет удалён', 'Preset deleted'));
          writePresets(list);
        }
        lastSnapshot = serialized;
      }
      localStorage.setItem(CURRENT_STATE_KEY, JSON.stringify({ ...ns.state, _activePreset: ns.activePreset }));
      return true;
    } catch (e) {
      ns.onStorageError?.(ns.tr('Не удалось сохранить данные в браузере. Скачайте текущую таблицу в JSON.', 'Could not save the data in the browser. Download the current table as JSON.'));
      return false;
    }
  };

  ns.loadCurrentState = function () {
    try {
      const raw = localStorage.getItem(CURRENT_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.factors) && parsed.factors.length > 0) {
          ns.activePreset = parsed._activePreset || '';
          delete parsed._activePreset;
          ns.state = Object.assign(createDefaultState(), parsed);
          migrateBuiltin(ns.state, ns.activePreset);
          ns.prepareRecords();
        }
      }
    } catch (e) {}
  };

  function readPresets() {
    const list = JSON.parse(localStorage.getItem(PRESETS_STORAGE_KEY) || '[]');
    if (!Array.isArray(list)) throw new Error(ns.tr('Повреждено хранилище пресетов', 'Preset storage is corrupted'));
    return list;
  }

  function writePresets(list) {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(list));
  }

  ns.getUserPresets = function () {
    try { return readPresets().filter(p => !p.id.startsWith('builtin:')); }
    catch (e) { return []; }
  };

  // ID черновика встроенного примера: RU — builtin:<key>, EN — builtin:en:<key>.
  function exampleBody(id) {
    const body = id.startsWith('builtin:') ? id.slice(8) : id;
    return body.startsWith('en:') ? { lang: 'en', key: body.slice(3) } : { lang: 'ru', key: body };
  }
  ns.examplePresetId = key => (ns.lang === 'en' ? 'builtin:en:' : 'builtin:') + key;

  ns.openExample = function (id, restore = false) {
    const { lang, key } = exampleBody(id);
    const example = ns.getExampleCatalog(lang).examples[key];
    if (!example) {
      ns.toast?.(ns.tr('Для этого примера нет перевода. Текущая работа сохранена.', 'There is no translation for this example. The current work has been saved.'));
      return false;
    }
    const list = readPresets();
    if (restore) writePresets(list.filter(p => p.id !== id));
    const draft = !restore && list.find(p => p.id === id);
    ns.applyPresetData(draft ? draft.data : ns.getExampleCatalog(lang).examples[key], id);
    return true;
  };

  ns.exportPresets = function () {
    // В набор попадают только пользовательские пресеты: черновики встроенных
    // примеров остаются локальными и в обмен не уезжают.
    return { format: 'experiment-presets', version: 1,
      presets: readPresets().filter(p => !p.id.startsWith('builtin:')) };
  };

  ns.importPresets = function (bundle) {
    if (bundle?.format !== 'experiment-presets' || bundle.version !== 1 || !Array.isArray(bundle.presets)) {
      throw new Error(ns.tr('Ожидается JSON набора пресетов версии 1', 'Expected a version 1 preset bundle JSON'));
    }
    const list = readPresets();
    const ids = new Set(list.map(p => p.id));
    const names = new Set(list.map(p => p.name));
    const object = v => v && typeof v === 'object' && !Array.isArray(v);
    for (const item of bundle.presets) {
      const data = item?.data;
      if (typeof item?.name !== 'string' || !item.name.trim() || !object(data) || Object.hasOwn(data, '__proto__') ||
          !Array.isArray(data.factors) || !data.factors.every(f => f && typeof f.id === 'string' && Array.isArray(f.values) &&
            f.values.every(v => v && typeof v.text === 'string')) || new Set(data.factors.map(f => f.id)).size !== data.factors.length ||
          !object(data.rowData) || !Object.values(data.rowData).every(object) ||
          !object(data.columnsConfig) || !Array.isArray(data.columnsConfig.customCols) ||
          ![data.constraints, data.mustInclude ?? []].every(rules => Array.isArray(rules) && rules.every(r => r && Array.isArray(r.items) && r.items.every(object)))) {
        throw new Error(ns.tr('Некорректный пресет в наборе. Импорт отменён.', 'Invalid preset in the bundle. Import cancelled.'));
      }
      let id = item.id;
      if (typeof id !== 'string' || !id.startsWith('builtin:') || !Object.hasOwn(ns.BUILTIN_EXAMPLES, id.slice(8)) || ids.has(id)) {
        do { id = ns.uid('preset'); } while (ids.has(id));
      }
      const base = item.name.trim();
      let name = base;
      for (let i = 2; names.has(name); i++) name = base + ' (' + i + ')';
      names.add(name);
      ids.add(id);
      list.push({ id, name, data, updatedAt: Date.now() });
    }
    if (list.filter(p => !p.id.startsWith('builtin:')).length > 1000) throw new Error(ns.tr('Превышен лимит в 1000 пресетов', 'The limit of 1000 presets is exceeded'));
    writePresets(list);
    return bundle.presets.length;
  };

  ns.saveUserPreset = function (name) {
    ns.prepareRecords();
    const presets = readPresets();
    const entry = {
      id: ns.uid('preset'),
      name: name.trim() || (ns.tr('Пресет ', 'Preset ') + (presets.length + 1)),
      updatedAt: Date.now(),
      data: snapshot()
    };
    const existingIdx = presets.findIndex(p => !p.id.startsWith('builtin:') && p.name === entry.name);
    if (existingIdx !== -1) {
      entry.id = presets[existingIdx].id;
      presets[existingIdx] = entry;
    } else {
      if (ns.getUserPresets().length >= 1000) return null;
      presets.push(entry);
    }
    try {
      localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    } catch (e) {
      return null;
    }
    ns.activePreset = 'user:' + entry.id;
    lastSnapshot = JSON.stringify(entry.data);
    ns.saveCurrentState();
    return ns.getUserPresets();
  };

  ns.deleteAllPresets = function () {
    // Полная очистка: пользовательские пресеты и черновики встроенных примеров.
    const removed = readPresets().length;
    writePresets([]);
    if (ns.activePreset.startsWith('user:')) {
      ns.activePreset = '';
      ns.saveCurrentState();
    }
    return removed;
  };

  ns.deleteUserPreset = function (presetId) {
    writePresets(readPresets().filter(p => p.id !== presetId));
    if (ns.activePreset === 'user:' + presetId) {
      ns.activePreset = '';
      ns.saveCurrentState();
    }
    return ns.getUserPresets();
  };

  // Текст и структура встроенных примеров могли измениться между версиями.
  // Один раз обновляем устаревший черновик до текущего примера,
  // сохраняя только результаты прогонов пользователя.
  const EXAMPLES_REV = 2;
  function migrateBuiltin(state, active) {
    if (!active.startsWith('builtin:') || state._examplesRev === EXAMPLES_REV) return;
    const example = ns.BUILTIN_EXAMPLES[active.slice(8)];
    if (!example) return;
    const rowData = state.rowData || {};
    Object.assign(state, JSON.parse(JSON.stringify(example)),
      { rowData, currentRows: [], _examplesRev: EXAMPLES_REV });
  }

  ns.applyPresetData = function (presetData, active = '') {
    ns.activePreset = active;
    lastSnapshot = null;
    const base = createDefaultState();
    ns.state = Object.assign(base, JSON.parse(JSON.stringify(presetData)));
    migrateBuiltin(ns.state, active);
    ns.prepareRecords();
    ns.saveCurrentState({ loading: true });
  };

  ns.resetState = function () {
    ns.activePreset = '';
    localStorage.removeItem(CURRENT_STATE_KEY);
    const empty = createDefaultState();
    empty.factors = [];
    empty.constraints = [];
    empty.currentRows = [];
    empty.rowData = {};
    empty._lastStats = null;
    empty.columnsConfig.showResult = false;
    empty.columnsConfig.showStats = false;
    empty.columnsConfig.exportStatsInTable = false;
    empty.columnsConfig.showComment = true;
    empty.columnsConfig.showLink = false;
    empty.columnsConfig.customCols = [];
    ns.state = empty;
    return ns.state;
  };
})(window.App);
