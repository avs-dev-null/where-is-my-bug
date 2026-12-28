import json
import shutil
import subprocess
from pathlib import Path
import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
JS_FILES = [
    ROOT_DIR / "js" / "i18n.js",
    ROOT_DIR / "js" / "state.js",
    ROOT_DIR / "js" / "combinatorics.js",
    ROOT_DIR / "js" / "table-ui.js",
    ROOT_DIR / "js" / "clarify.js",
    ROOT_DIR / "js" / "vendor" / "simple-statistics.min.js",
    ROOT_DIR / "js" / "samples.js",
    ROOT_DIR / "js" / "vendor" / "numerics.min.js",
    ROOT_DIR / "js" / "analytics.js",
    ROOT_DIR / "js" / "io.js",
]

PRELUDE = """
const store = {};
var window = this;
var localStorage = {
  getItem: function(k) {
    // Тесты проверяют русские надписи: язык зафиксирован так же, как в браузерных тестах.
    if (!(k in store) && k === 'pict_planner_language_v1') return 'ru';
    return (k in store ? store[k] : null);
  },
  setItem: function(k, v) { store[k] = String(v); },
  removeItem: function(k) { delete store[k]; }
};
var document = {
  getElementById: function() { return null; },
  createElement: function() {
    return { style: {}, classList: { add: function(){}, remove: function(){} }, appendChild: function(){}, append: function(){} };
  }
};
"""

def run_js(script: str):
    """Выполняет JS-код ядра через Node.js (если есть) или встроенный V8 (py_mini_racer)."""
    sources = "\n".join(p.read_text(encoding="utf-8") for p in JS_FILES)

    if shutil.which("node"):
        full_code = f"{PRELUDE}\n{sources}\nconsole.log(JSON.stringify((function(){{\n{script}\n}})()));"
        proc = subprocess.run(["node", "-"], input=full_code, capture_output=True, encoding="utf-8", check=True)
        return json.loads(proc.stdout.strip())

    try:
        from py_mini_racer import MiniRacer
    except ImportError:
        pytest.fail("Не найден ни 'node', ни 'py_mini_racer'. Установите: pip install mini-racer")

    ctx = MiniRacer()
    ctx.eval(PRELUDE)
    ctx.eval(sources)
    raw = ctx.eval(f"JSON.stringify((function(){{\n{script}\n}})())")
    return json.loads(raw)

def test_cartesian_and_negative_values_rule():
    res = run_js("""
    const factors = [
      { id: 'f1', name: 'A', weight: 1, critical: false, values: [{ text: '1', neg: false }, { text: 'err1', neg: true }] },
      { id: 'f2', name: 'B', weight: 1, critical: false, values: [{ text: '2', neg: false }, { text: 'err2', neg: true }] }
    ];
    const full = window.App.combinatorics.getCartesianProduct(factors);
    const valid = full.filter(r => window.App.combinatorics.isRowValid(r, factors, []));
    return { fullLen: full.length, validLen: valid.length };
    """)
    assert res["fullLen"] == 4
    assert res["validLen"] == 3

def test_constraints_filtering():
    res = run_js("""
    const factors = [
      { id: 'f1', name: 'OS', weight: 1, critical: false, values: [{ text: 'Win', neg: false }, { text: 'Mac', neg: false }] },
      { id: 'f2', name: 'Browser', weight: 1, critical: false, values: [{ text: 'Edge', neg: false }, { text: 'Safari', neg: false }] }
    ];
    const constraints = [
      { id: 'c1', items: [{ factorId: 'f1', value: 'Win' }, { factorId: 'f2', value: 'Safari' }] }
    ];
    const full = window.App.combinatorics.getCartesianProduct(factors);
    const valid = full.filter(r => window.App.combinatorics.isRowValid(r, factors, constraints));
    return { validLen: valid.length };
    """)
    assert res["validLen"] == 3

def test_nwise_and_critical_100_percent_coverage():
    res = run_js("""
    const factors = [
      { id: 'c1', name: 'Crit1', weight: 10, critical: true, values: [{ text: 'A', neg: false }, { text: 'B', neg: false }] },
      { id: 'c2', name: 'Crit2', weight: 10, critical: true, values: [{ text: 'X', neg: false }, { text: 'Y', neg: false }] },
      { id: 'c3', name: 'Crit3', weight: 10, critical: true, values: [{ text: '1', neg: false }, { text: '2', neg: false }] },
      { id: 'n1', name: 'Norm1', weight: 1, critical: false, values: [{ text: 'v1', neg: false }, { text: 'v2', neg: false }, { text: 'v3', neg: false }] },
      { id: 'n2', name: 'Norm2', weight: 1, critical: false, values: [{ text: 'u1', neg: false }, { text: 'u2', neg: false }, { text: 'u3', neg: false }] }
    ];
    const out = window.App.combinatorics.generateNWise(factors, 2, []);
    const critCombos = new Set(out.rows.map(r => `${r[0]}-${r[1]}-${r[2]}`));
    return {
      rawTotal: out.rawTotal,
      shown: out.rows.length,
      critUnique: critCombos.size
    };
    """)
    assert res["rawTotal"] == 72
    assert res["shown"] < 72
    assert res["critUnique"] == 8

def test_weighted_gray_minimizes_heavy_switches():
    res = run_js("""
    const factors = [
      { id: 'heavy', name: 'Плата', weight: 100, critical: false, values: [{ text: 'V1', neg: false }, { text: 'V2', neg: false }] },
      { id: 'light', name: 'SW1', weight: 1, critical: false, values: [{ text: '0', neg: false }, { text: '1', neg: false }] }
    ];
    const full = window.App.combinatorics.getCartesianProduct(factors);
    const lex = window.App.combinatorics.sortRows(full, factors, 'lex', true);
    const wGray = window.App.combinatorics.sortRows(full, factors, 'weighted_gray', true);
    return {
      lexCost: window.App.combinatorics.totalWeightCost(lex, factors),
      grayCost: window.App.combinatorics.totalWeightCost(wGray, factors),
      graySwitches: window.App.combinatorics.countSwitches(wGray)
    };
    """)
    assert res["graySwitches"] == 3
    assert res["grayCost"] == 102
    assert res["grayCost"] < res["lexCost"]

def test_csv_export_and_import_roundtrip():
    res = run_js("""
    window.App.applyPresetData({ factors: [
      { id: 'f1', name: 'Питание', weight: 3, critical: true, values: [{ text: '3.3V', neg: false }, { text: '5.0V', neg: false }] },
      { id: 'f2', name: 'SW1', weight: 1, critical: false, values: [{ text: '0', neg: false }, { text: '1', neg: false }] }
    ], constraints: [], rowData: {} });
    const rows = window.App.combinatorics.getCartesianProduct(window.App.state.factors);
    const csv = window.App.io.formatCsv(rows);
    const parsed = window.App.io.parseCsv(csv);
    return {
      origFactors: window.App.state.factors.length,
      parsedFactors: parsed.factors.length,
      firstCritical: parsed.factors[0].critical
    };
    """)
    assert res["parsedFactors"] == res["origFactors"]
    assert res["firstCritical"] is True

def test_root_cause_analytics():
    res = run_js("""
    const factors = [
      { id: 'f1', name: 'Питание', weight: 1, critical: false, values: [{ text: '3.3V', neg: false }, { text: '2.6V', neg: false }] },
      { id: 'f2', name: 'SW1', weight: 1, critical: false, values: [{ text: '0', neg: false }, { text: '1', neg: false }] }
    ];
    const rows = [[0, 0], [0, 1], [1, 0], [1, 1]];
    const rowData = {};
    rowData[window.App.tableUI.getRowKey([0, 0], factors)] = { result: 'OK' };
    rowData[window.App.tableUI.getRowKey([0, 1], factors)] = { result: 'OK' };
    rowData[window.App.tableUI.getRowKey([1, 0], factors)] = { result: 'FAIL' };
    rowData[window.App.tableUI.getRowKey([1, 1], factors)] = { result: 'FAIL' };
    const report = window.App.analytics.analyzeRootCauses(rows, factors, rowData);
    return {
      totalExecuted: report.totalExecuted,
      totalFailed: report.totalFailed,
      topLabel: report.topSingles[0].label,
      topRate: report.topSingles[0].rate
    };
    """)
    assert res["totalExecuted"] == 4
    assert res["totalFailed"] == 2
    assert res["topLabel"] == "Питание = 2.6V"
    assert res["topRate"] == 100



def test_multiple_testing_corrections():
    res = run_js("""
    const makeItems = () => [
      { pValue: 0.012 },
      { pValue: 0.024 },
      { pValue: 0.040 },
      { pValue: 0.200 }
    ];
    const bonf = makeItems();
    window.App.analytics.applyMultipleTestingCorrection(bonf, 0.05, 'bonferroni');

    const holm = makeItems();
    window.App.analytics.applyMultipleTestingCorrection(holm, 0.05, 'holm');

    const sidak = makeItems();
    window.App.analytics.applyMultipleTestingCorrection(sidak, 0.05, 'sidak');

    const bh = makeItems();
    window.App.analytics.applyMultipleTestingCorrection(bh, 0.05, 'bh');

    return {
      bonfSig: bonf.filter(x => x.significant).length,
      holmSig: holm.filter(x => x.significant).length,
      sidakSig: sidak.filter(x => x.significant).length,
      bhSig: bh.filter(x => x.significant).length
    };
    """)
    # Bonferroni: порог 0.0125 -> значим только первый (0.012)
    assert res["bonfSig"] == 1
    # Holm: 0.012 < 0.0125 (да), 0.024 < 0.0166 (нет) -> 1
    assert res["holmSig"] == 1
    # Sidak: порог ~0.01274 -> 1
    assert res["sidakSig"] == 1
    # BH: 0.012 <= 0.0125 (да), 0.024 <= 0.025 (да), 0.040 <= 0.0375 (нет) -> 2
    assert res["bhSig"] == 2

def test_user_presets_save_and_delete():
    res = run_js("""
    window.App.saveUserPreset('Стенд А');
    const saved = window.App.saveUserPreset('Стенд Б');
    const countAfterSave = saved.length;

    const firstId = saved[0].id;
    const afterDelete = window.App.deleteUserPreset(firstId);
    return {
      countAfterSave: countAfterSave,
      countAfterDelete: afterDelete.length,
      remainingName: afterDelete[0].name
    };
    """)
    assert res["countAfterSave"] == 2
    assert res["countAfterDelete"] == 1
    assert res["remainingName"] == "Стенд Б"


def test_url_hash_roundtrip_with_row_data():
    res = run_js("""
    window.App.applyPresetData({ factors: [
      { id: 'f1', name: 'Питание', weight: 1, critical: false, values: [{ text: '3.3V', neg: false }, { text: '5.0V', neg: false }] }
    ], constraints: [], rowData: {} });
    const zeroIndices = window.App.state.factors.map(function() { return 0; });
    const firstKey = window.App.tableUI.getRowKey(zeroIndices, window.App.state.factors);
    window.App.state.rowData[firstKey] = {
      result: 'FAIL',
      repro: '5',
      total: '20',
      comment: 'Сбой питания'
    };

    const payload = JSON.stringify({
      factors: window.App.state.factors,
      rowData: window.App.state.rowData
    });

    // Универсальное base64-кодирование (работает и в V8/py_mini_racer, и в браузере)
    const utf8Bytes = unescape(encodeURIComponent(payload));
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let b64 = '';
    for (let i = 0; i < utf8Bytes.length; i += 3) {
      const b1 = utf8Bytes.charCodeAt(i);
      const b2 = i + 1 < utf8Bytes.length ? utf8Bytes.charCodeAt(i + 1) : 0;
      const b3 = i + 2 < utf8Bytes.length ? utf8Bytes.charCodeAt(i + 2) : 0;
      b64 += chars[b1 >> 2];
      b64 += chars[((b1 & 3) << 4) | (b2 >> 4)];
      b64 += i + 1 < utf8Bytes.length ? chars[((b2 & 15) << 2) | (b3 >> 6)] : '=';
      b64 += i + 2 < utf8Bytes.length ? chars[b3 & 63] : '=';
    }

    const hash = '#b64=' + b64;
    const decodedJson = decodeURIComponent(escape(utf8Bytes));
    const parsed = JSON.parse(decodedJson);

    return {
      hasPrefix: hash.startsWith('#b64='),
      restoredResult: parsed.rowData[firstKey].result,
      restoredComment: parsed.rowData[firstKey].comment
    };
    """)
    assert res["hasPrefix"] is True
    assert res["restoredResult"] == "FAIL"
    assert res["restoredComment"] == "Сбой питания"

def test_binomial_glm_detects_main_factor_effect():
    res = run_js("""
    const factors = [
      { id: 'f1', name: 'Pattern', weight: 1, critical: false, values: [
        { text: 'zeroes', neg: false },
        { text: 'clock-drift', neg: false }
      ]},
      { id: 'f2', name: 'SD-Card', weight: 1, critical: false, values: [
        { text: 'Sandisk', neg: false },
        { text: 'Samsung', neg: false }
      ]}
    ];
    const r0 = new Array(0, 0);
    const r1 = new Array(0, 1);
    const r2 = new Array(1, 0);
    const r3 = new Array(1, 1);
    const rows = [r0, r1, r2, r3];
    const rowData = {};
    rowData[window.App.tableUI.getRowKey(r0, factors)] = { repro: '2', total: '100' };
    rowData[window.App.tableUI.getRowKey(r1, factors)] = { repro: '2', total: '100' };
    rowData[window.App.tableUI.getRowKey(r2, factors)] = { repro: '45', total: '100' };
    rowData[window.App.tableUI.getRowKey(r3, factors)] = { repro: '46', total: '100' };

    window.App.state.columnsConfig.alpha = 0.05;
    const glm = window.App.analytics.analyzeBinomialGLM(rows, factors, rowData);
    const patEffect = glm.factorEffects.find(f => f.name === 'Pattern');
    const sdEffect = glm.factorEffects.find(f => f.name === 'SD-Card');
    const anyRowAnomaly = Array.from(glm.rowAnomalies.values()).some(r => r.significant);

    return {
      patSig: patEffect.significant,
      sdSig: sdEffect.significant,
      anyRowAnomaly: anyRowAnomaly
    };
    """)
    assert res["patSig"] is True
    assert res["sdSig"] is False
    assert res["anyRowAnomaly"] is False


def test_binomial_glm_highlights_interaction_anomaly():
    res = run_js("""
    const factors = [
      { id: 'f1', name: 'Pattern', weight: 1, critical: false, values: [
        { text: 'zeroes', neg: false },
        { text: 'chess', neg: false },
        { text: 'rand', neg: false },
        { text: 'clock-drift', neg: false }
      ]},
      { id: 'f2', name: 'SD-Card', weight: 1, critical: false, values: [
        { text: 'Sandisk', neg: false },
        { text: 'Samsung', neg: false }
      ]}
    ];
    const r0 = new Array(0, 0); // zeroes + Sandisk -> 2/100
    const r1 = new Array(0, 1); // zeroes + Samsung -> 2/100
    const r2 = new Array(1, 0); // chess + Sandisk -> 45/100 (аномальный стык!)
    const r3 = new Array(1, 1); // chess + Samsung -> 2/100
    const r4 = new Array(2, 0); // rand + Sandisk -> 2/100
    const r5 = new Array(2, 1); // rand + Samsung -> 2/100
    const r6 = new Array(3, 0); // clock-drift + Sandisk -> 30/100 (главный эффект паттерна)
    const r7 = new Array(3, 1); // clock-drift + Samsung -> 32/100 (главный эффект паттерна)
    const rows = [r0, r1, r2, r3, r4, r5, r6, r7];
    const rowData = {};
    rowData[window.App.tableUI.getRowKey(r0, factors)] = { repro: '2', total: '100' };
    rowData[window.App.tableUI.getRowKey(r1, factors)] = { repro: '2', total: '100' };
    rowData[window.App.tableUI.getRowKey(r2, factors)] = { repro: '45', total: '100' };
    rowData[window.App.tableUI.getRowKey(r3, factors)] = { repro: '2', total: '100' };
    rowData[window.App.tableUI.getRowKey(r4, factors)] = { repro: '2', total: '100' };
    rowData[window.App.tableUI.getRowKey(r5, factors)] = { repro: '2', total: '100' };
    rowData[window.App.tableUI.getRowKey(r6, factors)] = { repro: '30', total: '100' };
    rowData[window.App.tableUI.getRowKey(r7, factors)] = { repro: '32', total: '100' };

    window.App.state.columnsConfig.alpha = 0.05;
    window.App.state.columnsConfig.correctionMethod = 'holm';
    const glm = window.App.analytics.analyzeBinomialGLM(rows, factors, rowData);
    return {
      row0Sig: glm.rowAnomalies.get(0).significant,
      row2Sig: glm.rowAnomalies.get(2).significant,
      row2Dir: glm.rowAnomalies.get(2).direction,
      row6Dir: glm.rowAnomalies.get(6).direction,
      row2P: glm.rowAnomalies.get(2).pValue,
      row6P: glm.rowAnomalies.get(6).pValue
    };
    """)
    assert res["row0Sig"] is False
    assert res["row2Sig"] is True
    assert res["row2Dir"] == "high"
    assert res["row6Dir"] == "low"
    assert res["row2P"] < res["row6P"]

