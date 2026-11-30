(() => {
  'use strict';

  const data = window.RADAR;
  if (!data || !Array.isArray(data.rows)) {
    document.body.innerHTML = '<div style="padding:24px;font-family:sans-serif">Missing ../data.js payload. Run main.ts first.</div>';
    return;
  }

  const rows = data.rows;
  const maxImplied = rows.reduce((m, r) => Math.max(m, r.implied_value_usd), 1);

  const state = {
    q: '',
    cat: '',
    scope: 'all',
    sortKey: 'implied_value_usd',
    sortDir: 'desc',
    detailSlug: null,
  };

  const el = {
    pillAsOf: document.getElementById('pill-asof'),
    pillMedian: document.getElementById('pill-median'),
    kpiRows: document.getElementById('kpi-rows'),
    kpiRowsSub: document.getElementById('kpi-rows-sub'),
    kpiWatchlist: document.getElementById('kpi-watchlist'),
    kpiTotal: document.getElementById('kpi-total'),
    kpiTotalSub: document.getElementById('kpi-total-sub'),
    kpiTopCard: document.getElementById('kpi-top-card'),
    kpiTopName: document.getElementById('kpi-top-name'),
    kpiTopVal: document.getElementById('kpi-top-val'),
    multChips: document.getElementById('mult-chips'),
    searchInput: document.getElementById('search-input'),
    catSelect: document.getElementById('cat-select'),
    scopeTabs: document.getElementById('scope-tabs'),
    filterSummary: document.getElementById('filter-summary'),
    btnClear: document.getElementById('btn-clear'),
    tbody: document.getElementById('board-tbody'),
    emptyState: document.getElementById('empty-state'),
    emptyReset: document.getElementById('empty-reset'),
    drawer: document.getElementById('detail-drawer'),
    workspace: document.querySelector('.workspace'),
    drawerBadges: document.getElementById('drawer-badges'),
    drawerName: document.getElementById('drawer-name'),
    drawerSlug: document.getElementById('drawer-slug'),
    btnClose: document.getElementById('btn-close'),
    formulaGrid: document.getElementById('formula-grid'),
    recomputeBar: document.getElementById('recompute-bar'),
    farmList: document.getElementById('farm-list'),
    footerSource: document.getElementById('footer-source'),
  };

  function fmtUsd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + n.toLocaleString('en-US');
  }

  function fmtExactUsd(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function recomputeModel(row) {
    const ch = clamp(row.change_7d === null ? 0 : row.change_7d, -60, 120);
    const momFactor = 1 + (ch / 100) * 0.5;
    const matFactor = 0.6 + (Math.min(row.age_days, 1095) / 1095) * 0.4;
    const recomputed = Math.max(1, Math.round(row.tvl_usd * row.multiple * momFactor * matFactor));
    return { ch, momFactor, matFactor, recomputed };
  }

  function parseHash() {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    const parts = raw.split('&');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx < 0) continue;
      const k = decodeURIComponent(part.slice(0, idx));
      const v = decodeURIComponent(part.slice(idx + 1));
      if (k === 'detail') state.detailSlug = v || null;
      else if (k === 'cat') state.cat = v;
      else if (k === 'q') state.q = v;
      else if (k === 'scope' && (v === 'all' || v === 'watchlist' || v === 'below')) state.scope = v;
    }
  }

  function syncHash() {
    const pairs = [];
    if (state.detailSlug) pairs.push('detail=' + encodeURIComponent(state.detailSlug));
    if (state.cat) pairs.push('cat=' + encodeURIComponent(state.cat));
    if (state.q) pairs.push('q=' + encodeURIComponent(state.q));
    if (state.scope !== 'all') pairs.push('scope=' + encodeURIComponent(state.scope));
    const next = pairs.length ? '#' + pairs.join('&') : '';
    if (window.location.hash !== next) {
      history.replaceState(null, '', next || window.location.pathname + window.location.search);
    }
  }

  function extractTags(step) {
    const feeMatch = step.match(/(\$[\d,.]+(?:-\$?[\d,.]+)?\s*(?:gas|bridge(?:\s*\+\s*destination)?\s*gas\s*fees?|switching\s*cost|fee|fees)|(?:0%-)?\d+(?:\.\d+)?%(?:-\d+(?:\.\d+)?%)?\s+(?:pool|mint|redemption|bridge|performance|stability|exit|management|taker\/maker|protocol|annual\s+stability|daily\s+funding|liquidation|entry\/zap)?\s*(?:fees?|APR|cost|commission|gas)|\$0\s+(?:cost|fee|custody\s+fee|switching\s+cost|idle\s+maintenance\s+cost)|<\$[\d.]+\s+gas|\$[\d,.]+(?:-\$?[\d,.]+)?\s+(?:fees?|cost))/i);
    const fallbackUsd = step.match(/\$[\d,.]+(?:-\$?[\d,.]+)?[KMB]?/);
    const timeMatch = step.match(/(\d+(?:-\d+)?\s+(?:minutes?|hours?|days?|weeks?|months?)|T\+\d+\s+to\s+\d+\s+days)/i);
    return {
      cost: feeMatch ? feeMatch[0] : (fallbackUsd ? fallbackUsd[0] : 'Fee / Gas'),
      time: timeMatch ? timeMatch[0] : 'Scheduled',
    };
  }

  function renderHeader() {
    el.pillAsOf.textContent = 'Snapshot: ' + data.as_of;
    el.pillMedian.textContent = 'Market Median: ' + data.model.market_median.toFixed(4) + 'x (' + data.counts.token_calibration_protocols + ' comps)';

    const watchCount = rows.filter((r) => r.in_watchlist).length;
    const belowCount = rows.length - watchCount;
    const totalImplied = rows.reduce((s, r) => s + r.implied_value_usd, 0);
    const totalTvl = rows.reduce((s, r) => s + r.tvl_usd, 0);
    const top = rows[0];

    el.kpiRows.textContent = String(rows.length);
    el.kpiRowsSub.textContent = watchCount + ' watchlist · ' + belowCount + ' early <$50M';
    el.kpiWatchlist.textContent = watchCount + ' / ' + data.watchlist.length;
    el.kpiTotal.textContent = fmtUsd(totalImplied);
    el.kpiTotalSub.textContent = 'Across ' + fmtUsd(totalTvl) + ' TVL';
    if (top) {
      el.kpiTopName.textContent = top.name;
      el.kpiTopVal.textContent = fmtUsd(top.implied_value_usd) + ' implied · ' + fmtUsd(top.tvl_usd) + ' TVL';
      el.kpiTopCard.onclick = () => openDetail(top.slug);
      el.kpiTopCard.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') openDetail(top.slug); };
    }
    el.footerSource.textContent = data.source || ('sealed DefiLlama snapshot as of ' + data.as_of);

    // Populate category dropdown and top category multiple chips
    const catCounts = new Map();
    for (const r of rows) {
      catCounts.set(r.category, (catCounts.get(r.category) || 0) + 1);
    }
    const sortedCats = [...catCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    el.catSelect.innerHTML = '<option value="">All Categories (' + rows.length + ')</option>' +
      sortedCats.map(([c, n]) => '<option value="' + esc(c) + '">' + esc(c) + ' (' + n + ')</option>').join('');

    const mults = data.model.category_multiples
      .filter((m) => !m.used_market_fallback && catCounts.has(m.category))
      .slice(0, 8);
    el.multChips.innerHTML = mults.map((m) =>
      '<button type="button" class="mult-chip" data-cat="' + esc(m.category) + '">' +
      esc(m.category) + ' <strong>' + m.multiple.toFixed(3) + 'x</strong></button>',
    ).join('');
    el.multChips.querySelectorAll('.mult-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = btn.getAttribute('data-cat') || '';
        state.cat = state.cat === c ? '' : c;
        syncControls();
        renderTable();
      });
    });
  }

  function syncControls() {
    el.searchInput.value = state.q;
    el.catSelect.value = state.cat;
    el.scopeTabs.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-scope') === state.scope);
    });
    el.multChips.querySelectorAll('.mult-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-cat') === state.cat);
    });
    const hasFilter = Boolean(state.q || state.cat || state.scope !== 'all');
    el.btnClear.classList.toggle('hidden', !hasFilter);
  }

  function getFilteredRows() {
    const q = state.q.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (state.scope === 'watchlist' && !r.in_watchlist) return false;
      if (state.scope === 'below' && r.in_watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (q) {
        const hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = state.sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const k = state.sortKey;
      let va = a[k];
      let vb = b[k];
      if (k === 'change_7d') {
        va = va === null ? -9999 : va;
        vb = vb === null ? -9999 : vb;
      }
      if (typeof va === 'string') return va.localeCompare(vb) * dir;
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return a.rank - b.rank;
    });
    return list;
  }

  function renderTable() {
    syncHash();
    const filtered = getFilteredRows();
    const filteredImplied = filtered.reduce((s, r) => s + r.implied_value_usd, 0);
    el.filterSummary.textContent = filtered.length + ' of ' + rows.length + ' rows · ' + fmtUsd(filteredImplied);

    document.querySelectorAll('.board-table th.sortable').forEach((th) => {
      const key = th.getAttribute('data-sort');
      th.classList.toggle('active-sort', key === state.sortKey);
      const base = th.textContent.replace(/ [▲▼]$/, '');
      th.textContent = key === state.sortKey ? base + (state.sortDir === 'asc' ? ' ▲' : ' ▼') : base;
    });

    if (filtered.length === 0) {
      el.tbody.innerHTML = '';
      el.emptyState.classList.remove('hidden');
      return;
    }
    el.emptyState.classList.add('hidden');

    el.tbody.innerHTML = filtered.map((r) => {
      const chg = r.change_7d;
      const chgClass = chg === null ? 'chg-flat' : chg > 0 ? 'chg-pos' : chg < 0 ? 'chg-neg' : 'chg-flat';
      const chgText = chg === null ? '—' : (chg >= 0 ? '+' : '') + chg.toFixed(1) + '%';
      const ageText = r.age_days > 0 ? r.age_days + 'd' : 'New';
      const chainsShow = r.chains.slice(0, 2).map((c) => '<span class="chain-chip">' + esc(c) + '</span>').join('') +
        (r.chains.length > 2 ? '<span class="chain-chip">+' + (r.chains.length - 2) + '</span>' : '');
      const barPct = Math.max(4, Math.round((r.implied_value_usd / maxImplied) * 100));
      const isSelected = state.detailSlug === r.slug;
      const tierBadge = r.in_watchlist
        ? '<span class="tier-tag tier-watch">Watchlist</span>'
        : '<span class="tier-tag tier-early">Early</span>';

      return (
        '<tr data-slug="' + esc(r.slug) + '"' + (isSelected ? ' class="selected"' : '') + '>' +
          '<td class="num"><span class="rank-pill' + (r.rank <= 3 ? ' rank-top' : '') + '">' + r.rank + '</span></td>' +
          '<td><div class="proto-cell"><div class="proto-title"><span>' + esc(r.name) + '</span>' + tierBadge + '</div><div class="proto-slug">' + esc(r.slug) + '</div></div></td>' +
          '<td><span class="cat-badge">' + esc(r.category) + '</span></td>' +
          '<td><div class="chain-list">' + chainsShow + '</div></td>' +
          '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
          '<td class="num ' + chgClass + '">' + chgText + '</td>' +
          '<td class="num">' + ageText + '</td>' +
          '<td class="num">' + r.multiple.toFixed(3) + 'x</td>' +
          '<td class="num"><div class="val-wrap"><span class="val-main">' + fmtUsd(r.implied_value_usd) + '</span><span class="val-bar"><span class="val-fill" style="width:' + barPct + '%"></span></span></div></td>' +
        '</tr>'
      );
    }).join('');

    el.tbody.querySelectorAll('tr[data-slug]').forEach((tr) => {
      tr.addEventListener('click', () => openDetail(tr.getAttribute('data-slug')));
    });
  }

  function openDetail(slug) {
    const row = rows.find((r) => r.slug === slug);
    if (!row) {
      closeDetail();
      return;
    }
    state.detailSlug = row.slug;
    syncHash();

    el.drawer.classList.remove('hidden');
    if (el.workspace) el.workspace.classList.add('has-detail');
    el.drawerBadges.innerHTML =
      '<span class="rank-pill rank-top">#' + row.rank + '</span>' +
      (row.in_watchlist ? '<span class="tier-tag tier-watch">Watchlist &ge;$50M</span>' : '<span class="tier-tag tier-early">Early &lt;$50M</span>') +
      '<span class="cat-badge">' + esc(row.category) + '</span>';
    el.drawerName.textContent = row.name;
    el.drawerSlug.textContent = row.slug + ' · Chains: ' + (row.chains.length ? row.chains.join(', ') : 'Unspecified');

    const calc = recomputeModel(row);
    const chLabel = row.change_7d === null ? '0.00% (null)' : (row.change_7d >= 0 ? '+' : '') + row.change_7d.toFixed(2) + '%';

    el.formulaGrid.innerHTML =
      '<div class="f-item"><div class="f-label">Protocol TVL</div><div class="f-val">' + fmtExactUsd(row.tvl_usd) + '</div><div class="f-sub">Snapshot base</div></div>' +
      '<div class="f-item"><div class="f-label">Category Multiple</div><div class="f-val">' + row.multiple.toFixed(4) + 'x</div><div class="f-sub">' + esc(row.category) + '</div></div>' +
      '<div class="f-item"><div class="f-label">7d Momentum Factor</div><div class="f-val">&times;' + calc.momFactor.toFixed(4) + '</div><div class="f-sub">7d TVL: ' + chLabel + '</div></div>' +
      '<div class="f-item"><div class="f-label">Age Maturity Factor</div><div class="f-val">&times;' + calc.matFactor.toFixed(4) + '</div><div class="f-sub">' + row.age_days + 'd / 1095d (' + (row.listed_at || 'unlisted') + ')</div></div>';

    const matches = calc.recomputed === row.implied_value_usd;
    el.recomputeBar.innerHTML =
      '<span>Recomputed: <strong>' + fmtExactUsd(calc.recomputed) + '</strong></span>' +
      '<span>Board: <strong>' + fmtExactUsd(row.implied_value_usd) + '</strong> ' + (matches ? '✓ MATCH' : '≠ DIFF') + '</span>';

    el.farmList.innerHTML = row.farm_steps.map((step, i) => {
      const tags = extractTags(step);
      return (
        '<li class="farm-step">' +
          '<div class="farm-step-top">' +
            '<span class="step-num">STEP ' + (i + 1) + '</span>' +
            '<div class="step-tags"><span class="tag-cost">' + esc(tags.cost) + '</span><span class="tag-time">' + esc(tags.time) + '</span></div>' +
          '</div>' +
          '<div class="farm-text">' + esc(step) + '</div>' +
        '</li>'
      );
    }).join('');

    el.tbody.querySelectorAll('tr').forEach((tr) => {
      tr.classList.toggle('selected', tr.getAttribute('data-slug') === row.slug);
    });
  }

  function closeDetail() {
    state.detailSlug = null;
    el.drawer.classList.add('hidden');
    if (el.workspace) el.workspace.classList.remove('has-detail');
    el.tbody.querySelectorAll('tr.selected').forEach((tr) => tr.classList.remove('selected'));
    syncHash();
  }

  function resetFilters() {
    state.q = '';
    state.cat = '';
    state.scope = 'all';
    syncControls();
    renderTable();
  }

  el.searchInput.addEventListener('input', (e) => {
    state.q = e.target.value;
    syncControls();
    renderTable();
  });

  el.catSelect.addEventListener('change', (e) => {
    state.cat = e.target.value;
    syncControls();
    renderTable();
  });

  el.scopeTabs.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scope = btn.getAttribute('data-scope') || 'all';
      syncControls();
      renderTable();
    });
  });

  document.querySelectorAll('.board-table th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.getAttribute('data-sort');
      if (!key) return;
      if (state.sortKey === key) {
        state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
      } else {
        state.sortKey = key;
        state.sortDir = key === 'rank' || key === 'name' || key === 'category' ? 'asc' : 'desc';
      }
      renderTable();
    });
  });

  el.btnClear.addEventListener('click', resetFilters);
  el.emptyReset.addEventListener('click', resetFilters);
  el.btnClose.addEventListener('click', closeDetail);

  window.addEventListener('hashchange', () => {
    state.q = '';
    state.cat = '';
    state.scope = 'all';
    state.detailSlug = null;
    parseHash();
    syncControls();
    renderTable();
    if (state.detailSlug) openDetail(state.detailSlug);
    else closeDetail();
  });

  parseHash();
  renderHeader();
  syncControls();
  renderTable();
  if (state.detailSlug) openDetail(state.detailSlug);
})();
