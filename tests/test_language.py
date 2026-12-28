from pathlib import Path

import pytest

ROOT_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture
def open_app():
    """Открывает index.html без принудительного языка: локаль задаёт тест."""
    pw = pytest.importorskip('playwright.sync_api')
    with pw.sync_playwright() as driver:
        if not Path(driver.chromium.executable_path).exists():
            pytest.skip('Install Chromium with python -m playwright install chromium')
        browser = driver.chromium.launch()

        def open_page(locale):
            context = browser.new_context(locale=locale)
            page = context.new_page()
            page.set_default_timeout(5000)
            page.goto((ROOT_DIR / 'index.html').as_uri())
            return page

        yield open_page
        browser.close()


def test_default_language_is_english(open_app):
    # Язык по умолчанию задан в js/i18n.js (DEFAULT_LANGUAGE); локаль системы не влияет,
    # пока DETECT_FROM_SYSTEM выключен.
    for locale in ('en-US', 'ru-RU', 'de-DE'):
        page = open_app(locale)
        assert page.evaluate('App.lang') == 'en', locale
        assert page.get_attribute('html', 'lang') == 'en'
        assert 'Combinatorial' in page.locator('h1').inner_text()
        assert page.locator('.lang-switch .active').inner_text() == 'EN'


def test_switcher_translates_and_persists(open_app):
    page = open_app('en-US')
    page.click('.lang-switch [data-lang=ru]')
    assert 'Комбинаторный' in page.locator('h1').inner_text()
    assert page.locator('#btnReset').inner_text().endswith('Сброс')
    assert page.locator('#btnInputTools').inner_text() == '+ Быстрый ввод'
    assert page.evaluate("localStorage.getItem('pict_planner_language_v1')") == 'ru'
    page.reload()
    assert page.evaluate('App.lang') == 'ru'
    page.click('.lang-switch [data-lang=en]')
    assert 'Combinatorial' in page.locator('h1').inner_text()
    assert page.locator('#btnInputTools').inner_text() == '+ Quick input'


def test_english_catalog_and_shared_presets(open_app):
    page = open_app('en-US')
    assert page.evaluate("() => App.getExampleCatalog('en').examples.sandwich.title") \
        == 'Sandwich: why does it taste bad?'
    assert page.evaluate("() => App.getExampleCatalog('ru').examples.sandwich.title") \
        == 'Бутерброд: почему невкусно?'
    labels = page.locator('#exampleSelect optgroup option').all_text_contents()
    assert any('Sandwich: why does it taste bad?' in label for label in labels)
    first = page.locator('#exampleSelect optgroup').first.locator('option').first
    page.select_option('#exampleSelect', first.get_attribute('value'))
    assert page.evaluate('App.state.factors.map(f => f.name)') == \
        ['Bread', 'Filling', 'Sauce', 'Pickled cucumber', 'Red onion']
    # Пресеты общие для языков: тот же список и то же имя.
    page.evaluate("() => App.saveUserPreset('Lunch')")
    page.click('.lang-switch [data-lang=ru]')
    assert page.evaluate('App.getUserPresets().map(p => p.name)') == ['Lunch']


def test_language_keeps_experiment_data(open_app):
    page = open_app('en-US')
    first = page.locator('#exampleSelect optgroup').first.locator('option').first
    page.select_option('#exampleSelect', first.get_attribute('value'))
    rows = page.evaluate('App.state.currentRows.length')
    page.evaluate('''() => {
        const s = App.state;
        s.rowData[App.getRowKey(s.currentRows[0], s.factors)].result = 'Tasty';
        App.refresh(false);
    }''')
    page.click('.lang-switch [data-lang=ru]')
    assert page.evaluate('App.state.currentRows.length') == rows
    assert page.evaluate('App.state.title') == 'Бутерброд: почему невкусно?'
    page.click('.lang-switch [data-lang=en]')
    assert page.evaluate('App.state.title') == 'Sandwich: why does it taste bad?'
    assert page.evaluate(
        "() => { const s = App.state; return s.rowData[App.getRowKey(s.currentRows[0], s.factors)].result; }"
    ) == 'Tasty'


def test_attributes_follow_language(open_app):
    en = open_app('en-US')
    assert en.locator('#exampleSelect').get_attribute('title') == 'Built-in examples'
    assert en.locator('#experimentDescription').get_attribute('placeholder') == 'Overall experiment note'
    # Переключение на месте возвращает оба языка корректно.
    en.click('.lang-switch [data-lang=ru]')
    assert en.locator('#exampleSelect').get_attribute('title') == 'Встроенные примеры'
    assert en.locator('#experimentDescription').get_attribute('placeholder') == 'Общая пометка по эксперименту'
    en.click('.lang-switch [data-lang=en]')
    assert en.locator('#exampleSelect').get_attribute('title') == 'Built-in examples'
    assert en.locator('#experimentDescription').get_attribute('placeholder') == 'Overall experiment note'


def test_translation_helper_follows_saved_choice():
    from test_core import run_js
    # В тестовом окружении язык зафиксирован как русский (test_core.PRELUDE).
    assert run_js("return [window.App.lang, window.App.tr('Русский', 'English')];") == ['ru', 'Русский']
