window.App = window.App || {};

(function (ns) {
  function readCounts(record) {
    if (!record) return null;
    function count(value) {
      if (typeof value === 'string' && /^\d+$/.test(value.trim())) value = Number(value);
      return Number.isSafeInteger(value) && value >= 0 ? value : null;
    }
    const k = count(record.repro);
    const n = count(record.total);
    return k !== null && n > 0 && k <= n ? { k, n } : null;
  }

  function wilson95(k, n) {
    if (!n) return null;
    const z = 1.95996398454;
    const center = k + z * z / 2;
    const delta = z * Math.sqrt(k * (1 - k / n) + z * z / 4);
    const denom = n + z * z;
    return { low: k === 0 ? 0 : (center - delta) / denom, high: k === n ? 1 : (center + delta) / denom };
  }

  function binaryOutcome(record) {
    if (!record) return null;
    const cfg = (ns.state && ns.state.columnsConfig) || {};
    const failLbl = (cfg.resultFailLabel || 'FAIL').trim().toUpperCase();
    const upper = (record.result || '').trim().toUpperCase();
    const okLbl = (cfg.resultOkLabel || 'OK').trim().toUpperCase();
    if (!upper || upper === (cfg.resultSkipLabel || '-').trim().toUpperCase()) return null;
    if (upper === okLbl) return false;
    if (upper === failLbl || upper === 'FAIL' || upper === 'ERR' || upper === 'ERROR') {
      return true;
    }
    return null;
  }

  const { erfc, gammainc, Matrix, CholeskyDecomposition, SingularValueDecomposition } = PlannerNumerics;

  // Прямые хвосты сохраняют малые p, когда CDF уже округлилась до 1.
  function chiSquarePValue(x, df) {
    if (x <= 0 || df <= 0) return 1;
    return gammainc(x / 2, df / 2, true, true);
  }

  function formatP(val) {
    if (val < 0.0001) return val.toExponential(1);
    return val.toFixed(4);
  }

  function applyMultipleTestingCorrection(sortedItems, alpha, method) {
    const m = sortedItems.length;
    if (!m) return;

    if (method === 'none' || m === 1) {
      sortedItems.forEach(item => {
        item.adjAlpha = alpha;
        item.significant = item.pValue < alpha;
      });
      return;
    }

    if (method === 'bonferroni') {
      const threshold = alpha / m;
      sortedItems.forEach(item => {
        item.adjAlpha = threshold;
        item.significant = item.pValue < threshold;
      });
      return;
    }

    if (method === 'sidak') {
      const threshold = -Math.expm1(Math.log1p(-alpha) / m);
      sortedItems.forEach(item => {
        item.adjAlpha = threshold;
        item.significant = item.pValue < threshold;
      });
      return;
    }

    if (method === 'holm') {
      let rejectedChain = true;
      sortedItems.forEach((item, idx) => {
        const threshold = alpha / (m - idx);
        item.adjAlpha = threshold;
        if (rejectedChain && item.pValue < threshold) {
          item.significant = true;
        } else {
          rejectedChain = false;
          item.significant = false;
        }
      });
      return;
    }

    if (method === 'bh') {
      let maxSignificantIdx = -1;
      sortedItems.forEach((item, idx) => {
        const threshold = ((idx + 1) / m) * alpha;
        item.adjAlpha = threshold;
        if (item.pValue <= threshold) {
          maxSignificantIdx = idx;
        }
      });
      sortedItems.forEach((item, idx) => {
        item.significant = idx <= maxSignificantIdx;
      });
    }
  }

  function solveLinearSystem(A, b) {
    const matrix = new Matrix(A);
    const chol = new CholeskyDecomposition(matrix);
    const solver = chol.isPositiveDefinite() ? chol : new SingularValueDecomposition(matrix);
    return solver.solve(Matrix.columnVector(b)).to1DArray();
  }

  // Диагональ проектора на столбцы sqrt(W) X без ridge, включая неполный ранг.
  function leverages(observations, preds) {
    const design = new Matrix(observations.map((obs, i) => {
      const scale = Math.sqrt(obs.n * preds[i] * (1 - preds[i]));
      return obs.x.map(value => value * scale);
    }));
    const svd = new SingularValueDecomposition(design, { autoTranspose: true });
    const { rank, leftSingularVectors: u } = svd;
    return observations.map((_, i) => {
      let h = 0;
      for (let j = 0; j < rank; j++) h += u.get(i, j) ** 2;
      return Math.min(1, h);
    });
  }

  // Обучение биномиальной GLM (логистическая регрессия с весами T_i и успехами S_i)
  function fitBinomialGLM(observations, activeColIndices, ridgePenalty) {
    const p = activeColIndices.length;
    const ridge = ridgePenalty != null ? ridgePenalty : 1e-4;
    let beta = new Array(p).fill(0);

    function evalLogLik(bVec) {
      let ll = 0;
      for (let i = 0; i < observations.length; i++) {
        const obs = observations[i];
        let eta = 0;
        for (let j = 0; j < p; j++) eta += obs.x[activeColIndices[j]] * bVec[j];
        eta = Math.max(-20, Math.min(20, eta));
        const mu = 1 / (1 + Math.exp(-eta));
        const safeMu = Math.min(Math.max(mu, 1e-12), 1 - 1e-12);
        ll += obs.k * Math.log(safeMu) + (obs.n - obs.k) * Math.log(1 - safeMu);
      }
      for (let j = 1; j < p; j++) ll -= 0.5 * ridge * bVec[j] * bVec[j];
      return ll;
    }

    let curLogLik = evalLogLik(beta);

    for (let iter = 0; iter < 50; iter++) {
      const XtWX = Array.from({ length: p }, () => new Array(p).fill(0));
      const XtWz = new Array(p).fill(0);

      for (let i = 0; i < observations.length; i++) {
        const obs = observations[i];
        let eta = 0;
        for (let j = 0; j < p; j++) {
          eta += obs.x[activeColIndices[j]] * beta[j];
        }
        eta = Math.max(-20, Math.min(20, eta));
        const mu = 1 / (1 + Math.exp(-eta));
        const w = Math.max(obs.n * mu * (1 - mu), 1e-8);
        const grad = obs.k - obs.n * mu;

        for (let r = 0; r < p; r++) {
          const xr = obs.x[activeColIndices[r]];
          if (xr === 0) continue;
          XtWz[r] += xr * grad;
          for (let c = r; c < p; c++) {
            const xc = obs.x[activeColIndices[c]];
            if (xc !== 0) {
              XtWX[r][c] += w * xr * xc;
            }
          }
        }
      }

      for (let r = 0; r < p; r++) {
        for (let c = 0; c < r; c++) XtWX[r][c] = XtWX[c][r];
        if (r > 0) {
          XtWX[r][r] += ridge;
          XtWz[r] -= ridge * beta[r];
        }
      }

      const delta = solveLinearSystem(XtWX, XtWz);
      let stepSize = 1.0;
      let nextBeta = beta;
      let nextLogLik = curLogLik;

      for (let ls = 0; ls < 12; ls++) {
        const cand = beta.map((b, idx) => b + stepSize * delta[idx]);
        const candLL = evalLogLik(cand);
        if (candLL >= curLogLik - 1e-9) {
          nextBeta = cand;
          nextLogLik = candLL;
          break;
        }
        stepSize *= 0.5;
      }

      let maxDiff = 0;
      for (let j = 0; j < p; j++) {
        maxDiff = Math.max(maxDiff, Math.abs(nextBeta[j] - beta[j]));
      }
      beta = nextBeta;
      curLogLik = nextLogLik;
      if (maxDiff < 1e-7) break;
    }

    // Вычисляем log-likelihood и предсказания mu_i

    let logLik = 0;
    const preds = observations.map(obs => {
      let eta = 0;
      for (let j = 0; j < p; j++) {
        eta += obs.x[activeColIndices[j]] * beta[j];
      }
      eta = Math.max(-15, Math.min(15, eta));
      const mu = 1 / (1 + Math.exp(-eta));

      const safeMu = Math.min(Math.max(mu, 1e-9), 1 - 1e-9);
      logLik += obs.k * Math.log(safeMu) + (obs.n - obs.k) * Math.log(1 - safeMu);
      return mu;
    });

    return { beta, logLik, preds };
  }

  // Двухэтапный анализ:
  // Этап 1: Binomial GLM + тест отношения правдоподобий (LRT) по каждому фактору и Odds Ratio по уровням
  // Этап 2: Остатки Пирсона (Pearson residuals) для поиска аномальных взаимодействий в конкретных строках
  function analyzeBinomialGLM(rows, factors, rowData) {
    const cfg = (ns.state && ns.state.columnsConfig) || {};
    const alpha = cfg.alpha != null ? cfg.alpha : 0.05;
    const method = cfg.correctionMethod || 'bh';

    const rawObs = [];
    rows.forEach((rowIndices, rIdx) => {
      const key = ns.tableUI.getRowKey(rowIndices, factors);
      const counts = readCounts(rowData[key]);
      if (counts) rawObs.push({ rIdx, rowIndices, ...counts });
    });

    if (rawObs.length < 2) {
      return { ready: false, factorEffects: [], levelEffects: [], rowAnomalies: new Map() };
    }

    // Кодируем факторы (One-Hot относительно базового уровня, присутствующего в данных)
    const factorSchemas = [];
    let totalCols = 1; // col 0 = intercept

    factors.forEach((f, fIdx) => {
      const presentValIndices = Array.from(new Set(rawObs.map(o => o.rowIndices[fIdx])));
      if (presentValIndices.length <= 1) {
        factorSchemas.push({ fIdx, factor: f, baseValIdx: presentValIndices[0], dummyCols: [] });
        return;
      }

      // Выбираем базовым уровнем значение с наименьшей долей сбоев (эталон нормы)
      const rateByVal = new Map();
      presentValIndices.forEach(vIdx => {
        let sK = 0;
        let sN = 0;
        rawObs.forEach(o => {
          if (o.rowIndices[fIdx] === vIdx) {
            sK += o.k;
            sN += o.n;
          }
        });
        rateByVal.set(vIdx, sN > 0 ? sK / sN : 0);
      });
      const reference = f.referenceId && f.values.findIndex(v => v.id === f.referenceId);
      presentValIndices.sort((a, b) => Number(b === reference) - Number(a === reference) || rateByVal.get(a) - rateByVal.get(b) || a - b);

      const baseValIdx = presentValIndices[0];
      const dummyCols = [];
      for (let i = 1; i < presentValIndices.length; i++) {
        const vIdx = presentValIndices[i];
        dummyCols.push({
          colIdx: totalCols++,
          vIdx,
          valText: f.values[vIdx].text
        });
      }
      factorSchemas.push({ fIdx, factor: f, baseValIdx, dummyCols });
    });

    const observations = rawObs.map(o => {
      const x = new Array(totalCols).fill(0);
      x[0] = 1;
      factorSchemas.forEach(fs => {
        const actualValIdx = o.rowIndices[fs.fIdx];
        fs.dummyCols.forEach(dc => {
          if (actualValIdx === dc.vIdx) x[dc.colIdx] = 1;
        });
      });
      return { ...o, x };
    });

    const allColIndices = Array.from({ length: totalCols }, (_, i) => i);
    const fullModel = fitBinomialGLM(observations, allColIndices, 1e-3);

    // Этап 1: LRT по каждому фактору (исключаем столбцы фактора и сравниваем Deviance)
    const factorEffects = [];
    const levelEffects = [];

    factorSchemas.forEach(fs => {
      if (!fs.dummyCols.length) return;
      const dropSet = new Set(fs.dummyCols.map(d => d.colIdx));
      const reducedCols = allColIndices.filter(c => !dropSet.has(c));
      const reducedModel = fitBinomialGLM(observations, reducedCols, 1e-3);

      const lrtStat = Math.max(0, 2 * (fullModel.logLik - reducedModel.logLik));
      const df = fs.dummyCols.length;
      const pValue = chiSquarePValue(lrtStat, df);

      factorEffects.push({
        fIdx: fs.fIdx,
        name: fs.factor.name,
        baseLevel: fs.factor.values[fs.baseValIdx].text,
        df,
        lrtStat,
        pValue,
        significant: pValue < alpha
      });

      fs.dummyCols.forEach(dc => {
        const coef = fullModel.beta[dc.colIdx];
        const oddsRatio = Math.exp(coef);
        levelEffects.push({
          factorName: fs.factor.name,
          baseLevel: fs.factor.values[fs.baseValIdx].text,
          levelName: dc.valText,
          coef,
          oddsRatio
        });
      });
    });

    factorEffects.sort((a, b) => a.pValue - b.pValue);

    // Этап 2: Остатки Пирсона для каждой строки (выявление аномальных взаимодействий)
    const hValues = leverages(observations, fullModel.preds);
    const unavailable = new Map();
    const residualItems = observations.map((obs, idx) => {
      const mu = fullModel.preds[idx];
      const h = hValues[idx];
      const variance = obs.n * mu * (1 - mu) * (1 - h);
      if (!(1 - h > 1e-6 && mu > 1e-6 && 1 - mu > 1e-6 && variance > 1e-6)) {
        unavailable.set(obs.rIdx, { rIdx: obs.rIdx, h, reason: 1 - h <= 1e-6 ? 'h ≈ 1' : ns.tr('вырожденная дисперсия', 'degenerate variance') });
        return null;
      }
      const pearsonZ = (obs.k - obs.n * mu) / Math.sqrt(variance);
      const pValue = erfc(Math.abs(pearsonZ) / Math.SQRT2);

      return {
        rIdx: obs.rIdx,
        rowIndices: obs.rowIndices,
        k: obs.k,
        n: obs.n,
        pRow: obs.k / obs.n,
        pExpected: mu,
        h,
        pearsonZ,
        pValue,
        direction: pearsonZ > 0 ? 'high' : pearsonZ < 0 ? 'low' : 'equal',
        adjAlpha: alpha,
        significant: false
      };
    }).filter(Boolean);

    const sortedForCorr = [...residualItems].sort((a, b) => a.pValue - b.pValue);
    applyMultipleTestingCorrection(sortedForCorr, alpha, method);

    const rowAnomalies = new Map();
    residualItems.forEach(item => {
      item.pValFormatted = formatP(item.pValue);
      item.adjAlphaFormatted = formatP(item.adjAlpha);
      rowAnomalies.set(item.rIdx, item);
    });

    return {
      ready: true,
      factorEffects,
      levelEffects,
      unavailable,
      rowAnomalies
    };
  }

  function countAllowed(factors, fixed, constraints) {
    const free = factors.map((_, i) => i).filter(i => !fixed.has(i));
    const domains = factors.map(ns.combinatorics.availableLevels);
    const size = free.reduce((n, i) => n * domains[i].length, 1);
    if (!constraints.length && !factors.some(f => f.values.some(v => v.neg))) {
      return Number.isSafeInteger(size) ? size : null;
    }
    // Не строим полную матрицу ради карточки N-wise.
    if (size * factors.length > 100000) return null;
    const row = factors.map((_, i) => fixed.get(i));
    let count = 0;
    for (let index = 0; index < size; index++) {
      let rest = index;
      for (const i of free) {
        const radix = domains[i].length;
        row[i] = domains[i][rest % radix];
        rest = Math.floor(rest / radix);
      }
      if (ns.combinatorics.isRowValid(row, factors, constraints)) count++;
    }
    return count;
  }

  function analyzeRootCauses(rows, factors, rowData, glm = analyzeBinomialGLM(rows, factors, rowData), depth = 2) {
    const cfg = (ns.state && ns.state.columnsConfig) || {};
    const executed = [], statistics = [];
    let completedRows = 0;
    let totalRepro = 0;
    let totalAttempts = 0;

    rows.forEach((rowIndices, rIdx) => {
      const key = ns.tableUI.getRowKey(rowIndices, factors);
      const rec = rowData[key];
      const failed = cfg.showResult ? binaryOutcome(rec) : null;
      const counts = cfg.showStats ? readCounts(rec) : null;
      if (failed !== null || counts) completedRows++;
      if (failed !== null) executed.push({ rowIdx: rIdx, rowIndices, failed });
      if (counts) {
        statistics.push({ rowIdx: rIdx, rowIndices, repro: counts.k, attempts: counts.n });
        totalRepro += counts.k;
        totalAttempts += counts.n;
      }
    });

    const binary = rankObservations(executed, factors, depth, null);
    const stats = rankObservations(statistics, factors, depth, glm, totalRepro / totalAttempts);
    return {
      executed, statistics, completedRows, totalExecuted: executed.length,
      totalFailed: executed.filter(e => e.failed).length, totalRepro, totalAttempts,
      ...binary, statRankings: stats.rankings, glmRankings: stats.glmRankings, statsLimited: stats.limited
    };
  }

  function rankObservations(executed, factors, depth, glm, baseline = 0) {
    if (!executed.length) return { rankings: [], glmRankings: [], topSingles: [], topPairs: [], limited: false };
    const constraints = ns.state.constraints || [];
    const matches = new Map();
    const columns = factors.flatMap((f, i) => f.disabled ? [] : [i]);
    const limit = Math.min(depth, columns.length, 12);
    const rankings = [], glmRankings = [];
    let previous = new Map([['', { subset: executed, terms: [], best: baseline, bestHigh: 0 }]]);
    let budget = 2000000, limited = false;
    const compare = (a, b) => b.wilson.low - a.wilson.low || b.fails - a.fails;
    // Only observed combinations can contribute. Keep non-improving prefixes:
    // a triple can be informative even when none of its pairs are.
    for (let size = 1; size <= limit; size++) {
      const next = new Map(), list = [], highList = [];
      rankings.push(list);
      glmRankings.push(highList);
      search: for (const parent of previous.values()) {
        const start = parent.terms.length ? parent.terms[size - 2].pos + 1 : 0;
        for (let pos = start; pos < columns.length; pos++) {
          const col = columns[pos], groups = new Map();
          if ((budget -= parent.subset.length) < 0) { limited = true; break search; }
          for (const e of parent.subset) {
            const v = e.rowIndices[col];
            if (!groups.has(v)) groups.set(v, []);
            groups.get(v).push(e);
          }
          for (const [v, subset] of groups) {
            let fails = 0, total = 0, high = 0, estimable = 0;
            for (const e of subset) {
              fails += glm ? e.repro : Number(e.failed);
              total += glm ? e.attempts : 1;
              const r = glm?.rowAnomalies.get(e.rowIdx);
              if (r) estimable++;
              if (r?.significant && r.direction === 'high') high++;
            }
            if (!fails && !high) continue;
            if (next.size >= 20000 || (budget -= size * size) < 0) { limited = true; break search; }
            const terms = parent.terms.concat({pos, col, v});
            const keys = terms.map(t => t.col + ':' + t.v);
            const parents = keys.map((_, i) => previous.get(keys.filter((_, j) => i !== j).join(',')));
            const best = Math.max(...parents.map(p => p.best));
            const bestHigh = Math.max(...parents.map(p => p.bestHigh));
            const rate = fails / total, highRate = high ? high / estimable : 0;
            next.set(keys.join(','), {terms, subset, best: Math.max(best, rate), bestHigh: Math.max(bestHigh, highRate)});
            const label = terms.map(t => factors[t.col].name + (size === 1 ? ' = ' : '=') + factors[t.col].values[t.v].text).join(' + ');
            if (highRate > bestHigh) highList.push({label, terms, fails: high, total: estimable,
              rate: Math.round(100 * highRate), wilson: wilson95(high, estimable)});
            if (!fails) continue;
            const signature = subset.map(e => e.rowIdx).join(',');
            if (!matches.has(signature)) matches.set(signature, []);
            matches.get(signature).push(label);
            if (size > 2 && rate <= best) continue;
            const fixed = new Map(terms.map(t => [t.col, t.v]));
            list.push({label, terms, fixed, subset, signature, total, fails, improves: rate > best,
              rate: Math.round(100 * rate), wilson: wilson95(fails, total)});
          }
        }
      }
      list.sort(compare);
      glmRankings[size - 1] = highList.sort(compare).slice(0, 5);
      if (limited) break;
      previous = next;
    }

    function rank(list) {
      // Ранжируем по нижней границе частоты, не по вероятности причины.
      return list.slice(0, 5).map(({ fixed, subset, signature, ...item }) => {
        const configurations = subset.length;
        const allowed = countAllowed(factors, fixed, constraints);
        const residuals = subset.map(e => glm?.rowAnomalies.get(e.rowIdx)).filter(Boolean)
          .sort((a, b) => Math.abs(b.pearsonZ) - Math.abs(a.pearsonZ)).slice(0, 2);
        const unavailable = glm?.unavailable ? subset.map(e => glm.unavailable.get(e.rowIdx)).filter(Boolean) : [];
        return { ...item, configurations, allowed, remaining: allowed === null ? null : allowed - configurations,
          aliases: matches.get(signature).filter(label => label !== item.label), residuals, unavailable };
      });
    }

    const ranked = rankings.map(list => rank(list.filter(item => item.improves)));
    return {
      rankings: ranked, glmRankings, limited,
      topSingles: ranked[0] || [],
      // Preserve unfiltered pair diagnostics for coverage and residual checks.
      topPairs: rank(rankings[1] || [])
    };
  }

  function orderName(i) {
    return [ns.tr('Факторы', 'Factors'), ns.tr('Пары факторов', 'Factor pairs'), ns.tr('Тройки факторов', 'Factor triples'), ns.tr('Четвёрки факторов', 'Factor quadruples')][i] || ns.tr(`Сочетания из ${i + 1} факторов`, `Combinations of ${i + 1} factors`);
  }

  // Sort the displayed rows, not the experiment plan or the model's observations.
  function sortableReport(table, items, keys, initialColumn = -1) {
    const body = table.tBodies[0];
    const rows = Array.from(body.rows, (row, i) => ({ row, item: items[i] }));
    const headers = Array.from(table.tHead.rows[0].cells);
    const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
    headers.forEach((th, index) => {
      th.scope = 'col';
      if (index === initialColumn) th.setAttribute('aria-sort', 'ascending');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sort-column';
      button.textContent = th.textContent;
      button.title = ns.tr('Сортировать по столбцу «' + th.textContent + '»', 'Sort by the «' + th.textContent + '» column');
      button.onclick = () => {
        const ascending = th.getAttribute('aria-sort') !== 'ascending';
        headers.forEach(header => header.removeAttribute('aria-sort'));
        th.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
        const sorted = rows.map(({ row, item }) => ({ row,
          value: keys[index] ? keys[index](item) : row.cells[index].textContent }));
        sorted.sort((a, b) => {
          const diff = typeof a.value === 'number' ? a.value - b.value : collator.compare(a.value, b.value);
          return ascending ? diff : -diff;
        });
        for (const { row } of sorted) body.appendChild(row);
      };
      th.replaceChildren(button);
    });
  }

  function settingChip(factor, valueIndex) {
    const chip = document.createElement('span');
    chip.className = 'glm-setting';
    chip.textContent = factor.name + ': ';
    const value = document.createElement('strong');
    value.textContent = factor.values[valueIndex].text;
    chip.appendChild(value);
    return chip;
  }

  function rankingLabel(item, operator = '') {
    const label = document.createElement('span');
    label.className = 'ranking-settings';
    for (const { col, v } of item.terms) {
      if (operator && label.childElementCount) label.append(' ' + operator + ' ');
      label.appendChild(settingChip(ns.state.factors[col], v));
    }
    return label;
  }

  function anomalyTable(items, factors) {
    const wrap = document.createElement('div');
    wrap.className = 'glm-table-wrap';
    const table = document.createElement('table');
    table.className = 'glm-table';
    table.setAttribute('aria-label', ns.tr('Значимые отклонения от прогноза GLM', 'Significant deviations from the GLM prediction'));
    const head = table.createTHead().insertRow();
    for (const title of [ns.tr('Строка', 'Row'), ns.tr('Настройки', 'Settings'), ns.tr('Факт', 'Actual'), 'GLM', ns.tr('Отклонение', 'Deviation'), 'Z', 'h', 'p', ns.tr('Порог α_adj', 'Threshold α_adj')]) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = title;
      head.appendChild(th);
    }
    const body = table.createTBody();
    for (const item of items) {
      const row = body.insertRow();
      row.insertCell().textContent = `#${item.rIdx + 1}`;
      const settings = row.insertCell();
      item.rowIndices.forEach((v, i) => {
        settings.appendChild(settingChip(factors[i], v));
      });
      const fact = row.insertCell();
      fact.appendChild(document.createElement('strong')).textContent = (100 * item.pRow).toFixed(1) + '%';
      fact.appendChild(document.createElement('small')).textContent = `${item.k}/${item.n}`;
      row.insertCell().textContent = (100 * item.pExpected).toFixed(1) + '%';
      const high = item.direction === 'high';
      const delta = row.insertCell();
      const badge = delta.appendChild(document.createElement('span'));
      badge.className = 'cause-badge ' + item.direction;
      badge.textContent = ns.tr((high ? '▲ +' : '▼ −') + (100 * Math.abs(item.pRow - item.pExpected)).toFixed(1) + ' п.п.',
        (high ? '▲ +' : '▼ −') + (100 * Math.abs(item.pRow - item.pExpected)).toFixed(1) + ' p.p.');
      delta.appendChild(document.createElement('small')).textContent = high ? ns.tr('Выше прогноза модели', 'Above the model prediction') : ns.tr('Ниже прогноза модели', 'Below the model prediction');
      for (const value of [item.pearsonZ.toFixed(2), item.h.toFixed(3), item.pValFormatted, item.adjAlphaFormatted]) {
        row.insertCell().textContent = value;
      }
    }
    sortableReport(table, items, [r => r.rIdx, null, r => r.pRow, r => r.pExpected,
      r => r.pRow - r.pExpected, r => r.pearsonZ, r => r.h, r => r.pValue, r => r.adjAlpha], 7);
    wrap.appendChild(table);
    return wrap;
  }

  function renderGLMSection(out, rows, glmResult, rankings, auto) {
    const cfg = ns.state.columnsConfig || {};
    const alpha = cfg.alpha != null ? cfg.alpha : 0.05;
    const method = cfg.correctionMethod || 'bh';
    const factors = ns.state.factors;

    const card = document.createElement('div');
    card.className = 'ztest-card';

    const headerRow = document.createElement('div');
    headerRow.style.display = 'flex';
    headerRow.style.flexWrap = 'wrap';
    headerRow.style.justifyContent = 'space-between';
    headerRow.style.alignItems = 'center';
    headerRow.style.gap = '10px';

    const title = document.createElement('h3');
    title.style.margin = '0';
    title.textContent = ns.tr(`Биномиальная регрессия (GLM) и поиск аномальных связок (α = ${alpha})`, `Binomial regression (GLM) and search for anomalous interactions (α = ${alpha})`);

    const methodWrap = document.createElement('label');
    methodWrap.style.display = 'inline-flex';
    methodWrap.style.alignItems = 'center';
    methodWrap.style.gap = '8px';
    methodWrap.style.fontSize = '0.84rem';
    methodWrap.style.fontWeight = '600';
    methodWrap.textContent = ns.tr('Поправка для остатков Пирсона: ', 'Correction for the Pearson residuals: ');

    const methodSelect = document.createElement('select');
    const methods = [
      { id: 'bh', name: ns.tr('Бенджамини — Хохберга (BH) — FDR', 'Benjamini — Hochberg (BH) — FDR') },
      { id: 'holm', name: ns.tr('Метод Холма (Holm-Bonferroni) — FWER', 'Holm method (Holm-Bonferroni) — FWER') },
      { id: 'bonferroni', name: ns.tr('Поправка Бонферрони (Bonferroni) — FWER', 'Bonferroni correction (Bonferroni) — FWER') },
      { id: 'sidak', name: ns.tr('Поправка Шидака (Šidák) — FWER', 'Šidák correction (Šidák) — FWER') },
      { id: 'none', name: ns.tr('Без поправки (исходный α)', 'No correction (original α)') }
    ];
    methods.forEach(optInfo => {
      const opt = document.createElement('option');
      opt.value = optInfo.id;
      opt.textContent = optInfo.name;
      if (optInfo.id === method) opt.selected = true;
      methodSelect.appendChild(opt);
    });
    methodSelect.addEventListener('change', () => {
      cfg.correctionMethod = methodSelect.value;
      ns.saveCurrentState();
      const rerender = () => {
        ns.saveCurrentState();
        ns.tableUI.renderTable(ns.state.currentRows, rerender);
        renderAnalytics(ns.state.currentRows);
      };
      ns.tableUI.renderTable(ns.state.currentRows, rerender);
      renderAnalytics(rows);
    });
    methodWrap.appendChild(methodSelect);

    headerRow.append(title, methodWrap);
    card.appendChild(headerRow);

    const mRows = glmResult.rowAnomalies.size;
    if (rankings.some(list => list.length)) {
      const grid = document.createElement('div');
      grid.className = 'ztest-grid glm-rankings';
      const caption = ns.tr('Строки значимо выше прогноза / строки с оценимым остатком для этих настроек', 'Rows significantly above the prediction / rows with an estimable residual for these settings');
      rankings.forEach((list, i) => {
        if (!auto || list.length) grid.append(compactRanking(orderName(i) + ns.tr(' · выше прогноза GLM', ' · above the GLM prediction'), list, 50, caption));
      });
      const legend = document.createElement('div');
      legend.className = 'hint-text';
      legend.textContent = caption + ns.tr('. Красный — от 50%, оранжевый — меньше. Это частота отклонений, а не доказательство причины.', '. Red — from 50%, orange — less. This is the frequency of deviations, not proof of cause.');
      card.append(grid, legend);
    }
    const methodHints = {
      bh:
        ns.tr('Метод Бенджамини — Хохберга (FDR, высокая мощность): контролирует долю ложных срабатываний ' +
        '(порог (k / m) × α). Рекомендуется для таблиц на 5+ строк.',
        'Benjamini — Hochberg method (FDR, high power): controls the false discovery rate ' +
        '(threshold (k / m) × α). Recommended for tables of 5+ rows.'),
      holm:
        ns.tr('Метод Холма (FWER, средняя мощность): пошаговая проверка от меньшего P к большему с порогами ' +
        'α / (m − k + 1). Универсальная и более мощная замена Бонферрони.',
        'Holm method (FWER, medium power): a stepwise check from the smallest P to the largest with thresholds ' +
        'α / (m − k + 1). A universal and more powerful replacement for Bonferroni.'),
      bonferroni:
        ns.tr('Поправка Бонферрони (FWER, строгая): единый порог α_adj = α / ' + mRows + ' = ' +
        formatP(alpha / Math.max(1, mRows)) + '. Минимум ложных тревог, но выше риск пропустить слабый стык.',
        'Bonferroni correction (FWER, strict): a single threshold α_adj = α / ' + mRows + ' = ' +
        formatP(alpha / Math.max(1, mRows)) + '. The fewest false alarms, but a higher risk of missing a weak interaction.'),
      sidak:
        ns.tr('Поправка Шидака (FWER): порог α_adj = 1 − (1 − α)^(1/' + mRows + ') = ' +
        formatP(1 - Math.pow(1 - alpha, 1 / Math.max(1, mRows))) + '. Чуть мягче Бонферрони при независимых строках.',
        'Šidák correction (FWER): threshold α_adj = 1 − (1 − α)^(1/' + mRows + ') = ' +
        formatP(1 - Math.pow(1 - alpha, 1 / Math.max(1, mRows))) + '. Slightly milder than Bonferroni for independent rows.'),
      none:
        ns.tr('Без поправки: каждая строка проверяется против исходного порога α = ' + alpha +
        '. Максимальная чувствительность, но при большом числе строк возрастает риск случайных срабатываний.',
        'No correction: each row is tested against the original threshold α = ' + alpha +
        '. Maximum sensitivity, but with many rows the risk of random false positives grows.')
    };
    const hintEl = document.createElement('div');
    hintEl.className = 'hint-inline';
    hintEl.textContent = methodHints[method] || '';
    card.appendChild(hintEl);

    // Этап 1: Таблица влияния главных факторов (LRT chi-square)
    const stage1Box = document.createElement('div');
    stage1Box.className = 'ztest-block';

    const s1Title = document.createElement('h4');
    s1Title.textContent = ns.tr('Этап 1. Вклад отдельных факторов (Binomial GLM / Тест отношения правдоподобий LRT)', 'Stage 1. Contribution of individual factors (Binomial GLM / Likelihood ratio test LRT)');
    stage1Box.appendChild(s1Title);

    if (!glmResult.factorEffects.length) {
      const emptyMsg = document.createElement('span');
      emptyMsg.className = 'hint-inline';
      emptyMsg.textContent = ns.tr('Недостаточно вариаций значений факторов в заполненных строках.', 'Not enough variation in factor values across the filled rows.');
      stage1Box.appendChild(emptyMsg);
    } else {
      const fTable = document.createElement('table');
      fTable.style.fontSize = '0.82rem';

      const fHead = document.createElement('thead');
      const headTr = document.createElement('tr');
      [ns.tr('Фактор', 'Factor'), ns.tr('Базовый уровень', 'Base level'), ns.tr('Степени свободы (df)', 'Degrees of freedom (df)'), 'LRT χ²', 'P-value', ns.tr('Вывод (α = ', 'Verdict (α = ') + alpha + ')'].forEach(colText => {
        const th = document.createElement('th');
        th.textContent = colText;
        headTr.appendChild(th);
      });
      fHead.appendChild(headTr);
      fTable.appendChild(fHead);

      const fBody = document.createElement('tbody');
      glmResult.factorEffects.forEach(fe => {
        const tr = document.createElement('tr');
        if (fe.significant) tr.style.backgroundColor = '#eff6ff';

        const tdName = document.createElement('td');
        tdName.appendChild(document.createElement('strong')).textContent = fe.name;

        const tdBase = document.createElement('td');
        tdBase.textContent = fe.baseLevel;

        const tdDf = document.createElement('td');
        tdDf.textContent = String(fe.df);

        const tdLrt = document.createElement('td');
        tdLrt.textContent = fe.lrtStat.toFixed(3);

        const tdP = document.createElement('td');
        tdP.innerHTML = '<strong>' + formatP(fe.pValue) + '</strong>';

        const tdVerdict = document.createElement('td');
        const badge = document.createElement('span');
        if (fe.significant) {
          badge.className = 'cause-badge info';
          badge.textContent = ns.tr('Значимая связь в модели', 'Significant association in the model');
        } else {
          badge.className = 'hint-inline';
          badge.textContent = ns.tr('Недостаточно данных для вывода о связи', 'Not enough data to conclude an association');
        }
        tdVerdict.appendChild(badge);

        tr.append(tdName, tdBase, tdDf, tdLrt, tdP, tdVerdict);
        fBody.appendChild(tr);
      });
      fTable.appendChild(fBody);
      sortableReport(fTable, glmResult.factorEffects, [null, null, f => f.df, f => f.lrtStat, f => f.pValue, null]);
      stage1Box.appendChild(fTable);

      const sigFactorNames = new Set(glmResult.factorEffects.filter(f => f.significant).map(f => f.name));
      const relevantLevels = glmResult.levelEffects
        .filter(le => sigFactorNames.has(le.factorName))
        .sort((a, b) => b.oddsRatio - a.oddsRatio);
      if (relevantLevels.length) {
        const orDiv = document.createElement('div');
        orDiv.style.marginTop = '8px';

        const orTitle = document.createElement('strong');
        orTitle.textContent = ns.tr('Отношение шансов (Odds Ratio) внутри значимых факторов:', 'Odds Ratio within the significant factors:');
        orDiv.appendChild(orTitle);

        const ul = document.createElement('ul');
        ul.style.margin = '4px 0 0';
        ul.style.paddingLeft = '18px';

        relevantLevels.forEach(le => {
          const orText = le.oddsRatio >= 100 ? '> 100×' : le.oddsRatio < 0.01 ? '< 0.01×' : le.oddsRatio.toFixed(2) + '×';
          const li = document.createElement('li');
          li.appendChild(document.createElement('strong')).textContent = le.factorName + ': ' + le.levelName;
          li.append(ns.tr(' (относительно ' + le.baseLevel + ') — отношение шансов (Odds Ratio) = ', ' (relative to ' + le.baseLevel + ') — odds ratio (Odds Ratio) = '));
          li.appendChild(document.createElement('strong')).textContent = orText;
          ul.appendChild(li);
        });
        orDiv.appendChild(ul);
        stage1Box.appendChild(orDiv);
      }
    }
    card.appendChild(stage1Box);

    // Этап 2: Аномальные взаимодействия (Остатки Пирсона)
    const allResiduals = Array.from(glmResult.rowAnomalies.values()).sort((a, b) => a.pValue - b.pValue);
    const sigAnomalies = allResiduals.filter(it => it.significant);

    const banner = document.createElement('div');
    banner.className = 'verdict-box ' + (sigAnomalies.length ? 'sig' : 'insig');

    if (sigAnomalies.length) {
      banner.className = 'verdict-box glm-verdict';
      const hdr = document.createElement('strong');
      const high = sigAnomalies.filter(it => it.direction === 'high').length;
      hdr.textContent = ns.tr(`Этап 2. Значимые отклонения: ${sigAnomalies.length} · выше прогноза: ${high} · ниже: ${sigAnomalies.length - high}`,
        `Stage 2. Significant deviations: ${sigAnomalies.length} · above the prediction: ${high} · below: ${sigAnomalies.length - high}`);
      const note = document.createElement('div');
      note.className = 'hint-text';
      note.textContent = ns.tr('Z — стандартизованный остаток Пирсона, h — влияние строки на прогноз, p — исходное p-значение. Отклонение не доказывает взаимодействие факторов.', 'Z — the standardized Pearson residual, h — the row\u2019s influence on the prediction, p — the raw p-value. A deviation does not prove factor interaction.');
      banner.append(hdr, anomalyTable(sigAnomalies, factors), note);
    } else {
      banner.textContent = allResiduals.length
        ? ns.tr('Этап 2. Значимых отклонений от прогноза не выявлено. Это не исключает взаимодействий или смешения эффектов.', 'Stage 2. No significant deviations from the prediction were found. This does not rule out interactions or confounding.')
        : ns.tr('Этап 2. Нет строк, для которых можно оценить стандартизованный остаток Пирсона.', 'Stage 2. There are no rows for which the standardized Pearson residual can be estimated.');
    }
    if (glmResult.unavailable.size) {
      const note = document.createElement('div');
      note.textContent = ns.tr('Исключено из проверки: ', 'Excluded from the check: ') + glmResult.unavailable.size + '. ' +
        Array.from(glmResult.unavailable.values()).slice(0, 6).map(unavailableText).join('; ');
      banner.appendChild(note);
    }

    card.appendChild(banner);
    out.appendChild(card);
  }

  function unavailableText(it) {
    return ns.tr(`#${it.rIdx + 1}: оценка недоступна (${it.reason}, h = ${it.h.toFixed(3)})`, `#${it.rIdx + 1}: estimate unavailable (${it.reason}, h = ${it.h.toFixed(3)})`);
  }

  function frequency(k, n, interval = wilson95(k, n)) {
    if (!n) return ns.tr('нет данных', 'no data');
    const pct = p => (100 * p).toFixed(1) + '%';
    return ns.tr(`${k}/${n} (${pct(k / n)}; 95% ДИ Уилсона ${pct(interval.low)}–${pct(interval.high)})`,
      `${k}/${n} (${pct(k / n)}; 95% Wilson CI ${pct(interval.low)}–${pct(interval.high)})`);
  }

  function compactRanking(title, items, threshold, caption = ns.tr('Конфигурации со сбоем / выполненные конфигурации', 'Failing configurations / executed configurations')) {
    const box = document.createElement('div');
    box.className = 'analytics-box';
    const heading = document.createElement('h3');
    heading.textContent = title;
    box.appendChild(heading);
    if (!items.length) box.append(ns.tr('Нет сочетаний с дополнительным эффектом.', 'No combinations with an additional effect.'));
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'cause-row';
      const label = rankingLabel(item);
      const badge = document.createElement('span');
      badge.className = item.rate >= threshold ? 'cause-badge' : 'cause-badge warn';
      badge.textContent = `${item.fails}/${item.total} (${item.rate}%)`;
      badge.title = caption;
      row.append(label, badge);
      box.appendChild(row);
    }
    return box;
  }

  function renderRanking(title, items, counts = false) {
    const box = document.createElement('div');
    box.className = 'analytics-box';
    const heading = document.createElement('h3');
    heading.textContent = title;
    box.appendChild(heading);
    if (!items.length) box.append(ns.tr('Нет сочетаний с дополнительным эффектом.', 'No combinations with an additional effect.'));
    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'cause-row';
      row.style.display = 'block';
      function line(text, tag = 'div') {
        const el = document.createElement(tag);
        el.textContent = text;
        row.appendChild(el);
      }
      row.appendChild(rankingLabel(item));
      line(ns.tr(counts ? 'События / попытки: ' : 'Конфигурации со сбоем: ', counts ? 'Events / attempts: ' : 'Failing configurations: ') + frequency(item.fails, item.total, item.wilson));
      line(item.allowed === null ? ns.tr('Число допустимых конфигураций неизвестно.', 'The number of allowed configurations is unknown.')
        : ns.tr(`Выполнено ${item.configurations} из ${item.allowed} допустимых конфигураций, осталось ${item.remaining}.`,
            `Executed ${item.configurations} of ${item.allowed} allowed configurations, ${item.remaining} remaining.`));
      if (item.aliases.length) line(ns.tr('На выполненных строках совпадают: ', 'Coincide on the executed rows: ') + item.aliases.join('; '));
      item.residuals.forEach(it => {
        const direction = it.direction === 'high' ? ns.tr('выше прогноза', 'above the prediction') : it.direction === 'low' ? ns.tr('ниже прогноза', 'below the prediction') : ns.tr('по прогнозу', 'as predicted');
        line(ns.tr(`#${it.rIdx + 1}: ${direction}, стандартизованный остаток Пирсона Z = ${it.pearsonZ.toFixed(2)}, h = ${it.h.toFixed(3)}`,
          `#${it.rIdx + 1}: ${direction}, standardized Pearson residual Z = ${it.pearsonZ.toFixed(2)}, h = ${it.h.toFixed(3)}`));
      });
      item.unavailable.slice(0, 2).forEach(it => line(unavailableText(it)));
      box.appendChild(row);
    });
    return box;
  }

  function renderAnalytics(rows) {
    const out = document.getElementById('analyticsOutput');
    if (!out) return;

    const cfg = ns.state.columnsConfig || {};
    ns.samples?.render(rows);
    ns.histograms?.render(rows);
    ns.completion?.render(rows);
    const statsOut = document.getElementById('statisticsOutput');
    const details = document.getElementById('analyticsDetails');
    const statsDetails = document.getElementById('statisticsDetails') || details;
    const glmResult = cfg.showStats ? analyzeBinomialGLM(rows, ns.state.factors, ns.state.rowData)
      : { ready: false, rowAnomalies: new Map() };
    let { depth, auto } = ns.clarify?.getSearch?.(ns.state.factors) ?? { depth: 2, auto: false };
    const analyze = () => analyzeRootCauses(rows, ns.state.factors, ns.state.rowData, glmResult, depth);
    let res = analyze();
    function drawRankings() {
      details.textContent = '';
      out.textContent = '';
      statsOut.textContent = '';
      if (statsDetails !== details) statsDetails.textContent = '';
      out.hidden = !cfg.showResult;
      statsOut.hidden = !cfg.showStats || (!res.totalAttempts && cfg.showSamples);
      if (cfg.showResult && !res.totalExecuted) out.textContent = ns.tr('Для бинарного анализа отметьте результаты в таблице.', 'For the binary analysis, mark the results in the table.');
      if (!statsOut.hidden && !res.totalAttempts) statsOut.textContent = ns.tr('Для анализа частот укажите число событий и общее число попыток.', 'For the frequency analysis, enter the number of events and the total number of attempts.');
      if (res.totalExecuted) {
        const summary = document.createElement('div');
        summary.className = 'analytics-box';
        summary.innerHTML = '<h3>' + ns.tr('Бинарный анализ по статусам', 'Binary analysis by statuses') + '</h3>' +
          `<div class="cause-row">${ns.tr('Строк с оценкой:', 'Rows with a verdict:')}<strong>${ns.tr(`${res.totalExecuted} из ${rows.length}`, `${res.totalExecuted} of ${rows.length}`)}</strong></div>` +
          `<div class="cause-row">${ns.tr('Строк со сбоем:', 'Failing rows:')}<span class="cause-badge">${res.totalFailed}/${res.totalExecuted} (${Math.round(100 * res.totalFailed / res.totalExecuted)}%)</span></div>`;
        const boxes = res.rankings.map((list, i) => auto && !list.length ? null : compactRanking(
          i < 4 ? ns.tr('Подозрительные ', 'Suspicious ') + orderName(i).toLowerCase() : orderName(i), list, i ? 80 : 70));
        if (res.limited) summary.append(ns.tr('Достигнут лимит поиска. Рейтинги частичные.', 'Search limit reached. The rankings are partial.'));
        out.append(summary, ...boxes.filter(Boolean));
      }
      if (res.totalAttempts) {
        const summary = document.createElement('div');
        summary.className = 'analytics-box';
        const rate = 100 * res.totalRepro / res.totalAttempts;
        summary.innerHTML = '<h3>' + ns.tr('При каких условиях событие происходит чаще?', 'Under what conditions does the event happen more often?') + '</h3>' +
          `<div>${ns.tr(`Строк со счётчиками: ${res.statistics.length} из ${rows.length}`, `Rows with counters: ${res.statistics.length} of ${rows.length}`)}</div>` +
          `<div class="cause-row">${ns.tr('События / попытки:', 'Events / attempts:')}<strong>${res.totalRepro}/${res.totalAttempts} (${rate.toFixed(1)}%)</strong></div>` +
          '<p>' + ns.tr('Показаны доли выше общей и выше, чем у более простых сочетаний. Это наблюдения, а не доказательство причины.', 'Shares above the overall rate and above simpler combinations are shown. These are observations, not proof of cause.') + '</p>';
        if (res.statsLimited) summary.append(ns.tr('Достигнут лимит поиска. Рейтинги частичные.', 'Search limit reached. The rankings are partial.'));
        statsOut.append(summary);
        res.statRankings.forEach((list, i) => {
          if (list.length || !auto) statsOut.append(compactRanking(orderName(i) + ns.tr(' · частота события', ' · event frequency'), list, 50, ns.tr('События / попытки', 'Events / attempts')));
        });
      }
      if (res.completedRows) renderReport(details, rows, cfg, res, glmResult, auto, statsDetails);
      ns.factorMatrix?.render(rows, res);
      ns.coverage?.render(ns.state._lastStats);
    }
    drawRankings();
    ns.clarify?.render(out, rows, res.executed, (next, nextAuto) => {
      if (next !== depth || nextAuto !== auto) {
        auto = nextAuto;
        if (next !== depth) { depth = next; res = analyze(); }
        drawRankings();
      }
      ns.minimal?.render(rows, res, null, next);
    }, res.totalAttempts > 0);
    ns.plots?.render(rows, res, glmResult);
    ns.workspace?.update(res, glmResult);
  }

  function renderReport(out, rows, cfg, res, glmResult, auto, statsDetails = null) {
    statsDetails = statsDetails || document.getElementById('statisticsDetails') || out;
    if (cfg.showStats && glmResult.ready) {
      renderGLMSection(out, rows, glmResult, res.glmRankings, auto);
    } else if (res.totalAttempts && !glmResult.ready) {
      const hint = document.createElement('div');
      hint.className = 'ztest-card';
      hint.textContent = ns.tr('Для запуска биномиальной GLM и поиска аномальных связок заполните колонки «' +
        (cfg.statsReproColName || 'Воспроизвелось') +
        '» и «' +
        (cfg.statsTotalColName || 'Попыток') +
        '» минимум для двух строк эксперимента.',
        'To run the binomial GLM and search for anomalous interactions, fill in the «' +
        (cfg.statsReproColName || 'Reproduced') +
        '» and «' +
        (cfg.statsTotalColName || 'Attempts') +
        '» columns for at least two experiment rows.');
      out.appendChild(hint);
    }

    function detailed(container, rankings, counts, title, frequencyText) {
      const summary = document.createElement('div');
      summary.className = 'analytics-box';
      summary.innerHTML = `<h3>${title}</h3><div>${frequencyText}</div>` +
        '<p>' + ns.tr('До пяти сочетаний каждого порядка по нижней границе 95% интервала Уилсона. Интервалы предполагают независимые испытания и не учитывают отбор строк.', 'Up to five combinations of each order by the lower bound of the 95% Wilson interval. The intervals assume independent trials and ignore row selection.') + '</p>';
      container.append(summary, ...rankings.map((list, i) => auto && !list.length ? null : renderRanking(
        orderName(i) + ns.tr(counts ? ' · события / попытки' : ' для проверки', counts ? ' · events / attempts' : ' to check'), list, counts)).filter(Boolean));
    }
    if (res.totalExecuted) detailed(out, res.rankings, false, ns.tr('Бинарные оценки', 'Binary verdicts'),
      ns.tr('Конфигурации со сбоем: ', 'Failing configurations: ') + frequency(res.totalFailed, res.totalExecuted));
    if (res.totalAttempts) detailed(statsDetails, res.statRankings, true, ns.tr('Статистика по попыткам', 'Statistics by attempts'),
      ns.tr('События / попытки: ', 'Events / attempts: ') + frequency(res.totalRepro, res.totalAttempts));
    if (statsDetails !== out) statsDetails.hidden = !res.totalAttempts;
  }

  ns.analytics = {
    rankingLabel,
    chiSquarePValue,
    applyMultipleTestingCorrection,
    analyzeBinomialGLM,
    analyzeRootCauses,
    renderAnalytics
  };
})(window.App);
