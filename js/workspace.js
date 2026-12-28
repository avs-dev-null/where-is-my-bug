(function (ns) {
  'use strict';
  const byId = id => document.getElementById(id);
  const past = [], future = [], summaries = [];
  let current, owner, active, undo, redo, typing, restoring = false;

  function controls() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
  }

  // Keep the actual row order too: repeating a random sort would change the plan.
  function record(data) {
    if (!undo || restoring) return;
    const next = JSON.stringify({ ...data, currentRows: ns.state.currentRows, _lastStats: ns.state._lastStats });
    if (owner !== ns.state || active !== ns.activePreset) {
      owner = ns.state;
      active = ns.activePreset;
      past.length = future.length = 0;
      typing = null;
    } else if (next !== current) {
      const editor = document.activeElement?.matches('textarea, input[type=text]') ? document.activeElement : null;
      if (!editor || editor !== typing) past.push(current);
      typing = editor;
      future.length = 0;
      let size = next.length;
      for (let i = past.length - 1; i >= 0; i--) {
        size += past[i].length;
        if (past.length - i > 40 || (size > 12000000 && i < past.length - 1)) {
          past.splice(0, i + 1);
          break;
        }
      }
    }
    current = next;
    controls();
  }

  function move(from, to) {
    if (!from.length) return;
    typing = null;
    to.push(current);
    current = from.pop();
    restoring = true;
    try {
      ns.state = owner = JSON.parse(current);
      ns.refresh('restore');
    } finally {
      restoring = false;
      controls();
    }
  }

  function estimate() {
    const weight = ns.state._lastStats?.weightCost || 0;
    const seconds = weight * (ns.state.secondsPerWeight ?? 1);
    const money = weight * (ns.state.moneyPerWeight ?? 0);
    const round = n => ns.num(n, 3);
    const duration = [[Math.floor(seconds / 3600), ns.tr('ч', 'h')], [Math.floor(seconds / 60) % 60, ns.tr('мин', 'min')], [seconds % 60, ns.tr('с', 's')]]
      .filter(([value]) => round(value) !== '0')
      .map(([value, unit]) => `${round(value)} ${unit}`).join(' ');
    const output = byId('switchEstimate');
    output.replaceChildren();
    for (const text of [duration, round(money) !== '0' ? ns.tr(`${round(money)} ден. ед.`, `${round(money)} currency units`) : '']) {
      if (!text) continue;
      const pill = document.createElement('span');
      pill.className = 'summary-pill';
      pill.textContent = text;
      output.append(pill);
    }
  }

  function init(resizeDescription) {
    const header = document.querySelector('.app-header');
    const table = byId('planTable');
    // Горизонтальная прокрутка делает обёртку таблицы контейнером sticky.
    function alignTableHeader() {
      const top = table.getBoundingClientRect().top;
      const offset = Math.max(0, header.getBoundingClientRect().bottom - top);
      table.style.setProperty('--table-header-offset', `${offset}px`);
    }
    const layout = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--header-height', `${header.getBoundingClientRect().height}px`);
      alignTableHeader();
    });
    layout.observe(header);
    layout.observe(document.querySelector('.app-main'));
    window.addEventListener('scroll', alignTableHeader, { passive: true });
    undo = byId('btnUndo'); redo = byId('btnRedo');
    undo.onclick = () => move(past, future);
    redo.onclick = () => move(future, past);
    document.addEventListener('focusout', () => { typing = null; });
    document.addEventListener('keydown', e => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.target.matches('textarea, input:not([type=checkbox]):not([type=button]), [contenteditable=true]')) return;
      if (!['KeyZ', 'KeyY'].includes(e.code)) return;
      e.preventDefault();
      (e.code === 'KeyY' || e.shiftKey ? redo : undo).click();
    });
    const rates = document.createElement('div');
    rates.className = 'weight-rates';
    rates.innerHTML = `<strong>${ns.tr('Оценка переключений', 'Switch estimate')}</strong><label>${ns.tr('Секунд за единицу веса', 'Seconds per weight unit')} <input id="secondsPerWeight" type="number" min="0" step="any"></label><label>${ns.tr('Цена единицы веса', 'Price per weight unit')} <input id="moneyPerWeight" type="number" min="0" step="any"></label><div class="summary-bar" id="strategySummary"></div><output class="summary-bar" id="switchEstimate"></output>`;
    byId('sortMode').closest('section').append(rates);
    for (const input of rates.querySelectorAll('input')) {
      input.onchange = () => {
        if (input.validity.valid && Number.isFinite(input.valueAsNumber)) {
          ns.state[input.id] = input.valueAsNumber;
          ns.saveCurrentState();
        } else input.value = ns.state[input.id] ?? (input.id === 'secondsPerWeight' ? 1 : 0);
        estimate();
      };
    }
    for (const header of document.querySelectorAll('.app-main > section > .card-header')) {
      const section = header.parentNode;
      const toggle = document.createElement('span');
      toggle.className = 'section-fold';
      toggle.tabIndex = 0;
      toggle.setAttribute('role', 'button');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', ns.tr('Свернуть или развернуть: ', 'Collapse or expand: ') + header.querySelector('h2').textContent);
      toggle.onclick = () => {
        const closed = section.classList.toggle('folded');
        toggle.setAttribute('aria-expanded', String(!closed));
        if (!closed && section.contains(byId('experimentDescription'))) resizeDescription();
      };
      toggle.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle.click(); }
      };
      header.prepend(toggle);
      if (header.querySelector('#btnAddFactor, #btnAddConstraint, #btnClearTable')) continue;
      const summary = document.createElement('span');
      summary.className = 'section-summary';
      summaries.push(summary);
      header.append(summary);
    }
  }

  function update(res, glm) {
    const s = ns.state, cfg = s.columnsConfig;
    const executed = byId('executedCount');
    if (executed) executed.textContent = res.completedRows;
    const notes = [
      cfg.showResult ? `${cfg.resultOkLabel} / ${cfg.resultFailLabel}` : ns.tr('Отключено', 'Disabled'),
      cfg.showStats ? ns.tr(`Попыток: ${res.totalAttempts}` + (cfg.showSamples ? ' · выборки' : ''), `Attempts: ${res.totalAttempts}` + (cfg.showSamples ? ' · samples' : '')) : ns.tr('Отключено', 'Disabled'),
      ns.tr(`${s.coverageMode === 'full' ? 'Полный перебор' : 'N-wise: ' + s.nWise} · вес: ${s._lastStats?.weightCost || 0}`, `${s.coverageMode === 'full' ? 'Full enumeration' : 'N-wise: ' + s.nWise} · weight: ${s._lastStats?.weightCost || 0}`),

      [cfg.showResult && ns.tr(`Строк со сбоем: ${res.totalFailed}`, `Failed rows: ${res.totalFailed}`), cfg.showStats && ns.tr(`Событий: ${res.totalRepro}/${res.totalAttempts}`, `Events: ${res.totalRepro}/${res.totalAttempts}`), glm.rowAnomalies.size && ns.tr(`Отклонений GLM: ${[...glm.rowAnomalies.values()].filter(r => r.significant).length}`, `GLM deviations: ${[...glm.rowAnomalies.values()].filter(r => r.significant).length}`)].filter(Boolean).join(' · ')
    ];
    summaries.forEach((el, i) => { el.textContent = notes[i]; });
    byId('secondsPerWeight').value = s.secondsPerWeight ?? 1;
    byId('moneyPerWeight').value = s.moneyPerWeight ?? 0;
    estimate();
  }
  ns.workspace = { init, update, record };
})(window.App);
