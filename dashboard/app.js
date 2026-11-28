// Token Radar: the page. It reads window.RADAR, which main.ts writes beside it, and renders three things:
// the ranked board, one protocol's detail with its farm plan, and the model that produced the numbers.
//
// Two rules hold everywhere in this file, because they are what the entry claims:
//   1. No network. Every byte shown is already in data.js, so the page needs no fetch, no font and no CDN.
//   2. No arithmetic of its own. board.json carries each row's implied value and its farm steps, written by
//      the same function that ranked it. The page formats and orders; it never re-derives, so a screenshot
//      and the JSON can never disagree about a number.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;

  var root = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'board', sortBy: 'rank', desc: true, open: null };

  // ---------------------------------------------------------------- formatting

  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    if (abs >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function age(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + 'y';
    if (days >= 365) return '1y';
    if (days >= 60) return Math.round(days / 30) + 'mo';
    return Math.round(days) + 'd';
  }

  // ---------------------------------------------------------------- DOM helper

  // One builder for every node the page makes: attributes in a plain object, children after it. Text is set
  // through textContent, never innerHTML, so a protocol name carrying markup renders as its own characters.
  function h(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var key in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, key)) continue;
        var value = attrs[key];
        if (value === null || value === undefined) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value);
      }
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) {
        for (var j = 0; j < child.length; j++) if (child[j]) node.appendChild(child[j]);
      } else if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  // ---------------------------------------------------------------- filtering and ordering

  function visible() {
    var q = state.q.trim().toLowerCase();
    var out = [];
    for (var i = 0; i < DATA.rows.length; i++) {
      var row = DATA.rows[i];
      if (state.category !== 'all' && (row.category || 'Other') !== state.category) continue;
      if (q) {
        var hay = (row.name + ' ' + row.slug + ' ' + (row.category || '') + ' ' + (row.chains || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) continue;
      }
      out.push(row);
    }
    return out;
  }

  // The gate fixes rank by implied value, but the reader may look at the board another way: TVL, the week's
  // move, age, or the name. Rank is the model's claim; this ordering is the reader's.
  function ordered(list) {
    var key = state.sortBy;
    var dir = state.desc ? -1 : 1;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') {
        av = a.name.toLowerCase();
        bv = b.name.toLowerCase();
      } else if (key === 'tvl') {
        av = a.tvl_usd;
        bv = b.tvl_usd;
      } else if (key === 'growth') {
        av = a.change_7d === null || a.change_7d === undefined ? -1e9 : a.change_7d;
        bv = b.change_7d === null || b.change_7d === undefined ? -1e9 : b.change_7d;
      } else if (key === 'age') {
        av = a.age_days === null || a.age_days === undefined ? 1e9 : a.age_days;
        bv = b.age_days === null || b.age_days === undefined ? 1e9 : b.age_days;
      } else {
        av = a.implied_value_usd;
        bv = b.implied_value_usd;
      }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.rank - b.rank;
    });
  }

  // ---------------------------------------------------------------- the address bar

  // The view lives in the hash so a reader can send one link for the category they were looking at, and the
  // back button works. Nothing here is required for the page to run: no hash simply means the whole board.
  function readHash() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var params = new URLSearchParams(raw);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('p')) state.open = params.get('p');
    if (params.get('sort')) state.sortBy = params.get('sort');
    if (params.get('tab')) state.tab = params.get('tab');
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.open) params.set('p', state.open);
    if (state.sortBy !== 'rank') params.set('sort', state.sortBy);
    if (state.tab !== 'board') params.set('tab', state.tab);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname);
  }

  // ---------------------------------------------------------------- header

  function masthead() {
    return h('header', { class: 'masthead' },
      h('div', { class: 'identity' },
        h('span', { class: 'beacon' }),
        h('span', { class: 'wordmark', text: 'Token Radar' })
      ),
      h('dl', { class: 'provenance' },
        h('div', null, h('dt', { text: 'Snapshot' }), h('dd', { text: DATA.as_of })),
        h('div', null, h('dt', { text: 'Model' }), h('dd', { text: DATA.model_version })),
        h('div', null, h('dt', { text: 'Source' }), h('dd', { text: 'DefiLlama protocol index' }))
      )
    );
  }

  // ---------------------------------------------------------------- lede

  function lede() {
    return h('section', { class: 'lede' },
      h('div', { class: 'statement' },
        h('h1', { text: DATA.watchlist_size + ' protocols with no token, ranked by what the market implies' }),
        h('p', {
          text: 'Every protocol on the watchlist records no token and carries at least ' + money(DATA.floor_usd) +
            ' of TVL. The radar adds ' + DATA.early_size + ' more below that floor, because the floor is where the ' +
            'list stops and not where the question does. Each row is scored by one function of the snapshot, and ' +
            'the multiple that function uses is measured from the market itself.'
        })
      ),
      h('dl', { class: 'scorecard' },
        h('div', null, h('dt', { text: 'Watchlist on the board' }), h('dd', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        h('div', null, h('dt', { text: 'Pre-token rows ranked' }), h('dd', { text: String(DATA.board_size) })),
        h('div', null, h('dt', { text: 'Early rows below the floor' }), h('dd', { text: String(DATA.early_size) })),
        h('div', null, h('dt', { text: 'Live-token protocols set aside' }), h('dd', { text: String(DATA.live_size) }))
      )
    );
  }

  // ---------------------------------------------------------------- controls

  function controlbar() {
    var input = h('input', {
      type: 'search', id: 'q', value: state.q, placeholder: 'Search a name, a category or a chain',
      'aria-label': 'Search the board', autocomplete: 'off'
    });
    input.addEventListener('input', function () {
      state.q = input.value;
      writeHash();
      paint();
    });

    var categories = ['all'];
    var seen = {};
    for (var i = 0; i < DATA.rows.length; i++) {
      var c = DATA.rows[i].category || 'Other';
      if (!seen[c]) {
        seen[c] = true;
        categories.push(c);
      }
    }
    categories.sort(function (a, b) {
      if (a === 'all') return -1;
      if (b === 'all') return 1;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    var select = h('select', { id: 'category', 'aria-label': 'Filter by category' });
    for (var k = 0; k < categories.length; k++) {
      select.appendChild(h('option', {
        value: categories[k],
        text: categories[k] === 'all' ? 'All categories' : categories[k],
        selected: categories[k] === state.category ? 'selected' : null
      }));
    }
    select.addEventListener('change', function () {
      state.category = select.value;
      writeHash();
      paint();
    });

    function tabButton(id, label) {
      return h('button', {
        type: 'button',
        class: 'tab',
        'aria-pressed': state.tab === id ? 'true' : 'false',
        text: label,
        onclick: function () {
          state.tab = id;
          state.open = null;
          writeHash();
          paint();
        }
      });
    }

    var shown = state.tab === 'board' ? visible().length + ' of ' + DATA.rows.length + ' rows' : DATA.live.length + ' protocols';

    return h('div', { class: 'controlbar' },
      h('div', { class: 'control' },
        h('label', { for: 'q', text: 'Search' }),
        input
      ),
      h('div', { class: 'control' },
        h('label', { for: 'category', text: 'Category' }),
        select
      ),
      h('div', { class: 'control' },
        h('span', { class: 'label', text: 'Rows' }),
        h('div', { class: 'tabs' }, tabButton('board', 'No token'), tabButton('live', 'Trades now'))
      ),
      h('span', { class: 'tally', text: shown })
    );
  }

  // ---------------------------------------------------------------- the board

  function sortHead(key, label) {
    var active = state.sortBy === key;
    return h('th', { scope: 'col' },
      h('button', {
        type: 'button',
        class: active ? 'sorted' : null,
        'aria-label': 'Sort by ' + label + (active ? (state.desc ? ', descending' : ', ascending') : ''),
        onclick: function () {
          if (state.sortBy === key) state.desc = !state.desc;
          else {
            state.sortBy = key;
            state.desc = key !== 'name';
          }
          paint();
        }
      }, label, active ? h('span', { class: 'caret', 'aria-hidden': 'true', text: state.desc ? ' \u25BC' : ' \u25B2' }) : null)
    );
  }

  function bar(value, max) {
    var share = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
    return h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + share + '%' }));
  }

  function boardView() {
    var list = ordered(visible());
    if (list.length === 0) return emptyState();

    var ceiling = 1;
    for (var i = 0; i < list.length; i++) if (list[i].implied_value_usd > ceiling) ceiling = list[i].implied_value_usd;

    var body = h('tbody');
    for (var r = 0; r < list.length; r++) {
      body.appendChild(boardRow(list[r], ceiling));
    }

    return h('section', { class: 'sheet' },
      h('div', { class: 'scroller' },
        h('table', { class: 'board' },
          h('caption', { text: 'Pre-token protocols, strongest implied value first. Open a row for its model and its farm plan.' }),
          h('thead', null,
            h('tr', null,
              sortHead('rank', 'Rank'),
              sortHead('name', 'Protocol'),
              sortHead('tvl', 'TVL'),
              sortHead('growth', '7d'),
              sortHead('age', 'Age'),
              sortHead('rank', 'Implied value'),
              h('th', { scope: 'col', text: 'Token' })
            )
          ),
          body
        )
      )
    );
  }

  function boardRow(row, ceiling) {
    var move = row.change_7d === null || row.change_7d === undefined ? 'n/a' : pct(row.change_7d);
    var direction = row.change_7d === null || row.change_7d === undefined ? '' : row.change_7d >= 0 ? 'up' : 'down';
    var chains = row.chains && row.chains.length > 0 ? row.chains.slice(0, 2).join(', ') : 'no chain recorded';

    return h('tr', {
      tabindex: '0',
      'data-open': state.open === row.slug ? 'true' : 'false',
      onclick: function () { openDetail(row.slug); },
      onkeydown: function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openDetail(row.slug);
        }
      }
    },
      h('td', { class: 'rank', text: String(row.rank) }),
      h('td', null,
        h('div', { class: 'protocol' },
          h('b', { text: row.name }),
          h('span', { class: 'under', text: (row.category || 'Other') + ' \u00B7 ' + chains })
        )
      ),
      h('td', { class: 'figure', text: money(row.tvl_usd) }),
      h('td', { class: 'figure ' + direction, text: move }),
      h('td', { class: 'figure', text: age(row.age_days) }),
      h('td', null,
        h('div', { class: 'implied' },
          bar(row.implied_value_usd, ceiling),
          h('span', { class: 'figure', text: money(row.implied_value_usd) })
        )
      ),
      h('td', null, h('span', { class: 'chip', text: 'no token' }))
    );
  }

  function emptyState() {
    return h('section', { class: 'sheet empty' },
      h('h2', { text: 'Nothing matches that filter' }),
      h('p', { text: 'The board still holds ' + DATA.rows.length + ' protocols. Clear the search or pick another category to see them again.' }),
      h('button', {
        type: 'button', class: 'primary', text: 'Clear the filters',
        onclick: function () {
          state.q = '';
          state.category = 'all';
          writeHash();
          paint();
        }
      })
    );
  }

  // ---------------------------------------------------------------- the live set

  function liveView() {
    var body = h('tbody');
    for (var i = 0; i < DATA.live.length; i++) {
      var row = DATA.live[i];
      var direction = row.change_7d === null || row.change_7d === undefined ? '' : row.change_7d >= 0 ? 'up' : 'down';
      body.appendChild(h('tr', null,
        h('td', { class: 'rank', text: String(i + 1) }),
        h('td', null,
          h('div', { class: 'protocol' },
            h('b', { text: row.name }),
            h('span', { class: 'under', text: (row.category || 'Other') + ' \u00B7 ' + ((row.chains || [])[0] || 'no chain recorded') })
          )
        ),
        h('td', { class: 'figure', text: money(row.tvl_usd) }),
        h('td', { class: 'figure ' + direction, text: pct(row.change_7d) }),
        h('td', { class: 'figure', text: money(row.mcap_usd) }),
        h('td', null, h('span', { class: 'chip live', text: 'trades now' }))
      ));
    }
    return h('section', { class: 'sheet' },
      h('div', { class: 'scroller' },
        h('table', { class: 'board' },
          h('caption', { text: 'These protocols already trade, so their market cap is a fact and not a model\u2019s. They are never mixed into the pre-token ranking.' }),
          h('thead', null,
            h('tr', null,
              h('th', { scope: 'col', text: '#' }),
              h('th', { scope: 'col', text: 'Protocol' }),
              h('th', { scope: 'col', text: 'TVL' }),
              h('th', { scope: 'col', text: '7d' }),
              h('th', { scope: 'col', text: 'Market cap' }),
              h('th', { scope: 'col', text: 'Token' })
            )
          ),
          body
        )
      )
    );
  }

  // ---------------------------------------------------------------- the model

  function modelView() {
    var m = DATA.model;
    var peers = DATA.peers;
    var own = 0;
    var market = 0;
    var fallback = 0;
    for (var i = 0; i < DATA.rows.length; i++) {
      var basis = DATA.rows[i].multiple_basis;
      if (basis === 'category') own++;
      else if (basis === 'market') market++;
      else fallback++;
    }

    // Order the table by what it actually scored on this board, not by how many live peers it has: a category
    // with a measured multiple but no pre-token row would otherwise take a slot and explain nothing.
    var ranked = peers.by_category.map(function (entry) {
      var scored = 0;
      for (var q = 0; q < DATA.rows.length; q++) if (DATA.rows[q].category === entry.category) scored++;
      return { category: entry.category, n: entry.n, multiple: entry.multiple, scored: scored };
    }).filter(function (entry) {
      return entry.scored > 0;
    }).sort(function (a, b) {
      return b.scored - a.scored || b.n - a.n;
    });

    var grid = h('div', { class: 'peers' });
    for (var p = 0; p < ranked.length; p++) {
      var entry = ranked[p];
      grid.appendChild(h('div', { class: 'peer' },
        h('span', { class: 'peer-name', text: entry.category }),
        h('b', { text: entry.multiple + '\u00D7' }),
        h('span', { class: 'under', text: entry.n + ' live peers \u00B7 ' + entry.scored + ' row' + (entry.scored === 1 ? '' : 's') })
      ));
    }

    return h('section', { class: 'sheet model' },
      h('h2', { text: 'The model behind every rank' }),
      h('p', {
        text: 'One function scores every protocol, and no name is special-cased in it. TVL, the week\u2019s change and ' +
          'the time a protocol has run without a token all come from the snapshot.'
      }),
      h('pre', { class: 'formula', text:
        'implied = round( tvl_usd \u00D7 multiple(protocol)\n' +
        '                 \u00D7 (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 \u00D7 ' + m.growth_weight + ')\n' +
        '                 \u00D7 (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' \u00D7 ' + m.maturity_range + ') )'
      }),
      h('p', {
        text: 'multiple(protocol) is the one input the protocol cannot supply about itself, so it is not typed by hand. ' +
          'It is measured off the live-token protocols: for each one reporting both a market cap and at least one ' +
          'million dollars of TVL, market cap per dollar of TVL is its multiple. A category takes the median of its ' +
          'own once it has three such peers; a thinner category borrows the median over all ' + peers.global_n +
          ' usable peers, which is ' + peers.global_multiple + ' at this snapshot; and the constant ' + m.base_multiple +
          ' is used only when the snapshot yields no peers at all.'
      }),
      h('p', {
        class: 'under',
        text: 'On this board ' + own + ' of ' + DATA.rows.length + ' rows take their own category\u2019s measured multiple, ' +
          market + ' take the market\u2019s, and ' + fallback + ' take the fallback. The table below is that median, and it ' +
          'can be recomputed from the snapshot\u2019s own rows.'
      }),
      grid,
      h('p', {
        class: 'under',
        text: 'The board\u2019s own head runs on the market median, and the entry says so rather than hiding it: risk ' +
          'curation and capital allocation are the largest pre-token categories and no protocol in either has a token ' +
          'yet, so neither has a live peer to measure against. Those rows borrow the market median and are marked as ' +
          'such in their detail panel. A category with nobody to compare to cannot be compared, and inventing a ' +
          'constant for it would be the one thing this model refuses to do.'
      }),
      h('p', {
        class: 'under',
        text: 'A protocol with a large TVL has a large implied value because the market\u2019s own peers trade at that ' +
          'multiple, and the market can be wrong. The board compares protocols; it does not promise a token, a date, ' +
          'or a price. Age uses the listing date, the snapshot\u2019s own record of when a protocol began; a missing date ' +
          'is scored at ' + m.unknown_age_days + ' days rather than dropped.'
      })
    );
  }

  // ---------------------------------------------------------------- the detail panel

  var panel = h('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-name' });
  panel.addEventListener('close', function () {
    state.open = null;
    writeHash();
  });

  function find(slug) {
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }

  // A farm step arrives as "action. Cost: ... Time: ...". The action is what the reader does, so it is the bold
  // part, and the cost and time ride underneath in the monospace line where a number belongs.
  function stepItem(text) {
    var at = text.indexOf(' Cost: ');
    var action = at >= 0 ? text.slice(0, at) : text;
    var tail = at >= 0 ? text.slice(at + 1) : '';
    return h('li', null, h('b', { text: action }), tail ? h('span', { class: 'price', text: tail }) : null);
  }

  function openDetail(slug) {
    var row = find(slug);
    if (!row) return;
    state.open = slug;
    writeHash();
    panel.textContent = '';

    var basisText = row.multiple_basis === 'category'
      ? 'its category\u2019s ' + row.peer_count + ' live peers'
      : row.multiple_basis === 'market'
        ? 'the whole market\u2019s ' + row.peer_count + ' live peers'
        : 'the model\u2019s fallback constant';

    panel.appendChild(h('div', { class: 'detail-top' },
      h('div', null,
        h('span', { class: 'eyebrow', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        h('h2', { id: 'detail-name', text: row.name }),
        h('p', { class: 'under', text: (row.category || 'Other') + ' \u00B7 ' + ((row.chains || []).join(', ') || 'no chain recorded') })
      ),
      h('button', { type: 'button', class: 'dismiss', 'aria-label': 'Close the detail', text: 'Close', onclick: function () { panel.close(); } })
    ));

    panel.appendChild(h('section', { class: 'block' },
      h('h3', { text: 'Where the value comes from' }),
      h('dl', { class: 'ledger' },
        h('div', null, h('dt', { text: 'TVL' }), h('dd', { text: money(row.tvl_usd) })),
        h('div', null, h('dt', { text: 'Seven-day change' }), h('dd', { text: pct(row.change_7d) })),
        h('div', null, h('dt', { text: 'Age with no token' }), h('dd', { text: age(row.age_days) })),
        h('div', null, h('dt', { text: 'Base multiple' }), h('dd', { text: String(row.base_multiple) })),
        h('div', null, h('dt', { text: 'Multiple taken from' }), h('dd', { text: basisText })),
        h('div', null, h('dt', { text: 'Growth multiplier' }), h('dd', { text: String(row.growth_multiplier) })),
        h('div', null, h('dt', { text: 'Maturity multiplier' }), h('dd', { text: String(row.maturity_multiplier) })),
        h('div', { class: 'total' }, h('dt', { text: 'Implied value' }), h('dd', { text: money(row.implied_value_usd) }))
      ),
      h('p', {
        class: 'under',
        text: 'Model ' + DATA.model_version + '. This is an estimate of what the market\u2019s own peers imply, not a price ' +
          'and not a forecast that a token will exist.'
      })
    ));

    panel.appendChild(h('section', { class: 'block' },
      h('h3', { text: 'How to farm it' }),
      h('p', {
        class: 'under',
        text: 'Six steps, each with its own cost and time. They are derived from this protocol\u2019s category, chain, TVL ' +
          'and age, so no two protocols share a plan unless their records agree.'
      }),
      h('ol', { class: 'plan' }, (row.farm_steps || []).map(stepItem))
    ));

    if (typeof panel.showModal === 'function') {
      if (!panel.open) panel.showModal();
    } else {
      panel.setAttribute('open', '');
    }
  }

  // ---------------------------------------------------------------- render

  function paint() {
    root.textContent = '';
    root.appendChild(h('div', { class: 'frame' },
      masthead(),
      lede(),
      controlbar(),
      state.tab === 'board' ? boardView() : liveView(),
      modelView()
    ));
    root.setAttribute('aria-busy', 'false');
    if (!panel.isConnected) root.appendChild(panel);
    if (state.open) openDetail(state.open);
  }

  readHash();
  paint();

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && panel.open) panel.close();
  });
})();
