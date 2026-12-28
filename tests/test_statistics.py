import pytest

from test_core import run_js


SETUP = """
const app = window.App;
Object.assign(app.state.columnsConfig, {showResult:true, showStats:true});
const factors = ['A', 'B', 'C'].map(id => ({id, name: id, values: [{text:'0'}, {text:'1'}]}));
const data = {};
const rows = [];
function add(row, repro, total, result = '') {
  rows.push(row);
  data[app.tableUI.getRowKey(row, factors)] = {repro, total, result};
}
const report = () => app.analytics.analyzeRootCauses(rows, factors, data);
const model = () => app.analytics.analyzeBinomialGLM(rows, factors, data);
"""


def test_counts_do_not_create_binary_outcomes():
    assert run_js(SETUP + """
    add([0,0,0], 5, 10, 'OK');
    add([0,0,1], 0, 10, 'FAIL');
    add([0,1,0], 5, 10);
    return report().executed.map(row => row.failed);
    """) == [False, True]


def test_partial_records_have_independent_denominators():
    assert run_js(SETUP + """
    add([0,0,0], 1, 2, 'OK');
    add([0,0,1], 9, 98);
    add([0,1,0], '', '', 'FAIL');
    add([1,0,0], 0, 100, '-');
    const r = report();
    const a = r.statRankings[0].find(x => x.label === 'A = 0');
    return [r.completedRows, r.totalExecuted, r.totalFailed, r.totalAttempts,
            a.fails, a.total, a.rate, a.configurations];
    """) == [4, 2, 1, 200, 10, 100, 10, 2]


def test_invalid_counts_do_not_enter_totals_or_glm():
    result = run_js(SETUP + """
    add([0,0,0], '', 100);
    add([0,0,1], '  ', 100, 'FAIL');
    add([0,1,0], 3, 2, 'OK');
    add([0,1,1], '1x', 10);
    add([1,0,0], -1, 10);
    add([1,0,1], 0.5, 10);
    add([1,1,0], 1, 0);
    add([1,1,1], '0', '10');
    return {...report(), ready: model().ready};
    """)
    assert result['completedRows'] == 3
    assert result['totalExecuted'] == 2
    assert result['totalFailed'] == 1
    assert result['totalAttempts'] == 10
    assert result['totalRepro'] == 0
    assert not result['ready']
    assert [r['rowIdx'] for r in result['statistics']] == [7]


def test_separate_rates_wilson_and_partial_coverage():
    result = run_js(SETUP + """
    add([0,0,0], 98, 100, 'FAIL');
    add([0,1,1], 0, 900, 'OK');
    return report();
    """)
    pair = result['topPairs'][0]
    assert pair['rate'] == 100
    assert result['statRankings'][0][0]['rate'] == 98
    assert pair['wilson']['low'] == pytest.approx(0.20655, abs=0.00001)
    assert pair['wilson']['high'] == 1
    assert pair['allowed'] == 2 and pair['remaining'] == 1
    assert 'B = 0' in pair['aliases']
    single = next(s for s in result['topSingles'] if s['label'] == 'A = 0')
    assert single['rate'] == 50
    assert result['totalRepro'] / result['totalAttempts'] == pytest.approx(0.098)


def test_coverage_excludes_forbidden_configurations():
    pair = run_js(SETUP + """
    app.state.constraints = [{items: [{factorId:'A', value:'0', op:'='}, {factorId:'C', value:'1', op:'='}]}];
    add([0,0,0], null, null, 'FAIL');
    return report().topPairs[0];
    """)
    assert pair['allowed'] == 1 and pair['remaining'] == 0
    assert not pair['residuals']


def test_standardized_pearson_in_incomplete_design():
    pair = run_js(SETUP + """
    add([0,0,0], 0, 100, 'FAIL');
    add([0,1,0], 99, 100);
    add([1,0,0], 99, 100);
    add([1,1,0], 0, 100);
    return model().rowAnomalies.get(0);
    """)
    residual = pair
    assert residual['h'] == pytest.approx(0.75)
    assert residual['pearsonZ'] == pytest.approx(-19.80, abs=0.01)
    assert residual['direction'] == 'low'


def test_saturated_xor_has_no_testable_residuals():
    result = run_js(SETUP + """
    add([0,0,0], 1, 100);
    add([0,1,1], 99, 100);
    add([1,0,1], 99, 100);
    add([1,1,0], 1, 100);
    const glm = model();
    return {tested: glm.rowAnomalies.size, unavailable: Array.from(glm.unavailable.values())};
    """)
    assert result['tested'] == 0
    assert len(result['unavailable']) == 4
    assert all(r['h'] == pytest.approx(1) for r in result['unavailable'])


def test_degenerate_variance_is_not_a_zero_residual():
    result = run_js(SETUP + """
    for (const a of [0, 1]) for (const b of [0, 1]) add([a,b,0], 0, 100);
    const glm = model();
    return {tested: glm.rowAnomalies.size, unavailable: Array.from(glm.unavailable.values())};
    """)
    assert result['tested'] == 0
    assert len(result['unavailable']) == 4
    assert all(r['h'] < 0.99 for r in result['unavailable'])


def test_clarify_receives_executed_after_render():
    calls = run_js(SETUP + """
    const out = {append(...boxes) {this.rendered = boxes.length;}};
    document.getElementById = () => out;
    Object.assign(app.state, {factors, rowData: data});
    app.state.columnsConfig.showStats = false;
    const calls = [];
    app.clarify = {render(el, plan, executed) {
      calls.push([el === out, plan === rows, el.rendered || 0, executed]);
    }};
    app.analytics.renderAnalytics(rows);
    add([0,0,0], 1, 5, 'FAIL');
    add([0,0,1], '', 5);
    app.analytics.renderAnalytics(rows);
    return calls;
    """)
    assert calls[0] == [True, True, 0, []]
    assert calls[1][:3] == [True, True, 3]
    assert calls[1][3] == [dict(rowIdx=0, rowIndices=[0, 0, 0], failed=True)]
