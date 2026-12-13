// Sounding dashboard: a hash-routed, offline view over window.RADAR.
// Board, protocol detail, universe ledger, and method evidence.
(function () {
  var R = window.RADAR;
  var view = document.getElementById("view");
  var state = { q: "", tier: "all", cat: "all", chain: "all", sort: "rank", dir: 1, pins: [], budget: 100, ledgerQ: "", ledgerLane: "all" };
  var lastDetailSlug = null;
  var cameFromDetail = false;

  function esc(value) {
    var map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
    return String(value == null ? "" : value).replace(/[&<>"]/g, function (c) { return map[c]; });
  }
  function money(value) {
    if (value == null || !Number.isFinite(value)) return "—";
    var abs = Math.abs(value);
    if (abs >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (abs >= 1e6) return "$" + (value / 1e6).toFixed(1) + "M";
    if (abs >= 1e3) return "$" + (value / 1e3).toFixed(1) + "k";
    return "$" + value.toFixed(2);
  }
  function pct(value) {
    if (value == null) return "—";
    return (value > 0 ? "+" : "") + Number(value).toFixed(1) + "%";
  }
  function bySlug(slug) {
    return R.rows.find(function (r) { return r.slug === slug; });
  }
  function validation(k) {
    return R.validation.find(function (v) { return v.k === k; }) || {};
  }

  // ---- board filtering and sorting ----
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return R.rows.filter(function (r) {
      if (q && (r.name + " " + r.slug + " " + r.category).toLowerCase().indexOf(q) < 0) return false;
      if (state.tier === "watchlist" && r.tier !== "Watchlist") return false;
      if (state.tier === "sourced" && !(r.tier === "Watchlist" && r.plan.source)) return false;
      if (state.tier === "early" && r.tier !== "Early") return false;
      if (state.cat !== "all" && r.category !== state.cat) return false;
      if (state.chain !== "all" && r.chains.indexOf(state.chain) < 0) return false;
      return true;
    });
  }
  var SORT_KEYS = {
    rank: function (r) { return r.rank; }, name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl; }, growth: function (r) { return r.growth == null ? -Infinity : r.growth; },
    value: function (r) { return r.implied_value_usd; }, hurdle: function (r) { return r.plan.high == null ? -Infinity : r.plan.high; },
  };
  function sortedRows(rows) {
    var key = SORT_KEYS[state.sort] || SORT_KEYS.rank;
    return rows.slice().sort(function (a, b) {
      var x = key(a);
      var y = key(b);
      var cmp = x < y ? -1 : x > y ? 1 : a.rank - b.rank;
      return cmp * state.dir;
    });
  }
  function syncHash() {
    var params = new URLSearchParams();
    [["q", state.q, ""], ["tier", state.tier, "all"], ["cat", state.cat, "all"], ["chain", state.chain, "all"], ["sort", state.sort, "rank"]].forEach(function (e) {
      if (e[1] !== e[2]) params.set(e[0], e[1]);
    });
    if (state.dir !== 1) params.set("dir", "-1");
    history.replaceState(null, "", "#board" + (params.toString() ? "?" + params : ""));
  }
  function readHashQuery(query) {
    var p = new URLSearchParams(query || "");
    state.q = p.get("q") || ""; state.tier = p.get("tier") || "all";
    state.cat = p.get("cat") || "all"; state.chain = p.get("chain") || "all";
    state.sort = p.get("sort") || "rank"; state.dir = p.get("dir") === "-1" ? -1 : 1;
  }

  var HEADERS = [["rank", "#"], ["name", "Protocol"], [null, "Tier"], [null, "Category"], [null, "Chains"], ["tvl", "TVL"], ["growth", "7d"], ["value", "Implied cap"], [null, "Band"], ["hurdle", "Cost hurdle"], [null, "Pin"]];
  function boardTableHtml() {
    var rows = sortedRows(filteredRows());
    var head = HEADERS.map(function (h) {
      if (!h[0]) return "<th>" + h[1] + "</th>";
      var active = state.sort === h[0];
      var arrow = active ? (state.dir === 1 ? " ↑" : " ↓") : "";
      var aria = active ? ' aria-sort="' + (state.dir === 1 ? "ascending" : "descending") + '"' : "";
      return '<th' + aria + '><button type="button" data-sort="' + h[0] + '">' + h[1] + arrow + "</button></th>";
    }).join("");
    var body = rows.map(function (r) {
      var pinned = state.pins.indexOf(r.slug) >= 0;
      var disabled = !pinned && state.pins.length >= 3;
      var hurdle = r.plan.high == null ? esc(r.plan.status) : money(r.plan.high) + " · " + esc(r.plan.status);
      return "<tr>" +
        '<td class="num">' + r.rank + "</td>" +
        '<td><a href="#p/' + esc(r.slug) + '" data-detail="' + esc(r.slug) + '">' + esc(r.name) + "</a></td>" +
        '<td><span class="pill' + (r.tier === "Watchlist" ? " watch" : "") + '">' + esc(r.tier) + "</span></td>" +
        "<td>" + esc(r.category) + "</td>" +
        "<td>" + esc(r.chains.slice(0, 3).join(", ")) + (r.chains.length > 3 ? " +" + (r.chains.length - 3) : "") + "</td>" +
        '<td class="num">' + money(r.tvl) + "</td>" +
        '<td class="num ' + (r.growth >= 0 ? "pos" : "neg") + '">' + pct(r.growth) + "</td>" +
        '<td class="num">' + money(r.implied_value_usd) + "</td>" +
        '<td class="num muted">' + money(r.low) + "–" + money(r.high) + "</td>" +
        "<td>" + hurdle + "</td>" +
        '<td><input type="checkbox" data-pin="' + esc(r.slug) + '"' + (pinned ? " checked" : "") + (disabled ? " disabled" : "") + ' aria-label="Pin ' + esc(r.name) + ' to compare"></td>' +
        "</tr>";
    }).join("");
    return '<p class="muted" id="board-count">' + rows.length + " of " + R.rows.length + " ranked protocols shown.</p>" +
      '<div class="tablewrap"><table><thead><tr>' + head + "</tr></thead><tbody>" +
      (body || '<tr><td colspan="11">No protocols match these filters.</td></tr>') +
      "</tbody></table></div>";
  }

  function compareHtml() {
    if (!state.pins.length) return "";
    var rows = state.pins.map(bySlug).filter(Boolean);
    var overlapLow = Math.max.apply(null, rows.map(function (r) { return r.low; }));
    var overlapHigh = Math.min.apply(null, rows.map(function (r) { return r.high; }));
    var overlap = overlapLow <= overlapHigh
      ? "Common interval overlap: " + money(overlapLow) + "–" + money(overlapHigh) + "."
      : "No common interval overlap across the pinned rows.";
    var body = rows.map(function (r) {
      var cost = r.plan.high == null
        ? esc(r.plan.status) + " (no modelled hurdle)"
        : money(r.plan.high) + " hurdle vs " + money(state.budget) + " budget: " +
          (r.plan.high <= state.budget ? "inside budget" : "over budget");
      return "<tr><td>#" + r.rank + " " + esc(r.name) + "</td>" +
        '<td class="num">' + money(r.implied_value_usd) + "</td>" +
        '<td class="num">' + money(r.low) + "–" + money(r.high) + "</td>" +
        "<td>" + cost + "</td>" +
        "<td>" + esc(r.plan.route) + " · " + esc(r.plan.status) +
        (r.plan.source ? "<br><span class='muted'>" + esc(r.plan.source) + "</span>" : "<br><span class='muted'>Category template, no documented route</span>") +
        "</td></tr>";
    }).join("");
    return '<section class="tray" aria-label="Compare pinned protocols"><h2>Compare (' + rows.length + "/3)</h2>" +
      '<div class="rowflex"><label>Budget (USD)<input id="budget" type="number" min="0" step="10" value="' + esc(state.budget) + '"></label>' +
      '<button type="button" id="clear-pins">Clear pins</button></div>' +
      '<div id="compare-body"><div class="tablewrap"><table><thead><tr><th>Protocol</th><th>Implied cap</th><th>Interval</th><th>Costs</th><th>Exit evidence</th></tr></thead><tbody>' +
      body + "</tbody></table></div><p>" + overlap + "</p></div></section>";
  }

  function exportText() {
    var lines = ["rank,slug,name,tier,category,tvl,growth_7d,implied_cap,low,high,status"];
    sortedRows(filteredRows()).forEach(function (r) {
      lines.push([r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', r.tier, '"' + r.category + '"',
        r.tvl, r.growth == null ? "" : r.growth, r.implied_value_usd, r.low, r.high, '"' + r.plan.status + '"'].join(","));
    });
    return lines.join("\n");
  }

  function renderBoard() {
    var cats = Array.from(new Set(R.rows.map(function (r) { return r.category; }))).sort();
    var chains = Array.from(new Set(R.rows.flatMap(function (r) { return r.chains; }))).sort();
    var options = function (values, current) {
      return values.map(function (v) {
        return '<option value="' + esc(v) + '"' + (v === current ? " selected" : "") + ">" + esc(v) + "</option>";
      }).join("");
    };
    var watchCovered = R.rows.filter(function (r) { return r.tier === "Watchlist"; }).length;
    var documented = R.rows.filter(function (r) { return r.plan.source; }).length;
    var newer = R.intervalAudit.newer || {};
    view.innerHTML =
      "<h1>Token launch radar</h1>" +
      '<p class="lede">Pre-token protocols from the sealed ' + esc(R.asOf) + " snapshot, ranked by conditional implied launch cap. No launch odds, no live quotes.</p>" +
      '<div class="cards">' +
      '<div class="card"><b>' + R.rows.length + "</b><span>ranked protocols</span></div>" +
      '<div class="card"><b>' + watchCovered + "/" + R.watch.length + "</b><span>watchlist covered</span></div>" +
      '<div class="card"><b>×' + R.nested[1] + " vs ×" + R.nested[2] + "</b><span>nested held-out median error vs starter</span></div>" +
      '<div class="card"><b>' + newer.inside + "/" + newer.n + "</b><span>newer-cohort interval coverage</span></div>" +
      '<div class="card"><b>' + documented + "</b><span>documented routes</span></div>" +
      "</div>" +
      '<form class="controls" id="controls">' +
      '<label>Protocol search<input id="q" type="search" value="' + esc(state.q) + '" placeholder="Name, slug, category"></label>' +
      '<label>View<select id="tier">' +
      '<option value="all"' + (state.tier === "all" ? " selected" : "") + ">All ranked</option>" +
      '<option value="watchlist"' + (state.tier === "watchlist" ? " selected" : "") + ">Watchlist</option>" +
      '<option value="sourced"' + (state.tier === "sourced" ? " selected" : "") + ">Sourced watchlist</option>" +
      '<option value="early"' + (state.tier === "early" ? " selected" : "") + ">Early signals</option></select></label>" +
      '<label>Category<select id="cat"><option value="all">All categories</option>' + options(cats, state.cat) + "</select></label>" +
      '<label>Chain<select id="chain"><option value="all">All chains</option>' + options(chains, state.chain) + "</select></label>" +
      '<label>Sort<select id="sort">' +
      [["rank", "Rank"], ["value", "Implied cap"], ["tvl", "TVL"], ["growth", "7d growth"], ["name", "Name"], ["hurdle", "Cost hurdle"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + "</select></label>" +
      '<button type="button" id="reset">Reset filters</button>' +
      "</form>" +
      '<div id="tray">' + compareHtml() + "</div>" +
      '<div id="board-table">' + boardTableHtml() + "</div>" +
      '<section class="panel"><h2>Export shown rows</h2>' +
      '<textarea id="export" readonly>' + esc(exportText()) + "</textarea>" +
      '<div class="rowflex"><button type="button" id="copy-export">Copy CSV</button>' +
      '<button type="button" id="download-export">Download CSV</button>' +
      '<span class="muted" id="export-note"></span></div></section>';

    var refreshTable = function () {
      document.getElementById("board-table").innerHTML = boardTableHtml();
      document.getElementById("export").value = exportText();
      bindTable();
      syncHash();
    };
    var refreshTray = function () {
      document.getElementById("tray").innerHTML = compareHtml();
      bindTray();
    };
    function bindTray() {
      var budget = document.getElementById("budget");
      if (budget) budget.addEventListener("input", function () {
        state.budget = Number(budget.value) || 0;
        var body = document.getElementById("compare-body");
        var fresh = document.createElement("div");
        fresh.innerHTML = compareHtml();
        body.innerHTML = fresh.querySelector("#compare-body").innerHTML;
      });
      var clear = document.getElementById("clear-pins");
      if (clear) clear.addEventListener("click", function () {
        state.pins = [];
        renderBoard();
        document.getElementById("q").focus();
      });
    }
    function bindTable() {
      view.querySelectorAll("[data-sort]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var key = btn.getAttribute("data-sort");
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = key === "name" || key === "rank" ? 1 : -1; }
          document.getElementById("sort").value = state.sort;
          refreshTable();
          var again = view.querySelector('[data-sort="' + key + '"]');
          if (again) again.focus();
        });
      });
      view.querySelectorAll("[data-pin]").forEach(function (box) {
        box.addEventListener("change", function () {
          var slug = box.getAttribute("data-pin");
          if (box.checked && state.pins.length < 3) state.pins.push(slug);
          if (!box.checked) state.pins = state.pins.filter(function (s) { return s !== slug; });
          refreshTray();
          refreshTable();
          var again = view.querySelector('[data-pin="' + slug + '"]');
          if (again) again.focus();
        });
      });
    }
    document.getElementById("controls").addEventListener("submit", function (e) { e.preventDefault(); });
    document.getElementById("q").addEventListener("input", function (e) { state.q = e.target.value; refreshTable(); });
    document.getElementById("tier").addEventListener("change", function (e) { state.tier = e.target.value; refreshTable(); });
    document.getElementById("cat").addEventListener("change", function (e) { state.cat = e.target.value; refreshTable(); });
    document.getElementById("chain").addEventListener("change", function (e) { state.chain = e.target.value; refreshTable(); });
    document.getElementById("sort").addEventListener("change", function (e) {
      state.sort = e.target.value;
      state.dir = state.sort === "name" || state.sort === "rank" ? 1 : -1;
      refreshTable();
    });
    document.getElementById("reset").addEventListener("click", function () {
      state.q = ""; state.tier = "all"; state.cat = "all"; state.chain = "all";
      state.sort = "rank"; state.dir = 1;
      renderBoard();
      syncHash();
      document.getElementById("q").focus();
    });
    document.getElementById("copy-export").addEventListener("click", function () {
      var text = document.getElementById("export").value;
      var note = document.getElementById("export-note");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { note.textContent = "Copied."; }, function () { note.textContent = "Copy failed; select the text manually."; });
      } else {
        document.getElementById("export").select();
        note.textContent = "Selected; copy with your keyboard.";
      }
    });
    document.getElementById("download-export").addEventListener("click", function () {
      var blob = new Blob([document.getElementById("export").value], { type: "text/csv" });
      var link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "sounding-radar.csv";
      link.click();
      URL.revokeObjectURL(link.href);
    });
    bindTray();
    bindTable();

    if (cameFromDetail) {
      cameFromDetail = false;
      var link = lastDetailSlug && view.querySelector('[data-detail="' + lastDetailSlug + '"]');
      if (link) link.focus();
      else document.getElementById("q").focus();
    }
  }

  // ---- protocol detail ----
  function launchNote(slug) {
    var rows = (R.launch && R.launch.rows) || {};
    var note = rows[slug];
    if (!note) return "";
    var text = typeof note === "string" ? note : Object.entries(note).map(function (pair) {
      return pair[0] + ": " + (typeof pair[1] === "object" ? JSON.stringify(pair[1]) : pair[1]);
    }).join(" · ");
    return '<section class="panel"><h2>Launch review</h2><p>' + esc(text) + "</p>" +
      '<p class="muted">Reviewed ' + esc(R.launch.reviewed || "") + ".</p></section>";
  }
  function renderDetail(slug) {
    var r = bySlug(slug);
    if (!r) {
      view.innerHTML = "<h1>Not on the board</h1><p>No ranked protocol with slug " + esc(slug) + '.</p><p><a href="#board">Back to radar</a></p>';
      return;
    }
    lastDetailSlug = slug;
    var stress = R.rankStress[r.slug] || [];
    var carry = R.carry[r.slug];
    var comps = r.comps.map(function (c) {
      return "<tr><td>" + esc(c.name) + "</td><td>" + esc(c.category) + '</td><td class="num">' + money(c.tvl) + '</td><td class="num">' + money(c.cap) + '</td><td class="num">' + c.d + "</td></tr>";
    }).join("");
    var steps = r.farm_steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("");
    var feeText = r.plan.fee ? money(r.plan.fee[0]) + "–" + money(r.plan.fee[1]) : "unknown for this chain";
    view.innerHTML =
      '<p><a href="#board" id="back">← Back to radar</a></p>' +
      "<h1>#" + r.rank + " " + esc(r.name) + "</h1>" +
      '<p class="lede"><span class="pill' + (r.tier === "Watchlist" ? " watch" : "") + '">' + esc(r.tier) + "</span> " +
      esc(r.category) + " · " + esc(r.chains.join(", ")) + " · TVL " + money(r.tvl) +
      " · 7d " + pct(r.growth) + " · tracked " + (r.age == null ? "date unknown" : r.age + " days") + "</p>" +
      '<div class="grid">' +
      '<section class="panel"><h2>Valuation</h2><dl class="kv">' +
      "<dt>Implied cap</dt><dd>" + money(r.implied_value_usd) + "</dd>" +
      "<dt>Band (10–90%)</dt><dd>" + money(r.low) + "–" + money(r.high) + "</dd>" +
      "<dt>Size term</dt><dd>" + money(r.explain.size) + "</dd>" +
      "<dt>Growth factor</dt><dd>×" + r.explain.growth + "</dd>" +
      "<dt>Age factor</dt><dd>×" + r.explain.age + "</dd>" +
      "<dt>Rank stress (p10–p90)</dt><dd>#" + stress[0] + "–#" + stress[1] + "</dd>" +
      "<dt>Top-10 / #1 in 128 refits</dt><dd>" + stress[2] + " / " + stress[3] + "</dd></dl>" +
      '<p class="muted">Snapshot cap proxy, not a launch price.</p></section>' +
      '<section class="panel"><h2>Farm plan</h2><dl class="kv">' +
      "<dt>Route</dt><dd>" + esc(r.plan.route) + "</dd>" +
      "<dt>Chain</dt><dd>" + esc(r.plan.chain) + "</dd>" +
      "<dt>Status</dt><dd>" + esc(r.plan.status) + (r.plan.hold ? ' <span class="pill hold">hold</span>' : "") + "</dd>" +
      "<dt>Risk</dt><dd>" + esc(r.plan.risk) + "</dd>" +
      "<dt>Test capital</dt><dd>" + money(r.plan.cap) + " for " + r.plan.days + " days</dd>" +
      "<dt>Hands-on time</dt><dd>" + r.plan.minutes + " min</dd>" +
      (r.plan.timing ? "<dt>Timing</dt><dd>" + esc(r.plan.timing) + "</dd>" : "") +
      (r.plan.exitModel ? "<dt>Exit model</dt><dd>" + esc(r.plan.exitModel) + "</dd>" : "") +
      "</dl>" +
      (r.plan.source ? '<p class="muted">Source: ' + esc(r.plan.source) + "</p>" : '<p class="muted">Category template; no individually documented route.</p>') +
      "</section>" +
      '<section class="panel"><h2>Cost scenario</h2><dl class="kv">' +
      "<dt>Gas range</dt><dd>" + feeText + "</dd>" +
      "<dt>Modelled carry</dt><dd>" + money(carry) + " at " + Math.round(R.carryRate * 100) + "% a year</dd>" +
      "<dt>Hurdle</dt><dd>" + (r.plan.high == null ? "not modelled" : money(r.plan.high)) + "</dd></dl>" +
      '<p class="muted">Rewards would have to clear this hurdle before farming; they are unknown and not estimated. Fees are ranges, not quotes.</p></section>' +
      "</div>" +
      "<h2>Closest priced comparables</h2>" +
      '<div class="tablewrap"><table><thead><tr><th>Protocol</th><th>Category</th><th>TVL</th><th>Cap</th><th>Distance</th></tr></thead><tbody>' + comps + "</tbody></table></div>" +
      "<h2>Five farm steps</h2><ol class='steps'>" + steps + "</ol>" +
      '<section class="panel"><h2>Exit rehearsal</h2>' +
      '<p class="muted">Fictional amounts only; not a liquidity quote.</p>' +
      '<div class="controls">' +
      '<label>Amount (USD)<input id="ex-amount" type="number" min="0" value="100"></label>' +
      '<label>Directly available (USD)<input id="ex-direct" type="number" min="0" value="60"></label>' +
      '<label>Mode<select id="ex-mode"><option value="full">Full exit</option><option value="available">Available only</option><option value="queued">Queued</option></select></label>' +
      '<label>Capacity ceiling (USD, 0 = none)<input id="ex-capacity" type="number" min="0" value="0"></label>' +
      '<label>Modelled fee %<input id="ex-fee" type="number" min="0" max="100" step="0.1" value="0.5"></label>' +
      '</div><div id="ex-out" aria-live="polite"></div></section>' +
      launchNote(r.slug);
    var updateExit = function () {
      var result = window.ExitModel.exitScenario(
        document.getElementById("ex-amount").value,
        document.getElementById("ex-direct").value,
        document.getElementById("ex-mode").value,
        document.getElementById("ex-capacity").value,
        document.getElementById("ex-fee").value
      );
      document.getElementById("ex-out").innerHTML =
        '<dl class="kv"><dt>Wallet received</dt><dd>' + money(result.wallet) + "</dd>" +
        "<dt>In-kind market position</dt><dd>" + money(result.market) + "</dd>" +
        "<dt>Still in vault</dt><dd>" + money(result.vault) + "</dd>" +
        "<dt>Modelled fee</dt><dd>" + money(result.fee) + "</dd></dl><p>" + esc(result.status) + "</p>";
    };
    ["ex-amount", "ex-direct", "ex-mode", "ex-capacity", "ex-fee"].forEach(function (id) {
      document.getElementById(id).addEventListener("input", updateExit);
      document.getElementById(id).addEventListener("change", updateExit);
    });
    updateExit();
    document.getElementById("back").addEventListener("click", function () { cameFromDetail = true; });
  }

  // ---- universe ledger ----
  function ledgerListHtml() {
    var q = state.ledgerQ.trim().toLowerCase();
    var rows = R.ledger.filter(function (r) {
      if (state.ledgerLane !== "all" && r.lane !== state.ledgerLane) return false;
      return !q || (r.name + " " + r.slug + " " + r.reason).toLowerCase().indexOf(q) >= 0;
    });
    var body = rows.map(function (r) {
      return "<tr><td>" + esc(r.name) + '<br><span class="muted">' + esc(r.slug) + "</span></td>" +
        "<td>" + esc(r.lane) + "</td><td>" + esc(r.reason) + "</td>" +
        "<td>" + esc(r.category || "—") + '</td><td class="num">' + money(r.tvl) + "</td></tr>";
    }).join("");
    return '<p class="muted">' + rows.length + " of " + R.ledger.length + " protocols shown.</p>" +
      '<div class="tablewrap"><table><thead><tr><th>Protocol</th><th>Lane</th><th>Reason</th><th>Category</th><th>TVL</th></tr></thead><tbody>' +
      (body || '<tr><td colspan="5">No protocols match.</td></tr>') + "</tbody></table></div>";
  }
  function renderLedger() {
    var lanes = Object.keys(R.tallies);
    var notes = R.ledger.filter(function (r) { return r.context; }).map(function (r) {
      return '<div class="note"><h3>' + esc(r.name) + " — " + esc(r.context.heading) + "</h3><p>" +
        esc(r.context.text) + '</p><p class="muted">' + esc(r.context.source) + "</p></div>";
    }).join("");
    view.innerHTML =
      "<h1>Universe audit</h1>" +
      '<p class="lede">Every snapshot protocol is accounted for exactly once.</p>' +
      '<div class="cards">' + lanes.map(function (lane) {
        return '<div class="card"><b>' + R.tallies[lane] + "</b><span>" + esc(lane) + "</span></div>";
      }).join("") + "</div>" +
      '<form class="controls" id="ledger-controls">' +
      '<label>Search ledger<input id="ledger-q" type="search" value="' + esc(state.ledgerQ) + '" placeholder="Name, slug, reason"></label>' +
      '<label>Lane<select id="ledger-lane"><option value="all">All lanes</option>' +
      lanes.map(function (lane) {
        return '<option value="' + esc(lane) + '"' + (state.ledgerLane === lane ? " selected" : "") + ">" + esc(lane) + "</option>";
      }).join("") + "</select></label></form>" +
      '<div id="ledger-list">' + ledgerListHtml() + "</div>" +
      "<h2>Context notes</h2>" + notes;
    document.getElementById("ledger-controls").addEventListener("submit", function (e) { e.preventDefault(); });
    document.getElementById("ledger-q").addEventListener("input", function (e) {
      state.ledgerQ = e.target.value;
      document.getElementById("ledger-list").innerHTML = ledgerListHtml();
    });
    document.getElementById("ledger-lane").addEventListener("change", function (e) {
      state.ledgerLane = e.target.value;
      document.getElementById("ledger-list").innerHTML = ledgerListHtml();
    });
  }

  // ---- method evidence ----
  function renderMethod() {
    var names = { 0: "Starter rule", 2: "Size only", 3: "Size + growth", 4: "Size + growth + age" };
    var table = R.validation.map(function (v) {
      return "<tr><td>" + v.k + " — " + names[v.k] + (v.k === R.selected ? ' <span class="pill watch">selected</span>' : "") +
        '</td><td class="num">×' + v.random + '</td><td class="num">×' + v.recent + '</td><td class="num">×' + v.group + '</td><td class="num">×' + v.tail + "</td></tr>";
    }).join("");
    var intervalRows = ["hash", "newer", "group"].map(function (scheme) {
      var a = R.intervalAudit[scheme] || {};
      return "<tr><td>" + scheme + '</td><td class="num">' + a.inside + "/" + a.n + '</td><td class="num">' +
        a.below + '</td><td class="num">' + a.above + '</td><td class="num">×' + a.medianWidth +
        '</td><td class="num">' + a.intervalScore + '</td><td class="num">' + a.outsideTvl + "</td></tr>";
    }).join("");
    var misses = (R.intervalAudit.largestNewerMisses || []).map(function (m) {
      return "<li>" + esc(m.name) + " (" + esc(m.slug) + "): actual " + money(m.actual) +
        " vs predicted " + money(m.predicted) + ", ×" + m.factor + " " + esc(m.direction) + " the band.</li>";
    }).join("");
    var pairText = function (p) {
      return "selected " + p.selected.correct + " correct / " + p.selected.wrong + " wrong / " + p.selected.tie +
        " tie; starter " + p.starter.correct + " / " + p.starter.wrong + " / " + p.starter.tie;
    };
    var leaders = R.rows.slice(0, 5).map(function (r) {
      var s = R.rankStress[r.slug] || [];
      return "<tr><td>#" + r.rank + " " + esc(r.name) + '</td><td class="num">#' + s[0] + "–#" + s[1] +
        '</td><td class="num">' + s[2] + '/128</td><td class="num">' + s[3] + "/128</td></tr>";
    }).join("");
    view.innerHTML =
      "<h1>Evidence</h1>" +
      '<p class="lede">Robust log-linear model on ' + R.referenceCount + " priced comparables, scored out of sample three ways; ×3 means a typical estimate is off threefold.</p>" +
      "<h2>Model selection</h2>" +
      '<div class="tablewrap"><table><thead><tr><th>Model</th><th>Hash folds</th><th>Newer cohort</th><th>Category folds</th><th>Tail (90th)</th></tr></thead><tbody>' + table + "</tbody></table></div>" +
      '<p>Selected model: ' + R.selected + " terms, coefficients " + R.coefficients.join(", ") +
      ". Seven-day TVL change is clipped to [" + R.tvlChangeBounds[0] + "%, " + R.tvlChangeBounds[1] + "%]; " +
      R.clippedChanges + " ranked rows were clipped. Tracking dates are missing for " +
      R.trackingMissing.universe + " protocols in the universe and " + R.trackingMissing.watchlist + " on the watchlist.</p>" +
      '<div class="note warn"><h3>Nested selection is less flattering</h3><p>Re-selecting model size inside the older ' +
      (R.datedN - R.recentN) + " dated comparables alone picks the " + R.nested[0] + "-term model, whose median error on the " +
      R.recentN + " newer holdouts is ×" + R.nested[1] + " against the starter's ×" + R.nested[2] +
      ". The fixed three-term model's ×" + validation(3).recent + " on the same cohort overstates what the selection process itself delivers.</p></div>" +
      "<h2>Interval coverage</h2>" +
      '<div class="tablewrap"><table><thead><tr><th>Scheme</th><th>Inside</th><th>Below</th><th>Above</th><th>Median width</th><th>Interval score</th><th>Outside TVL range</th></tr></thead><tbody>' + intervalRows + "</tbody></table></div>" +
      "<h3>Largest newer-cohort misses</h3><ul>" + misses + "</ul>" +
      "<h2>Against the starter rule</h2>" +
      "<p>Pair ordering, hash folds: " + pairText(R.pairs.hash) + ". Newer cohort: " + pairText(R.pairs.newer) + ".</p>" +
      "<p>Absolute-error wins: hash folds " + R.errorWins.hash.win + " win / " + R.errorWins.hash.tie + " tie / " + R.errorWins.hash.loss +
      " loss; newer cohort " + R.errorWins.newer.win + " / " + R.errorWins.newer.tie + " / " + R.errorWins.newer.loss + ".</p>" +
      "<h2>Rank resampling leaders</h2>" +
      '<p class="muted">128 bootstrap refits; 10th–90th percentile ranks.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Protocol</th><th>Rank range</th><th>Top-10</th><th>#1</th></tr></thead><tbody>' + leaders + "</tbody></table></div>" +
      "<h2>Honest disclosures</h2>" +
      '<div class="note"><p>Snapshot cap proxy, not a launch price: no float, allocation, vesting, launch probability, or reward is modelled. ' +
      "Each model recovers only 1 of the 5 largest comparable caps (largest, Rain, ranks ~20th–21st), so a median edge does not validate the top five. " +
      "The gap over the starter is positive in 19 of 21 leave-one-out deletions, but deleting Mansory or XSY reverses it. " +
      "The top estimate extrapolates a pooled fit to $2.754B TVL; only 3 of 90 comparables are that large and the sole priced Risk Curator comparable is much smaller.</p></div>" +
      "<h2>Limitations</h2><ul><li>No launch odds or rewards</li><li>No live route quotes</li><li>Uncertain coverage: " +
      R.tallies.Uncertain + " protocols at or above the " + money(R.floor) + " floor stay unranked without a parent field.</li></ul>" +
      '<p class="muted">Board digest ' + esc(R.digest) + " · Snapshot " + esc(R.asOf) + ".</p>";
  }

  function route() {
    var hash = location.hash || "#board";
    var detail = hash.match(/^#p\/(.+)$/);
    if (detail) {
      renderDetail(decodeURIComponent(detail[1]));
    } else if (hash.indexOf("#ledger") === 0) {
      renderLedger();
    } else if (hash.indexOf("#method") === 0) {
      renderMethod();
    } else {
      var query = hash.indexOf("?") >= 0 ? hash.slice(hash.indexOf("?") + 1) : "";
      if (query) readHashQuery(query);
      renderBoard();
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  route();
})();
