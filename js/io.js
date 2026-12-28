window.App = window.App || {};

(function (ns) {
  function buildTableMatrix(rows) {
    const factors = ns.state.factors;
    const cfg = ns.state.columnsConfig;
    const statusColName = cfg.resultColName || ns.tr('Статус', 'Status');
    const includeDeviation = cfg.showStats && cfg.exportStatsInTable === true;
    const glmRes = includeDeviation
      ? ns.analytics.analyzeBinomialGLM(rows, factors, ns.state.rowData)
      : { ready: false, rowAnomalies: new Map() };

    const headers = ['#', ...factors.map(f => (f.critical ? '⚡ ' : '') + f.name)];
    if (cfg.showResult) headers.push(statusColName);
    if (cfg.showStats) {
      headers.push(cfg.statsReproColName || ns.tr('Воспроизвелось', 'Reproduced'), cfg.statsTotalColName || ns.tr('Попыток', 'Attempts'));
      if (includeDeviation) headers.push(ns.tr(`Отклонение (α=${cfg.alpha != null ? cfg.alpha : 0.05})`, `Deviation (α=${cfg.alpha != null ? cfg.alpha : 0.05})`));
    }
    const showSamples = cfg.showStats && cfg.showSamples;
    if (showSamples) headers.push(ns.tr('Значения выборки', 'Sample values'), 'n', ns.tr('Среднее', 'Mean'), ns.tr('Дисперсия', 'Variance'), ns.tr('Стандартное отклонение', 'Standard deviation'));
    if (cfg.showComment) headers.push(ns.tr('Комментарий', 'Comment'));
    if (cfg.showLink) headers.push(ns.tr('Ссылка', 'Link'));
    cfg.customCols.forEach(c => headers.push(c));

    const body = rows.map((rowIndices, rIdx) => {
      const key = ns.tableUI.getRowKey(rowIndices, factors);
      const rec = ns.state.rowData[key] || {};
      const line = [String(rIdx + 1)];

      rowIndices.forEach((vIdx, fIdx) => {
        const vObj = factors[fIdx].values[vIdx];
        line.push((vObj.neg ? '~ ' : '') + vObj.text);
      });

      if (cfg.showResult) line.push(rec.result || '');
      if (cfg.showStats) {
        line.push(String(rec.repro ?? ''), String(rec.total ?? ''));
        if (includeDeviation) {
          const st = glmRes.rowAnomalies.get(rIdx);
          if (!st) {
            line.push('—');
          } else {
            const pct = (st.pRow * 100).toFixed(1) + '%';
            const expPct = (st.pExpected * 100).toFixed(0) + '%';
            const arrow = st.significant ? (st.direction === 'high' ? '▲ ' : '▼ ') : '';
            const cmp = st.significant ? '<' : '≥';
            line.push(ns.tr(`${arrow}${pct} (прогноз ${expPct}, P=${st.pValFormatted} ${cmp} ${st.adjAlphaFormatted})`,
              `${arrow}${pct} (predicted ${expPct}, P=${st.pValFormatted} ${cmp} ${st.adjAlphaFormatted})`));
          }
        }
      }
      if (showSamples) {
        const raw = String(rec.samples || '').replace(/[\r\n]+/g, ' ');
        const stats = ns.samples.describe(raw);
        line.push(raw, ...[stats.n, stats.mean, stats.variance, stats.sd].map(v => String(v ?? '')));
      }
      if (cfg.showComment) line.push(rec.comment || '');
      if (cfg.showLink) line.push(rec.link || '');
      cfg.customCols.forEach((_, cIdx) => {
        line.push((rec.custom && rec.custom[cIdx]) || '');
      });
      return line;
    });

    return { headers, body };
  }

  // Выравниваем колонки по левому краю заполнением пробелами.
  // Минимальная ширина колонки 3 символа: разделитель Markdown должен
  // иметь хотя бы три дефиса и совпадать по ширине с остальными строками.
  function alignColumns(matrix, escape = value => value) {
    const widths = [];
    for (const row of matrix) {
      row.forEach((cell, c) => {
        widths[c] = Math.max(widths[c] || 0, escape(cell).length);
      });
    }
    return matrix.map(row => row.map((cell, c) => {
      const text = escape(cell);
      return text + ' '.repeat(Math.max(3, widths[c] || 0) - text.length);
    }));
  }

  function formatJira(rows) {
    const { headers, body } = buildTableMatrix(rows);
    // В JIRA разделитель шапки «||» на символ шире обычного «|», поэтому колонки
    // совпадают, если ячейки шапки на один символ уже ячеек тела.
    // Ячейки выравниваем по левому краю заполнением пробелами. Шапка JIRA
    // использует «||» и физически шире строк тела — так устроен синтаксис.
    const matrix = alignColumns([headers, ...body]);
    const headLine = '||' + matrix[0].map(c => c || ' ').join('||') + '||';
    const bodyLines = matrix.slice(1).map(r => '|' + r.map(c => c || ' ').join('|') + '|');
    return [headLine, ...bodyLines].join('\n');
  }

  function formatMarkdown(rows) {
    const { headers, body } = buildTableMatrix(rows);
    const escape = value => String(value == null ? '' : value).replace(/\|/g, '\\|');
    const matrix = alignColumns([headers, ...body], escape);
    const headLine = '| ' + matrix[0].join(' | ') + ' |';
    const sepLine = '| ' + matrix[0].map(c => '-'.repeat(c.length)).join(' | ') + ' |';
    const bodyLines = matrix.slice(1).map(r => '| ' + r.join(' | ') + ' |');
    return [headLine, sepLine, ...bodyLines].join('\n');
  }

  function escapeCsvCell(val) {
    const s = String(val == null ? '' : val);
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function formatCsv(rows) {
    const { headers, body } = buildTableMatrix(rows);
    return [headers, ...body].map(r => r.map(escapeCsvCell).join(';')).join('\n');
  }

  function parseCsv(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length < 2) return null;
    const sep = lines[0].includes(';') ? ';' : ',';

    const splitLine = (line) => {
      const res = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === sep && !inQuotes) {
          res.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      res.push(cur.trim());
      return res;
    };

    const rawHeaders = splitLine(lines[0]);
    const startCol = rawHeaders[0] === '#' ? 1 : 0;
    const currentStatusName = (ns.state && ns.state.columnsConfig && ns.state.columnsConfig.resultColName) || 'Статус';
    const serviceNames = new Set([currentStatusName, 'Статус', 'Результат', 'Воспроизвелось', 'Попыток', 'Комментарий', 'Ссылка',
      'Status', 'Result', 'Reproduced', 'Attempts', 'Comment', 'Link']);

    const factorCols = [];
    for (let c = startCol; c < rawHeaders.length; c++) {
      if (serviceNames.has(rawHeaders[c])) break;
      factorCols.push({ colIdx: c, rawName: rawHeaders[c] });
    }
    if (!factorCols.length) return null;

    const factors = factorCols.map((fc, idx) => {
      const critical = fc.rawName.startsWith('⚡');
      const name = fc.rawName.replace(/^⚡\s*/, '') || (ns.tr('Фактор ', 'Factor ') + (idx + 1));
      return { id: ns.uid('csv'), name, weight: 1, critical, values: [] };
    });

    const firstIndex = (...names) => names.reduce((found, name) => found === -1 ? rawHeaders.indexOf(name) : found, -1);
    let resIdx = rawHeaders.indexOf(currentStatusName);
    if (resIdx === -1) resIdx = firstIndex('Статус', 'Status', 'Результат', 'Result');
    const comIdx = firstIndex('Комментарий', 'Comment');

    const reproIdx = firstIndex('Воспроизвелось', 'Reproduced');
    const totalIdx = firstIndex('Попыток', 'Attempts');
    const linkIdx = firstIndex('Ссылка', 'Link');
    const rowData = {};
    for (let r = 1; r < lines.length; r++) {
      const cells = splitLine(lines[r]);
      if (cells.length < factorCols.length + startCol) continue;

      const row = [];
      factorCols.forEach((fc, fIdx) => {
        let rawVal = cells[fc.colIdx] || '-';
        let neg = false;
        if (rawVal.startsWith('~')) {
          neg = true;
          rawVal = rawVal.replace(/^~\s*/, '') || '~';
        }
        const values = factors[fIdx].values;
        let index = values.findIndex(v => v.text === rawVal && v.neg === neg);
        if (index === -1) {
          index = values.push({ id: ns.uid('level'), text: rawVal, neg }) - 1;
        }
        row.push(index);
      });

      const rec = {
        result: cells[resIdx] || '', comment: cells[comIdx] || '',
        repro: cells[reproIdx] || '', total: cells[totalIdx] || '',
        link: cells[linkIdx] || '', custom: []
      };
      if (ns.hasRecordData(rec)) rowData[ns.getRowKey(row, factors)] = rec;
    }

    return { factors, constraints: [], mustInclude: [], rowData };
  }

  async function encodeStateToUrlHash() {
    ns.prepareRecords();
    const nonEmptyRowData = Object.fromEntries(
      Object.entries(ns.state.rowData).filter(([, rec]) => ns.hasRecordData(rec))
    );

    const payload = JSON.stringify({
      description: ns.state.description || '',
      factors: ns.state.factors,
      constraints: ns.state.constraints,
      mustInclude: ns.state.mustInclude,
      coverageMode: ns.state.coverageMode,
      nWise: ns.state.nWise,
      sortMode: ns.state.sortMode,
      secondsPerWeight: ns.state.secondsPerWeight,
      moneyPerWeight: ns.state.moneyPerWeight,
      columnsConfig: ns.state.columnsConfig,
      rowData: nonEmptyRowData
    });

    if (typeof CompressionStream !== 'undefined') {
      const stream = new Blob([payload]).stream().pipeThrough(new CompressionStream('gzip'));
      const buf = await new Response(stream).arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return '#gz=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    const b64 = btoa(unescape(encodeURIComponent(payload)));
    return '#b64=' + b64;
  }

  async function decodeStateFromUrlHash(hash) {
    if (!hash) return null;
    try {
      if (hash.startsWith('#gz=') && typeof DecompressionStream !== 'undefined') {
        let b64 = hash.slice(4).replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        const text = await new Response(stream).text();
        return JSON.parse(text);
      }
      if (hash.startsWith('#b64=')) {
        const text = decodeURIComponent(escape(atob(hash.slice(5))));
        return JSON.parse(text);
      }
    } catch (e) {
      return null;
    }
    return null;
  }

  ns.io = {
    formatJira,
    formatMarkdown,
    formatCsv,
    parseCsv,
    encodeStateToUrlHash,
    decodeStateFromUrlHash
  };
})(window.App);
