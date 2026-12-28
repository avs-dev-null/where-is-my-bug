from test_examples_ui import page  # noqa: F401  (общая фикстура браузера)


def test_delete_all_presets_requires_word(page):
    assert not page.locator('#btnDeleteAllPresets').is_visible(), 'без выбранного пресета кнопка скрыта'
    page.select_option('#exampleSelect', 'builtin:case06')
    page.evaluate('''() => {
        const s = App.state;
        s.rowData[App.getRowKey(s.currentRows[0], s.factors)].comment = 'правка';
        App.refresh(false);
    }''')
    page.once('dialog', lambda d: d.accept('A'))
    page.click('#btnSavePreset')
    page.once('dialog', lambda d: d.accept('B'))
    page.click('#btnSavePreset')
    page.select_option('#presetSelect', label='1. ★ A')
    button = page.locator('#btnDeleteAllPresets')
    assert button.is_visible(), 'с выбранным пресетом кнопка видна'
    entries = '() => JSON.parse(localStorage.getItem("pict_planner_user_presets_v1")).length'
    assert page.evaluate(entries) >= 3
    rows = page.evaluate('App.state.currentRows.length')
    button.click()
    dialog = page.locator('dialog[open]')
    assert 'Удалить все пресеты' in dialog.inner_text()
    confirm = dialog.locator('#deleteAllConfirm')
    word = dialog.locator('#deleteAllWord')
    assert confirm.is_disabled()
    word.fill('delete ')
    assert not confirm.is_disabled(), 'регистр и пробелы не мешают'
    word.fill('delet')
    assert confirm.is_disabled()
    # Enter подтверждает и закрывает окно.
    word.fill('delete')
    word.press('Enter')
    assert not page.locator('dialog[open]').count(), 'окно закрывается по Enter'
    assert page.evaluate(entries) == 0
    assert page.evaluate('App.getUserPresets().length') == 0
    assert page.locator('#presetSelect').is_disabled()
    assert not button.is_visible(), 'после очистки кнопка снова скрыта'
    assert page.evaluate('App.state.currentRows.length') == rows, 'таблица на экране не меняется'


def test_pairwise_plan_without_the_triple(page):
    page.select_option('#exampleSelect', 'builtin:case20')
    rows = page.evaluate('() => App.state.currentRows.map(r => r.join(""))')
    assert len(rows) == 4 and '111' not in rows, 'попарный план без тройки'
    assert page.evaluate('App.state.currentRows.every(r => App.state.rowData[App.getRowKey(r, App.state.factors)].result)')
    assert page.locator('#coverageBar .coverage-title').inner_text() == 'Покрытие (50%)'
    assert page.locator('#completionBar .coverage-title').inner_text() == 'Выполнение (100%)'
    assert '0/4' in page.inner_text('#analyticsOutput')


def test_sensor_and_mismatch_are_indistinguishable(page):
    page.select_option('#exampleSelect', 'builtin:case21')
    report = page.locator('#hypothesisReport')
    assert 'XOR-алиасинг' in report.inner_text()
    assert 'Датчик потока' in report.inner_text() and 'Насос' in report.inner_text()
    assert page.locator('#completionBar .coverage-title').inner_text() == 'Выполнение (50%)'
    assert page.locator('#btnClarify').is_visible()


def test_toc_labels_and_jump(page):
    nav = page.locator('#toc')
    assert nav.is_visible()
    labels = nav.locator('button span').all_inner_texts()
    assert labels == ['Факторы', 'Ограничения', 'Классификатор', 'Воспроизводимость', 'Стратегия', 'Таблица', 'Анализ']
    assert nav.locator('button svg').count() == 7, 'у каждого пункта своя иконка'
    # Пункты стоят вертикальной колонкой слева от содержимого.
    assert page.evaluate('''() => {
        const nav = document.getElementById('toc').getBoundingClientRect();
        const first = document.getElementById('sectionFactors').getBoundingClientRect();
        return nav.right <= first.left + 1;
    }''')
    for target in ['sectionConstraints', 'sectionRepro', 'sectionTable', 'analyticsSection']:
        page.locator(f'#toc button[data-target={target}]').click()
        assert page.evaluate(
            f"() => {{ const r = document.getElementById('{target}').getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight / 2; }}")


def test_number_format_space_groups_and_dot_decimals(page):
    assert page.evaluate("() => App.num(1600)") == '1 600'
    assert page.evaluate("() => App.num(1048576)") == '1 048 576'
    assert page.evaluate("() => App.num(162.5)") == '162.5'
    assert page.evaluate("() => App.num(0.05, 3)") == '0.05'
    assert page.evaluate("() => App.num(-1234.25)") == '-1 234.25'
    # Тепловая карта показывает десятичную точку, а не запятую.
    page.select_option('#exampleSelect', 'builtin:bikeTires')
    page.evaluate("() => { const d = document.querySelector('#plots details'); if (d) d.open = true; }")
    cells = page.locator('#plots td').all_inner_texts()
    assert any(text.startswith('162.5') for text in cells)
    assert not any(',' in text for text in cells)


def test_export_tables_are_padded(page):
    page.select_option('#exampleSelect', 'builtin:case06')
    markdown = page.evaluate('App.io.formatMarkdown(App.state.currentRows)').splitlines()
    assert markdown[0].startswith('| #')
    assert len({len(line) for line in markdown}) == 1, 'Markdown выровнен целиком'
    assert set(markdown[1].replace('|', ' ').replace('-', ' ').strip()) == set()
    # В JIRA шапка «||» шире, поэтому проверяем выравнивание строк тела.
    jira = page.evaluate('App.io.formatJira(App.state.currentRows)').splitlines()
    assert jira[0].startswith('||')
    assert len({len(line) for line in jira[1:]}) == 1, 'строки тела JIRA одной ширины'


def test_deviation_colour_survives_switches_off(page):
    page.select_option('#exampleSelect', 'builtin:wifi')
    page.evaluate("() => { App.state.columnsConfig.exportStatsInTable = true; App.refresh(false); }")
    row = page.locator('#planTable tbody tr.row-stat-high, #planTable tbody tr.row-stat-low').first
    assert row.count() == 1
    tint = row.evaluate('el => getComputedStyle(el).backgroundColor')
    assert tint not in ('rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)')
    page.uncheck('#gridSwitches')
    cell = page.locator('#planTable tbody tr.row-stat-high td, #planTable tbody tr.row-stat-low td').first
    assert cell.evaluate('el => getComputedStyle(el).backgroundColor') == 'rgba(0, 0, 0, 0)'
    assert row.evaluate('el => getComputedStyle(el).backgroundColor') == tint


def test_ctrl_enter_submits_dialogs(page):
    page.click('#btnReset')
    page.click('#btnAddTumbler')
    page.fill('#tumblerCount', '3')
    page.locator('#tumblerCount').press('Control+Enter')
    assert not page.locator('#factorDialog[open]').count()
    assert page.evaluate('App.state.factors.length') == 3
    page.click('#btnInputTools')
    page.select_option('#inputTools [name=source]', 'pict')
    page.fill('#inputTools [name=data]', 'Цвет: Красный, Синий')
    page.locator('#inputTools [name=data]').press('Control+Enter')
    assert not page.locator('#inputTools[open]').count()
    assert page.evaluate('App.state.factors.map(f => f.name)')[-1] == 'Цвет'


def test_table_search_wildcards(page):
    page.select_option('#exampleSelect', 'builtin:waffleHeat')
    box = page.locator('#gridTools input[type=search]')
    def shown(query):
        box.fill(query)
        return page.locator('#planTable tbody tr:not([hidden])').count()
    assert shown('') == 30
    assert shown('180') == 5
    assert shown('180*6') == 1
    assert shown('180*7') == 2
    assert shown('18?') == 5
    assert shown('160*12*') == 1


def test_export_presets_excludes_builtin_drafts(page):
    page.select_option('#exampleSelect', 'builtin:case06')
    page.evaluate('''() => {
        const s = App.state;
        s.rowData[App.getRowKey(s.currentRows[0], s.factors)].comment = 'заметка';
        App.refresh(false);
    }''')
    page.evaluate("() => App.saveUserPreset('Моя серия')")
    bundle = page.evaluate('() => App.exportPresets().presets.map(p => { return {id: p.id, name: p.name}; })')
    assert [item['name'] for item in bundle] == ['Моя серия']
    assert not bundle[0]['id'].startswith('builtin:')
    assert page.evaluate('App.getUserPresets().map(p => p.name)') == ['Моя серия']
