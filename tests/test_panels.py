from test_examples_ui import page  # noqa: F401  (общая фикстура браузера)


def _filled_cells(page):
    return page.locator('#planTable input').evaluate_all("els => els.filter(e => e.value !== '').length")


def test_adding_factor_offers_migration(page):
    page.select_option('#exampleSelect', 'builtin:wifi')
    before = _filled_cells(page)
    assert before == 16
    page.click('#btnInputTools')
    page.select_option('#inputTools [name=source]', 'template')
    page.fill('#inputTools [name=factor]', 'Новый')
    page.locator('#inputTools button[type=submit]').click()
    dialog = page.locator('dialog[open]')
    assert 'Новый фактор и заполненные результаты' in dialog.inner_text()
    assert dialog.locator('#factorMigrateValue option').all_text_contents() == ['Да', 'Нет']
    dialog.locator('#factorMigrateMove').click()
    page.wait_for_timeout(200)
    assert _filled_cells(page) == before
    assert page.evaluate('App.state.currentRows.length') == 16
    assert page.locator('#completionBar .coverage-title').inner_text() == 'Выполнение (50%)'


def test_keep_without_migration_returns_data_on_factor_removal(page):
    page.select_option('#exampleSelect', 'builtin:wifi')
    page.click('#btnInputTools')
    page.select_option('#inputTools [name=source]', 'template')
    page.fill('#inputTools [name=factor]', 'Новый')
    page.locator('#inputTools button[type=submit]').click()
    page.locator('#factorMigrateKeep').click()
    page.wait_for_timeout(200)
    assert _filled_cells(page) == 0
    page.evaluate("() => { App.state.factors = App.state.factors.filter(f => f.name !== 'Новый'); App.refresh(true); }")
    page.wait_for_timeout(200)
    assert _filled_cells(page) == 16


def test_add_empty_factor_does_not_ask(page):
    page.select_option('#exampleSelect', 'builtin:wifi')
    page.click('#btnAddFactor')
    assert not page.locator('dialog[open]').count()


def test_completion_widget(page):
    page.select_option('#exampleSelect', 'builtin:popcorn')
    bar = page.locator('#completionBar')
    assert bar.is_visible()
    assert bar.locator('.coverage-title').inner_text() == 'Выполнение (100%)'
    track = bar.locator('.coverage-track')
    assert 'Выполнение: 8 из 8 строк (100%)' in track.get_attribute('aria-label')
    track.hover()
    tip = bar.locator('.coverage-tip').inner_text()
    assert 'Бинарных: 8 из 8' in tip and 'Статистических: 8 из 8' in tip
    assert 'Полное выполнение требует заполнить оба поля' in tip
    # Без счётчиков строка не считается выполненной, хотя статус есть.
    page.evaluate('''() => {
        const s = App.state;
        const rec = s.rowData[App.getRowKey(s.currentRows[0], s.factors)];
        rec.repro = ''; rec.total = '';
        App.refresh(false);
    }''')
    assert bar.locator('.coverage-title').inner_text() == 'Выполнение (88%)'
    assert bar.locator('.coverage-part').evaluate('el => el.style.width') == '88%'
    # Только статистические данные: без счётчиков нет выполнения.
    page.select_option('#exampleSelect', 'builtin:waffleHeat')
    page.evaluate('''() => {
        const s = App.state;
        for (const row of s.currentRows.slice(0, 15)) delete s.rowData[App.getRowKey(row, s.factors)];
        App.refresh(false);
    }''')
    assert bar.locator('.coverage-title').inner_text() == 'Выполнение (50%)'
    page.evaluate("() => { App.state.columnsConfig.showResult = false; App.state.columnsConfig.showStats = false; App.refresh(false); }")
    assert bar.is_hidden()


def test_coverage_widget(page):
    page.select_option('#exampleSelect', 'builtin:browser')
    bar = page.locator('#coverageBar')
    assert bar.is_visible()
    widths = "() => [...document.querySelectorAll('#coverageBar .coverage-part')].map(p => p.hidden ? null : p.style.width)"
    assert page.evaluate(widths) == ['33.3333%', '50%', '16.6667%']
    assert 'Покрытие (33%)' in bar.locator('.coverage-title').inner_text()
    assert 'Покрытие: 12 из 36 опытов (33%)' in bar.locator('.coverage-track').get_attribute('aria-label')
    assert bar.locator('.coverage-tip').is_hidden()
    bar.locator('.coverage-track').hover()
    tip = bar.locator('.coverage-tip').inner_text()
    assert 'Опытов в плане: 12 из 36 возможных (33%)' in tip
    assert 'Сокращено оптимизацией (N-wise): 18' in tip
    assert 'Исключено ограничениями: 6' in tip
    page.select_option('#exampleSelect', 'builtin:sandwich')
    assert page.evaluate(widths) == ['100%', None, None]


def test_sample_histograms_only_for_samples(page):
    page.select_option('#exampleSelect', 'builtin:case06')
    assert page.locator('#histograms').is_hidden()
    page.select_option('#exampleSelect', 'builtin:sampleScale')
    hist = page.locator('#histograms')
    assert hist.is_visible()
    assert hist.locator('.hist-card').count() == 8
    first = hist.locator('.hist-card').first
    assert first.locator('.hist-bar').count() >= 4
    assert 'медиана 500' in first.inner_text()
    # Строка 7 — та, где разброс выше: у неё шире диапазон.
    assert '470 … 530' in hist.inner_text()


def test_histograms_hidden_without_samples_column(page):
    page.select_option('#exampleSelect', 'builtin:wifi')
    assert page.locator('#histograms').is_hidden()
    assert page.locator('#factorMatrix').is_visible()


def test_factor_confusion_matrix_marks_co_varying_factors(page):
    page.select_option('#exampleSelect', 'builtin:case47')
    matrix = page.locator('#factorMatrix')
    assert matrix.is_visible()
    assert matrix.locator('.fm-bad').count() == 2
    assert 'Учтено наблюдений: 2 из 4' in matrix.inner_text()
    assert 'неразличимы' in matrix.locator('.fm-bad').first.get_attribute('title')
    # Полностью выполненный перебор: факторы различимы, отметок нет.
    page.select_option('#exampleSelect', 'builtin:case06')
    assert page.locator('#factorMatrix .fm-bad').count() == 0
    page.evaluate('''() => {
        const s = App.state;
        const keep = [s.currentRows[0], s.currentRows[3]];
        for (const row of s.currentRows) {
            if (!keep.includes(row)) delete s.rowData[App.getRowKey(row, s.factors)];
        }
        App.refresh('restore');
    }''')
    assert matrix.is_visible()
    assert matrix.locator('.fm-bad').count() == 2


def test_confusion_matrix_ignores_comment_only_rows(page):
    # Строки со статусом «пропуск» и комментарием не считаются наблюдениями.
    page.select_option('#exampleSelect', 'builtin:lightXor')
    assert page.locator('#factorMatrix').is_visible()
    assert page.locator('#factorMatrix .fm-bad').count() == 0
