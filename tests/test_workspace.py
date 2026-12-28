from test_examples_ui import page


def test_sticky_header_and_table(page):
    page.select_option('#exampleSelect', 'builtin:sandwich')
    for width in (1600, 900):
        page.set_viewport_size({'width': width, 'height': 800})
        page.evaluate('window.scrollTo(0, document.querySelector("#planTable").getBoundingClientRect().top + scrollY + 100)')
        page.wait_for_function('''() => {
            const header = document.querySelector('.app-header').getBoundingClientRect();
            const th = document.querySelector('#planTable th').getBoundingClientRect();
            return scrollY > 0 && header.top === 0 && Math.abs(th.top - header.bottom) < 1;
        }''')


def test_clear_history_and_restore_order(page):
    page.select_option('#exampleSelect', 'builtin:sandwich')
    page.evaluate('''() => {
        const s = App.state;
        for (const row of s.currentRows) s.rowData[App.getRowKey(row, s.factors)].result = '';
        App.refresh(false);
    }''')
    page.locator('.res-opt-btn').first.click()
    before = page.evaluate('JSON.stringify([App.state.currentRows, Object.values(App.state.rowData).filter(App.hasRecordData)])')
    page.once('dialog', lambda dialog: dialog.dismiss())
    page.click('#btnClearTable')
    assert page.locator('.active-ok').count() == 1
    page.once('dialog', lambda dialog: dialog.accept())
    page.click('#btnClearTable')
    assert not page.locator('.active-ok').count()
    page.keyboard.press('Control+z')
    assert page.evaluate('JSON.stringify([App.state.currentRows, Object.values(App.state.rowData).filter(App.hasRecordData)])') == before
    page.keyboard.press('Control+y')
    assert not page.locator('.active-ok').count()
    page.click('#btnUndo')
    assert page.locator('.active-ok').count() == 1
    page.select_option('#exampleSelect', 'builtin:case08')
    assert page.is_disabled('#btnUndo') and page.is_disabled('#btnRedo')


def test_count_constraints_and_disabled_domains(page):
    page.click('#btnReset')
    page.click('#btnAddTumbler')
    page.fill('#tumblerCount', '4')
    page.select_option('#tumblerRule', 'exact')
    page.fill('#tumblerK', '2')
    page.click('#submitFactor')
    page.click('#cardModeFull')
    assert page.evaluate('App.state.currentRows.length') == 6
    assert page.evaluate('App.state.currentRows.every(row => row.reduce((a,b)=>a+b)===2)')
    page.locator('.ft-lock').nth(1).click()
    page.select_option('#sortMode', 'weighted_gray')
    assert page.evaluate('App.state.currentRows.length') == 3
    assert page.evaluate('App.state.currentRows.every(row=>row[0]===1)')
    page.locator('.factor-card').nth(1).locator('.ft-row .ft-power').click()
    assert page.evaluate('App.state.currentRows.length') == 2
    assert page.evaluate('App.state.currentRows.every(row=>row[0]===1 && row[1]===0)')
    page.click('#cardModeNWise')
    assert page.evaluate('App.state.currentRows.length') == 2


def test_reference_and_hidden_records(page):
    page.select_option('#exampleSelect', 'builtin:case41')
    card = page.locator('.factor-card').first
    card.locator('.ft-reference').last.click()
    base = page.evaluate('''() => {const s=App.state;
      return App.analytics.analyzeBinomialGLM(s.currentRows,s.factors,s.rowData).factorEffects.find(e=>e.fIdx===0).baseLevel;
    }''')
    assert base == 'Второй'
    card.locator('.ft-level .ft-power').first.click()
    assert page.evaluate('App.state.currentRows.length') == 2
    assert page.evaluate('App.state.currentRows.every(row=>row[0]===1)')
    page.reload()
    card.locator('.ft-level .ft-power').first.click()
    assert page.evaluate('App.state.currentRows.length') == 4
    assert page.locator('.stat-num-input').first.input_value() == '1'


def test_fold_and_weight_estimate(page):
    page.select_option('#exampleSelect', 'builtin:case08')
    page.fill('#moneyPerWeight', '2')
    page.fill('#secondsPerWeight', '1')
    page.locator('#secondsPerWeight').press('Tab')
    weight = page.evaluate('App.state._lastStats.weightCost')
    estimate = page.locator('#switchEstimate')
    assert estimate.locator('.summary-pill').all_text_contents() == [f'{weight} с', f'{2*weight} ден. ед.']
    assert f'Вес переключений: {weight}' in page.inner_text('#strategySummary')
    assert page.locator('#summaryBar .summary-pill').count() == 1
    assert 'с результатом:' in page.inner_text('#summaryBar')
    assert not page.locator('.card-header:has(#btnClearTable) .section-summary').count()
    page.fill('#moneyPerWeight', '0')
    page.fill('#secondsPerWeight', '10')
    page.locator('#secondsPerWeight').press('Tab')
    assert estimate.inner_text() == '1 мин 50 с'
    page.fill('#secondsPerWeight', '0')
    page.locator('#secondsPerWeight').press('Tab')
    assert estimate.locator('.summary-pill').count() == 0
    fold = page.locator('.section-fold').first
    fold.click()
    assert page.is_hidden('#factorsGrid')
    fold.press('Enter')
    assert page.is_visible('#factorsGrid')
    page.select_option('#hypothesisControls select', '3')
    assert 'Минимальный порядок точного правила: 3' in page.inner_text('#hypothesisReport')
    assert page.locator('#minimalRanking li strong').first.inner_text().count('Замкнут') == 3
