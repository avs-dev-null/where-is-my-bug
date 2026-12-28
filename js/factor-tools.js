window.App = window.App || {};

(function (ns) {
  function button(action, text, title, click, pressed) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ft-button ft-' + action;
    if (['power', 'lock', 'clone'].includes(action)) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('aria-hidden', 'true');
      const mark = document.createElementNS(svg.namespaceURI, 'path');
      if (action === 'clone') {
        mark.setAttribute('d', 'M5 5h9v9H5z M2 10V2h8');
      } else if (action === 'lock') {
        const shackle = pressed ? 'M5 7V4.5a3 3 0 0 1 6 0V7' : 'M5 7V4.5a3 3 0 0 1 6 0';
        mark.setAttribute('d', shackle + ' M4 7h8a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z M8 10v1.5');
      } else {
        mark.setAttribute('d', pressed ? 'M8 2v12' : 'M8 2a6 6 0 1 1 0 12a6 6 0 1 1 0-12Z');
      }
      svg.append(mark);
      btn.append(svg);
    }
    btn.append(text);
    btn.title = title;
    btn.setAttribute('aria-label', title);
    if (pressed !== undefined) btn.setAttribute('aria-pressed', String(pressed));
    btn.onclick = click;
    return btn;
  }

  function cloneFactor(source, name) {
    const copy = structuredClone(source);
    copy.id = ns.uid('f');
    copy.name = name;
    const ids = new Map();
    for (const value of copy.values) {
      const id = ns.uid('level');
      ids.set(value.id, id);
      value.id = id;
    }
    for (const key of ['lockedId', 'referenceId']) {
      if (ids.has(source[key])) copy[key] = ids.get(source[key]);
      else delete copy[key];
    }
    return copy;
  }

  function openCloneDialog(factor) {
    const dialog = document.createElement('dialog');
    dialog.className = 'ft-dialog';
    dialog.setAttribute('aria-labelledby', 'ft-title');
    dialog.innerHTML = `<form>
      <strong id="ft-title"></strong>
      <label>${ns.tr('Названия копий (через ; или с новой строки)', 'Copy names (separated by ; or new lines)')}<textarea name="names" rows="4" required></textarea></label>
      <div class="btn-group"><button type="button" class="btn">${ns.tr('Отмена', 'Cancel')}</button>
      <button class="btn btn-primary" type="submit">${ns.tr('Создать копии', 'Create copies')}</button></div>
    </form>`;
    const form = dialog.querySelector('form');
    dialog.querySelector('strong').textContent = ns.tr('Клонировать: ', 'Clone: ') + factor.name;
    form.querySelector('button').onclick = () => dialog.close();
    const factors = ns.state.factors;
    const used = new Set(factors.map(f => f.name));
    const names = form.elements.names;
    let n = 1;
    do { names.value = ns.tr(`${factor.name} — копия ${n}`, `${factor.name} — copy ${n}`); n++; } while (used.has(names.value));
    names.oninput = () => names.setCustomValidity('');
    form.onsubmit = event => {
      event.preventDefault();
      const list = names.value.split(/[;\n]/).map(s => s.trim()).filter(Boolean);
      if (!list.length || list.some(s => used.has(s)) || new Set(list).size !== list.length) {
        names.setCustomValidity(ns.tr('Укажите новые неповторяющиеся названия.', 'Enter new unique names.'));
        names.reportValidity();
        return;
      }
      const copies = list.map(name => cloneFactor(factor, name));
      dialog.close();
      ns.factorsUI.confirmAddFactors(copies, () => {
        factors.splice(factors.indexOf(factor) + 1, 0, ...copies);
        ns.toast(ns.tr('Создано копий: ', 'Copies created: ') + copies.length);
        ns.refresh(true);
      });
    };
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
    names.select();
  }

  function levelTools(chip, f, v) {
    chip.classList.toggle('ft-off', !!v.disabled);
    const tools = document.createElement('span');
    tools.className = 'ft-level';
    tools.append(button('power', '', v.disabled ? ns.tr('Включить значение', 'Enable value') : ns.tr('Отключить значение', 'Disable value'), () => {
      if (!v.disabled && !f.values.some(other => other !== v && !other.disabled)) {
        ns.toast(ns.tr('Оставьте хотя бы одно включённое значение.', 'Keep at least one enabled value.'));
        return;
      }
      v.disabled = !v.disabled;
      if (v.disabled) {
        if (f.lockedId === v.id) delete f.lockedId;
        if (f.referenceId === v.id) delete f.referenceId;
      }
      ns.refresh(true);
    }, !v.disabled));

    function marker(action, key, icon, set, unset) {
      const active = f[key] === v.id;
      const btn = button(action, icon, active ? unset : set, () => {
        if (active) delete f[key];
        else f[key] = v.id;
        ns.refresh(true);
      }, active);
      btn.disabled = !!v.disabled;
      return btn;
    }
    tools.append(
      marker('lock', 'lockedId', '', ns.tr('Зафиксировать это значение во всех прогонах', 'Fix this value in all runs'), ns.tr('Снять фиксацию значения', 'Unfix the value')),
      marker('reference', 'referenceId', f.referenceId === v.id ? '★' : '☆', ns.tr('Сделать базовым для сравнения', 'Set as the baseline for comparison'), ns.tr('Снять отметку базового значения', 'Unset the baseline value'))
    );
    chip.querySelector('input').after(tools);
  }

  function render() {
    const grid = document.getElementById('factorsGrid');
    if (!grid) return;
    grid.querySelectorAll('.ft-row, .ft-level').forEach(el => el.remove());
    // Индексы прямых потомков сетки и списка значений нужны для переноса и Tab.
    for (const card of grid.querySelectorAll('.factor-card')) {
      const f = ns.state.factors[card.dataset.fidx];
      card.classList.toggle('ft-off', !!f.disabled);
      const row = document.createElement('div');
      row.className = 'ft-row';
      row.append(
        button('power', f.disabled ? ns.tr('Выкл.', 'Off') : ns.tr('Вкл.', 'On'), f.disabled ? ns.tr('Включить фактор', 'Enable factor') : ns.tr('Отключить фактор: оставить первое включённое значение и исключить из анализа', 'Disable factor: keep the first enabled value and exclude from analysis'), () => {
          f.disabled = !f.disabled;
          ns.refresh(true);
        }, !f.disabled),
        button('clone', ns.tr('Клонировать', 'Clone'), ns.tr('Клонировать фактор', 'Clone factor'), () => openCloneDialog(f))
      );
      const header = card.querySelector('.factor-header');
      const settings = document.createElement('div');
      settings.className = 'ft-settings';
      const primary = document.createElement('div');
      primary.className = 'ft-primary';
      primary.append(header.querySelector('.factor-name'), row);
      settings.append(...header.children);
      header.append(primary, settings);
      card.querySelectorAll('.value-chip').forEach((chip, i) => levelTools(chip, f, f.values[i]));
    }
  }

  ns.factorTools = { render };
})(window.App);
