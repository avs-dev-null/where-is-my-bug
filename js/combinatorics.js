window.App = window.App || {};

(function (ns) {
  function getCartesianProduct(factors) {
    if (!factors.length) return [];
    let res = [[]];
    for (let i = 0; i < factors.length; i++) {
      const next = [];
      const len = factors[i].values.length;
      for (let r = 0; r < res.length; r++) {
        for (let v = 0; v < len; v++) {
          next.push([...res[r], v]);
        }
      }
      res = next;
    }
    return res;
  }

  function eachCombination(m, k, visit) {
    function backtrack(start, comb) {
      if (comb.length === k) {
        visit([...comb]);
        return;
      }
      for (let i = start; i <= m - (k - comb.length); i++) {
        comb.push(i);
        backtrack(i + 1, comb);
        comb.pop();
      }
    }
    backtrack(0, []);
  }

  function matchCondition(actualText, op, targetText, actualIdx, targetIdx) {
    const operator = op || '=';
    if (operator === '=') return actualText === targetText;
    if (operator === '!=') return actualText !== targetText;

    const numA = parseFloat(String(actualText).replace(',', '.'));
    const numB = parseFloat(String(targetText).replace(',', '.'));

    if (!isNaN(numA) && !isNaN(numB)) {
      if (operator === '<') return numA < numB;
      if (operator === '>') return numA > numB;
      if (operator === '<=') return numA <= numB;
      if (operator === '>=') return numA >= numB;
    }

    // Если значения нечисловые — сравниваем по их позиции в списке значений фактора
    if (operator === '<') return actualIdx < targetIdx;
    if (operator === '>') return actualIdx > targetIdx;
    if (operator === '<=') return actualIdx <= targetIdx;
    if (operator === '>=') return actualIdx >= targetIdx;
    return false;
  }

  // Проверка строки на ограничения (Constraints) и правило <= 1 аварийного значения (~)
  // Оставляем исходные индексы: ключи журнала и порядковые ограничения стабильны.
  function availableLevels(f) {
    const levels = f.values.flatMap((v, i) => v.disabled ? [] : [i]);
    if (f.disabled) return levels.slice(0, 1);
    if (f.lockedId && levels.some(i => f.values[i].id === f.lockedId)) {
      return levels.filter(i => f.values[i].id === f.lockedId);
    }
    return levels;
  }

  function isRowValid(rowIndices, factors, constraints) {
    let negCount = 0;
    for (let i = 0; i < rowIndices.length; i++) {
      const valObj = factors[i].values[rowIndices[i]];
      if (!valObj || valObj.disabled) return false;
      if ((factors[i].disabled || factors[i].lockedId) && !availableLevels(factors[i]).includes(rowIndices[i])) return false;
      if (valObj.neg) {
        negCount++;
        if (negCount > 1) return false;
      }
    }

    if (!constraints || !constraints.length) return true;
    const fMap = new Map();
    factors.forEach((f, idx) => fMap.set(f.id, idx));

    for (const c of constraints) {
      if (!c.items?.length) continue;
      let matches = 0;
      for (const item of c.items) {
        const fIdx = fMap.get(item.factorId);
        if (fIdx === undefined) continue;
        const actualIdx = rowIndices[fIdx];
        const actualText = factors[fIdx].values[actualIdx].text;
        const targetIdx = factors[fIdx].values.findIndex(v => v.text === item.value);
        if (matchCondition(actualText, item.op, item.value, actualIdx, targetIdx)) matches++;
      }
      if (matches < (c.minMatches ?? 0) || matches > (c.maxMatches ?? c.items.length - 1)) return false;
    }
    return true;
  }

  function generateNWise(factors, nWise, constraints, mustInclude = [], pinned = []) {
    const m = factors.length;
    const t = Math.min(Math.max(2, parseInt(nWise, 10) || 2), m);
    const domains = factors.map(availableLevels);
    const sizes = domains.map(d => d.length);
    const positions = domains.map(d => new Map(d.map((v, i) => [v, i])));
    const rawTotal = m && !sizes.includes(0) ? sizes.reduce((a, b) => a * b, 1) : 0;
    const rows = [];
    const conflicts = new Set();
    if (!rawTotal) {
      return { rows, rawTotal, validTotal: 0, conflicts: [...new Set(mustInclude.map(r => r.id))] };
    }
    if (m > 512 || !Number.isFinite(rawTotal)) throw new Error('Слишком много факторов для N-wise');
    const indices = new Map(factors.map((f, i) => [f.id, i]));
    const columns = factors.map((_, i) => i);
    const critical = columns.filter(i => factors[i].critical);
    const full = t === m || critical.length === m;
    let budget = 50000000;
    function spend(cost) {
      budget -= cost;
      if (budget < 0) throw new Error('Превышен лимит поиска N-wise. Уменьшите N или число значений.');
    }

    // Проверяем запрет при назначении последнего участвующего фактора.
    const rules = factors.map(() => []);
    for (const c of constraints || []) {
      if (!c.items?.length || c.items.some(x => !indices.has(x.factorId))) continue;
      const rule = c.items.map(item => {
        const i = indices.get(item.factorId);
        const target = factors[i].values.findIndex(v => v.text === item.value);
        return { i, target, item };
      });
      const bounds = { terms: rule, min: c.minMatches ?? 0, max: c.maxMatches ?? rule.length - 1 };
      for (const i of new Set(rule.map(term => term.i))) rules[i].push(bounds);
    }
    const order = full ? columns : [...columns].sort((a, b) => rules[b].length - rules[a].length);

    // true из visit останавливает поиск. Для покрытия варьируем начало
    // обхода свободных значений воспроизводимой последовательностью.
    let state = 42;
    function complete(fixed, visit, vary = false) {
      spend(m);
      const row = Array(m).fill(-1);
      const sequence = [...fixed.keys(), ...order.filter(i => !fixed.has(i))];
      function matches({ i, target, item }) {
        const v = row[i];
        return v >= 0 && matchCondition(factors[i].values[v].text, item.op, item.value, v, target);
      }
      function violates({ terms, min, max }) {
        let hits = 0, remaining = 0;
        for (const term of terms) {
          if (row[term.i] < 0) remaining++;
          else if (matches(term)) hits++;
        }
        return hits > max || hits + remaining < min;
      }
      function search(depth, neg) {
        if (depth === m) return visit(row);
        const i = sequence[depth];
        const locked = fixed.has(i);
        const count = locked ? 1 : sizes[i];
        let start = locked ? fixed.get(i) : 0;
        if (!locked && vary) {
          state = (Math.imul(1664525, state) + 1013904223) >>> 0;
          start = Math.floor(state / 4294967296 * count);
        }
        for (let j = 0; j < count; j++) {
          spend(1 + rules[i].length);
          const v = locked ? start : domains[i][(start + j) % sizes[i]];
          if (neg && factors[i].values[v].neg) continue;
          row[i] = v;
          if (rules[i].some(violates)) continue;
          if (search(depth + 1, neg || factors[i].values[v].neg)) return true;
        }
        row[i] = -1;
        return false;
      }
      return search(0, false);
    }

    // Смешанный индекс вместо строковых ключей и матрицы строк × целей.
    const groups = [];
    let targets = 0;
    let width = 0;
    function addGroup(cols) {
      const size = cols.reduce((n, i) => n * sizes[i], 1);
      targets += size;
      width += cols.length;
      if (targets > 1000000 || width > 250000 || groups.length >= 50000) {
        throw new Error('Слишком много комбинаций N-wise или критичных факторов');
      }
      groups.push({ cols, covered: new Uint8Array(size) });
    }
    if (!full) {
      if (critical.length > t) addGroup(critical);
      eachCombination(m, t, addGroup);
    }
    function code(row, cols) {
      let key = 0;
      for (const i of cols) key = key * sizes[i] + positions[i].get(row[i]);
      return key;
    }
    const seen = new Set();
    function add(row) {
      spend(m);
      const key = row.join(',');
      if (seen.has(key)) return;
      if (rows.length >= 100000 || (rows.length + 1) * m > 2000000) {
        throw new Error('Превышен лимит строк плана N-wise');
      }
      seen.add(key);
      rows.push([...row]);
      spend(width);
      for (const g of groups) g.covered[code(row, g.cols)] = 1;
    }
    for (const row of pinned) {
      if (!Array.isArray(row) || row.length !== m) continue;
      if (columns.every(i => positions[i].has(row[i])) &&
          isRowValid(row, factors, constraints)) add(row);
    }
    for (const request of mustInclude) {
      const fixed = new Map();
      const valid = request.items && request.items.length && request.items.every(item => {
        const i = indices.get(item.factorId);
        if (i === undefined) return false;
        const v = factors[i].values.findIndex(value => value.text === item.value);
        if (!positions[i].has(v) || (fixed.has(i) && fixed.get(i) !== v)) return false;
        fixed.set(i, v);
        return true;
      });
      if (!valid) {
        conflicts.add(request.id);
        continue;
      }
      const one = request.mode !== 'all';
      if (one && rows.some(row => {
        spend(fixed.size);
        for (const [i, v] of fixed) if (row[i] !== v) return false;
        return true;
      })) continue;
      let found = false;
      complete(fixed, row => {
        found = true;
        add(row);
        return one;
      });
      if (!found) conflicts.add(request.id);
    }

    let validTotal = null;
    if (full) {
      complete(new Map(), add);
      validTotal = rows.length;
    } else {
      // Для малых задач сохраняем точный подсчёт и жадный выбор.
      const candidates = [];
      if (rawTotal * m <= 500000 && rawTotal <= 50000) {
        validTotal = 0;
        complete(new Map(), row => {
          validTotal++;
          if (rawTotal * width <= 2000000) candidates.push([...row]);
        });
      }
      let scoring = 8000000;
      while (candidates.length && (scoring -= candidates.length * width) >= 0) {
        let best = null;
        let bestScore = 0;
        for (const row of candidates) {
          let score = 0;
          for (const g of groups) {
            if (!g.covered[code(row, g.cols)]) score += g.cols === critical ? groups.length : 1;
          }
          if (score > bestScore) {
            bestScore = score;
            best = row;
          }
        }
        if (!best) break;
        add(best);
      }
      // Каждую оставшуюся цель либо покрываем, либо доказываем,
      // что ни одно допустимое продолжение не существует.
      for (const { cols, covered } of groups) {
        for (let key = 0; key < covered.length; key++) {
          if (covered[key]) continue;
          const fixed = new Map();
          let rest = key;
          for (let j = cols.length - 1; j >= 0; j--) {
            const i = cols[j];
            fixed.set(i, domains[i][rest % sizes[i]]);
            rest = Math.floor(rest / sizes[i]);
          }
          complete(fixed, row => {
            add(row);
            return true;
          }, true);
        }
      }
      if (!rows.length) validTotal = 0;
    }
    return { rows, rawTotal, validTotal, conflicts: [...conflicts] };
  }

  function stepCost(rowA, rowB, factors, weighted) {
    let cost = 0;
    for (let i = 0; i < rowA.length; i++) {
      if (rowA[i] !== rowB[i]) {
        cost += weighted ? (parseInt(factors[i].weight, 10) || 1) : 1;
      }
    }
    return cost;
  }

  function countSwitches(rows) {
    let total = 0;
    for (let i = 1; i < rows.length; i++) {
      for (let j = 0; j < rows[i].length; j++) {
        if (rows[i][j] !== rows[i - 1][j]) total++;
      }
    }
    return total;
  }

  function totalWeightCost(rows, factors) {
    let total = 0;
    for (let i = 1; i < rows.length; i++) {
      total += stepCost(rows[i - 1], rows[i], factors, true);
    }
    return Math.round(total * 100) / 100;
  }

  // Смешанный рефлексивный код Грэя (упорядочивает факторы по весу от тяжёлых к лёгким при weighted=true)
  function generateMixedGray(factors, weighted) {
    const m = factors.length;
    const colOrder = factors.map((_, i) => i);
    if (weighted) {
      colOrder.sort((a, b) => (parseInt(factors[b].weight, 10) || 1) - (parseInt(factors[a].weight, 10) || 1));
    }

    const radices = colOrder.map(idx => factors[idx].values.length);
    const total = radices.reduce((acc, r) => acc * r, 1);
    const rows = [];

    for (let step = 0; step < total; step++) {
      const row = new Array(m);
      let temp = step;
      for (let pos = m - 1; pos >= 0; pos--) {
        const r = radices[pos];
        const digit = temp % r;
        temp = Math.floor(temp / r);
        const parity = temp % 2;
        const originalCol = colOrder[pos];
        row[originalCol] = parity === 0 ? digit : (r - 1 - digit);
      }
      rows.push(row);
    }
    return rows;
  }

  // 2-opt локальная оптимизация открытого маршрута по цене переключений
  function twoOptOptimize(order, distMatrix) {
    const n = order.length;
    if (n < 4) return order;
    let improved = true;
    const best = [...order];

    while (improved) {
      improved = false;
      for (let i = 0; i < n - 2; i++) {
        for (let j = i + 2; j < n; j++) {
          const cur = distMatrix[best[i]][best[i + 1]] + (j + 1 < n ? distMatrix[best[j]][best[j + 1]] : 0);
          const nxt = distMatrix[best[i]][best[j]] + (j + 1 < n ? distMatrix[best[i + 1]][best[j + 1]] : 0);
          if (nxt + 1e-9 < cur) {
            let l = i + 1;
            let r = j;
            while (l < r) {
              const tmp = best[l];
              best[l] = best[r];
              best[r] = tmp;
              l++;
              r--;
            }
            improved = true;
          }
        }
      }
    }
    return best;
  }

  function sortGrayOrWeighted(rows, factors, weighted, isFullUnconstrained) {
    const k = rows.length;
    if (k <= 1) return rows;

    if (isFullUnconstrained) {
      const domains = factors.map(availableLevels);
      return generateMixedGray(factors.map((f, i) => ({ ...f, values: domains[i] })), weighted)
        .map(row => row.map((v, i) => domains[i][v]));
    }

    // Для больших планов заменяем матрицу расстояний сортировкой по столбцам.
    if (k > 400 || k * k * factors.length > 5000000) {
      const cols = factors.map((_, i) => i);
      if (weighted) cols.sort((a, b) => (parseInt(factors[b].weight, 10) || 1) - (parseInt(factors[a].weight, 10) || 1));
      return [...rows].sort((a, b) => {
        for (const i of cols) if (a[i] !== b[i]) return a[i] - b[i];
        return 0;
      });
    }

    const dist = Array.from({ length: k }, () => new Float64Array(k));
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        const c = stepCost(rows[i], rows[j], factors, weighted);
        dist[i][j] = c;
        dist[j][i] = c;
      }
    }

    const starts = Math.min(k, 35);
    const step = Math.max(1, Math.floor(k / starts));
    let bestOrder = null;
    let bestCost = Infinity;

    for (let s = 0; s < k; s += step) {
      const visited = new Uint8Array(k);
      const order = [s];
      visited[s] = 1;

      while (order.length < k) {
        const last = order[order.length - 1];
        let nextNode = -1;
        let minD = Infinity;
        for (let cand = 0; cand < k; cand++) {
          if (!visited[cand] && dist[last][cand] < minD) {
            minD = dist[last][cand];
            nextNode = cand;
          }
        }
        visited[nextNode] = 1;
        order.push(nextNode);
      }

      const opt = twoOptOptimize(order, dist);
      let cost = 0;
      for (let i = 1; i < opt.length; i++) cost += dist[opt[i - 1]][opt[i]];
      if (cost < bestCost) {
        bestCost = cost;
        bestOrder = opt;
      }
    }

    return bestOrder.map(idx => rows[idx]);
  }

  function sortRows(rows, factors, sortMode, isFullUnconstrained) {
    if (sortMode === 'weighted_gray') {
      return sortGrayOrWeighted(rows, factors, true, isFullUnconstrained);
    }
    if (sortMode === 'gray') {
      return sortGrayOrWeighted(rows, factors, false, isFullUnconstrained);
    }
    if (sortMode === 'lex') {
      return [...rows].sort((a, b) => {
        for (let i = 0; i < a.length; i++) {
          if (a[i] !== b[i]) return a[i] - b[i];
        }
        return 0;
      });
    }
    if (sortMode === 'random') {
      const copy = [...rows];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    }
    return rows;
  }

  ns.combinatorics = {
    availableLevels,
    getCartesianProduct,
    isRowValid,
    generateNWise,
    sortRows,
    countSwitches,
    totalWeightCost
  };
})(window.App);
