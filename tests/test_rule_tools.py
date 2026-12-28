from pathlib import Path

import pytest

from test_examples_ui import page


@pytest.fixture
def tools(page):
    page.click('#btnReset')
    root = Path(__file__).resolve().parents[1]
    if not page.evaluate('!!App.ruleTools'):
        page.add_style_tag(path=str(root / 'css/rule-tools.css'))
        page.add_script_tag(path=str(root / 'js/rule-tools.js'))
        page.evaluate('App.ruleTools.init()')
    return page


def test_must_include_template_dialog(tools):
    p = tools
    p.click('#btnAddTumbler')
    p.click('#submitFactor')
    p.evaluate('''() => {
        const real = App.refresh;
        window.refreshes = [];
        App.refresh = flag => { refreshes.push(flag); return real(flag); };
        App.toast = message => { window.lastToast = message; };
    }''')
    assert p.evaluate("[...document.querySelectorAll('#btnMustTemplate, #btnAddMustInclude')].map(b=>b.id)") \
        == ['btnMustTemplate', 'btnAddMustInclude']
    p.click('#btnMustTemplate')
    assert p.inner_text('.rule-dialog h2') == 'Правило обязательных тестов'
    first = p.locator('.must-cond').first
    first.locator('select').nth(1).select_option('1')
    assert '«SW0» = «1»' in p.inner_text('#mustSummary')
    p.click('#mustAddCondition')
    assert '«SW1» = «0»' in p.inner_text('#mustSummary')
    assert p.locator('#mustModeLabel').is_hidden()
    assert 'ровно одна строка' in p.inner_text('#mustSummary')
    p.click('#mustApply')
    assert p.evaluate('App.state.mustInclude.map(t => [t.items.map(i => i.value), t.mode])') == [[['1', '0'], 'one']]
    assert p.evaluate("App.state.mustInclude[0].items.map(i => App.state.factors.find(f => f.id === i.factorId).name)") == ['SW0', 'SW1']
    assert p.evaluate('window.refreshes') == [True]
    assert p.locator('#mustIncludeList .must-include-item').count() == 1


def test_matrix_and_templates(tools):
    p = tools
    p.click('#btnAddTumbler')
    p.click('#submitFactor')
    p.evaluate('''() => {
        window.refreshes = [];
        App.refresh = flag => refreshes.push(flag);
        App.toast = message => window.lastToast = message;
    }''')
    p.click('#btnRuleTemplates')
    p.select_option('#ruleKind', 'require')
    p.select_option('#ruleValueA', '1')
    assert 'Если «SW0» = «1», то «SW1» = «0»' in p.inner_text('#ruleSummary')
    p.click('#ruleApply')
    assert p.evaluate('App.state.constraints[0].items.map(i=>[i.op,i.value])') == [['=', '1'], ['!=', '0']]
    p.click('#btnRuleMatrix')
    assert p.locator('#ruleMatrix input:checked').count() == 4
    p.locator('#ruleMatrix input').nth(1).uncheck()
    p.select_option('#ruleA', '1')
    assert not p.locator('#ruleMatrix input').nth(2).is_checked()
    p.click('#ruleApply')
    assert p.evaluate('App.state.constraints[1].items.map(i=>i.value)') == ['0', '1']
    p.click('#btnRuleMatrix')
    p.locator('#ruleMatrix input').nth(1).check()
    p.click('#ruleCancel')
    assert p.evaluate('App.state.constraints.length') == 2
    p.click('#btnRuleMatrix')
    p.locator('#ruleMatrix input').nth(1).check()
    p.click('#ruleApply')
    assert p.evaluate('App.state.constraints.map(c=>c.items[1].op)') == ['!=']
    assert p.evaluate('refreshes') == [True] * 3


def capture_batch(p):
    # Inspect the contract at the factor creation boundary, independently of generation.
    p.evaluate('''() => {
        App.factorsUI.addNTumblers = ({names, excluded, buildRules}) => {
            window.batch = {excluded: [...excluded], rules: buildRules(names.map(id => ({id})))};
        };
    }''')
    p.click('#submitFactor')
    return p.evaluate('window.batch')


def test_count_rules(tools):
    p = tools
    p.click('#btnAddTumbler')
    p.fill('#tumblerCount', '3')
    p.uncheck('#modeTable input[value="100"]')
    p.uncheck('#modeTable input[value="110"]')
    for kind, allowed in [('exact', 2), ('min', 5), ('max', 3)]:
        p.select_option('#tumblerRule', kind)
        assert f'Разрешено {allowed} из 8' in p.inner_text('#modeCount')
        assert p.locator('#modeTable input:checked').count() == allowed
    p.select_option('#tumblerRule', 'range')
    p.fill('#tumblerK', '2')
    p.click('#submitFactor')
    assert 'Минимум' in p.inner_text('#factorError')
    p.fill('#tumblerMax', '3')
    batch = capture_batch(p)
    assert batch['excluded'] == ['110']
    rule, = batch['rules']
    assert (rule['minMatches'], rule['maxMatches']) == (2, 3)
    assert rule['items'] == [dict(factorId=f'SW{i}', op='=', value='1') for i in range(3)]


def test_large_batch_and_sequence(tools):
    p = tools
    p.click('#btnAddTumbler')
    p.fill('#tumblerCount', '20')
    p.select_option('#tumblerRule', 'exact')
    p.fill('#tumblerK', '10')
    assert '184756 из 1048576' in p.inner_text('#modeCount')
    assert not p.locator('#modeTable tr').count()
    p.select_option('#tumblerRule', 'adjacent')
    assert '17711 из 1048576' in p.inner_text('#modeCount')
    p.select_option('#tumblerRule', 'sequential')
    p.fill('#tumblerCount', '3')
    assert p.locator('#modeTable input:checked').evaluate_all('xs=>xs.map(x=>x.value)') == ['000', '100', '110', '111']
    rules = capture_batch(p)['rules']
    assert [[(i['factorId'], i['value']) for i in c['items']] for c in rules] == [
        [('SW0', '0'), ('SW1', '1')], [('SW1', '0'), ('SW2', '1')]]
