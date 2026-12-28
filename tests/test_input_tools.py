from pathlib import Path

import pytest

from test_examples_ui import page


ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def tools(page):
    if not page.evaluate('!!App.inputTools'):
        page.add_script_tag(path=ROOT / 'js/input-tools.js')
        page.add_style_tag(path=ROOT / 'css/input-tools.css')
    page.evaluate('''() => {
        window.calls = [];
        const refresh = App.refresh || (() => { App.prepareRecords(); App.saveCurrentState(); });
        App.refresh = flag => { calls.push(flag); refresh(flag); };
        App.toast = msg => calls.push(msg);
        App.inputTools.init();
        App.inputTools.init();
    }''')
    assert page.locator('#btnInputTools + #btnAddRange').count() == 1
    page.click('#btnInputTools')
    return page.locator('#inputTools')


def test_pict_preview_merge(page, tools):
    page.evaluate('''() => {
        App.state.factors = [{id:'f1', name:'Цвет', weight:9, critical:true,
            values:[{id:'v1', text:'Синий', neg:false}]}];
        App.state.constraints = [];
        App.state.mustInclude = [];
    }''')
    tools.locator('[name=mode]').select_option('merge')
    data = tools.locator('textarea')
    apply = tools.locator('[type=submit]')
    data.fill('Цвет: Белый\nОшибка')
    assert apply.is_disabled()
    data.fill('Цвет: "Белый')
    assert apply.is_disabled()
    data.fill('# пример\nцвет: ~Синий, Белый; ~"1,5"\nЦвет: Белый\nМатериал: <b>, A')
    assert 'Цвет (3): Синий, Белый, ~"1,5"' in page.inner_text('#itPreview')
    assert tools.locator('#itPreview b').count() == 0
    assert page.evaluate('App.state.factors[0].values.length') == 1
    assert page.evaluate('calls') == []
    apply.click()
    first, second = page.evaluate('App.state.factors')
    assert (first['id'], first['weight'], first['critical']) == ('f1', 9, True)
    assert first['values'][0] == dict(id='v1', text='Синий', neg=False)
    assert first['values'][2]['neg']
    assert second['name'] == 'Материал' and second['id'] != 'f1'
    flag, message = page.evaluate('calls')
    assert flag is True and message


def test_spreadsheet_replace(page, tools):
    tools.locator('[name=mode]').select_option('replace')
    data = tools.locator('textarea')
    data.fill('А\tБ\r\n1,5\t"да\tнет"\r\n2\t\r\n\t~нет')
    assert page.text_content('#itPreview') == 'А (2): "1,5", 2\nБ (2): "да\\tнет", ~нет'
    data.fill('А\t1,5\t2\nБ\t~нет\tнет')
    tools.locator('[name=transpose]').check()
    tools.locator('[name=dedup]').uncheck()
    assert 'Б (2): ~нет, нет' in page.inner_text('#itPreview')
    apply = tools.locator('[type=submit]')
    before = page.evaluate('App.state.factors')
    page.once('dialog', lambda dialog: dialog.dismiss())
    apply.click()
    assert page.evaluate('App.state.factors') == before
    page.once('dialog', lambda dialog: dialog.accept())
    apply.click()
    assert page.evaluate('App.state.factors.map(f=>f.values.map(v=>v.text))') == [['1,5', '2'], ['нет', 'нет']]
    assert page.evaluate('[App.state.constraints, App.state.mustInclude]') == [[], []]
    assert not page.evaluate('Object.values(App.state.rowData).some(App.hasRecordData)')


def test_template_append(page, tools):
    # По умолчанию страница пустая: создаём стартовый фактор явно.
    page.evaluate('''() => {
        App.applyPresetData({ factors: [{ id: 'f1', name: 'Цвет', weight: 9, critical: true,
            values: [{ text: 'красный' }, { text: 'синий' }] }], constraints: [], rowData: {} });
        App.refresh(true);
    }''')
    name = page.evaluate('App.state.factors[0].name')
    total = page.evaluate('App.state.factors.length')
    tools.locator('[name=source]').select_option('template')
    tools.locator('[name=template]').select_option('Сеть')
    tools.locator('[name=factor]').fill(name)
    tools.locator('[type=submit]').click()
    assert page.evaluate('App.state.factors.length') == total + 1
    last = page.evaluate('App.state.factors.at(-1)')
    assert last['name'] == name + ' (2)'
    assert last['values'][-1]['neg']


def test_sequences(page, tools):
    tools.locator('[name=source]').select_option('sequence')
    sequence = tools.locator('[name=sequence]')
    apply = tools.locator('[type=submit]')
    for kind, expected in [
        ('linear', '1, 2, 3, 4, 5, 6, 7, 8, 9, 10'), ('geometric', '1, 2, 4, 8, 16'),
        ('even', '1, 3.25, 5.5, 7.75, 10'), ('nominal', '99, 100, 101'),
        ('percent', '90, 100, 110'), ('boundaries', '0, 1, 2, 9, 10, 11'),
        ('powers', '1, 2, 4, 8, 16'), ('log', '1, 1.77827941004, 3.16227766017, 5.6234132519, 10')
    ]:
        sequence.select_option(kind)
        assert page.inner_text('#itPreview').endswith(': ' + expected), kind
    tools.locator('[name=count]').fill('101')
    assert apply.is_disabled()
    tools.locator('[name=count]').fill('4')
    tools.locator('[name=start]').fill('0')
    assert apply.is_disabled()
    sequence.select_option('linear')
    tools.locator('[name=end]').fill('-0,3')
    for invalid in ['0', '1e-8', '2x', '']:
        tools.locator('[name=step]').fill(invalid)
        assert apply.is_disabled()
    tools.locator('[name=step]').fill('0,1')
    apply.click()
    assert page.evaluate('App.state.factors.at(-1).values.map(v=>v.text)') == ['0', '-0.1', '-0.2', '-0.3']
