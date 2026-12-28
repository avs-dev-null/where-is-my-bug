import pytest

from test_core import run_js
from test_examples_ui import page


def test_sample_descriptives():
    s, single, bad, empty, extreme = run_js(r'''
      return ['1.5; 2.5\n3.5\t4.5', '0', '1; NaN; 2', '', '1 2 2 3 100'].map(window.App.samples.describe);
    ''')
    assert s['mean'] == s['median'] == 3
    assert s['variance'] == pytest.approx(5 / 3)
    assert s['sd'] == pytest.approx((5 / 3)**0.5)
    assert single['variance'] is None and single['mean'] == 0
    assert 'error' in bad and not empty
    assert extreme['outliers'] == [100]


def test_sample_separators():
    results = run_js("return ['1,5,9', '1;5;9', '1, 5; 9'].map(window.App.samples.describe);")
    assert results[0] == results[1] == results[2]
    assert results[0]['n'] == 3 and results[0]['mean'] == 5


@pytest.mark.parametrize('key, row, note', [
    ('samplePing', 4, 'Выбросы: 240'),
    ('sampleCoffee', 6, 'Нетипичное среднее: 74'),
    ('sampleScale', 7, 'Повышенный разброс'),
])
def test_sample_demos(page, key, row, note):
    page.select_option('#exampleSelect', 'builtin:' + key)
    assert page.is_checked('#chkColSamples')
    assert page.evaluate('Object.values(App.state.rowData).every(r => r.samples && !r.result && !r.total && !r.repro)')
    alerts = page.locator('#planTable .sample-alert')
    assert alerts.count() == 1
    assert note in alerts.inner_text()
    assert f'#{row} · {note}' in page.inner_text('#sampleReport')
    fields = page.locator('.sample-input')
    fields.nth(row - 1).fill(fields.first.input_value())
    assert alerts.count() == 0
    assert page.locator('#sampleReport .cause-row').count() == 0


def test_sample_table_and_inversion(page):
    page.select_option('#exampleSelect', 'builtin:sandwich')
    page.check('#chkColStats')
    page.check('#chkColSamples')
    inputs = page.locator('.sample-input')
    for i, value in enumerate(['1; 2; 2; 3; 100', '1', '2', '3', '4']):
        inputs.nth(i).fill(value)
    first = page.locator('.sample-summary').first
    assert 'Нетипичное среднее' in first.inner_text()
    assert 'Выбросы: 100' in first.inner_text()
    page.uncheck('#chkColStats')
    assert page.locator('#chkColSamples').is_hidden()
    assert page.locator('#sampleReport').is_hidden()
    assert inputs.count() == 0
    assert 'Значения выборки' not in page.evaluate('App.io.formatCsv(App.state.currentRows)')
    page.check('#chkColStats')
    assert page.locator('#chkColSamples').is_checked()
    assert inputs.first.input_value() == '1; 2; 2; 3; 100'
    page.locator('.res-btn-group').first.locator('button').last.click()
    page.click('#btnSwapResults')
    assert page.locator('.active-skip').count() == 1
    assert page.locator('.active-fail').count() == 23
    page.click('#btnSwapResults')
    assert page.locator('.active-fail').count() == 8
    page.reload()
    assert inputs.first.input_value() == '1; 2; 2; 3; 100'
    assert 'Выбросы: 100' in first.inner_text()
    assert 'Дисперсия' in page.evaluate('App.io.formatCsv(App.state.currentRows)')
