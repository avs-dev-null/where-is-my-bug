from pathlib import Path

import pytest

from test_examples_ui import page


@pytest.fixture
def plots(page):
    root = Path(__file__).resolve().parents[1]
    if not page.evaluate('!!App.plots'):
        page.add_script_tag(path=str(root / 'js/plots.js'))
    if not page.locator('#plots').count():
        page.evaluate("document.body.appendChild(document.createElement('div')).id = 'plots'")
    page.add_style_tag(path=str(root / 'css/plots.css'))
    page.evaluate('''() => {
      const host = document.getElementById('plots');
      document.body.append(host);
      const factors = ['off', 'a', 'b', 'c'].map(id => ({
        id, name: id, disabled: id === 'off',
        values: [0, 1].map(i => ({text: id + i}))
      }));
      const rows = [[0,0,0,0], [0,0,0,1], [0,1,0,0], [0,0,1,1]];
      const rowData = {};
      Object.assign(App.state, { factors, rowData, constraints: [],
        columnsConfig: { showStats: true, showSamples: true, showResult: true } });
      const records = [
        {result:'FAIL', repro:'1', total:'1', samples:'10'},
        {result:'OK', repro:'0', total:'9', samples:'2 2 2'},
        {result:'OK', samples:'bad'}, {samples:'-2 0'}
      ];
      rows.forEach((row,i) => rowData[App.getRowKey(row, factors)] = records[i]);
      window.redraw = () => {
        const glm = App.analytics.analyzeBinomialGLM(rows, factors, rowData);
        const res = App.analytics.analyzeRootCauses(rows, factors, rowData, glm);
        App.plots.render(rows, res, glm);
      };
      redraw();
    }''')
    return page.locator('#plots')


def test_plot_examples(page):
    plots = page.locator('#plots')
    page.select_option('#exampleSelect', 'builtin:waffleHeat')
    assert plots.locator('svg circle').count() == 30
    cells = plots.locator('td')
    assert cells.nth(15).inner_text().startswith('12%')
    assert cells.nth(21).inner_text().startswith('78%')
    page.select_option('#exampleSelect', 'builtin:bikeTires')
    assert plots.locator('[name=metric]').input_value() == 'mean'
    assert cells.nth(2).inner_text() == cells.nth(7).inner_text()
    plots.locator('[name=split]').select_option(label='Покрытие')
    assert plots.locator('svg').count() == 2
    assert [cells.nth(i).inner_text().splitlines()[0] for i in (2, 7, 12, 17)] == ['145', '155', '180', '170']


def test_weighted_rates_and_gaps(plots):
    metric = plots.locator('[name=metric]')
    metric.select_option('rate')
    cells = plots.locator('td')
    assert cells.first.inner_text().splitlines() == ['10%', '1/10']
    assert plots.locator('svg circle').count() == 1
    metric.select_option('binary')
    assert cells.first.inner_text().splitlines() == ['50%', '1/2']
    assert cells.nth(1).inner_text().startswith('0%')
    assert cells.last.inner_text() == '—'
    assert plots.locator('svg g line').count() == 1
    metric.select_option('attempts')
    assert cells.first.inner_text() == '10'
    assert not plots.locator('button').count()


def test_samples_and_split(page, plots):
    plots.locator('[name=metric]').select_option('mean')
    assert plots.locator('td').first.inner_text().splitlines() == ['4', 'n = 4']
    assert plots.locator('td').nth(2).inner_text().startswith('-1')
    assert plots.locator('svg circle').count() == 2
    plots.locator('[name=metric]').select_option('sd')
    assert plots.locator('td').first.inner_text().splitlines()[0] == '4'
    assert 'off' not in plots.inner_text()
    plots.locator('[name=split]').select_option('c')
    plots.locator('[name=x]').select_option('b')
    page.evaluate('redraw()')
    assert plots.locator('[name=y]').input_value() == 'a'
    assert plots.locator('[name=split]').input_value() == 'c'
    assert plots.locator('[name=metric]').input_value() == 'sd'
    assert plots.locator('table').count() == plots.locator('svg').count() == 2
    page.evaluate('App.state.factors[2].disabled = true; redraw()')
    assert plots.locator('[name=x]').input_value() == 'c'
    assert plots.locator('[name=split]').is_disabled()
    assert plots.locator('table').count() == 1


def test_auto_metric_follows_data(page, plots):
    metric = plots.locator('[name=metric]')
    assert metric.input_value() == 'rate'
    page.evaluate('''() => {
      App.state.columnsConfig.showSamples = false;
      for (const rec of Object.values(App.state.rowData)) {
        delete rec.result;
        delete rec.total;
        delete rec.repro;
      }
      redraw();
    }''')
    assert metric.input_value() == 'plan'
    page.evaluate('App.state.columnsConfig.showSamples = true; redraw()')
    assert metric.input_value() == 'mean'
    assert plots.locator('svg circle').count() == 2


def test_lazy_render_and_size_limit(page, plots):
    plots.locator('summary').click()
    page.evaluate('redraw()')
    assert not plots.locator('table, svg').count()
    plots.locator('summary').click()
    plots.locator('svg').wait_for()
    page.evaluate('''() => {
      const f = App.state.factors[1];
      while (f.values.length < 40) f.values.push({text: 'Уровень ' + f.values.length});
      redraw();
    }''')
    assert 'Слишком большой' in plots.inner_text()
    assert not plots.locator('table, svg').count()
