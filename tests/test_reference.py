import json
from itertools import product

import numpy as np
import pytest
import statsmodels.api as sm
from scipy.optimize import root
from scipy.stats import chi2, norm
from statsmodels.stats.multitest import multipletests

from test_core import run_js
from test_statistics import SETUP


def test_chi_square_survival():
    cases = [[0, 1], [0.001, 2], [3.84, 1], [340.84, 1], [206.548, 2], [1100, 9], [74, 80]]
    actual = run_js(f'return {cases}.map(([x,d]) => App.analytics.chiSquarePValue(x,d));')
    for p, (x, df) in zip(actual, cases):
        assert p == pytest.approx(chi2.sf(x, df), rel=1e-11, abs=0)


def test_pearson_extreme_tail():
    results = run_js(SETUP + '''
        add([0,0,0], 0, 100); add([0,1,0], 100, 100);
        add([1,0,0], 100, 100); add([1,1,0], 0, 100);
        return [...model().rowAnomalies.values()];
    ''')
    assert len(results) == 4
    for item in results:
        assert item['pValue'] == pytest.approx(2 * norm.sf(20), rel=1e-11, abs=0)


def test_grouped_glm_against_statsmodels():
    rows = list(product([0, 1], repeat=3))
    k = np.array([4, 9, 10, 23, 18, 41, 34, 57])
    n = np.array([41, 53, 65, 77, 80, 91, 92, 101])
    data = [[list(row), int(y), int(total)] for row, y, total in zip(rows, k, n)]
    result = run_js(SETUP + f'for (const row of {json.dumps(data)}) add(...row);' + '''
        const m = model();
        return {rows: [...m.rowAnomalies.values()], effects: m.factorEffects, levels: m.levelEffects};
    ''')
    X = sm.add_constant(np.array(rows, dtype=float))

    def fit(x):
        model = sm.GLM(np.column_stack([k, n-k]), x, family=sm.families.Binomial())
        # Solve the penalized score directly: fit_regularized uses a fixed optimizer tolerance.
        penalty = np.full(x.shape[1], 1e-3)
        penalty[0] = 0
        fit = root(lambda b: model.score(b) - penalty * b, np.zeros(x.shape[1]), tol=1e-11)
        assert fit.success and np.max(np.abs(fit.fun)) < 1e-8
        return fit.x, model.loglike(fit.x)

    beta, ll = fit(X)
    np.testing.assert_allclose([v['coef'] for v in result['levels']], beta[1:], atol=2e-6)
    p = sm.families.links.Logit().inverse(X @ beta)
    w = n * p * (1-p)
    weighted = X * np.sqrt(w[:, None])
    h = np.diag(weighted @ np.linalg.pinv(weighted))
    z = (k-n*p) / np.sqrt(w * (1-h))
    for key, expected in [('pExpected', p), ('h', h), ('pearsonZ', z)]:
        np.testing.assert_allclose([r[key] for r in result['rows']], expected, atol=2e-6)
    for effect in result['effects']:
        _, reduced_ll = fit(np.delete(X, effect['fIdx'] + 1, axis=1))
        assert effect['lrtStat'] == pytest.approx(2 * (ll - reduced_ll), abs=1e-7)


def test_sample_summary_against_numpy():
    values = [-2, 0.5, 0.25, 1, 2, 1, 30]
    actual = run_js(f'return App.samples.describe({values}.join(","));')
    for key, expected in [('mean', np.mean(values)), ('median', np.median(values)),
                          ('variance', np.var(values, ddof=1)), ('sd', np.std(values, ddof=1))]:
        assert actual[key] == pytest.approx(expected)


def test_corrections_against_statsmodels():
    methods = {'holm': 'holm', 'bh': 'fdr_bh', 'bonferroni': 'bonferroni', 'sidak': 'sidak'}
    ps = [1e-30, .009, .012, .024, .049, .4]
    actual = run_js(f'const ps = {ps}, methods = {list(methods)};' + '''
        return methods.map(method => {
            const items = ps.map(pValue => ({pValue}));
            App.analytics.applyMultipleTestingCorrection(items, 0.05, method);
            return items.map(i => i.significant);
        });
    ''')
    for decisions, method in zip(actual, methods.values()):
        assert decisions == multipletests(ps, method=method)[0].tolist()
