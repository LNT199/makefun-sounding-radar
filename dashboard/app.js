// Sounding Radar terminal: hash-routed views over the sealed snapshot data.
// Every number is conditional on a token existing; no view forecasts a
// launch, eligibility, or a reward.
const R = window.RADAR, rows = R.rows, $ = id => document.getElementById(id);
const view = $('view'), on = (el, ev, fn) => el.addEventListener(ev, fn);
const bySlug = Object.fromEntries(rows.map(r => [r.slug, r]));
const launchRows = (R.launch && R.launch.rows) || {};
const SPECS = {0: 'Kit starter', 2: 'TVL size curve',
  3: 'TVL + 7d USD TVL change', 4: 'TVL + 7d USD TVL change + age'};
const e = s => String(s ?? '').replace(/[&<>"]/g,
  c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const usd = v => {
  if (v == null) return '—';
  const a = Math.abs(v);
  return a >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B'
    : a >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M'
    : a >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + v.toFixed(2);
};
const exact = v => v == null ? '—' : '$' + Math.round(v).toLocaleString('en-US');
const pct = v => v == null ? 'not reported' : (v > 0 ? '+' : '') + v.toFixed(1) + '%';
const ageFmt = d => d == null ? '—' : d >= 365 ? (d / 365).toFixed(1) + ' y' : d + 'd';
const err = v => '×' + v.toFixed(2);
const tag = (t, cls = 'plain') => `<span class="tag ${cls}">${e(t)}</span>`;
const evOf = r => launchRows[r.slug] || null;
const hurdle = r => r.plan.fee
  ? [r.plan.fee[0] + R.carry[r.slug], r.plan.fee[1] + R.carry[r.slug]] : null;
const backedWatch = rows.filter(r => r.tier === 'Watchlist' && r.plan.source).length;
const holdCount = rows.filter(r => r.plan.hold).length;
const categories = [...new Set(rows.map(r => r.category).filter(Boolean))].sort();
const chains = [...new Set(rows.flatMap(r => r.chains || []))].sort();
const blank = () => ({q: '', tier: '', sector: '', chain: '', status: '',
  evidence: '', gas: '', sort: 'rank'});
let F = blank(), pinned = [], focusSlug = null, budget = 'default';
const pill = (big, cap, note) => `<div class=pill><div class=big>${e(big)}</div>
  <div class=cap>${e(cap)}</div><div class=note>${note}</div></div>`;
const factor = (label, value, note = '') => `<div class=factor><span>${e(label)}
  ${note ? `<div class=small>${e(note)}</div>` : ''}</span>
  <span class=v>${e(value)}</span></div>`;
const box = (big, cap) => `<div class=box><div class=big>${big}</div>
  <div class=cap>${cap}</div></div>`;
const boxes = pairs => '<div class=boxes>'
  + pairs.map(([cap, big]) => box(big, cap)).join('') + '</div>';
const opts = (values, current, all) => `<option value="">${e(all)}</option>` + values.map(v => {
  const [value, label] = Array.isArray(v) ? v : [v, v];
  return `<option value="${e(value)}"${String(current) === String(value) ? ' selected' : ''}>${e(label)}</option>`;
}).join('');
const sel = (id, label, values, current, all) =>
  `<label>${label}<select id="${id}">${opts(values, current, all)}</select></label>`;

function triage(r) {
  const ev = evOf(r), h = hurdle(r);
  if (r.plan.hold) return (ev ? ev[0] : 'Coverage only') + ' · no capital';
  const base = r.plan.source ? 'Source-backed' : 'Category only';
  return h ? `${base} · hurdle ${usd(h[0])}–${usd(h[1])}`
    : r.plan.tx > 0 ? base + ' · gas unknown' : base + ' · no capital';
}
function visibleRows() {
  const q = F.q.trim().toLowerCase(), f = F;
  const out = rows.filter(r =>
    (!q || (r.name + ' ' + r.slug + ' ' + (r.chains || []).join(' ')).toLowerCase().includes(q))
    && (!f.tier || r.tier === f.tier) && (!f.sector || r.category === f.sector)
    && (!f.chain || (r.chains || []).includes(f.chain))
    && (!f.status || r.plan.status === f.status)
    && (f.evidence !== 'sourced' || r.plan.source)
    && (f.evidence !== 'category' || !r.plan.source)
    && (!f.gas || (r.plan.high != null && r.plan.high <= Number(f.gas))));
  const sorters = {rank: (a, b) => a.rank - b.rank, low: (a, b) => a.low - b.low,
    tvl: (a, b) => b.tvl - a.tvl,
    'growth-desc': (a, b) => (b.growth ?? -1e9) - (a.growth ?? -1e9),
    'growth-asc': (a, b) => (a.growth ?? 1e9) - (b.growth ?? 1e9),
    cost: (a, b) => (a.plan.high ?? 1e9) - (b.plan.high ?? 1e9)};
  return out.sort(sorters[F.sort] || sorters.rank);
}
const trayHtml = () => !pinned.length
  ? '<span class=small>Pin up to 3 rows to compare</span>'
  : `<span class=small>Pinned: ${pinned.map(s => e(bySlug[s].name)).join(', ')}</span>
     ${pinned.length >= 2 ? `<a class=btn href="#compare/${pinned.join('/')}">Compare ${pinned.length}</a>` : ''}
     <button type=button id=clear-pins>Clear pins</button>`;
function rowHtml(r) {
  const ev = evOf(r), isPinned = pinned.includes(r.slug);
  return `<tr><td><input type=checkbox class=pin data-slug="${e(r.slug)}"
    ${isPinned ? 'checked' : ''} ${!isPinned && pinned.length >= 3 ? 'disabled' : ''}
    aria-label="Pin ${e(r.name)}"></td>
    <td class=rank>${String(r.rank).padStart(2, '0')}</td>
    <td><a href="#p/${e(r.slug)}" data-detail="${e(r.slug)}"><b>${e(r.name)}</b></a>
    <div class=small>${e(r.category || 'Unclassified')} · ${e((r.chains || [])[0] || 'chain not specified')}
    ${tag(r.tier)}${ev ? ' ' + tag(ev[0], 'amber') : ''}</div></td>
    <td class=num>${usd(r.tvl)}</td>
    <td class="num ${r.growth == null ? 'faint' : r.growth >= 0 ? 'pos' : 'neg'}">${pct(r.growth)}</td>
    <td>${ageFmt(r.age)}</td><td class=num><b>${usd(r.implied_value_usd)}</b></td>
    <td class="num faint">${usd(r.low)} – ${usd(r.high)}</td>
    <td>${tag(r.plan.status, r.plan.high != null ? 'amber' : '')}
    <div class=small>${e(triage(r))}</div></td></tr>`;
}
function boardHtml(plain) {
  const list = visibleRows(), sh = hurdle(bySlug['steakhouse-financial'] || {});
  const newer = R.intervalAudit.primary.newer;
  const notes = [F.tier, F.sector, F.chain, F.status,
    F.evidence && (F.evidence === 'sourced' ? 'Source-backed' : 'Category only'),
    F.gas && 'gas + carry ≤ $' + F.gas,
    F.q && 'search “' + F.q + '”'].filter(Boolean);
  let html = `<p class=eyebrow>01 / Launch valuation</p><h1>Token Launch Radar</h1>
    <p class=sub>Estimated cap if a token launches (sealed ${e(R.asOf)}). Not odds/FDV/rewards.</p>
    <section class=pills>${[
      [rows.length + ' / ' + R.ledger.length, 'Ranked / audited',
        'Includes all ' + R.watch + ' required watchlist rows'],
      [backedWatch + '/' + R.watch, 'Source-backed reviews',
        '<a href="#sourced">Reviewed watchlist rows</a>'],
      [err(R.nested[1]), 'Held-out median',
        'Starter ' + err(R.nested[2]) + ', n=' + R.recentN + ', train-only choice'],
      [newer.inside + '/' + newer.n, 'Band coverage', 'Separate check, target 80%'],
    ].map(([a, b, c]) => pill(a, b, c)).join('')}</section>`;
  if (plain && sh) html += `<section class=cover><b>Rank basis:</b> ${e(SPECS[R.selected])}
    conditional cap. <b>Before farming:</b> <a href="#p/steakhouse-financial">Steakhouse</a>
    must clear ${usd(sh[0])}–${usd(sh[1])} gas+carry; verify exit live.
    <a href="#p/veda">Veda</a> gas unknown, no threshold.
    <a href="#p/mezo-earn">Mezo Earn</a> launched: coverage only.</section>`;
  html += `<section class=panel><div class=panel-head><h2>Ranked opportunities</h2>
    ${tag('Conditional valuation', 'mint')}${tag('No rewards assumed')}
    <span class=spacer></span><a href="#ledger">Audit ledger</a>
    <span class=small>${holdCount} coverage-only · DefiLlama ${e(R.asOf)}</span>
    <a class=btn href="#early">Early signals</a></div>
    <form class=filters>
    <label>Search<input id=f-q type=search placeholder="Protocol, slug, chain" value="${e(F.q)}"></label>
    ${[['tier', 'Tier', ['Watchlist', 'Early'], 'All tiers'],
       ['sector', 'Sector', categories, 'All sectors'],
       ['chain', 'Chain', chains, 'All chains'],
       ['status', 'Plan status', ['Model only', 'Watch / no capital', 'Coverage hold'], 'All statuses'],
       ['evidence', 'Evidence', [['sourced', 'Source-backed'], ['category', 'Category only']], 'All evidence'],
       ['gas', 'Gas budget', [['5', '≤ $5'], ['15', '≤ $15'], ['30', '≤ $30']], 'Any budget'],
       ['sort', 'Sort', [['rank', 'Model rank'], ['low', 'Lower estimate'], ['tvl', 'TVL'],
         ['growth-desc', 'Growth, high first'], ['growth-asc', 'Growth, low first'],
         ['cost', 'Gas + carry cost']], 'Model rank']]
      .map(([key, label, values, all]) => sel('f-' + key, label, values, F[key], all)).join('')}
    <label>Reset<button type=button id=f-reset>Reset filters</button></label></form>
    <div class=resultline><span><b>${list.length} of ${rows.length} ranked protocols</b>
    ${notes.length ? ' · ' + e(notes.join(' · ')) : ''}</span>
    <span class=tray>${trayHtml()}</span>
    <button type=button id=csv>Download filtered CSV</button>
    <a href="#method">Model checks</a></div>`;
  html += list.length
    ? `<table><thead><tr><th>Pin</th><th>Model rank</th><th>Protocol / sector</th>
       <th class=num>TVL</th><th class=num>7d TVL %</th><th>Tracked</th>
       <th class=num>Launch cap · USD</th><th class=num>80% target band</th>
       <th>Plan / gas + carry</th></tr></thead><tbody>${list.map(rowHtml).join('')}</tbody></table>`
    : `<div class=empty>No ranked protocols match these filters.
       ${F.gas ? '<button type=button id=clear-gas>Clear the gas budget</button>' : ''}</div>`;
  return html + '</section>';
}
function downloadCsv() {
  const cell = v => {
    const s = v == null ? '' : String(v);
    return '"' + (/^[=+@-]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
  };
  const lines = [['Rank', 'Protocol', 'Slug', 'Tier', 'TVL USD', '7d change %', 'Implied cap',
    'Band low', 'Band high', 'Plan status', 'Exit evidence', 'Gas low', 'Gas high', 'Carry',
    'Threshold low', 'Threshold high', 'Launch evidence label', 'Evidence source URL',
    'Reviewed date'].map(cell).join(',')];
  for (const r of visibleRows()) {
    const ev = evOf(r), h = hurdle(r);
    lines.push([r.rank, r.name, r.slug, r.tier, r.tvl, r.growth, r.implied_value_usd,
      r.low, r.high, r.plan.status, r.plan.source ? 'Source-backed' : 'Category only',
      r.plan.fee && r.plan.fee[0], r.plan.fee && r.plan.fee[1], R.carry[r.slug].toFixed(4),
      h && h[0].toFixed(2), h && h[1].toFixed(2), ev && ev[0], ev && ev[2],
      ev && (ev[3] || R.launch.reviewed)].map(cell).join(','));
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], {type: 'text/csv'}));
  a.download = 'sounding-filtered.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}
function render(plain) {
  view.innerHTML = boardHtml(plain);
  const q = $('f-q'), again = () => render(plain);
  on(q, 'input', () => {
    F.q = q.value;
    const pos = q.selectionStart;
    again();
    const next = $('f-q');
    next.focus(); next.setSelectionRange(pos, pos);
  });
  for (const key of ['tier', 'sector', 'chain', 'status', 'evidence', 'gas', 'sort'])
    on($('f-' + key), 'change', ev => { F[key] = ev.target.value; again(); });
  on($('f-reset'), 'click', () => { F = blank(); again(); });
  if ($('clear-gas')) on($('clear-gas'), 'click', () => { F.gas = ''; again(); });
  on($('csv'), 'click', downloadCsv);
  view.querySelectorAll('.pin').forEach(b => on(b, 'change', () => {
    const slug = b.dataset.slug;
    pinned = b.checked ? [...pinned, slug].slice(0, 3) : pinned.filter(s => s !== slug);
    again();
    const next = view.querySelector(`.pin[data-slug="${slug}"]`);
    if (next) next.focus();
  }));
  if ($('clear-pins')) on($('clear-pins'), 'click', () => { pinned = []; again(); });
  if (focusSlug) {
    const link = view.querySelector(`a[data-detail="${focusSlug}"]`);
    focusSlug = null;
    if (link) link.focus();
  }
}
function receipt(r, cap, days) {
  const carry = cap * R.carryRate * days / 365;
  const h = r.plan.fee ? [r.plan.fee[0] + carry, r.plan.fee[1] + carry] : null;
  if (r.plan.tx === 0) return {hurdle: null, html:
    factor('Capital at risk', '$0', 'Read-only; no deposit modeled')
    + factor('Gas + carry hurdle', 'Not quoted', 'No capital, no threshold')};
  let html = factor(r.plan.chain + ' round-trip gas budget',
      r.plan.fee ? usd(r.plan.fee[0]) + ' – ' + usd(r.plan.fee[1]) : 'Unknown',
      r.plan.fee ? 'Scenario, not live quote' : 'No scenario range')
    + factor('Opportunity cost', usd(carry), '4%/yr on ' + exact(cap) + ' × ' + days + 'd')
    + factor('Gas + carry hurdle', h ? usd(h[0]) + ' – ' + usd(h[1]) : 'Not estimable',
      h ? 'Reward must clear this (modeled costs)' : 'Gas unknown; no threshold');
  if (h && cap > 0) html += factor('Hurdle as share of capital',
    (100 * h[0] / cap).toFixed(2) + '% – ' + (100 * h[1] / cap).toFixed(2) + '%');
  html += `<p class=small>No yield/rewards credited; excl. losses/slippage/non-gas fees.${
    r.plan.chain === 'Base' ? ' Base L1 data fees are gas, not bridge.' : ''}</p>`;
  return {hurdle: h, html};
}
function detailHtml(r) {
  const ev = evOf(r), s = R.rankStress.rows[r.slug] || [0, 0, 0, 0];
  const growthNote = r.growth == null ? 'No 7d change; neutral fallback'
    : r.growth < R.tvlChangeBounds[0] || r.growth > R.tvlChangeBounds[1]
      ? `Clipped to ${R.tvlChangeBounds[0]}%…+${R.tvlChangeBounds[1]}%`
      : 'Reported 7d change ' + pct(r.growth);
  const next = r.plan.hold ? 'Coverage only — do not farm'
    : r.plan.fee ? 'Verify live exit/rewards before depositing'
    : r.plan.tx > 0 ? 'Get live gas quote; stay on paper'
    : 'Read only; no deposit';
  let html = `<a href="#board">← Back to radar</a>
    <p class=eyebrow>02 / Dossier · Rank ${r.rank}</p><h1>${e(r.name)}</h1>
    <p class=sub>${e(r.category || 'Unclassified')} · ${e((r.chains || []).join(', ') || 'chain not specified')}
    ${tag(r.tier)}${r.plan.hold ? ' ' + tag('Existing asset documented', 'amber') : ''}</p>
    <section class=pills>${[
      [exact(r.implied_value_usd), 'Implied launch cap', 'Conditional cap, not price/FDV/payout'],
      [usd(r.low) + ' – ' + usd(r.high), '80% target band', 'P10–P90 residuals; coverage in Evidence'],
      [usd(r.tvl), 'Sealed TVL', '7d ' + pct(r.growth) + ' · tracked ' + ageFmt(r.age)],
      [r.plan.high != null ? usd(r.plan.high) : 'Not quoted', 'Modeled gas + carry, high end',
        r.plan.tx > 0 ? 'Scenario, not a fee quote' : 'Read-only plan'],
    ].map(([a, b, c]) => pill(a, b, c)).join('')}</section>`;
  if (ev) html += `<section class=panel><div class=panel-head><h2>Launch evidence</h2>
    ${tag(ev[0], 'amber')}</div><p>${e(ev[1])}</p>
    <p class=small>Source: <a href="${e(ev[2])}">${e(ev[2])}</a> · reviewed
    ${e(ev[3] || R.launch.reviewed)}. Not launch odds.</p></section>`;
  html += `<div class=grid2><section class=panel>
    <p class=eyebrow>Underwriting / Value</p><h2>What moves the estimate</h2>
    ${[['Size-curve baseline', exact(r.explain.size), 'TVL alone'],
       ['7d TVL factor', err(r.explain.growth), growthNote],
       ['Age factor', err(r.explain.age),
         R.selected >= 4 ? 'Age fitted' : 'Age not fitted; neutral'],
       ['Tracking start', R.tracking[r.slug] || 'Not reported', 'Not tokenless age'],
       ['Refit ranks, middle 80%', '#' + s[0] + ' – #' + s[1],
         R.rankStress.trials + ' refits'],
       ['Refit outcomes',
         `#1 in ${s[3]}, #2–10 in ${s[2] - s[3]}, outside top 10 in ${R.rankStress.trials - s[2]}`,
         'Stability, not odds']]
      .map(([a, b, c]) => factor(a, b, c)).join('')}`;
  if (r.slug === 'steakhouse-financial') html += `<p class=small>Scale caution: pooled fit
    over ${R.referenceCount} assets; only priced Risk Curator API3 ($11.8M TVL, DAO-wide
    token), far below Steakhouse.</p>`;
  html += `<h2>Closest priced comparables</h2>
    ${r.comps.map(c => factor(c.name, usd(c.cap),
      (c.category || 'Unclassified') + ' · TVL ' + usd(c.tvl))).join('')}
    </section><section class=panel id=action>
    <p class=eyebrow>Action / No reward assumed</p>
    <div class=panel-head><h2>${e(r.plan.route)}</h2>
    ${r.plan.exitModel ? '<button type=button id=rehearse>Rehearse exit</button>' : ''}</div>
    ${factor('Plan chain', r.plan.chain)}${factor('Main risk', r.plan.risk)}
    ${factor('Next action', next)}
    <div class=boxes>${[[exact(r.plan.cap), 'Test capital'],
      [r.plan.minutes + ' min', 'Max hands-on work'], [r.plan.days + ' days', 'Modeled hold'],
      [r.plan.high != null ? usd(r.plan.high) : 'Not quoted', 'Upper gas + carry']]
      .map(([a, b]) => box(a, b)).join('')}</div>
    ${receipt(r, r.plan.cap, r.plan.days).html}
    <ol class=steps>${r.farm_steps.map(step => {
      const at = step.lastIndexOf(' Cost:');
      return `<li>${e(at > 0 ? step.slice(0, at) : step)}
        ${at > 0 ? `<span class=meta>${e(step.slice(at + 1))}</span>` : ''}</li>`;
    }).join('')}</ol>
    <p class=small>${r.plan.source ? 'Source: ' + e(r.plan.source)
      : 'Category plan only; no source-backed review.'}</p>
    ${r.plan.timing ? `<p class=small>Timing: ${e(r.plan.timing)}</p>` : ''}
    <p class="small warn">Eligibility unverified; steps guarantee nothing.</p></section></div>`;
  if (r.plan.exitModel === 'morpho-v2') html += exitPanelHtml();
  if (r.slug === 'veda') html += queuePanelHtml();
  return html;
}
const exitPanelHtml = () => `<section class=panel id=exit-panel>
  <p class=eyebrow>Exit rehearsal</p><h2>Preview withdrawal first</h2>
  <p class=small>Paper only. Preview live payout/remainder/fees before signing.</p>
  <form class=filters>
  <label>Scenario<select id=x-mode><option value=direct>Full direct exit</option>
  <option value=available>In-kind available</option>
  <option value=unavailable>In-kind unavailable</option></select></label>
  <label>Request amount $<input id=x-request type=number min=0 value=100></label>
  <label>Direct wallet estimate $<input id=x-direct type=number min=0 value=100></label>
  <label>Gross market capacity $<input id=x-capacity type=number min=0 value=8000 disabled></label>
  <label>In-kind fee %<input id=x-fee type=number min=0 step=0.1 value=0.5 disabled></label>
  </form><div id=x-out></div>
  <details><summary>What this rehearsal leaves out</summary>
  <p>L1 receipt leg not modeled: Base USDC ≠ Ethereum receipt. 2026-12-05 Base delay case:
  L1 ETA unknown; fixture, not live; bridge fees excluded.</p></details>
  <p class="small warn">Lending position ≠ cash. Exit needs liquidity; unredeemed stays in
  vault; capacity may include penalty; docs ≠ live fees.</p></section>`;
function wireExit() {
  const mode = $('x-mode');
  if (!mode) return;
  const ids = ['x-request', 'x-direct', 'x-capacity', 'x-fee'];
  const presets = {direct: [100, 100, 8000, 0.5], available: [10000, 2000, 8000, 0.5],
    unavailable: [100, 35, 8000, 0.5]};
  const update = () => {
    const v = ids.map(id => Number($(id).value));
    const out = window.exitScenario({mode: mode.value, request: v[0], direct: v[1],
      capacity: v[2], feePct: v[3]});
    $('x-out').innerHTML = boxes([['Base wallet proceeds', exact(out.wallet)],
      ['Direct lending position', exact(out.market)], ['Still in vault', exact(out.vault)],
      ['Modeled fee', exact(out.fee)]]) + `<p>${e(out.status)}</p>`;
  };
  on(mode, 'change', () => {
    ids.forEach((id, i) => $(id).value = presets[mode.value][i]);
    $('x-capacity').disabled = $('x-fee').disabled = mode.value !== 'available';
    update();
  });
  ids.forEach(id => on($(id), 'input', update));
  update();
  if ($('rehearse')) on($('rehearse'), 'click',
    () => $('exit-panel').scrollIntoView({behavior: 'smooth'}));
}
const queuePanelHtml = () => `<section class=panel><p class=eyebrow>Queue rehearsal</p>
  <h2>Queued is not paid</h2>
  <p class=small>Paper: 100 shares, 24h maturity, 12h solve. Settings vary; no quote.</p>
  <form class=filters><label>Queue state<select id=q-state>
  <option value=pending>Pending</option><option value=eligible>Eligible</option>
  <option value=expired>Expired</option><option value=cancelled>Cancelled</option>
  <option value=filled>Filled instead</option></select></label></form>
  <div id=q-out></div></section>`;
function wireQueue() {
  const selEl = $('q-state');
  if (!selEl) return;
  const update = () => {
    const f = window.queueFixture(selEl.value);
    $('q-out').innerHTML = boxes([['Shares in queue', f.queued],
      ['Shares returned', f.returned], ['Output assets in wallet', f.wallet],
      ['Fixture hour', f.hour]]) + `<p>${e(f.status)}</p>`;
  };
  on(selEl, 'change', update);
  update();
}
function ledgerRowsHtml(q, status) {
  const list = R.ledger.filter(x => (!status || x.lane === status)
    && (!q || (x.name + ' ' + x.slug).toLowerCase().includes(q)));
  if (!list.length) return '<div class=empty>No protocols match this audit filter.</div>';
  return `<table><thead><tr><th>Protocol</th><th>Status</th><th>Evidence or rule</th>
    <th class=num>TVL</th></tr></thead><tbody>${list.map(x => `<tr>
    <td>${bySlug[x.slug] ? `<a href="#p/${e(x.slug)}" data-detail="${e(x.slug)}"><b>${e(x.name)}</b></a>` : `<b>${e(x.name)}</b>`}
    <div class=small>${e(x.slug)} · ${e(x.category || 'Unclassified')}</div></td>
    <td>${tag(x.lane, x.lane === 'Ranked' ? 'mint' : x.lane === 'Uncertain' ? 'amber' : '')}</td>
    <td>${e(x.reason)}${x.context ? `<div class=small>${e(x.context.heading)}</div>` : ''}</td>
    <td class=num>${usd(x.tvl)}</td></tr>`).join('')}</tbody></table>`;
}
function ledgerHtml() {
  const lanes = ['Ranked', 'Recorded token', 'Excluded', 'Uncertain'];
  const early = rows.filter(r => r.tier === 'Early').length;
  const held = R.ledger.filter(x => x.lane === 'Uncertain' && x.tvl >= R.floor).length;
  return `<p class=eyebrow>03 / Data provenance</p><h1>Universe audit</h1>
    <p class=sub>One status per protocol + deciding rule. Watchlist overrides heuristics.</p>
    <section class=pills>${lanes.map(lane =>
      pill(String(R.tallies[lane] || 0), lane, 'of ' + R.ledger.length + ' audited')).join('')}</section>
    <section class=cover><b>${R.watch} required</b> + <b>${early} below-floor</b> = board.
    <b>${held}</b> at/above ${usd(R.floor)} held uncertain: parent links missing.</section>
    <div class=cards>${R.ledger.filter(x => x.context).map(x => `<section class=panel>
      <p class=eyebrow>${e(x.lane)}</p><h2>${e(x.name)}</h2>
      <p><b>${e(x.context.heading)}</b></p><p class=small>${e(x.context.text)}</p>
      <p class=small>Source: ${e(x.context.source)}</p></section>`).join('')}</div>
    <section class=panel><div class=panel-head><h2>All protocols</h2></div>
    <form class=filters><label>Search<input id=l-q type=search placeholder="Protocol or slug"></label>
    ${sel('l-status', 'Status', lanes, '', 'All statuses')}</form>
    <div id="l-table">${ledgerRowsHtml('', '')}</div></section>`;
}
function methodHtml() {
  const v = Object.fromEntries(R.validation.map(x => [x.k, x]));
  const cell = (median, tail) => `<td class=num><b>${err(median)}</b>
    <div class=small>p90 ${err(tail)}</div></td>`;
  const pairLine = (label, split) => {
    const fmt = c => `${c[0]} right, ${c[1]} reversed, ${c[2]} tied`;
    return factor(label, fmt(split.selected),
      'Starter: ' + fmt(split.starter) + ' · observed ties ' + split.observedTies);
  };
  const bandRow = (label, key) => {
    const s = R.intervalAudit.primary[key], r = R.intervalAudit.reference[key];
    return `<tr><td>${e(label)}</td><td class=num>${s.inside}/${s.n}</td>
      <td class=num>${s.below} below, ${s.above} above</td>
      <td class=num>${err(s.width)}<div class=small>score ${s.score.toFixed(2)}</div></td>
      <td class=num>${r.inside}/${r.n}</td>
      <td class=num>${err(r.width)}<div class=small>score ${r.score.toFixed(2)}</div></td></tr>`;
  };
  const newer = R.intervalAudit.primary.newer;
  const wins = w => `${w[0]} wins, ${w[1]} ties, ${w[2]} losses`;
  return `<p class=eyebrow>04 / Validation</p><h1>Model &amp; evidence</h1>
    <p class=sub>Robust log-cap model, checked three ways.</p>
    <section class=panel><div class=panel-head><h2>Model selection checks</h2></div>
    <p class=small>Median error, p90 beneath. Selection tests, not blind forecast.</p>
    <table><thead><tr><th>Specification</th><th class=num>Slug hash 5-fold</th>
    <th class=num>Newer tracking cohort</th><th class=num>Leave sector out</th></tr></thead>
    <tbody>${R.validation.map(x => `<tr><td><b>${e(SPECS[x.k])}</b>
      ${x.k === R.selected ? tag('Selected', 'mint') : ''}</td>
      ${cell(x.random, x.tail)}${cell(x.recent, x.recentTail)}${cell(x.group, x.groupTail)}</tr>`).join('')}
    </tbody></table>
    <p class=small>${R.referenceCount} peers, ${R.datedN} dated, ${R.recentN} newer. Snapshot
    caps ≠ launch prices. Change clipped ${R.tvlChangeBounds[0]}%…+${R.tvlChangeBounds[1]}%
    (${R.clippedChanges} rows). Larger spec only if hash+newer improve, sector giveback ≤8%.
    Band: P10–P90 residuals. Rank stability: ${R.rankStress.trials} refits resample
    ${R.rankStress.groups} asset groups, candidates fixed — not price risk.</p></section>
    <section class=panel><h2>Ordering / error</h2>
    ${factor('Absolute error vs starter, hash folds', wins(R.errorWins.hash))}
    ${factor('Absolute error vs starter, newer cohort', wins(R.errorWins.newer))}
    ${pairLine('Pair order, hash folds pooled', R.pairs.hash)}
    ${pairLine('Pair order, newer cohort', R.pairs.newer)}</section>
    <section class=panel><h2>Tracking age?</h2>
    ${factor('TVL + change (k=3)', err(v[3].random) + ' hash · ' + err(v[3].recent) + ' newer')}
    ${factor('TVL + change + age (k=4)', err(v[4].random) + ' hash · ' + err(v[4].recent) + ' newer')}
    <p class=small>Age ${R.selected >= 4 ? 'fitted' : 'not fitted'}. Tracking missing for
    ${rows.filter(r => !R.tracking[r.slug]).length} rows; tracking ≠ tokenless age (Obol
    traded 181d before tracking).</p></section>
    <section class=panel><h2>Band coverage by split</h2>
    <table><thead><tr><th>Split</th><th class=num>Signed coverage</th>
    <th class=num>Misses</th><th class=num>Signed width / score</th>
    <th class=num>Symmetric coverage</th><th class=num>Symmetric width / score</th></tr></thead>
    <tbody>${bandRow('Five outer asset folds', 'hash')}
    ${bandRow('Newer tracking cohort', 'newer')}
    ${bandRow('Entire sectors left out', 'sector')}</tbody></table>
    <p class=small>${newer.missesOutsideTVL} newer misses outside training TVL;
    ${R.intervalAudit.assetGroups} asset groups. Width=median upper/lower; score rewards
    narrow bands, penalises miss distance.</p>
    <details><summary>Newer-cohort misses, largest first</summary>
    ${R.intervalAudit.misses.map(m => factor(m[0],
      err(Math.abs(m[1])) + (m[1] < 0 ? ' below lower bound' : ' above upper bound'))).join('')}
    </details></section>
    <section class=panel><h2>Board integrity</h2>
    ${factor('Ledger / ranked / watchlist',
      R.ledger.length + ' / ' + rows.length + ' / '
      + rows.filter(r => r.tier === 'Watchlist').length + ' of ' + R.watch)}
    <p class=small>Matches board.json. Digest: <code>${e(R.digest)}</code></p>
    <p class=small>Snapshot ${e(R.asOf)}; no launch/eligibility/reward forecast.</p></section>`;
}
function compareHtml(slugs) {
  const picked = [...new Set(slugs)].filter(s => bySlug[s]).slice(0, 3);
  let html = `<a href="#board">← Back to radar</a>
    <p class=eyebrow>05 / Compare</p><h1>Compare launch cases</h1>`;
  if (picked.length < 2) return html + `<section class=panel><p>Pin 2–3 radar rows to
    compare value, band, and exit path.</p></section>`;
  const list = picked.map(s => bySlug[s]);
  const lo = Math.max(...list.map(r => r.low)), hi = Math.min(...list.map(r => r.high));
  html += `<p class=sub>${lo <= hi
      ? `80% bands overlap ${usd(lo)}–${usd(hi)}; not a rank test.`
      : '80% bands do not overlap; still not a rank test.'}</p>
    <form class=filters>${sel('c-budget', 'Cost budget',
      [['default', 'Plan defaults'], ['250/14', '$250 · 14 days'], ['1000/14', '$1,000 · 14 days'],
       ['1000/30', '$1,000 · 30 days'], ['2500/30', '$2,500 · 30 days']], budget, 'Plan defaults')}
    </form><p class=small>Assumed capital/hold, not settlement.</p>`;
  const cards = list.map(r => {
    let cap = r.plan.cap, days = r.plan.days;
    if (budget !== 'default') [cap, days] = budget.split('/').map(Number);
    const rec = receipt(r, cap, days);
    return {r, hurdle: rec.hurdle, html: `<section class=panel>
      <p class=eyebrow>Rank ${r.rank} · ${e(r.tier)}</p>
      <h2><a href="#p/${e(r.slug)}" data-detail="${e(r.slug)}">${e(r.name)}</a></h2>
      ${factor('Conditional value', exact(r.implied_value_usd))}
      ${factor('Target band', usd(r.low) + ' – ' + usd(r.high))}
      ${factor('TVL · 7d change', usd(r.tvl) + ' · ' + pct(r.growth))}
      ${rec.html}${factor('Plan effort', r.plan.minutes + ' min max')}
      ${factor('Path checked', r.plan.source ? 'Documented route' : 'Category only')}
      ${r.plan.timing ? factor('Timing', r.plan.timing) : ''}
      <p>${tag(r.plan.status, r.plan.high != null ? 'amber' : '')}
      <span class=small>${e(r.plan.route)}</span></p>
      <p class=small>Risk: ${e(r.plan.risk)}</p>
      <a href="#p/${e(r.slug)}" data-detail="${e(r.slug)}">Inspect exit steps</a></section>`};
  });
  const leader = cards.find(c => c.hurdle
    && cards.every(o => o === c || (o.hurdle && c.hurdle[1] < o.hurdle[0])));
  const orderLine = list.some(r => !r.plan.source)
    ? 'Verify exits first: category plan present.'
    : cards.some(c => !c.hurdle)
      ? 'Missing cost data; no order quoted.'
      : leader ? leader.r.name + ' has lower gas + carry here.'
      : 'No clear lead: ranges overlap.';
  return html + `<section class=cover><b>Cost order:</b> ${e(orderLine)}</section>
    <div class=cards>${cards.map(c => c.html).join('')}</div>`;
}
function wireBudget(slugs) {
  const selEl = $('c-budget');
  if (!selEl) return;
  on(selEl, 'change', () => {
    budget = selEl.value;
    view.innerHTML = compareHtml(slugs);
    wireBudget(slugs);
    $('c-budget').focus();
  });
}
function router() {
  const parts = location.hash.replace(/^#/, '').split('/').filter(Boolean);
  const route = parts[0] || 'board';
  const navKey = route === 'ledger' ? 'ledger' : route === 'method' ? 'method' : 'board';
  document.querySelectorAll('[data-nav]').forEach(a =>
    a.getAttribute('data-nav') === navKey
      ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (route === 'board') return render(true);
  if (route === 'early' || route === 'sourced') {
    F = route === 'early'
      ? {...blank(), tier: 'Early', status: 'Model only', gas: '5'}
      : {...blank(), tier: 'Watchlist', evidence: 'sourced'};
    return render(false);
  }
  if (route === 'p' && bySlug[parts[1]]) {
    focusSlug = parts[1];
    view.innerHTML = detailHtml(bySlug[parts[1]]);
    wireExit(); wireQueue();
    window.scrollTo(0, 0);
    return;
  }
  if (route === 'ledger') {
    view.innerHTML = ledgerHtml();
    const q = $('l-q'), status = $('l-status');
    const update = () => $('l-table').innerHTML =
      ledgerRowsHtml(q.value.trim().toLowerCase(), status.value);
    on(q, 'input', update);
    on(status, 'change', update);
    return;
  }
  if (route === 'method') { view.innerHTML = methodHtml(); return; }
  if (route === 'compare') {
    const slugs = parts.slice(1);
    if (slugs[0]) focusSlug = slugs[0];
    view.innerHTML = compareHtml(slugs);
    wireBudget(slugs);
    return;
  }
  render(true);
}
window.addEventListener('hashchange', router);
router();
