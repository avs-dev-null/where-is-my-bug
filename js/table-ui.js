window.App = window.App || {};

(function (ns) {
  const getRowKey = ns.getRowKey;

  function ensureRowRecord(key) {
    if (!ns.state.rowData[key]) {
      ns.state.rowData[key] = {
        result: '',
        repro: '',
        total: '',
        comment: '',
        link: '',
        custom: []
      };
    }
    return ns.state.rowData[key];
  }

  function renderSummary(stats) {
    const bar = document.getElementById('summaryBar');
    if (!bar) return;
    bar.innerHTML = '';

    const p1 = document.createElement('div');
    p1.className = 'summary-pill';
    const executed = document.createElement('span');
    executed.id = 'executedCount';
    p1.append(ns.tr(`Прогонов: ${stats.shown} (с результатом: `, `Runs: ${stats.shown} (with a result: `), executed,
      ns.tr(`, валидных: ${stats.validTotal ?? 'неизвестно'}, полный перебор: ${stats.rawTotal})`,
        `, valid: ${stats.validTotal ?? 'unknown'}, full enumeration: ${stats.rawTotal})`));
    bar.append(p1);

    const strategy = document.getElementById('strategySummary');
    strategy.replaceChildren();
    if (!stats.shown) return;

    const p2 = document.createElement('div');
    p2.className = 'summary-pill';
    p2.textContent = ns.tr(`Переключений: ${stats.switches} | Вес переключений: ${stats.weightCost}`,
      `Switches: ${stats.switches} | Switch weight: ${stats.weightCost}`);

    strategy.append(p2);

    if (stats.rawTotal > stats.shown) {
      const pct = Math.round((1 - stats.shown / stats.rawTotal) * 100);
      const p3 = document.createElement('div');
      p3.className = 'summary-pill economy';
      p3.textContent = ns.tr(`Сжатие: −${pct}% (экономия ${stats.rawTotal - stats.shown} опытов)`,
        `Reduction: −${pct}% (saving ${stats.rawTotal - stats.shown} runs)`);
      strategy.appendChild(p3);
    }
  }

  // Заметки (комментарий, ссылка, свои колонки) — многострочные поля,
  // растущие по содержимому, как описание эксперимента в самом верху.
  function autoGrow(field) {
    field.style.height = 'auto';
    field.style.height = field.scrollHeight + 'px';
  }

  function noteField(value, placeholder, ariaLabel) {
    const field = document.createElement('textarea');
    field.rows = 1;
    field.className = 'inline-cell-input';
    field.placeholder = placeholder;
    field.value = value || '';
    field.setAttribute('aria-label', ariaLabel);
    field.addEventListener('input', () => autoGrow(field));
    return field;
  }

  function renderTable(rows, onDataChange) {
    const table = document.getElementById('planTable');
    if (!table) return;
    table.innerHTML = '';

    const factors = ns.state.factors;
    const cfg = ns.state.columnsConfig;

    const statusColName = cfg.resultColName || ns.tr('Статус', 'Status');
    const okLbl = cfg.resultOkLabel || 'OK';
    const failLbl = cfg.resultFailLabel || 'FAIL';
    const skipLbl = cfg.resultSkipLabel || '-';


    const showDeviationCol = cfg.showStats && cfg.exportStatsInTable === true;
    const glmRes = showDeviationCol
      ? ns.analytics.analyzeBinomialGLM(rows, factors, ns.state.rowData)
      : { ready: false, rowAnomalies: new Map() };
    const statEvalMap = glmRes.rowAnomalies;


    // Заголовок таблицы
    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');

    const thNum = document.createElement('th');
    thNum.textContent = '#';
    trHead.appendChild(thNum);

    factors.forEach(f => {
      const th = document.createElement('th');
      if (f.critical) th.className = 'critical-th';
      th.textContent = (f.critical ? '⚡ ' : '') + f.name;
      th.title = ns.tr(`Вес переключения: ${f.weight}`, `Switch weight: ${f.weight}`);
      trHead.appendChild(th);
    });

    if (cfg.showResult) {
      const th = document.createElement('th');
      th.textContent = statusColName;
      trHead.appendChild(th);
    }

    if (cfg.showStats) {
      const thR = document.createElement('th');
      thR.textContent = cfg.statsReproColName || ns.tr('Воспроизвелось', 'Reproduced');
      const thT = document.createElement('th');
      thT.textContent = cfg.statsTotalColName || ns.tr('Попыток', 'Attempts');
      trHead.append(thR, thT);
      if (showDeviationCol) {
        const thSig = document.createElement('th');
        thSig.textContent = ns.tr(`Отклонение (α=${cfg.alpha != null ? cfg.alpha : 0.05})`, `Deviation (α=${cfg.alpha != null ? cfg.alpha : 0.05})`);
        trHead.appendChild(thSig);
      }
    }

    const showSamples = cfg.showStats && cfg.showSamples;
    if (showSamples) {
      for (const title of [ns.tr('Значения выборки', 'Sample values'), ns.tr('n · Среднее · Дисперсия · σ', 'n · Mean · Variance · σ')]) {
        const th = document.createElement('th');
        th.textContent = title;
        trHead.appendChild(th);
      }
    }
    if (cfg.showComment) {
      const th = document.createElement('th');
      th.textContent = ns.tr('Комментарий', 'Comment');
      trHead.appendChild(th);
    }

    if (cfg.showLink) {
      const th = document.createElement('th');
      th.textContent = ns.tr('Ссылка', 'Link');
      trHead.appendChild(th);
    }

    cfg.customCols.forEach(colName => {
      const th = document.createElement('th');
      th.textContent = colName;
      trHead.appendChild(th);
    });

    thead.appendChild(trHead);
    table.appendChild(thead);

    // Тело таблицы
    const tbody = document.createElement('tbody');

    if (!rows.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 20;
      td.style.textAlign = 'center';
      td.style.color = '#64748b';
      td.textContent = ns.tr('Нет валидных комбинаций либо не заданы факторы.', 'No valid combinations or factors are not defined.');
      tr.appendChild(td);
      tbody.appendChild(tr);
      table.appendChild(tbody);
      ns.gridTools?.render();
      return;
    }

    rows.forEach((rowIndices, rIdx) => {
      const tr = document.createElement('tr');
      const rowKey = getRowKey(rowIndices, factors);
      const record = ensureRowRecord(rowKey);
      tr.dataset.rowKey = rowKey;

      // Если выбран пропущенный статус — делаем всю строку серой
      if (cfg.showResult && record.result === skipLbl) {
        tr.classList.add('row-skipped');
      }

      const statInfo = statEvalMap.get(rIdx);
      if (statInfo && statInfo.significant) {
        tr.classList.add(statInfo.direction === 'high' ? 'row-stat-high' : 'row-stat-low');
      }

      const tdNum = document.createElement('td');
      tdNum.textContent = rIdx + 1;
      tdNum.style.color = '#64748b';
      tr.appendChild(tdNum);

      rowIndices.forEach((vIdx, fIdx) => {
        const td = document.createElement('td');
        const valObj = factors[fIdx].values[vIdx];
        td.textContent = (valObj.neg ? '~ ' : '') + valObj.text;

        const changed = rIdx > 0 && rows[rIdx - 1][fIdx] !== vIdx;
        if (changed) td.classList.add('cell-switched');
        if (valObj.neg) td.classList.add('cell-negative');

        tr.appendChild(td);
      });

      // Кнопки статуса: Корректный / Некорректный / Пропущенный
      if (cfg.showResult) {
        const tdRes = document.createElement('td');
        tdRes.dataset.field = 'result';
        tdRes.tabIndex = 0;
        const btnWrap = document.createElement('div');
        btnWrap.className = 'res-btn-group';

        [okLbl, failLbl, skipLbl].forEach(optText => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'res-opt-btn';
          btn.textContent = optText;

          if (record.result === optText) {
            if (optText === failLbl) {
              btn.classList.add('active-fail');
            } else if (optText === okLbl) {
              btn.classList.add('active-ok');
            } else {
              btn.classList.add('active-skip');
            }
          }

          btn.addEventListener('click', () => {
            record.result = record.result === optText ? '' : optText;
            onDataChange();
          });
          btnWrap.appendChild(btn);
        });

        tdRes.appendChild(btnWrap);
        tr.appendChild(tdRes);
      }

      // Счётчики воспроизведения (ввод с 1 клика) + колонка значимости отклонения от среднего
      if (cfg.showStats) {
        const tdRepro = document.createElement('td');
        tdRepro.className = 'editable-td';
        tdRepro.dataset.field = 'repro';
        const inpRepro = document.createElement('input');
        inpRepro.type = 'number';
        inpRepro.min = '0';
        inpRepro.className = 'stat-num-input';
        inpRepro.value = record.repro;

        inpRepro.addEventListener('change', () => {
          record.repro = inpRepro.value;
          onDataChange();
        });
        tdRepro.addEventListener('click', () => inpRepro.focus());
        tdRepro.appendChild(inpRepro);

        const tdTotal = document.createElement('td');
        tdTotal.className = 'editable-td';
        tdTotal.dataset.field = 'total';
        const inpTotal = document.createElement('input');
        inpTotal.type = 'number';
        inpTotal.min = '0';
        inpTotal.className = 'stat-num-input';
        inpTotal.value = record.total;

        inpTotal.addEventListener('change', () => {
          record.total = inpTotal.value;
          onDataChange();
        });
        tdTotal.addEventListener('click', () => inpTotal.focus());
        tdTotal.appendChild(inpTotal);

        tr.append(tdRepro, tdTotal);

        if (showDeviationCol) {
          const tdSig = document.createElement('td');
          const badge = document.createElement('span');
          if (!statInfo) {
            badge.className = 'stat-sig-badge neutral';
            badge.textContent = '—';
          } else {
            const pct = (statInfo.pRow * 100).toFixed(1) + '%';
            const expPct = (statInfo.pExpected * 100).toFixed(0) + '%';
            if (statInfo.significant && statInfo.direction === 'high') {
              badge.className = 'stat-sig-badge high';
              badge.textContent = ns.tr(`▲ ${pct} (прогноз ${expPct}, P=${statInfo.pValFormatted} < ${statInfo.adjAlphaFormatted})`,
                `▲ ${pct} (predicted ${expPct}, P=${statInfo.pValFormatted} < ${statInfo.adjAlphaFormatted})`);
              badge.title = ns.tr(`Выше прогноза GLM (${(statInfo.pExpected * 100).toFixed(1)}%), остаток Пирсона Z=${statInfo.pearsonZ.toFixed(2)}, порог α_adj=${statInfo.adjAlphaFormatted}`,
                `Above the GLM prediction (${(statInfo.pExpected * 100).toFixed(1)}%), Pearson residual Z=${statInfo.pearsonZ.toFixed(2)}, threshold α_adj=${statInfo.adjAlphaFormatted}`);
            } else if (statInfo.significant && statInfo.direction === 'low') {
              badge.className = 'stat-sig-badge low';
              badge.textContent = ns.tr(`▼ ${pct} (прогноз ${expPct}, P=${statInfo.pValFormatted} < ${statInfo.adjAlphaFormatted})`,
                `▼ ${pct} (predicted ${expPct}, P=${statInfo.pValFormatted} < ${statInfo.adjAlphaFormatted})`);
              badge.title = ns.tr(`Ниже прогноза GLM (${(statInfo.pExpected * 100).toFixed(1)}%), остаток Пирсона Z=${statInfo.pearsonZ.toFixed(2)}, порог α_adj=${statInfo.adjAlphaFormatted}`,
                `Below the GLM prediction (${(statInfo.pExpected * 100).toFixed(1)}%), Pearson residual Z=${statInfo.pearsonZ.toFixed(2)}, threshold α_adj=${statInfo.adjAlphaFormatted}`);
            } else {
              badge.className = 'stat-sig-badge neutral';
              badge.textContent = ns.tr(`${pct} (прогноз ${expPct}, P=${statInfo.pValFormatted} ≥ ${statInfo.adjAlphaFormatted})`,
                `${pct} (predicted ${expPct}, P=${statInfo.pValFormatted} ≥ ${statInfo.adjAlphaFormatted})`);
              badge.title = ns.tr(`Согласуется с главными эффектами GLM (остаток Пирсона Z=${statInfo.pearsonZ.toFixed(2)}, P=${statInfo.pValFormatted} ≥ порога α_adj=${statInfo.adjAlphaFormatted})`,
                `Consistent with the GLM main effects (Pearson residual Z=${statInfo.pearsonZ.toFixed(2)}, P=${statInfo.pValFormatted} ≥ threshold α_adj=${statInfo.adjAlphaFormatted})`);
            }
          }
          tdSig.appendChild(badge);
          tr.appendChild(tdSig);
        }
      }

      if (showSamples) {
        const input = document.createElement('textarea');
        input.rows = 2;
        input.className = 'sample-input';
        input.setAttribute('aria-label', ns.tr(`Выборка строки ${rIdx + 1}`, `Sample of row ${rIdx + 1}`));
        input.value = record.samples || '';
        input.oninput = () => {
          record.samples = input.value;
          ns.samples.render(rows);
          ns.saveCurrentState();
        };
        const sampleCell = tr.insertCell();
        sampleCell.dataset.field = 'samples';
        sampleCell.appendChild(input);
        tr.insertCell().className = 'sample-summary';
      }

      // Комментарий
      if (cfg.showComment) {
        const tdCom = document.createElement('td');
        tdCom.dataset.field = 'comment';
        const inpCom = noteField(record.comment, ns.tr('Заметка...', 'Note...'), ns.tr(`Комментарий строки ${rIdx + 1}`, `Comment of row ${rIdx + 1}`));
        inpCom.addEventListener('change', () => {
          record.comment = inpCom.value;
          ns.saveCurrentState();
        });
        tdCom.appendChild(inpCom);
        tr.appendChild(tdCom);
      }

      // Ссылка
      if (cfg.showLink) {
        const tdLink = document.createElement('td');
        tdLink.dataset.field = 'link';
        const inpLink = noteField(record.link, 'https://...', ns.tr(`Ссылка строки ${rIdx + 1}`, `Link of row ${rIdx + 1}`));
        inpLink.addEventListener('change', () => {
          record.link = inpLink.value;
          ns.saveCurrentState();
        });
        tdLink.appendChild(inpLink);
        tr.appendChild(tdLink);
      }

      // Пользовательские колонки
      cfg.customCols.forEach((_, cIdx) => {
        const tdCustom = document.createElement('td');
        tdCustom.dataset.field = `custom:${cIdx}`;
        const inp = noteField((record.custom && record.custom[cIdx]) || '', '',
          ns.tr(`${cfg.customCols[cIdx] || 'Колонка'} строки ${rIdx + 1}`, `${cfg.customCols[cIdx] || 'Column'} of row ${rIdx + 1}`));
        inp.addEventListener('change', () => {
          record.custom = record.custom || [];
          record.custom[cIdx] = inp.value;
          ns.saveCurrentState();
        });
        tdCustom.appendChild(inp);
        tr.appendChild(tdCustom);
      });

      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    table.querySelectorAll('textarea.inline-cell-input').forEach(autoGrow);
    ns.gridTools?.render();
  }

  ns.tableUI = {
    getRowKey,
    renderSummary,
    renderTable
  };
})(window.App);
