// Sounding Radar: rank pre-token protocols by the market cap the sealed
// snapshot implies if a token launched, with a costed exit rehearsal per row.
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {NON_COMPARABLE, CHANGE_BOUNDS, ageDays, assetId, calibrate, comparablesOf,
  datedSorted, explain, intervalAudit, neighbors, pairAudit, predictLog,
  rankStress} from './lib/valuation.mjs';
import {CARRY_RATE, buildPlan, modeledCarry} from './lib/farm.mjs';
import {validateBoard} from './lib/board-shape.mjs';
import {buildDossier} from './vendor/makefun-board.ts';

process.umask(0o022);
const root = import.meta.dirname;
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
function snapshotPath(): string {
  const given = flag('--input') || process.env.MAKEFUN_INPUT_DIR || '/input/snapshot.json';
  if (given.endsWith('.json')) return given;
  return join(given, 'snapshot.json');
}
const outDir = flag('--output') || process.env.MAKEFUN_OUTPUT_DIR || '/output';
const preview = args.includes('--preview');
const EXPECTED_SHA = '42a71213519479f3a180cc5010cbbf6bd18a2447fa0ad29e4c5122b6c9184393';
const sha256 = (data: any) => createHash('sha256').update(data).digest('hex');
const bucket = (slug: string) => parseInt(sha256(slug).slice(0, 8), 16) % 5;
const clampUsd = (v: number) => Math.min(1e14, Math.max(1, Math.round(v)));

const raw = readFileSync(snapshotPath());
const digest = sha256(raw);
if (digest !== EXPECTED_SHA)
  throw new Error(`Snapshot sha256 mismatch: got ${digest}, expected ${EXPECTED_SHA}`);
const snap = JSON.parse(raw.toString('utf8'));
const protocols = snap.protocols, watchlist: string[] = snap.watchlist;
const slugs = new Set<string>();
for (const p of protocols) {
  if (slugs.has(p.slug)) throw new Error('Duplicate slug: ' + p.slug);
  slugs.add(p.slug);
}
for (const s of watchlist)
  if (!slugs.has(s)) throw new Error('Watchlist slug missing from protocols: ' + s);
const watch = new Set(watchlist);

// Classification: one lane and one stated reason for every protocol, applied
// in a fixed order so the audit ledger can be replayed rule by rule.
const CONTEXT: Record<string, any> = {
  'usdd': {heading: 'Required coverage, existing product asset',
    text: 'USDD documentation describes an existing stablecoin, so this is not a fresh launch candidate. The sealed watchlist placement is preserved for coverage, and the entry carries a no-capital coverage hold.',
    source: 'USDD docs, core features, reviewed 2026-12-07'},
  'sentora-curator': {heading: 'Current product family, historical parent unknown',
    text: 'DefiLlama now groups Sentora Curator under Sentora, but that does not establish the sealed parent field or show that a parent token trades.',
    source: 'DefiLlama Sentora profile, reviewed 2026-12-08'},
  'polymarket-international': {heading: 'Unranked, read-only identity review',
    text: 'This protocol sits off the sealed watchlist. Official documentation distinguishes settlement collateral and outcome positions from a new protocol token; that is not evidence of a launch, and no wagering workflow is provided.',
    source: 'Polymarket docs, reviewed 2026-12-07'},
};
const DERIVATIVE = /\b(wrapped|staked|staking|restaked|bridged)\b/i;
const VERSION = / (?:v\d+(?:\.\d+)?|\d+\.\d+)$/i;
const EXCHANGE = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
function classify(p: any) {
  if (watch.has(p.slug)) return ['Ranked', 'Watchlist'];
  if (p.symbol || p.gecko_id || p.mcap_usd > 0)
    return ['Recorded token', 'Token identifier or positive market cap is already recorded'];
  if (NON_COMPARABLE.has(p.category)) return ['Excluded', p.category];
  if (DERIVATIVE.test(p.name) || VERSION.test(p.name))
    return ['Excluded', 'Name carries a derivative or version marker'];
  if (EXCHANGE.test(p.name)) return ['Excluded', 'Name is linked to an exchange'];
  if (p.tvl_usd >= snap.floor_usd)
    return ['Uncertain', 'At or above the floor but off the watchlist; parent field unavailable in the sealed snapshot'];
  if (p.category == null)
    return ['Uncertain', 'No category recorded, so product lineage cannot be assessed'];
  return ['Ranked', 'Early'];
}
const ledger: any[] = [], tallies: Record<string, number> = {};
let offListHold = 0;
for (const p of protocols) {
  const [lane, reason] = classify(p);
  tallies[lane] = (tallies[lane] || 0) + 1;
  if (lane === 'Uncertain' && p.tvl_usd >= snap.floor_usd && !watch.has(p.slug)) offListHold++;
  ledger.push({name: p.name, slug: p.slug, lane, reason, tvl: p.tvl_usd,
    category: p.category, context: CONTEXT[p.slug] || null});
}

// Valuation, then the honesty checks that reuse only training-side data.
const comps = comparablesOf(protocols);
const cal = calibrate(comps, snap.as_of, bucket);
const dated = datedSorted(comps);
const holdout = dated.slice(dated.length - cal.recentN);
const holdoutAssets = new Set(holdout.map(assetId));
const nestedTrain = dated.slice(0, dated.length - cal.recentN)
  .filter(p => !holdoutAssets.has(assetId(p)));
const nestedCal = calibrate(nestedTrain, snap.as_of, bucket);
const heldError = (k: number) => {
  const beta = k === nestedCal.selected ? nestedCal.beta : null;
  const residuals = holdout.map(p => Math.abs(Math.log(p.mcap_usd)
    - predictLog(k, beta, p, snap.as_of))).sort((a, b) => a - b);
  const mid = residuals.length >> 1;
  const med = residuals.length % 2 ? residuals[mid]
    : (residuals[mid - 1] + residuals[mid]) / 2;
  return Math.round(Math.exp(med) * 1000) / 1000;
};
const nested = [nestedCal.selected, heldError(nestedCal.selected), heldError(0)];
const audit = intervalAudit(comps, snap.as_of, bucket, cal.selected);
const {pairs, errorWins} = pairAudit(comps, cal, bucket);

// Board rows: ranked protocols only, valued by the selected specification.
const ranked = protocols.filter((p: any) => watch.has(p.slug) || classify(p)[0] === 'Ranked');
const rows = ranked.map((p: any) => {
  const value = Math.exp(predictLog(cal.selected, cal.beta, p, snap.as_of));
  const {plan, steps} = buildPlan(p);
  return {rank: 0, slug: p.slug, name: p.name,
    tier: watch.has(p.slug) ? 'Watchlist' : 'Early', category: p.category,
    chains: p.chains, tvl: p.tvl_usd, growth: p.change_7d,
    age: ageDays(p, snap.as_of), implied_value_usd: clampUsd(value),
    low: clampUsd(value * Math.exp(cal.band[0])),
    high: clampUsd(value * Math.exp(cal.band[1])),
    explain: explain(p, snap.as_of, cal.selected, cal.beta),
    comps: neighbors(p, comps, snap.as_of), plan, farm_steps: steps};
}).sort((a: any, b: any) => b.implied_value_usd - a.implied_value_usd
  || (a.slug < b.slug ? -1 : 1));
rows.forEach((row: any, i: number) => row.rank = i + 1);
validateBoard(rows, watchlist);
const bySlug = new Map(protocols.map((p: any) => [p.slug, p]));
const stress = rankStress(comps, rows.map((r: any) => bySlug.get(r.slug)),
  snap.as_of, cal.selected);
const tracking: Record<string, string> = {};
for (const r of rows) if (bySlug.get(r.slug).listed_at) tracking[r.slug] = bySlug.get(r.slug).listed_at;
const clipped = rows.filter((r: any) => r.growth != null
  && (r.growth < CHANGE_BOUNDS[0] || r.growth > CHANGE_BOUNDS[1])).length;
const carry: Record<string, number> = {};
for (const r of rows) carry[r.slug] = modeledCarry(r.plan.cap, r.plan.days);
const launch = JSON.parse(readFileSync(join(root, 'lib', 'launch-review.json'), 'utf8'));

const boardText = JSON.stringify({rows}) + '\n';
const boardSha = sha256(boardText);
const documented = rows.filter((r: any) => r.plan.source);
const costScenarios = {
  carry_rate: CARRY_RATE,
  gas_and_carry: rows.filter((r: any) => r.plan.fee).length,
  gas_unknown: rows.filter((r: any) => r.plan.tx > 0 && !r.plan.fee).length,
  no_capital: rows.filter((r: any) => r.plan.tx === 0).length,
};
const k4 = cal.validation.find((v: any) => v.k === 4);
const summary: Record<string, any> = {
  snapshot_date: snap.as_of,
  snapshot_sha256: digest,
  universe_total: protocols.length,
  classification: tallies,
  off_list_at_or_above_floor_on_hold: offListHold,
  ranked: rows.length,
  watchlist_covered: rows.filter((r: any) => r.tier === 'Watchlist').length,
  launch_review: [launch.reviewed ?? launch.reviewedDate ?? null,
    Object.keys(launch.rows || {}).length],
  watchlist_total: watchlist.length,
  documented_routes: documented.length,
  documented_watchlist_routes: documented.filter((r: any) => r.tier === 'Watchlist').length,
  tvl_change: {bounds: CHANGE_BOUNDS, clipped_ranked: clipped},
  board_sha256: boardSha,
  valuation_proxy: 'Snapshot peer cap, not launch price',
  fit_count: comps.length,
  cost_scenarios: costScenarios,
  pair_order: pairs,
  abs_error_vs_starter_win_tie_loss: errorWins,
  rank_resampling: {trials: stress.trials, asset_groups: stress.groups,
    leaders: rows.slice(0, 5).map((r: any) => [r.slug, ...stress.rows[r.slug]])},
  tracking_age: {selected: cal.selected === 4,
    missing_universe: protocols.filter((p: any) => !p.listed_at).length,
    missing_watchlist: watchlist.filter(s => !bySlug.get(s).listed_at).length,
    newer_error_with_age: k4.recent},
  newer_nested: nested,
  interval_audit_newer: audit.primary.newer,
  largest_newer_miss: audit.misses[0] || null,
  limitations: [
    'No launch odds/eligibility/rewards forecast.',
    'No live route quotes; gas+carry are scenarios.',
    'Uncertain coverage limited by sealed fields.',
  ],
};

// Write outputs. Dashboard scripts are trimmed (comments, indentation, and
// blank lines removed) so the dossier text budget is spent on substance.
mkdirSync(join(outDir, 'dashboard'), {recursive: true});
writeFileSync(join(outDir, 'board.json'), boardText);
const trim = (text: string) => text.split('\n')
  .filter(line => !/^\s*\/\//.test(line))
  .map(line => line.replace(/^ +/, ''))
  .filter(line => line.trim() !== '').join('\n') + '\n';
for (const name of ['index.html', 'app.css'])
  copyFileSync(join(root, 'dashboard', name), join(outDir, 'dashboard', name));
for (const name of ['app.js', 'exit-model.js'])
  writeFileSync(join(outDir, 'dashboard', name),
    trim(readFileSync(join(root, 'dashboard', name), 'utf8')));
for (const name of ['valuation.mjs', 'farm.mjs'])
  writeFileSync(join(outDir, 'dashboard', name),
    trim(readFileSync(join(root, 'lib', name), 'utf8')));
writeFileSync(join(outDir, 'dashboard', 'audit-summary.json'),
  '{\n' + Object.entries(summary)
    .map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')
  + '\n}\n');
const json = (v: any) => JSON.stringify(v).replace(/</g, '\\u003c');
const radar = {nested, tvlChangeBounds: CHANGE_BOUNDS, clippedChanges: clipped,
  carryRate: CARRY_RATE, validation: cal.validation, pairs, errorWins,
  intervalAudit: audit, selected: cal.selected, recentN: cal.recentN,
  datedN: cal.datedN, coefficients: cal.beta, digest: boardSha, tallies,
  asOf: snap.as_of, watch: watchlist.length, floor: snap.floor_usd,
  referenceCount: comps.length};
const dataLines = ['window.RADAR=' + json(radar) + ';',
  'window.RADAR.rows=' + json(rows) + ';',
  'window.RADAR.ledger=' + json(ledger) + ';',
  'window.RADAR.tracking=' + json(tracking) + ';',
  'window.RADAR.rankStress=' + json(stress) + ';',
  'window.RADAR.carry=' + json(carry) + ';',
  'window.RADAR.launch=' + json(launch) + ';'];
writeFileSync(join(outDir, 'dashboard', 'z-data.js'), dataLines.join('\n') + '\n');
if (!preview) {
  mkdirSync(join(outDir, 'screenshots'), {recursive: true});
  for (const name of ['1-board.jpg', '2-detail.jpg', '3-filtered.jpg'])
    copyFileSync(join(root, 'screenshots', name), join(outDir, 'screenshots', name));
  writeFileSync(join(outDir, 'dossier.json'),
    buildDossier(outDir, {text_max_bytes: 65536}));
}
console.log(`Sounding Radar: ${rows.length} ranked, watchlist `
  + `${summary.watchlist_covered}/${watchlist.length}, audited ${protocols.length}, `
  + `board sha256 ${boardSha}`);
