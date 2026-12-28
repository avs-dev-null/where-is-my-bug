import pytest

from test_examples_ui import page


@pytest.fixture
def grid(page):
    page.select_option('#exampleSelect', 'builtin:sandwich')
    page.evaluate('''() => {
      Object.assign(App.state.columnsConfig, {
        showResult:true, resultOkLabel:'Да', resultFailLabel:'Нет', resultSkipLabel:'Мимо',
        showStats:true, exportStatsInTable:true, showSamples:false,
        showComment:true, showLink:true, customCols:['Метка']
      });
      App.state.rowData = {};
      App.refresh(false);
      const save = App.saveCurrentState;
      window.saves = 0;
      App.saveCurrentState = (...args) => { saves++; return save(...args); };
    }''')
    return page.locator('#planTable tbody tr')


def test_shortcuts_heading_stays_in_place(page, grid):
    heading = page.locator('#gridTools summary')
    for width in (1600, 900):
        page.set_viewport_size({'width': width, 'height': 900})
        position = 'el => [el.offsetLeft, el.offsetTop]'
        before = heading.evaluate(position)
        heading.click()
        assert heading.evaluate(position) == before
        assert 'Ctrl+Shift+A' in page.locator('#gridTools').inner_text()
        heading.click()
        assert heading.evaluate(position) == before


def paste(cell, text):
    cell.focus()
    cell.evaluate('''(el, text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true}));
    }''', text)


def records(page):
    return page.evaluate('App.state.currentRows.slice(0,3).map(r=>App.state.rowData[App.getRowKey(r,App.state.factors)])')


def test_range_paste_and_copy(page, grid):
    page.check('#gridHighlight')
    paste(grid.first.locator('[data-field=result]'), 'OK\t0\t3\t"один""два"\t\tА\r\nFAIL\t1\t2\tтест\tссылка\tБ\r\n')
    first, second, third = records(page)
    assert [first['result'], second['result'], third['result']] == ['Да', 'Нет', '']
    assert first['comment'] == 'один"два' and first['repro'] == '0'
    assert second['link'] == 'ссылка' and second['custom'] == ['Б']
    assert page.evaluate('saves') == 1
    assert grid.locator('.grid-selected').count() == 12
    assert grid.locator('.grid-changed').count() == 11
    copied = page.evaluate('''() => {
      const data = new DataTransfer();
      document.activeElement.dispatchEvent(new ClipboardEvent('copy', {clipboardData:data,bubbles:true,cancelable:true}));
      return data.getData('text/plain');
    }''')
    assert copied.splitlines()[1] == 'Нет\t1\t2\tтест\tссылка\tБ'
    page.keyboard.press('Delete')
    assert page.evaluate('saves') == 2
    assert all(not row['result'] and not row['comment'] for row in records(page))


def test_note_fields_are_multiline(page, grid):
    cell = grid.first.locator('[data-field=comment] textarea')
    assert cell.count() == 1
    before = cell.evaluate('el => el.offsetHeight')
    cell.fill('Первая\nВторая\nТретья')
    page.keyboard.press('Tab')
    assert cell.evaluate('el => el.offsetHeight') > before
    assert records(page)[0]['comment'] == 'Первая\nВторая\nТретья'
    assert '"Первая\nВторая\nТретья"' in page.evaluate('App.io.formatCsv(App.state.currentRows)')
    assert grid.first.locator('[data-field=link] textarea').count() == 1
    assert grid.first.locator('[data-field=custom\\:0] textarea').count() == 1


def test_visible_fill_and_status(page, grid):
    paste(grid.first.locator('[data-field=result]'), '1\t2\t3\tкот\n2\t1\t2\tпёс\n1\t0\t2\tкотик')
    page.select_option('#gridTools select[aria-label="Фильтр по статусу"]', label='Да')
    assert grid.nth(1).is_hidden() and grid.nth(2).locator('td').first.inner_text() == '3'
    assert page.evaluate('saves') == 1
    grid.first.locator('[data-field=comment] textarea').click()
    page.keyboard.press('Shift+ArrowDown')
    page.keyboard.press('Control+d')
    assert [row['comment'] for row in records(page)] == ['кот', 'пёс', 'кот']
    assert page.evaluate('saves') == 2
    page.keyboard.press('Alt+3')
    assert [row['result'] for row in records(page)] == ['Мимо', 'Нет', 'Мимо']
    page.click('#gridTools button')
    page.fill('#gridTools input[type=search]', 'ПЁС')
    assert grid.nth(1).is_visible() and grid.first.is_hidden()
    assert page.evaluate('saves') == 3


def test_navigation_and_validation(page, grid):
    start = grid.first.locator('[data-field=result]')
    start.locator('button').first.click()
    assert records(page)[0]['result'] == 'Да'
    assert page.evaluate('saves') == 1
    start.press('2')
    assert records(page)[0]['result'] == 'Нет'
    page.keyboard.press('Tab')
    page.keyboard.type('4')
    page.keyboard.press('Enter')
    assert grid.nth(1).locator('[data-field=repro] input:focus').count() == 1
    page.keyboard.press('Control+d')
    assert records(page)[1]['repro'] == '4'
    paste(start, 'не статус\t-2\t10')
    row = records(page)[0]
    assert (row['result'], row['repro'], row['total']) == ('Нет', '4', '10')
    grid.first.locator('[data-field=comment] textarea').click()
    grid.nth(2).locator('[data-field=link] textarea').click(modifiers=['Shift'])
    assert grid.locator('.grid-selected').count() == 6
    page.keyboard.press('Escape')
    assert grid.locator('.grid-selected').count() == 1
