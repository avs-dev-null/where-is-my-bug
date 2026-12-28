from test_core import run_js


SETUP = '''
const factors = ['A','B','C'].map((id,i) => ({id,name:id,weight:i+1,values:[{text:'0'},{text:'1'}]}));
const rows = [[0,0,0],[0,1,1],[1,0,1],[1,1,0]];
const executed = rows.map(rowIndices => ({rowIndices,failed:!!rowIndices[2]}));
'''


def test_even_parity_equality_rule():
    assert run_js(SETUP + '''
      const all = window.App.combinatorics.getCartesianProduct(factors);
      const obs = all.map(rowIndices => ({rowIndices, failed: rowIndices[0] === rowIndices[1]}));
      const s = window.App.clarify.suggest(factors, [], all, obs, 2);
      return [s.best.errors, s.minimumOrder, s.best.models[0].kind, s.best.models[0].label, s.confirmed];
    ''') == [0, 2, 'xor0', 'A = B', True]


def test_odd_parity_still_wins_for_differing_values():
    assert run_js(SETUP + '''
      const all = window.App.combinatorics.getCartesianProduct(factors);
      const obs = all.map(rowIndices => ({rowIndices, failed: rowIndices[0] !== rowIndices[1]}));
      const s = window.App.clarify.suggest(factors, [], all, obs, 2);
      return [s.best.errors, s.best.models[0].kind, s.confirmed];
    ''') == [0, 'xor1', True]


def test_exact_rule_needs_a_counterexample():
    assert run_js(SETUP + '''
      const subset = [[0, 1, 0], [1, 0, 0]];
      const obs = subset.map(rowIndices => ({rowIndices, failed: true}));
      const s = window.App.clarify.suggest(factors, [], subset, obs, 2);
      return [s.best.errors, s.confirmed, s.support.matched, s.support.other, s.minimumOrder];
    ''') == [0, False, 2, 0, None]


def test_single_observation_is_not_confirmed():
    assert run_js(SETUP + '''
      const subset = [[0, 0, 0], [1, 1, 0]];
      const obs = subset.map((rowIndices, i) => ({rowIndices, failed: i === 0}));
      const s = window.App.clarify.suggest(factors, [], subset, obs, 2);
      return [s.best.errors, s.confirmed];
    ''') == [0, False]


def test_xor_and_single_separated_by_cheapest_control():
    assert run_js(SETUP + '''
      const s = App.clarify.suggest(factors, [], rows, executed);
      return [s.group.errors,s.row,s.cost,s.group.models.map(h=>h.predict(s.row)).sort()];
    '''.replace('App.clarify', 'window.App.clarify')) == [0, [0, 1, 0], 1, [False, True]]


def test_existing_control_reused():
    assert run_js(SETUP + '''
      return window.App.clarify.suggest(factors, [], [...rows,[0,1,0]], executed).index;
    ''') == 4


def test_no_valid_control():
    assert run_js(SETUP + '''
      const rules = [[0,0,1],[0,1,0],[1,0,0],[1,1,1]].map(r=>({items:r.map((v,i)=>({factorId:factors[i].id,value:String(v)}))}));
      const s = window.App.clarify.suggest(factors, rules, rows, executed);
      return [!!s.group, !!s.row, s.limited];
    ''') == [True, False, False]


def test_four_way_interaction_even_when_lower_orders_insufficient():
    assert run_js(SETUP + '''
      factors.push({...factors[0], id:'D',name:'D'});
      const all = window.App.combinatorics.getCartesianProduct(factors);
      const obs = all.map(rowIndices=>({rowIndices,failed:rowIndices.every(Boolean)}));
      return [3,4].map(n=>{
        const s = window.App.clarify.suggest(factors,[],all,obs,n);
        return [s.best.errors, s.minimumOrder];
      });
    ''') == [[1, None], [0, 4]]


def test_auto_finds_four_way_xor_after_uninformative_lower_orders():
    assert run_js(SETUP + '''
      factors.push({...factors[0], id:'D', name:'D'});
      const all = window.App.combinatorics.getCartesianProduct(factors);
      const obs = all.map(rowIndices => ({rowIndices, failed:!!rowIndices.reduce((a,b)=>a^b)}));
      const {auto, depth} = window.App.clarify.getSearch(factors);
      const s = window.App.clarify.suggest(factors, [], all, obs, depth);
      return [auto, depth, s.completed, s.minimumOrder, s.best.models[0].kind === 'xor1'];
    ''') == [True, 4, 4, 4, True]


def test_minimum_order_below_search_limit():
    assert run_js(SETUP + '''
      const all = window.App.combinatorics.getCartesianProduct(factors);
      const obs = all.map(rowIndices=>({rowIndices,failed:rowIndices[0] !== rowIndices[1]}));
      return window.App.clarify.suggest(factors,[],all,obs,3).minimumOrder;
    ''') == 2
