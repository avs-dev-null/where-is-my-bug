from pathlib import Path

import pytest


def test_file_url_reorder_and_clarify():
    pw = pytest.importorskip('playwright.sync_api')
    with pw.sync_playwright() as driver:
        if not Path(driver.chromium.executable_path).exists():
            pytest.skip('Install Chromium with python -m playwright install chromium')
        browser = driver.chromium.launch()
        page = browser.new_page(offline=True, viewport={'width': 1500, 'height': 900})
        page.set_default_timeout(4000)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.goto((Path(__file__).resolve().parents[1] / 'index.html').as_uri())
        page.evaluate('''() => {
          const factors = ['A','B','C'].map(id=>({id,name:id,weight:1,values:[{text:'0'},{text:'1'}]}));
          App.applyPresetData({factors,constraints:[],coverageMode:'nwise',nWise:2,sortMode:'lex',rowData:{}});
          for (const r of [[0,0,0],[0,1,1],[1,0,1],[1,1,0]]) {
            App.state.rowData[App.getRowKey(r,App.state.factors)] = {result:r[2]?'FAIL':'OK',comment:r.join(''),custom:[]};
          }
          App.saveCurrentState();
        }''')
        page.reload()
        assert page.evaluate('App.state.currentRows.length') == 4
        name = page.locator('.factor-name').first
        name.fill('A1')
        name.press('Tab')
        assert page.evaluate("document.activeElement.matches('.weight-box input')")
        page.keyboard.press('Tab')
        assert page.evaluate("document.activeElement.matches('.value-chip input')")
        page.locator('.drag-handle').first.drag_to(page.locator('.factor-card').nth(2), target_position={'x': 10, 'y': 20})
        assert page.evaluate('App.state.factors.map(f=>f.id)') == ['B','A','C']
        assert page.evaluate('App.state.currentRows.map(r=>App.state.rowData[App.getRowKey(r,App.state.factors)].comment)') == ['000','011','101','110']
        button = page.locator('#btnClarify')
        button.click()
        assert page.evaluate('[App.state.mustInclude.length,App.state.currentRows.length]') == [1,5]
        button.click()
        assert page.evaluate('[App.state.mustInclude.length,App.state.currentRows.length]') == [1,5]
        page.reload()
        assert page.evaluate('[App.state.mustInclude.length,App.state.currentRows.length]') == [1,5]
        assert not errors
        browser.close()
