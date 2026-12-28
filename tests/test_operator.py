from pathlib import Path

import pytest

from test_examples_ui import page


@pytest.fixture
def operator(page):
    root = Path(__file__).resolve().parents[1]
    if not page.evaluate('!!App.operator'):
        page.add_style_tag(path=str(root / 'css/operator.css'))
        page.add_script_tag(path=str(root / 'js/operator.js'))
    page.evaluate('''() => {
        App.operator.init();
        const s = App.state;
        s.factors = ['А','Б','В','Г','Д'].map((name,i) => ({
            id: 'f'+i, name, weight: i ? 1 : 9,
            values: [0,1,2].map(n => ({id:`v${i}_${n}`, text:String(n), disabled:n===2}))
        }));
        s.factors[3].lockedId = 'v3_1';
        s.factors[4].disabled = true;
        s.factors[4].values[0].disabled = true;
        s.constraints = [{items:[{factorId:'f1', op:'=', value:'1'}, {factorId:'f2', op:'=', value:'0'}]}];
        s.mustInclude = [];
        s.currentRows = [[0,0,0,1,1], [1,0,0,1,1], [0,1,1,1,1], [1,1,1,1,1]];
        Object.assign(s.columnsConfig, {resultOkLabel:'Да',resultFailLabel:'Нет',resultSkipLabel:'Пропуск'});
        s.rowData = {};
        s.currentRows.forEach((r,i) => {
            s.rowData[App.getRowKey(r,s.factors)] = {result:['Нет','Да','Да',''][i],comment:'текст',custom:[]};
        });
        window.calls = [];
        App.toast = msg => window.message = msg;
        App.refresh = arg => {
            calls.push(arg);
            App.tableUI.renderTable(s.currentRows, () => App.refresh(false));
            App.operator.render();
        };
        App.refresh(false);
        calls.length = 0;
    }''')
    return page.locator('#operatorToolbar')


def test_no_operator_mode(operator):
    assert operator.get_by_text('Режим оператора').count() == 0


def test_compare(page, operator):
    compare = page.locator('#gridActions').get_by_text('Сравнить опыты')
    reset = page.get_by_text('Сбросить фильтры', exact=True)
    for expanded in (False, True):
        if expanded:
            compare.click()
        assert compare.bounding_box()['y'] == reset.bounding_box()['y']
    other = operator.locator('select').last
    other.select_option('3')
    nearest = operator.get_by_text('Ближайший', exact=False)
    nearest.click()
    assert other.input_value() == '1'
    operator.get_by_role('checkbox').check()
    nearest.click()
    assert other.input_value() == '2'
    assert 'различий: 2 · вес переключений: 2' in operator.inner_text()
    assert page.evaluate('[calls,App.state.mustInclude]') == [[], []]


@pytest.mark.parametrize('controls', [False, True])
def test_checks_require_confirmation(page, operator, controls):
    page.evaluate('''() => {
        App.state.currentRows.splice(1, 2);
        App.operator.render();
    }''')
    page.locator('#gridActions').get_by_text('Сравнить опыты').click()
    preview = operator.get_by_text('Контроли:' if controls else 'Промежуточные', exact=False)
    preview.click()
    expected = [['1','0','0','1','1']]
    if controls:
        expected.append(['0','0','1','1','1'])
    assert operator.locator('li').count() == len(expected)
    assert page.evaluate('[calls,App.state.mustInclude]') == [[], []]
    operator.get_by_text('Добавить в обязательные', exact=False).click()
    assert page.evaluate('calls') == ['append']
    assert page.evaluate('App.state.mustInclude.map(r=>r.items.map(x=>x.value))') == expected
    preview.click()
    assert not operator.locator('li').count()


def test_print(page, operator):
    page.evaluate('window.print = () => {window.printed = true}')
    page.locator('.export-group').get_by_text('План для печати / PDF').click()
    assert page.evaluate('window.printed')
    paper = page.locator('#operatorPaper')
    assert not paper.is_visible()
    page.emulate_media(media='print')
    assert paper.is_visible() and not page.locator('#planTable').is_visible()
    assert paper.locator('tbody tr').count() == 4
    assert paper.locator('thead th').count() == 8
    assert paper.locator('tbody tr').first.locator('.op-changed').count() == 0
    assert paper.locator('tbody tr').nth(1).locator('.op-changed').inner_text() == 'Δ 1'
    assert '□ Пропуск' in paper.inner_text()
    page.evaluate("dispatchEvent(new Event('afterprint'))")
    assert not paper.is_visible()
