(function () {
  'use strict';

  var R = window.RADAR;
  var root = document.getElementById('app');
  if (!R || !root) return;

  var state = {
    tab: 'board',
    q: '',
    category: 'all',
    tier: 'all',
    sort: 'implied',
    dir: -1,
    detail: null,
    page: 0,
    pageSize: 50
  };

  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      var keys = Object.keys(props);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = props[k];
        if (v === null || v === undefined) continue;
        if (k === 'className') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v);
      }
    }
    for (var j = 2; j < arguments.length; j++) {
      var child = arguments[j];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) {
        for (var c = 0; c < child.length; c++) {
          if (child[c]) el.appendChild(child[c]);
        }
      } else if (typeof child === 'string') {
        el.appendChild(document.createTextNode(child));
      } else {
        el.appendChild(child);
      }
    }
    return el;
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }

  function fmtUsdExact(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function fmtAge(days, known) {
    if (!known && days === 0) return 'unlisted (0d)';
    if (days >= 365) return (days / 365).toFixed(1) + 'y (' + days + 'd)';
    return days + 'd';
  }

  function recomputeImplied(row) {
    var m = R.model;
    var g = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var clampedG = Math.min(m.growth_cap, Math.max(m.growth_floor, g));
    var gMult = 1 + (clampedG / 100) * m.growth_weight;
    var matMult = m.maturity_floor + (Math.min(row.age_days, m.maturity_days) / m.maturity_days) * m.maturity_range;
    return {
      gMult: gMult,
      matMult: matMult,
      implied: Math.max(1, Math.round(row.tvl_usd * row.multiple * gMult * matMult))
    };
  }

  function extractHighlights(stepText) {
    var parenMatch = stepText.match(/\(([^()]+)\)\s*\.?\s*$/);
    if (parenMatch) {
      var parts = parenMatch[1].split(',');
      if (parts.length >= 2) {
        var timePart = parts[parts.length - 1].trim();
        var costPart = parts.slice(0, parts.length - 1).join(',').trim();
        if (/\b(?:minutes|minute|hours|hour|days|day|weeks|week|months|month)\b/i.test(timePart)) {
          return { cost: costPart, time: timePart };
        }
      }
    }
    var costMatch = stepText.match(/~?\$[0-9,.]+[KMB]?(?:\s+(?:gas|fee|fees|cost|capital|exit|unwind|setup|deposit)[^,.;)]*)?/i);
    var timeMatch = stepText.match(/\b\d+\s+(?:minutes|minute|hours|hour|days|day|weeks|week|months|month)(?:\s+(?:per\s+week|bi-weekly|every\s+2\s+weeks))?|\bbi-weekly\b/i);
    return {
      cost: costMatch ? costMatch[0] : 'see cost in step',
      time: timeMatch ? timeMatch[0] : 'see schedule'
    };
  }

  function readHash() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var params = new URLSearchParams(raw);
    if (params.get('detail')) state.detail = params.get('detail');
    if (params.get('cat')) state.category = params.get('cat');
    if (params.get('q')) state.q = params.get('q');
    if (params.get('tier')) state.tier = params.get('tier');
    if (params.get('tab')) state.tab = params.get('tab');
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.category !== 'all') params.set('cat', state.category);
    if (state.tier !== 'all') params.set('tier', state.tier);
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.detail) params.set('detail', state.detail);
    var str = params.toString();
    var target = str ? '#' + str : window.location.pathname + window.location.search;
    window.history.replaceState(null, '', target);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return R.rows.filter(function (row) {
      if (state.tier === 'watchlist' && !row.is_watchlist) return false;
      if (state.tier === 'early' && row.is_watchlist) return false;
      if (state.category !== 'all' && (row.category || 'Uncategorized') !== state.category) return false;
      if (!q) return true;
      var hay = [row.name, row.slug, row.category || '', row.chains.join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function sortRows(list) {
    var key = state.sort;
    var dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -1e9 : a.change_7d; bv = b.change_7d === null ? -1e9 : b.change_7d; }
      else if (key === 'age') { av = a.age_days; bv = b.age_days; }
      else if (key === 'mult') { av = a.multiple; bv = b.multiple; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.rank - b.rank;
    });
  }

  function categoriesList() {
    var seen = {};
    var out = [];
    for (var i = 0; i < R.rows.length; i++) {
      var c = R.rows[i].category || 'Uncategorized';
      if (!seen[c]) { seen[c] = true; out.push(c); }
    }
    return out.sort();
  }

  function setSort(key) {
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
    state.page = 0;
    render();
  }

  function renderHeader() {
    return h('header', { className: 'topbar' },
      h('div', { className: 'brand-row' },
        h('div', { className: 'logo-box', text: 'TR' }),
        h('div', null,
          h('h1', { text: 'TokenRadar // Pre-Token Valuation & Farm Terminal' }),
          h('p', {
            className: 'model-line',
            text: 'Implied = TVL x ShrinkMult(cat, w=6) x Growth(7d in [-60%,+120%]) x Maturity(age/1095d)'
          })
        )
      ),
      h('div', { className: 'meta-badges' },
        h('span', { className: 'badge badge-amber', text: 'Snapshot ' + R.as_of }),
        h('span', { className: 'badge badge-emerald', text: 'Market Median ' + R.market_median.toFixed(4) + 'x (' + R.calibrated_protocol_count + ' tokens)' }),
        h('span', { className: 'badge badge-sky', text: 'Floor $' + Math.round(R.floor_usd / 1e6) + 'M' })
      )
    );
  }

  function renderKpis(visible) {
    var totalImplied = 0;
    var wlInView = 0;
    for (var i = 0; i < visible.length; i++) {
      totalImplied += visible[i].implied_value_usd;
      if (visible[i].is_watchlist) wlInView++;
    }
    var topRow = visible.length > 0 ? visible[0] : null;
    return h('section', { className: 'kpi-grid' },
      h('div', { className: 'kpi-card' },
        h('div', { className: 'kpi-label', text: 'Board Coverage' }),
        h('div', { className: 'kpi-val', text: visible.length + ' / ' + R.board_count }),
        h('div', { className: 'kpi-sub', text: wlInView + ' watchlist + ' + (visible.length - wlInView) + ' early (<$50M)' })
      ),
      h('div', { className: 'kpi-card' },
        h('div', { className: 'kpi-label', text: 'Aggregate Implied Value' }),
        h('div', { className: 'kpi-val', text: fmtUsd(totalImplied) }),
        h('div', { className: 'kpi-sub', text: topRow ? 'Leader: ' + topRow.name + ' (' + fmtUsd(topRow.implied_value_usd) + ')' : 'No matching rows' })
      ),
      h('div', { className: 'kpi-card' },
        h('div', { className: 'kpi-label', text: 'Empirical Calibration' }),
        h('div', { className: 'kpi-val', text: R.market_median.toFixed(4) + 'x' }),
        h('div', { className: 'kpi-sub', text: 'Median MCap/TVL across ' + R.calibrated_protocol_count + ' live tokens' })
      ),
      h('div', { className: 'kpi-card' },
        h('div', { className: 'kpi-label', text: 'Live Tokens Excluded' }),
        h('div', { className: 'kpi-val', text: String(R.live_token_total) }),
        h('div', { className: 'kpi-sub', text: 'Separated from ' + R.total_protocols + ' snapshot protocols' })
      )
    );
  }

  function renderMultStrip() {
    var chips = [
      h('span', { className: 'strip-title', text: 'Top Category Multiples:' }),
      h('button', {
        type: 'button',
        className: 'chip' + (state.category === 'all' ? ' active' : ''),
        text: 'All (' + R.board_count + ')',
        onclick: function () { state.category = 'all'; state.page = 0; writeHash(); render(); }
      })
    ];
    var shown = 0;
    for (var i = 0; i < R.category_multiples.length && shown < 10; i++) {
      var cm = R.category_multiples[i];
      if (cm.uses_market_fallback) continue;
      shown++;
      (function (item) {
        chips.push(h('button', {
          type: 'button',
          className: 'chip' + (state.category === item.category ? ' active' : ''),
          text: item.category + ' ' + item.multiple.toFixed(2) + 'x (n=' + item.sample_count + ')',
          onclick: function () {
            state.tab = 'board';
            state.category = state.category === item.category ? 'all' : item.category;
            state.page = 0;
            writeHash();
            render();
          }
        }));
      })(cm);
    }
    return h('div', { className: 'mult-strip' }, chips);
  }

  function renderControls() {
    var cats = categoriesList();
    var selectOpts = [h('option', { value: 'all', text: 'All Categories (' + cats.length + ')' })];
    for (var i = 0; i < cats.length; i++) {
      var opt = h('option', { value: cats[i], text: cats[i] });
      if (state.category === cats[i]) opt.selected = true;
      selectOpts.push(opt);
    }

    var searchInput = h('input', {
      type: 'search',
      className: 'input',
      placeholder: 'Search name, slug, chain...',
      value: state.q,
      oninput: function (e) { state.q = e.target.value; state.page = 0; writeHash(); render(); }
    });

    var catSelect = h('select', {
      className: 'select',
      onchange: function (e) { state.category = e.target.value; state.page = 0; writeHash(); render(); }
    }, selectOpts);

    var tierSelect = h('select', {
      className: 'select',
      onchange: function (e) { state.tier = e.target.value; state.page = 0; writeHash(); render(); }
    }, [
      h('option', { value: 'all', text: 'All Tiers (' + R.board_count + ')' }),
      h('option', { value: 'watchlist', text: 'Watchlist >=$50M (' + R.watchlist_count + ')' }),
      h('option', { value: 'early', text: 'Early Radar <$50M (' + R.below_floor_count + ')' })
    ]);
    tierSelect.value = state.tier;

    return h('section', { className: 'controls' },
      h('div', { className: 'tabs' },
        h('button', {
          type: 'button',
          className: 'tab-btn' + (state.tab === 'board' ? ' active' : ''),
          text: 'Pre-Token Board (' + R.board_count + ')',
          onclick: function () { state.tab = 'board'; writeHash(); render(); }
        }),
        h('button', {
          type: 'button',
          className: 'tab-btn' + (state.tab === 'live' ? ' active' : ''),
          text: 'Live Token Cohort (' + R.live.length + ')',
          onclick: function () { state.tab = 'live'; state.detail = null; writeHash(); render(); }
        }),
        h('button', {
          type: 'button',
          className: 'tab-btn' + (state.tab === 'calibration' ? ' active' : ''),
          text: 'Category Multiples (' + R.category_multiples.length + ')',
          onclick: function () { state.tab = 'calibration'; state.detail = null; writeHash(); render(); }
        })
      ),
      state.tab === 'board'
        ? h('div', { className: 'filters' },
            searchInput,
            catSelect,
            tierSelect,
            (state.q || state.category !== 'all' || state.tier !== 'all')
              ? h('button', {
                  type: 'button',
                  className: 'btn-ghost',
                  text: 'Reset',
                  onclick: function () { state.q = ''; state.category = 'all'; state.tier = 'all'; state.page = 0; writeHash(); render(); }
                })
              : null
          )
        : null
    );
  }

  function sortHeader(label, key, isNum) {
    var arrow = state.sort === key ? (state.dir === -1 ? ' \u25BC' : ' \u25B2') : '';
    return h('th', {
      className: (isNum ? 'num ' : '') + 'sortable' + (state.sort === key ? ' sorted' : ''),
      text: label + arrow,
      onclick: function () { setSort(key); }
    });
  }

  function renderBoardTable(sorted) {
    var start = state.page * state.pageSize;
    var slice = sorted.slice(start, start + state.pageSize);
    var tbody = h('tbody');

    for (var i = 0; i < slice.length; i++) {
      (function (row) {
        var chains = row.chains.slice(0, 3).map(function (c) {
          return h('span', { className: 'chain-pill', text: c });
        });
        if (row.chains.length > 3) {
          chains.push(h('span', { className: 'chain-pill', text: '+' + (row.chains.length - 3) }));
        }
        var chgClass = row.change_7d === null ? '' : (row.change_7d >= 0 ? 'pos' : 'neg');
        var tr = h('tr', {
          className: state.detail === row.slug ? 'selected' : '',
          onclick: function () {
            state.detail = state.detail === row.slug ? null : row.slug;
            writeHash();
            render();
          }
        },
          h('td', { className: 'rank-cell', text: '#' + row.rank }),
          h('td', null,
            h('div', { className: 'proto-name' },
              h('span', { text: row.name }),
              h('span', {
                className: 'tier-tag ' + (row.is_watchlist ? 'tier-wl' : 'tier-early'),
                text: row.is_watchlist ? 'WL' : 'EARLY'
              })
            ),
            h('div', { className: 'proto-slug', text: row.slug })
          ),
          h('td', { text: row.category || 'Uncategorized' }),
          h('td', null, h('div', { className: 'chain-pills' }, chains)),
          h('td', { className: 'num mono', text: fmtUsd(row.tvl_usd) }),
          h('td', { className: 'num mono ' + chgClass, text: fmtPct(row.change_7d) }),
          h('td', { className: 'num mono', text: fmtAge(row.age_days, row.age_known) }),
          h('td', { className: 'num mono', text: row.multiple.toFixed(2) + 'x' }),
          h('td', { className: 'num val-strong', text: fmtUsd(row.implied_value_usd) })
        );
        tbody.appendChild(tr);
      })(slice[i]);
    }

    var totalPages = Math.max(1, Math.ceil(sorted.length / state.pageSize));
    var pager = h('div', { className: 'pager' },
      h('span', { text: 'Showing ' + (sorted.length ? start + 1 : 0) + '-' + Math.min(start + state.pageSize, sorted.length) + ' of ' + sorted.length + ' pre-token protocols' }),
      h('div', { className: 'filters' },
        h('button', {
          type: 'button',
          className: 'btn-ghost',
          text: 'Prev',
          onclick: function () { if (state.page > 0) { state.page--; render(); } }
        }),
        h('span', { className: 'mono', text: 'Page ' + (state.page + 1) + ' / ' + totalPages }),
        h('button', {
          type: 'button',
          className: 'btn-ghost',
          text: 'Next',
          onclick: function () { if (state.page + 1 < totalPages) { state.page++; render(); } }
        })
      )
    );

    return h('div', { className: 'table-wrap' },
      h('table', null,
        h('thead', null,
          h('tr', null,
            h('th', { text: 'Rank' }),
            sortHeader('Protocol', 'name', false),
            h('th', { text: 'Category' }),
            h('th', { text: 'Chains' }),
            sortHeader('TVL', 'tvl', true),
            sortHeader('7d Chg', 'growth', true),
            sortHeader('Age', 'age', true),
            sortHeader('Mult', 'mult', true),
            sortHeader('Implied Value', 'implied', true)
          )
        ),
        tbody
      ),
      pager
    );
  }

  function renderLiveTable() {
    var tbody = h('tbody');
    for (var i = 0; i < R.live.length; i++) {
      var r = R.live[i];
      var chgClass = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      tbody.appendChild(h('tr', null,
        h('td', { className: 'rank-cell', text: String(i + 1) }),
        h('td', null,
          h('div', { className: 'proto-name', text: r.name + (r.symbol ? ' (' + r.symbol + ')' : '') }),
          h('div', { className: 'proto-slug', text: r.slug })
        ),
        h('td', { text: r.category || 'Uncategorized' }),
        h('td', { className: 'num mono', text: fmtUsd(r.tvl_usd) }),
        h('td', { className: 'num val-strong', text: fmtUsd(r.mcap_usd) }),
        h('td', { className: 'num mono', text: r.mcap_tvl_ratio !== null ? r.mcap_tvl_ratio.toFixed(3) + 'x' : 'n/a' }),
        h('td', { className: 'num mono ' + chgClass, text: fmtPct(r.change_7d) })
      ));
    }
    return h('div', { className: 'table-wrap' },
      h('table', null,
        h('thead', null,
          h('tr', null,
            h('th', { text: '#' }),
            h('th', { text: 'Live Protocol (Excluded From Board)' }),
            h('th', { text: 'Category' }),
            h('th', { className: 'num', text: 'TVL' }),
            h('th', { className: 'num', text: 'Market Cap' }),
            h('th', { className: 'num', text: 'MCap/TVL' }),
            h('th', { className: 'num', text: '7d Chg' })
          )
        ),
        tbody
      )
    );
  }

  function renderCalibrationTable() {
    var tbody = h('tbody');
    for (var i = 0; i < R.category_multiples.length; i++) {
      var c = R.category_multiples[i];
      tbody.appendChild(h('tr', {
        onclick: function (catName) {
          return function () { state.tab = 'board'; state.category = catName; state.page = 0; writeHash(); render(); };
        }(c.category)
      },
        h('td', { text: c.category }),
        h('td', { className: 'num mono', text: String(c.sample_count) }),
        h('td', { className: 'num mono', text: c.raw_median !== null ? c.raw_median.toFixed(4) + 'x' : 'n/a' }),
        h('td', { className: 'num val-strong', text: c.multiple.toFixed(4) + 'x' }),
        h('td', { text: c.uses_market_fallback ? 'Market median fallback (n < 3)' : 'Empirical Bayesian shrinkage (w=6)' })
      ));
    }
    return h('div', { className: 'table-wrap' },
      h('table', null,
        h('thead', null,
          h('tr', null,
            h('th', { text: 'Category (Click to Filter Board)' }),
            h('th', { className: 'num', text: 'Token Samples' }),
            h('th', { className: 'num', text: 'Raw Cat Median' }),
            h('th', { className: 'num', text: 'Applied Multiple' }),
            h('th', { text: 'Calibration Method' })
          )
        ),
        tbody
      )
    );
  }

  function renderDetailDrawer(row) {
    if (!row) return null;
    var calc = recomputeImplied(row);
    var match = calc.implied === row.implied_value_usd;
    var stepNodes = [];
    for (var i = 0; i < row.farm_steps.length; i++) {
      var text = row.farm_steps[i];
      var hl = extractHighlights(text);
      stepNodes.push(h('li', { className: 'step-card' },
        h('div', { className: 'step-num', text: String(i + 1) }),
        h('div', { className: 'step-body' },
          h('div', { text: text }),
          h('div', { className: 'step-tags' },
            h('span', { className: 'tag-cost', text: 'Cost: ' + hl.cost }),
            h('span', { className: 'tag-time', text: 'Time: ' + hl.time })
          )
        )
      ));
    }

    var chainSummary = row.chains.length > 3
      ? row.chains.slice(0, 3).join(', ') + ' +' + (row.chains.length - 3)
      : row.chains.join(', ');

    return h('aside', { className: 'drawer' },
      h('div', { className: 'drawer-head' },
        h('div', null,
          h('h2', { className: 'drawer-title', text: '#' + row.rank + ' ' + row.name }),
          h('div', {
            className: 'drawer-sub',
            text: row.slug + ' | ' + (row.category || 'Uncategorized') + ' | ' + (row.is_watchlist ? 'Watchlist' : 'Early Radar')
          })
        ),
        h('button', {
          type: 'button',
          className: 'btn-ghost',
          text: 'Close',
          onclick: function () { state.detail = null; writeHash(); render(); }
        })
      ),
      h('div', { className: 'section-label', text: 'Model Inputs & Live Arithmetic Check' }),
      h('div', { className: 'formula-grid' },
        h('div', { className: 'metric-box' },
          h('div', { className: 'k', text: 'TVL (USD)' }),
          h('div', { className: 'v', text: fmtUsdExact(row.tvl_usd) })
        ),
        h('div', { className: 'metric-box' },
          h('div', { className: 'k', text: 'Category Multiple' }),
          h('div', { className: 'v', text: row.multiple.toFixed(4) + 'x' })
        ),
        h('div', { className: 'metric-box' },
          h('div', { className: 'k', text: '7d Growth Factor' }),
          h('div', { className: 'v', text: fmtPct(row.change_7d) + ' -> ' + calc.gMult.toFixed(4) + 'x' })
        ),
        h('div', { className: 'metric-box' },
          h('div', { className: 'k', text: 'Maturity Factor' }),
          h('div', { className: 'v', text: fmtAge(row.age_days, row.age_known) + ' -> ' + calc.matMult.toFixed(4) + 'x' })
        )
      ),
      h('div', { className: 'recompute-bar' },
        h('span', { text: 'Page Check: ' + fmtUsdExact(calc.implied) }),
        h('span', { text: match ? 'Matches board.json' : 'Mismatch!' })
      ),
      h('div', { className: 'section-label', text: 'Actionable Farm Plan (' + chainSummary + ')' }),
      h('ol', { className: 'steps-list' }, stepNodes)
    );
  }

  function render() {
    var visible = filteredRows();
    var sorted = sortRows(visible);
    var selectedRow = null;
    if (state.detail && state.tab === 'board') {
      for (var i = 0; i < R.rows.length; i++) {
        if (R.rows[i].slug === state.detail) { selectedRow = R.rows[i]; break; }
      }
    }

    var mainContent;
    if (state.tab === 'live') mainContent = renderLiveTable();
    else if (state.tab === 'calibration') mainContent = renderCalibrationTable();
    else mainContent = renderBoardTable(sorted);

    root.innerHTML = '';
    root.appendChild(renderHeader());
    root.appendChild(renderKpis(visible));
    root.appendChild(renderMultStrip());
    root.appendChild(renderControls());
    root.appendChild(h('main', {
      className: 'workspace' + (selectedRow ? ' has-detail' : '')
    }, mainContent, renderDetailDrawer(selectedRow)));
    root.appendChild(h('footer', { className: 'footer' },
      h('span', { text: 'Data: sealed DefiLlama snapshot as of ' + R.as_of + ' (' + R.source + ').' }),
      h('span', { text: 'All implied values are this entry\'s own model claims; DefiLlama absence of token is not proof.' })
    ));
  }

  window.addEventListener('hashchange', function () {
    readHash();
    render();
  });

  readHash();
  render();
})();
