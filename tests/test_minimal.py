from pathlib import Path

from test_examples_ui import page


ROOT = Path(__file__).resolve().parents[1]


def mount(page, example):
    page.select_option('#exampleSelect', 'builtin:' + example)
    if not page.evaluate('!!App.minimal'):
        page.add_script_tag(path=ROOT / 'js/minimal.js')
        page.add_style_tag(path=ROOT / 'css/minimal.css')
    page.evaluate('''() => {
        if (!document.querySelector('#minimalRanking')) {
            document.querySelector('#hypothesisReport').after(
                Object.assign(document.createElement('div'), {id: 'minimalRanking'}));
        }
        window.runRanking = (depth, rows = App.state.currentRows) => {
            const { factors, rowData } = App.state;
            const glm = App.analytics.analyzeBinomialGLM(rows, factors, rowData);
            const res = App.analytics.analyzeRootCauses(rows, factors, rowData, glm);
            App.minimal.render(rows, res, glm, depth);
        };
        runRanking(2);
    }''')
    return page.locator('#minimalRanking')


def test_sandwich_direction_and_controls(page):
    box = mount(page, 'sandwich')
    assert box.is_visible() and not box.locator('button').count()
    first = box.locator('li').first
    text = first.inner_text()
    assert 'Кетчуп' in text and 'Красный лук=Есть' in text
    assert 'Поддержка: 8/32' in text and 'охват: 8/8' in text
    assert 'контрпримеры: 0' in text and '95% ДИ' in text
    first.locator('summary').click()
    assert first.inner_text().count('→') == 2
    box.locator('select').select_option('OK')
    assert 'OK: 24/32' in box.inner_text()
    assert 'охват: 16/24' in first.inner_text()
    page.evaluate('runRanking(3)')
    assert box.locator('select').input_value() == 'OK'
    assert box.locator('li').count() == 2


def test_contacts_depth_and_disabled(page):
    box = mount(page, 'case08')
    first = box.locator('li').first
    assert 'контрпримеры: 1 (№' in first.inner_text()
    page.evaluate('runRanking(3)')
    assert first.locator('strong').inner_text().count('=Замкнут') == 3
    assert 'одно наблюдение' in first.inner_text()
    assert first.locator('details').text_content().count('→') == 3
    page.evaluate('App.state.factors[1].disabled = true; runRanking(3)')
    assert 'Второй контакт' not in box.text_content()
    assert 'контрпримеры: 1' in first.inner_text()


def test_partial_aliases_and_missing_controls(page):
    box = mount(page, 'case08')
    page.evaluate('runRanking(3, [App.state.currentRows[0], App.state.currentRows[7]])')
    assert box.locator('li').count() == 1
    assert 'Неполное покрытие' in box.inner_text()
    assert 'Неразличимы' in box.inner_text()
    assert 'нет пары' in box.text_content()
    page.evaluate('runRanking(2, [])')
    assert box.is_hidden()
    assert not box.locator('li').count()


def test_bounded_search(page):
    box = mount(page, 'case08')
    page.evaluate('''() => {
        const factors = App.state.factors = Array(24).fill(App.state.factors[0]);
        const rows = [factors.map(() => 0), factors.map(() => 0), factors.map(() => 1)];
        const executed = rows.map((rowIndices, rowIdx) => ({rowIdx, rowIndices, failed: !rowIdx}));
        App.minimal.render(rows, {executed}, null, 12);
    }''')
    assert 'лимит поиска' in box.inner_text()
    assert 0 < box.locator('li').count() <= 5
