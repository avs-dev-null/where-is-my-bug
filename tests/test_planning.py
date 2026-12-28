from itertools import combinations, product

from test_core import run_js


SETUP = """
const {generateNWise, sortRows} = window.App.combinatorics;
const binary = n => Array.from({length:n}, (_, id) => ({id, values:[{text:'a'}, {text:'b'}]}));
const item = (factorId, value='b') => ({factorId, value});
"""


def test_seed_coverage_and_reuse():
    out = run_js(SETUP + """
    return generateNWise(binary(3), 2, [], [
      {id:1, mode:'one', items:[item(0)]},
      {id:2, mode:'one', items:[item(0,'a'),item(1,'a'),item(2,'a')]}
    ], [[1,1,0],[1,1,0],[0,1,1],[1,0,1],[2,0,0],[0]]);
    """)
    assert out == dict(rows=[[1, 1, 0], [0, 1, 1], [1, 0, 1], [0, 0, 0]],
                       conflicts=[], rawTotal=8, validTotal=8)


def test_all_and_conflicts():
    out = run_js(SETUP + """
    const f = binary(4);
    f[2].values[1].neg = f[3].values[1].neg = true;
    return generateNWise(f, 2, [{items:[item(0),item(1)]}], [
      {id:'all', mode:'all', items:[item(0)]},
      {id:'blocked', mode:'one', items:[item(0),item(1)]},
      {id:'neg', mode:'all', items:[item(2),item(3)]},
      {id:'missing', mode:'one', items:[item(1,'x')]}
    ], [[1,1,0,0],[0,0,1,1]]);
    """)
    assert out['conflicts'] == ['blocked', 'neg', 'missing']
    assert out['validTotal'] == 9
    assert sorted(r for r in out['rows'] if r[0]) == [[1, 0, 0, 0], [1, 0, 0, 1], [1, 0, 1, 0]]
    assert all(not (a and b or c and d) for a, b, c, d in out['rows'])


def test_large_constrained_triples_and_critical():
    out = run_js(SETUP + """
    const f = binary(25);
    f.slice(2,6).forEach(x => x.critical = true);
    return generateNWise(f, 3, [{items:[item(0),item(1)]}], [
      {id:7, mode:'one', items:[item(0),item(1)]},
      {id:8, mode:'one', items:[item(0),item(23)]}
    ], [Array(25).fill(0)]);
    """)
    rows = out['rows']
    assert out['rawTotal'] == 2**25 and out['validTotal'] is None
    assert out['conflicts'] == [7]
    assert rows[0] == [0] * 25 and rows[1][0] == rows[1][23] == 1
    assert len(rows) == len(set(map(tuple, rows)))
    assert len({tuple(r[2:6]) for r in rows}) == 16
    for i, j, k in combinations(range(25), 3):
        expected = {p for p in product(range(2), repeat=3)
                    if not (i == 0 and j == 1 and p[0] and p[1])}
        assert {(r[i], r[j], r[k]) for r in rows} == expected


def test_full_and_bounded_generation():
    out = run_js(SETUP + """
    const full = generateNWise(binary(2), 2, [], [{id:4, mode:'all', items:[item(1)]}], [[1,1]]);
    try { generateNWise(binary(40), 10, []); }
    catch (e) { return [full, e instanceof Error]; }
    """)
    assert out[1]
    assert out[0]['rows'][0] == [1, 1]
    assert len(out[0]['rows']) == out[0]['validTotal'] == 4


def test_large_sort_preserves_subset():
    assert run_js(SETUP + """
    const f = binary(15);
    f[0].weight = 100;
    const rows = Array.from({length:10000}, (_, n) => f.map((_, i) => (n >> i) & 1));
    const original = new Set(rows);
    return ['gray','weighted_gray'].every(mode => {
      const result = sortRows(rows, f, mode, false);
      return new Set(result).size === rows.length && result.every(r => original.has(r));
    });
    """)
