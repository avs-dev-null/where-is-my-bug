from pathlib import Path

import pytest


@pytest.fixture
def page():
    pw = pytest.importorskip('playwright.sync_api')
    with pw.sync_playwright() as driver:
        if not Path(driver.chromium.executable_path).exists():
            pytest.skip('Install Chromium with python -m playwright install chromium')
        browser = driver.chromium.launch()
        tab = browser.new_page(offline=True)
        tab.set_default_timeout(4000)
        errors = []
        tab.on('pageerror', lambda e: errors.append(str(e)))
        # Интерфейс по умолчанию угадывает язык из системы; тесты проверяют русские надписи.
        tab.add_init_script("try { localStorage.setItem('pict_planner_language_v1', 'ru'); } catch (e) {}")
        tab.goto((Path(__file__).resolve().parents[1] / 'index.html').as_uri())
        yield tab
        browser.close()
        assert not errors


def test_curated_examples_and_theme(page):
    keys = page.locator('#exampleSelect optgroup option').evaluate_all('opts=>opts.map(o=>o.value.slice(8))')
    assert len(keys) == len(set(keys)) == 36
    assert keys[11:13] == ['waffleHeat', 'bikeTires']
    labels = page.locator('#exampleSelect optgroup option').all_text_contents()
    for i, label in enumerate(labels, 1):
        assert label.startswith(f'{i}. ')
        assert not label.split('. ', 1)[1].split('. ', 1)[0].isdigit()
    assert not {'case37', 'case38'}.intersection(keys)
    assert keys[:5] == ['sandwich', 'pancakeStats', 'lightXor', 'laundry', 'popcorn']
    assert page.evaluate('Object.values(App.BUILTIN_EXAMPLES).every(e=>e.description?.trim())')
    assert keys[5:11] == ['wifi', 'charging', 'printerJam', 'callEcho', 'monitor', 'laptop']
    for key in keys[:11]:
        page.select_option('#exampleSelect', 'builtin:' + key)
        assert page.locator('#exampleDescription').is_visible()
        assert page.locator('#analyticsOutput .cause-badge, #statisticsOutput .cause-badge').count()
        if key != 'sandwich':
            assert page.locator('#planTable .row-stat-high .stat-sig-badge.high').first.is_visible(), key
        else:
            assert not page.is_checked('#chkColStats')
            assert page.evaluate('Object.values(App.state.rowData).every(r => r.result && !r.repro && !r.total)')
            assert not page.locator('.glm-table').count()
            assert page.evaluate('App.state.factors.length') == 5
            assert page.evaluate("Object.values(App.state.rowData).filter(r=>r.result==='Невкусно').length") == 8
            pairs = page.locator('#analyticsOutput .analytics-box').last
            leader = pairs.locator('.cause-row').first
            assert leader.locator('.glm-setting').all_text_contents() == ['Соус: Кетчуп', 'Красный лук: Есть']
            assert leader.locator('.glm-setting strong').all_text_contents() == ['Кетчуп', 'Есть']
            scores = pairs.locator('.cause-badge').all_text_contents()
            # Other pairs add nothing to the 50% rate of a single ingredient.
            assert scores == ['8/8 (100%)']
        if key == 'lightXor':
            assert page.evaluate('App.state.factors.length') == 4
            assert page.locator('#btnClarify').is_visible()
            assert 'XOR' in page.inner_text('#hypothesisReport')
    assert 'case23' not in keys
    page.select_option('#exampleSelect', 'builtin:case03')
    assert page.evaluate('App.getPinnedRows().length') == 4
    assert page.inner_text('#btnTheme') == '🌙'
    page.click('#btnTheme')
    page.reload()
    assert page.inner_text('#btnTheme') == '☀️'
    assert page.get_attribute('html', 'data-theme') == 'dark'
    page.click('#btnTheme')
    assert page.get_attribute('html', 'data-theme') is None


def test_preset_numbering_after_delete(page):
    for name in ['Первый', 'Второй']:
        page.once('dialog', lambda dialog: dialog.accept(name))
        page.click('#btnSavePreset')
    options = page.locator('#presetSelect optgroup option')
    assert options.all_text_contents() == ['1. ★ Первый', '2. ★ Второй']
    second = options.last.get_attribute('value')
    page.select_option('#presetSelect', label='1. ★ Первый')
    page.once('dialog', lambda dialog: dialog.accept())
    page.click('#btnDeletePreset')
    assert options.all_text_contents() == ['1. ★ Второй']
    assert options.first.get_attribute('value') == second
    assert page.evaluate('App.getUserPresets()[0].name') == 'Второй'


@pytest.fixture
def tasting_counts(page):
    page.select_option('#exampleSelect', 'builtin:sandwich')
    page.evaluate('''() => {
        const s = App.state;
        s.columnsConfig.showStats = true;
        for (const row of s.currentRows) {
            const rec = s.rowData[App.getRowKey(row, s.factors)];
            rec.total = '100';
            rec.repro = rec.result === 'Невкусно' ? (row[0] === row[1] ? '95' : '55') : '0';
        }
        App.refresh(false);
    }''')


def test_pancakes_use_rates_without_binary_rules(page):
    page.select_option('#exampleSelect', 'builtin:pancakeStats')
    assert page.locator('#hypothesisReport').is_hidden()
    assert page.locator('#minimalRanking').is_hidden()
    assert page.locator('#analyticsOutput').is_hidden()
    assert '150/200 (75%)' in page.inner_text('#statisticsOutput')
    assert page.inner_text('#executedCount') == '8'
    assert not page.locator('#plots option[value=binary]').count()
    page.select_option('#hypothesisControls select', '1')
    assert 'Тройки факторов' not in page.inner_text('#statisticsOutput')


def test_all_tasty_clears_failure_rule_without_erasing_counts(page, tasting_counts):
    rule = page.locator('#hypothesisReport .rule-exact .ranking-settings')
    assert rule.is_visible()
    assert rule.locator('.glm-setting').all_text_contents() == ['Соус: Кетчуп', 'Красный лук: Есть']
    assert rule.text_content() == 'Соус: Кетчуп И Красный лук: Есть'
    counts = 'Object.values(App.state.rowData).map(r => [r.repro, r.total])'
    before = page.evaluate(counts)
    page.get_by_text('Установить все в Вкусно', exact=True).click()
    assert '0/32 (0%)' in page.inner_text('#analyticsOutput')
    assert page.locator('#hypothesisReport').is_hidden()
    assert not page.locator('#hypothesisReport .rule-exact').count()
    assert page.evaluate(counts) == before
    assert page.locator('.glm-table').is_visible()
    assert '600/3200' in page.inner_text('#statisticsOutput')
    page.uncheck('#chkColStats')
    assert page.locator('#statisticsOutput').is_hidden()
    assert not page.locator('.glm-table').count()
    page.check('#chkColStats')
    page.uncheck('#chkColResult')
    assert page.locator('#analyticsOutput').is_hidden()
    assert '600/3200' in page.inner_text('#statisticsOutput')


def test_xor_alias_warning_until_distinguishing_run(page):
    page.select_option('#exampleSelect', 'builtin:lightXor')
    report = page.locator('#hypothesisReport')
    warning = report.locator('.alias-warning').first
    assert warning.is_visible() and 'XOR-алиасинг' in warning.inner_text()
    assert not report.locator('.rule-exact').count()
    assert 'Минимальный порядок точного правила: 2' in report.inner_text()
    assert warning.locator('.cause-badge').all_text_contents() == ['Совпадений: 8/8'] * 2
    assert 'A=Вверх XOR B=Вверх' in warning.inner_text()
    assert 'C=Вверх XOR D=Вверх' in warning.inner_text()
    page.evaluate('''() => {
        const s = App.state;
        const record = s.rowData[App.getRowKey([0,0,0,1], s.factors)];
        Object.assign(record, {result: 'Темно', total: 100, repro: 0});
        App.refresh(false);
    }''')
    exact = report.locator('.rule-exact')
    assert exact.is_visible() and 'XOR' in exact.inner_text()
    assert exact.locator('.glm-setting').all_text_contents() == ['A: Вверх', 'B: Вверх']
    assert 'Совпадений: 9/9' in exact.inner_text()
    assert not report.locator('.alias-warning:first-child').count()


def test_three_contacts_keep_hypothesis_depth(page):
    page.select_option('#exampleSelect', 'builtin:case08')
    depth = page.locator('#hypothesisControls select')
    report = page.locator('#hypothesisReport')
    assert depth.input_value() == 'auto'
    assert 'Авто: гипотезы проверены до N = 3' in report.inner_text()
    assert 'Минимальный порядок точного правила: 3' in report.inner_text()
    depth.select_option('3')
    assert 'Минимальный порядок точного правила: 3' in report.inner_text()
    assert not page.get_by_text('Проверить сочетания до N').count()
    for _ in range(2):
        assert depth.input_value() == '3'
        assert report.locator('.rule-exact .glm-setting').all_text_contents() == [
            'Первый контакт: Замкнут', 'Второй контакт: Замкнут', 'Третий контакт: Замкнут']
        assert 'Совпадений: 8/8' in report.locator('.rule-exact').inner_text()
        page.click('#btnRunAnalysis')
    depth.select_option('2')
    assert not report.locator('.rule-exact').count()
    assert 'Точного правила при N ≤ 2 не найдено' in report.inner_text()
    assert 'Расхождений: 1 из 8' in report.inner_text()


def test_failure_condition_uses_danger_style_and_coverage_note(page):
    page.select_option('#exampleSelect', 'builtin:case05')
    block = page.locator('#hypothesisReport .rule-exact')
    assert block.is_visible()
    assert 'Условие сбоя: правило совпало со всеми наблюдениями' in block.inner_text()
    assert page.evaluate('''() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--danger)';
        document.body.append(probe);
        const want = getComputedStyle(probe).color;
        probe.remove();
        return getComputedStyle(document.querySelector('.rule-exact')).borderLeftColor === want;
    }''')
    assert 'Выполнено' not in page.inner_text('#hypothesisReport')
    page.select_option('#exampleSelect', 'builtin:lightXor')
    assert 'Выполнено 8 из 16 строк плана' in page.inner_text('#hypothesisReport')
    page.select_option('#exampleSelect', 'builtin:browser')
    assert 'План сокращён (N-wise, N = 2): сочетания из 3 и более факторов' in page.inner_text('#hypothesisReport')
    page.evaluate("() => { App.state.coverageMode = 'full'; App.refresh(true); }")
    assert 'План сокращён' not in page.inner_text('#hypothesisReport')


def test_parity_note_matches_coverage_mode(page):
    page.select_option('#exampleSelect', 'builtin:case10')
    report = page.locator('#hypothesisReport')
    assert 'контраст между значениями' in report.inner_text()
    assert 'Покрытие N-wise его не гарантирует' not in report.inner_text()
    assert 'При полном переборе' in report.inner_text()
    page.evaluate("() => { App.state.coverageMode = 'nwise'; App.state.nWise = 3; App.refresh(true); }")
    assert 'Покрытие N-wise его не гарантирует' in report.inner_text()
    assert 'При полном переборе' not in report.inner_text()


def test_equality_rule_found_in_radios_example(page):
    page.select_option('#exampleSelect', 'builtin:case06')
    report = page.locator('#hypothesisReport')
    assert 'совпало со всеми наблюдениями' in report.inner_text()
    assert 'Первая рация = Вторая рация' in report.inner_text()
    assert report.locator('.rule-exact').is_visible()
    assert 'Минимальный порядок точного правила: 2' in report.inner_text()
    assert 'контраст' in report.inner_text()


def test_nwise_value_is_capped_by_factor_count(page):
    page.select_option('#exampleSelect', 'builtin:sandwich')
    n = page.locator('#nWiseValue')
    assert n.get_attribute('max') == '5'
    n.fill('12')
    n.press('Tab')
    assert n.input_value() == '5'
    assert page.evaluate('App.state.nWise') == 5
    assert page.evaluate('App.state.coverageMode') == 'nwise'
    page.evaluate('() => { App.state.factors[0].disabled = true; App.refresh(true); }')
    assert n.get_attribute('max') == '4'
    assert n.input_value() == '4' and page.evaluate('App.state.nWise') == 4
    page.evaluate('() => { App.state.factors[1].disabled = true; App.state.factors[2].disabled = true; App.state.factors[3].disabled = true; App.refresh(true); }')
    assert n.get_attribute('max') == '2' and page.evaluate('App.state.nWise') == 2
    n.fill('1')
    n.press('Tab')
    assert n.input_value() == '2'


def test_rankings_follow_search_depth(page, tasting_counts):
    depth = page.locator('#hypothesisControls select')
    rankings = page.locator('#analyticsOutput .analytics-box')
    glm = page.locator('.glm-rankings .analytics-box')
    assert depth.input_value() == 'auto'
    assert rankings.count() == 3
    depth.select_option('5')
    assert rankings.count() == 6
    depth.select_option('auto')
    assert rankings.count() == 3
    depth.select_option('4')
    assert rankings.count() == 5 and glm.count() == 4
    assert 'Подозрительные тройки факторов' in rankings.nth(3).inner_text()
    assert rankings.nth(3).locator('.cause-row').count() == 0
    assert rankings.nth(4).locator('.cause-row').count() == 0
    assert 'Четвёрки факторов' in glm.last.inner_text()
    assert '2/2 (100%)' in glm.last.inner_text()
    assert '2/4 (50%)' in glm.nth(2).inner_text()
    assert all(box.locator('.cause-row').count() <= 5 for box in glm.all() + rankings.all())
    depth.select_option('1')
    assert rankings.count() == 2 and glm.count() == 1
    assert 'Пары факторов для проверки' not in page.inner_text('#analyticsDetails')
    page.select_option('#exampleSelect', 'builtin:case08')
    depth.select_option('3')
    assert '1/1 (100%)' in rankings.last.inner_text()
    assert 'Тройки факторов для проверки' in page.inner_text('#analyticsDetails')


def test_sort_glm_reports_without_reordering_plan(page, tasting_counts):
    plan = page.evaluate('App.state.currentRows')
    table = page.locator('.glm-table')
    buttons = table.locator('th button')
    assert buttons.count() == 9
    assert table.locator('th[aria-sort=ascending]').text_content() == 'p'
    buttons.first.click()
    numbers = table.locator('tbody td:first-child')
    ids = [int(s[1:]) for s in numbers.all_text_contents()]
    assert ids == sorted(ids)
    buttons.first.press('Enter')
    assert [int(s[1:]) for s in numbers.all_text_contents()] == ids[::-1]
    buttons.nth(4).click()
    assert table.locator('tbody tr').first.locator('.low').count() == 1
    buttons.nth(4).click()
    assert table.locator('tbody tr').first.locator('.high').count() == 1
    factors = page.locator('#analyticsDetails table:not(.glm-table)')
    factors.locator('th button').first.click()
    names = factors.locator('tbody td:first-child').all_text_contents()
    assert names == sorted(names)
    assert page.evaluate('App.state.currentRows') == plan


def test_glm_ranking_and_anomaly_table(page, tasting_counts):
    rankings = page.locator('.glm-rankings .analytics-box')
    assert rankings.count() >= 4
    assert '4/8 (50%)' in rankings.nth(1).inner_text()
    assert rankings.locator('.cause-badge.warn').count()
    rows = page.locator('.glm-table tbody tr')
    assert rows.count() == 8
    assert rows.locator('.high').count() == rows.locator('.low').count() == 4
    high = rows.filter(has_text='Выше прогноза модели').first
    assert high.locator('.glm-setting').count() == 5
    assert high.locator('td').count() == 9
    assert '95/100' in high.inner_text() and '75.0%' in high.inner_text()
    assert '+20.0 п.п.' in high.inner_text()
    page.select_option('#exampleSelect', 'builtin:case01')
    assert not rankings.count() and not rows.count()


def test_all_examples_have_data(page):
    for key in page.evaluate('App.exampleGroups.flatMap(group => group.keys)'):
        page.select_option('#exampleSelect', 'builtin:' + key)
        assert page.evaluate('''() => {
            const s = App.state, cfg = s.columnsConfig;
            const copy = [s.description, ...Object.values(s.caseInfo || {}), ...Object.values(s.rowData).map(r => r.comment)].join(' ');
            if (/=|[01]{2,} [01]{2,}| AND | OR | XOR | NOT /.test(copy)) return false;
            const observed = s.currentRows.filter(row => {
                const r = s.rowData[App.getRowKey(row, s.factors)];
                return r && ((cfg.showResult && r.result && r.result !== cfg.resultSkipLabel)
                    || (cfg.showStats && +r.total > 0 && r.repro !== '' && +r.repro >= 0 && +r.repro <= +r.total)
                    || (cfg.showSamples && App.samples.describe(r.samples).n));
            });
            return s.factors.filter((_, i) => new Set(observed.map(row => row[i])).size > 1).length >= 2;
        }'''), key


def test_multiline_description(page):
    page.select_option('#exampleSelect', 'builtin:sandwich')
    field = page.locator('#experimentDescription')
    field.fill('Условия')
    single = field.bounding_box()['height']
    field.press('End')
    field.press('Enter')
    assert field.bounding_box()['height'] > single
    text = 'Условия\n\nРезультат'
    field.fill(text)
    page.reload()
    assert field.input_value() == text
    assert field.bounding_box()['height'] > single
    assert field.evaluate('el => el.scrollHeight <= el.clientHeight')
    field.fill('Итог')
    assert field.bounding_box()['height'] == single


def test_tumbler_preview_and_rules(page):
    page.click('#btnReset')
    page.click('#btnAddTumbler')
    assert page.locator('#modeTable th').all_text_contents() == ['Разрешён', 'SW0', 'SW1']
    page.uncheck('#modeTable input[value="10"]')
    page.fill('#tumblerName', 'PIN')
    page.fill('#tumblerStart', '7')
    assert page.locator('#modeTable th').all_text_contents() == ['Разрешён', 'PIN7', 'PIN8']
    page.click('#submitFactor')
    assert page.evaluate('App.state.currentRows') == [[0, 0], [0, 1], [1, 1]]
    page.click('#btnAddTumbler')
    page.fill('#tumblerCount', '1')
    page.uncheck('#modeTable input[value="0"]')
    page.click('#submitFactor')
    assert page.evaluate('App.state.currentRows.every(r=>r[2]===1)')
    page.click('#btnAddTumbler')
    page.fill('#tumblerCount', '6')
    assert page.locator('#modeTable tbody tr').count() == 0
    page.click('#showModes')
    page.click('#nextModes')
    page.uncheck('#modeTable input[value="111111"]')
    page.click('#prevModes')
    page.click('#submitFactor')
    page.reload()
    assert page.evaluate('App.state.constraints.length') == 3
    assert page.evaluate('App.state.currentRows.length') == 3 * 63
    assert page.evaluate('App.state.currentRows.every(r=>!r.slice(-6).every(Boolean))')
