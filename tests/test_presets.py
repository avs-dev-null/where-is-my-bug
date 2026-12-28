import json
from pathlib import Path

import pytest

from test_core import ROOT_DIR, run_js


def test_batch_renames_duplicates_and_rejects_partial_import():
    assert run_js('''
      const app = window.App;
      app.saveUserPreset('План');
      const bundle = app.exportPresets();
      app.importPresets(bundle);
      bundle.presets.push({name:'Ошибка',data:{}});
      let rejected = false;
      try { app.importPresets(bundle); } catch { rejected = true; }
      const users = app.getUserPresets();
      return [users.map(p=>p.name), new Set(users.map(p=>p.id)).size, rejected];
    ''') == [['План', 'План (2)'], 2, True]


def test_stale_builtin_draft_uses_current_example_text():
    pw = pytest.importorskip('playwright.sync_api')
    with pw.sync_playwright() as driver:
        if not Path(driver.chromium.executable_path).exists():
            pytest.skip('Install Chromium with python -m playwright install chromium')
        browser = driver.chromium.launch()
        page = browser.new_page(offline=True)
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        # Тесты проверяют русские надписи: язык фиксируем до загрузки страницы.
        page.add_init_script("try { localStorage.setItem('pict_planner_language_v1', 'ru'); } catch (e) {}")
        page.goto((ROOT_DIR / 'index.html').as_uri())
        page.evaluate('''() => {
          const key = 'builtin:case07';
          const data = JSON.parse(JSON.stringify(App.BUILTIN_EXAMPLES['case07']));
          data.description = 'Старое формульное описание';
          data.caseInfo = { kind: 'logic', problem: 'Чехол B устраняет блики от лампы A',
            input: '00 01 10 11', method: 'Проверить подавление', truth: 'A AND NOT B', expected: '0010' };
          delete data._examplesRev;
          localStorage.setItem('pict_planner_user_presets_v1',
            JSON.stringify([{ id: key, name: 'черновик', updatedAt: 1, data }]));
          localStorage.setItem('pict_planner_current_state_v1',
            JSON.stringify({ ...data, _activePreset: key }));
        }''')
        page.reload()
        page.select_option('#exampleSelect', 'builtin:case07')
        assert page.locator('#exampleInfo').is_visible()
        assert 'A AND NOT B' not in page.inner_text('#exampleInfo')
        assert page.inner_text('#exampleProblem') == 'Камера: как убрать блики?'
        assert 'Старое формульное описание' not in page.inner_text('#exampleDescription')
        assert page.evaluate('App.state._examplesRev') == 2
        assert page.evaluate('Object.keys(App.state.rowData).length') > 0
        assert not errors
        browser.close()


def test_all_cases_and_offline_bundle(tmp_path):
    pw = pytest.importorskip('playwright.sync_api')
    with pw.sync_playwright() as driver:
        if not Path(driver.chromium.executable_path).exists():
            pytest.skip('Install Chromium with python -m playwright install chromium')
        browser = driver.chromium.launch()
        page = browser.new_page(offline=True)
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        # Тесты проверяют русские надписи: язык фиксируем до загрузки страницы.
        page.add_init_script("try { localStorage.setItem('pict_planner_language_v1', 'ru'); } catch (e) {}")
        page.goto((ROOT_DIR / 'index.html').as_uri())
        # Каталог сценариев живёт в js/cases-data.js; проверяем сами примеры.
        cases = page.evaluate('() => App.CASES_DATA.map(c => ({ id: c.id, input: c.input }))')
        assert len(cases) == 50
        select = page.locator('#exampleSelect')
        presets = page.locator('#presetSelect')
        assert presets.is_disabled()
        for case in cases:
            key = 'case' + case['id']
            if key in ('case37', 'case38'):
                assert not page.evaluate('key => key in App.BUILTIN_EXAMPLES', key)
                continue
            if not select.locator(f'option[value="builtin:{key}"]').count():
                continue
            select.select_option('builtin:' + key)
            info = page.evaluate('App.state.caseInfo')
            # Видимое описание примера читаемое, а не голый вектор входа.
            assert info['input'] != case['input'], key
            assert page.locator('#exampleProblem').text_content() == info['problem']
            assert not errors
        assert page.evaluate('App.exportPresets().presets.length') == 0
        assert not select.locator('option[value="builtin:case24"]').count()
        select.select_option('builtin:lightXor')
        assert page.locator('#hypothesisControls #btnClarify').is_visible()
        assert page.locator('#analyticsSection > .card-header + #coverageBar + #completionBar + #hypothesisControls').is_visible()
        assert page.locator('#analyticsSection button:not(#btnRunAnalysis, #btnClarify, .sort-column)').count() == 0
        assert page.locator('#analyticsOutput .cause-badge').count() > 0
        assert 'Уилсона' not in page.locator('#analyticsOutput').inner_text()
        assert 'Уилсона' in page.locator('#analyticsDetails').inner_text()
        select.select_option('builtin:case41')
        counter = page.locator('.stat-num-input').first
        page.fill('#experimentDescription', 'Замеры после прогрева')
        counter.fill('7')
        counter.press('Tab')
        select.select_option('builtin:case01')
        select.select_option('builtin:case41')
        assert counter.input_value() == '7'
        page.once('dialog', lambda d: d.accept('Статистика'))
        page.click('#btnSavePreset')
        assert select.input_value() == ''
        saved = presets.input_value()
        assert saved.startswith('user:')
        counter.fill('9')
        counter.press('Tab')
        page.reload()
        assert presets.input_value() == saved and not select.input_value()
        assert counter.input_value() == '9'
        with page.expect_download() as event:
            page.click('#btnExportPresets')
        path = tmp_path / 'bundle.json'
        event.value.save_as(path)
        # В набор пресетов попадают только пользовательские пресеты, без черновиков примеров.
        assert len(json.loads(path.read_text(encoding='utf8'))['presets']) == 1
        page.evaluate('localStorage.clear()')
        page.reload()
        page.set_input_files('#presetsInput', path)
        page.wait_for_function('App.getUserPresets().length === 1')
        presets.select_option(label='1. ★ Статистика')
        assert not select.input_value()
        assert page.is_visible('#btnDeletePreset')
        assert counter.input_value() == '9'
        assert page.input_value('#experimentDescription') == 'Замеры после прогрева'
        select.select_option('builtin:case41')
        assert not presets.input_value()
        assert not page.is_visible('#btnDeletePreset')
        assert counter.input_value() == '1', 'правки примера в набор не уезжают'
        page.click('#btnRestoreExample')
        page.click('#restoreDialog [value=restore]')
        page.wait_for_function("document.querySelector('.stat-num-input').value === '1'")
        assert counter.input_value() == '1'
        assert page.input_value('#experimentDescription') == page.evaluate('App.BUILTIN_EXAMPLES.case41.description')
        page.click('#btnAddRange')
        page.fill('#rangeName', 'Шаг')
        page.fill('#rangeStart', '2')
        page.fill('#rangeEnd', '1')
        page.fill('#rangeStep', '0.001')
        page.click('#submitFactor')
        assert page.locator('#factorError').is_visible()
        page.fill('#rangeStep', '0.5')
        page.click('#submitFactor')
        assert page.evaluate('App.state.factors.at(-1).values.map(v=>v.text)') == ['2', '1.5', '1']
        page.click('#btnAddTumbler')
        page.keyboard.press('Escape')
        count = page.evaluate('App.state.factors.length')
        page.click('#btnAddTumbler')
        page.fill('#tumblerCount', '3')
        page.click('#submitFactor')
        assert page.evaluate('App.state.factors.length') == count + 3
        assert not errors
        browser.close()
