from test_core import run_js


def test_legacy_migration_and_reordering():
    assert run_js("""
    const app = window.App;
    app.applyPresetData({
      factors: [
        {id: 'b', values: [{text:'x'}, {text:'y'}]},
        {id: 'a', values: [{text:'a=b||c'}, {text:'z'}]}
      ],
      rowData: {'a=a=b||c||b=x': {result:'FAIL', comment:'old'}}
    });
    const factors = app.state.factors;
    const key = app.tableUI.getRowKey([0,0], factors);
    factors.reverse();
    factors[0].values.reverse();
    factors[0].values[1].text = 'new||name';
    app.prepareRecords();
    app.prepareRecords();
    return [key === app.tableUI.getRowKey([1,0], factors), Object.keys(app.state.rowData).length,
            app.state.rowData[key], app.getPinnedRows(), app.state.mustInclude];
    """) == [True, 1, {'result': 'FAIL', 'comment': 'old'}, [[1, 0]], []]


def test_pinned_rows_require_exact_factor_and_level_set():
    assert run_js("""
    const app = window.App;
    const f = {id:'a', values:[{text:'same',id:'keep'}, {text:'same'}, {text:'other'}]};
    app.state.factors = [f];
    app.prepareRecords();
    const data = app.state.rowData;
    const key = i => app.tableUI.getRowKey([i], [f]);
    data[key(0)] = {repro:0};
    data[key(1)] = {custom:['', 'hello']};
    data[key(2)] = {result:'', comment:' ', custom:['  ']};
    const before = app.getPinnedRows();
    app.state.factors.push({id:'b', values:[{text:'new'}]});
    app.prepareRecords();
    const extra = app.getPinnedRows();
    data[app.tableUI.getRowKey([1,0], app.state.factors)] = {link:'url'};
    app.state.factors.pop();
    f.values[1] = {text:'same'};
    app.prepareRecords();
    return [f.values[0].id, before, extra, app.getPinnedRows(), Object.keys(data).length];
    """) == ['keep', [[0], [1]], [], [[0]], 4]


def test_rules_and_level_ids_in_storage_presets_json_and_url_payload():
    assert run_js("""
    const app = window.App;
    const rules = ['one','all'].map(mode => ({id:mode, mode, items:[{factorId:'a',value:'Да'}]}));
    app.applyPresetData({factors:[{id:'a', values:[{text:'Да'}, {text:'Нет'}]}], mustInclude:rules});
    const key = app.tableUI.getRowKey([0], app.state.factors);
    app.state.rowData[key] = {total:0};
    app.state.rowData[app.tableUI.getRowKey([1], app.state.factors)] = {};
    app.saveCurrentState();
    app.saveUserPreset('test');
    app.state.mustInclude = [];
    app.loadCurrentState();
    const ok = s => JSON.stringify(s.mustInclude) === JSON.stringify(rules) &&
      app.tableUI.getRowKey([0], s.factors) === key && s.rowData[key].total === 0;
    const stored = ok(app.state);
    app.applyPresetData(JSON.parse(JSON.stringify(app.getUserPresets()[0].data)));
    let payload;
    globalThis.CompressionStream = undefined;
    globalThis.btoa = bytes => { payload = JSON.parse(decodeURIComponent(escape(bytes))); return ''; };
    app.io.encodeStateToUrlHash();
    return [stored, ok(app.state), ok(payload), Object.keys(payload.rowData).length, app.resetState().mustInclude];
    """) == [True, True, True, 1, []]


def test_csv_records_use_stable_keys():
    assert run_js(r"""
    const app = window.App;
    const csv = '#;A;B;Статус;Воспроизвелось;Попыток;Комментарий\n1;x||y;~ bad;FAIL;0;5;"a;b"';
    app.applyPresetData(app.io.parseCsv(csv));
    app.state.columnsConfig.showStats = true;
    app.state.factors.reverse();
    app.prepareRecords();
    return [app.getPinnedRows(), app.io.formatCsv([[0,0]]).split('\n')[1]];
    """) == [[[0, 0]], '1;~ bad;x||y;FAIL;0;5;"a;b"']


def test_unknown_valid_total_is_not_zero():
    assert run_js("""
    const byId = {};
    function node() {
      return { style: {}, classList: { add(){}, remove(){}, toggle(){} }, children: [], textContent: '',
        append(...items) { this.children.push(...items); },
        appendChild(item) { this.children.push(item); },
        replaceChildren() { this.children = []; } };
    }
    function text(item) { return typeof item === 'string' ? item : (item.textContent || '') + item.children.map(text).join(''); }
    document.createElement = () => node();
    document.getElementById = id => (byId[id] ||= node());
    const out = [];
    for (const validTotal of [null, 0]) {
      window.App.tableUI.renderSummary({shown:0, rawTotal:0, validTotal});
      out.push(text(byId.summaryBar));
    }
    return [out[0].includes('валидных: неизвестно'), out[1].includes('валидных: 0')];
    """) == [True, True]
