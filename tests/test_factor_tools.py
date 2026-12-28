from pathlib import Path

import pytest

from test_examples_ui import page


@pytest.fixture
def tools(page):
    root = Path(__file__).resolve().parents[1]
    if not page.evaluate('!!App.factorTools'):
        page.add_script_tag(path=str(root / 'js/factor-tools.js'))
        page.add_style_tag(path=str(root / 'css/factor-tools.css'))
    page.evaluate('''() => {
      App.applyPresetData({factors: ['A', 'B', 'C'].map(id => ({
        id, name:id, weight:2, values:[{text:'0'}, {text:'1'}, {text:'2', neg:true}]
      }))});
      App.toast ??= msg => document.getElementById('toast').textContent = msg;
      App.refresh ??= () => {
        App.prepareRecords();
        App.factorsUI.renderFactors(App.refresh);
        App.factorTools.render();
        App.saveCurrentState();
      };
      App.refresh(true);
    }''')
    return page.locator('#factorsGrid > .factor-card')


def test_factor_card_tab_order(page, tools):
    tools.first.locator('.factor-name').focus()
    seen = []
    for _ in range(5):
        page.keyboard.press('Tab')
        seen.append(page.evaluate('() => { const el = document.activeElement; return el?.dataset?.focus || el?.className || el?.tagName; }'))
    assert seen == ['weight', 'value:0', 'value:1', 'value:2', 'add']
    page.keyboard.press('Shift+Tab')
    assert page.evaluate('() => document.activeElement.dataset.focus') == 'value:2'


def test_actions_align_with_name(page, tools):
    for width in (390, 900, 1200, 1280, 1440, 1600, 1920):
        page.set_viewport_size({'width': width, 'height': 800})
        centers = tools.first.locator('.factor-header input, .factor-header button').evaluate_all(
            'els => els.map(e => e.getBoundingClientRect()).map(r => r.top + r.height / 2)')
        assert len(centers) == 6 and max(centers) - min(centers) <= 1, width
        assert tools.first.locator('.factor-name').bounding_box()['width'] >= 65, width
        bounds = tools.first.locator('.factor-header, .value-chip, .add-val-box').evaluate_all(
            'els => els.map(e => [e.offsetLeft, e.offsetWidth])')
        assert all(pair == bounds[0] for pair in bounds), width


def test_batch_clone(page, tools):
    card = tools.first
    card.locator('.ft-lock').nth(1).click()
    card.locator('.ft-reference').first.click()
    card.locator('.ft-level .ft-power').last.click()
    card.locator('.ft-clone').click()
    names = page.locator('.ft-dialog textarea')
    submit = page.locator('.ft-dialog [type=submit]')
    names.fill('Дубль; Дубль')
    submit.click()
    assert tools.count() == 3
    names.fill(' Один; Два\nТри ')
    submit.click()
    factors = page.evaluate('App.state.factors')
    assert [f['name'] for f in factors] == ['A', 'Один', 'Два', 'Три', 'B', 'C']
    assert len({f['id'] for f in factors}) == 6
    assert len({v['id'] for f in factors[:4] for v in f['values']}) == 12
    for f in factors[1:4]:
        assert f['weight'] == 2
        assert f['lockedId'] == f['values'][1]['id']
        assert f['referenceId'] == f['values'][0]['id']
        assert f['values'][2]['disabled'] and f['values'][2]['neg']
    tools.nth(1).locator('.ft-lock').nth(1).click()
    assert page.evaluate('!!App.state.factors[0].lockedId && !App.state.factors[1].lockedId')


def test_power_and_markers(page, tools):
    power = tools.first.locator('.ft-row .ft-power')
    assert power.inner_text() == 'Вкл.'
    icon = power.locator('svg path')
    assert power.locator('svg').is_visible()
    assert icon.evaluate('el => getComputedStyle(el).stroke !== "none" && el.getTotalLength() > 0')
    on = icon.get_attribute('d')
    power.click()
    assert power.inner_text() == 'Выкл.'
    off = icon.get_attribute('d')
    assert off != on
    assert page.evaluate('App.state.factors[0].disabled')
    power.click()
    assert not page.evaluate('App.state.factors[0].disabled')
    values = tools.first.locator('.value-chip')
    lock = values.nth(1).locator('.ft-lock svg path')
    unlocked = lock.get_attribute('d')
    for selector in ['.ft-lock', '.ft-reference']:
        values.first.locator(selector).click()
        values.nth(1).locator(selector).click()
        assert values.locator(selector + '[aria-pressed=true]').count() == 1
    assert lock.is_visible() and lock.get_attribute('d') != unlocked
    assert values.first.locator('.ft-lock svg path').get_attribute('d') == unlocked
    level_icon = values.nth(1).locator('.ft-power svg path')
    assert level_icon.get_attribute('d') == on
    values.nth(1).locator('.ft-power').click()
    assert level_icon.get_attribute('d') == off
    assert page.evaluate('!App.state.factors[0].lockedId && !App.state.factors[0].referenceId')
    assert values.nth(1).locator('.ft-lock').is_disabled()
    values.last.locator('.ft-power').click()
    values.first.locator('.ft-power').click()
    assert page.evaluate('App.state.factors[0].values.map(v=>!!v.disabled)') == [False, True, True]
    values.last.locator('.ft-power').click()
    assert not page.evaluate('App.state.factors[0].values[2].disabled')


def test_navigation_and_reordering(page, tools):
    assert page.locator('#factorsGrid > *').count() == tools.count() == 3
    assert page.locator('.ft-row').count() == 3
    name = tools.nth(1).locator('.factor-name')
    name.fill('Б')
    name.press('Tab')
    assert tools.nth(1).locator('.weight-box input:focus').count() == 1
    page.keyboard.press('Tab')
    assert tools.nth(1).locator('.value-chip input:focus').count() == 1
    tools.first.locator('.drag-handle').drag_to(tools.last, target_position={'x': 10, 'y': 20})
    assert page.evaluate('App.state.factors.map(f=>f.id)') == ['B', 'A', 'C']
    chips = tools.first.locator('.value-chip')
    chips.first.locator('.val-drag-handle').drag_to(chips.last, target_position={'x': 10, 'y': 10})
    assert page.evaluate('App.state.factors[0].values.map(v=>v.text)') == ['1', '0', '2']
