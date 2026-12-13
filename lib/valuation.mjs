// Conditional launch-cap valuation: a robust log-cap curve fitted to priced
// peers in the sealed snapshot. It estimates scale if a token existed; it
// says nothing about launch odds, rewards, or a future trading price.
export const NON_COMPARABLE = new Set(['CEX', 'Bridge', 'Canonical Bridge',
  'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
export const CHANGE_BOUNDS = [-60, 120];
export const MODEL_SIZES = [0, 2, 3, 4];
const {log, exp, abs, floor, ceil, min, max, log1p} = Math;
export const ageDays = (p, asOf) => !p.listed_at ? null : max(0,
  floor((Date.parse(asOf) - Date.parse(p.listed_at)) / 86400000));
export const clippedChange = p => p.change_7d == null ? 0
  : min(120, max(-60, p.change_7d));
export const growthInput = p => clippedChange(p) / 100;
export const features = (p, asOf) => [1, log(max(1, p.tvl_usd)) - 18,
  growthInput(p), log1p(ageDays(p, asOf) ?? 365) / 6];
const asc = v => [...v].sort((a, b) => a - b);
export function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const at = q * (sorted.length - 1), lo = floor(at);
  return sorted[lo] + (sorted[ceil(at)] - sorted[lo]) * (at - lo);
}
export const median = v => quantile(asc(v), 0.5);
const errFactor = (res, q) => exp(quantile(asc(res.map(abs)), q));
export const comparablesOf = ps => ps.filter(p => p.mcap_usd > 0 && !NON_COMPARABLE.has(p.category));
export const assetId = p => p.gecko_id ? 'asset:' + String(p.gecko_id).toLowerCase() : 'slug:' + p.slug;
export const datedSorted = cs => cs.filter(p => p.listed_at).sort((a, b) =>
  a.listed_at < b.listed_at ? -1 : a.listed_at > b.listed_at ? 1 : a.slug < b.slug ? -1 : 1);
const catOf = p => p.category ?? 'Unclassified';
const logCap = p => log(p.mcap_usd);

// Solve A x = b by Gauss-Jordan elimination with partial pivoting.
function solve(a, b) {
  const n = b.length, m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (abs(m[r][col]) > abs(m[piv][col])) piv = r;
    [m[col], m[piv]] = [m[piv], m[col]];
    const d = m[col][col] || 1e-12;
    for (let j = col; j <= n; j++) m[col][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col];
      for (let j = col; j <= n; j++) m[r][j] -= f * m[col][j];
    }
  }
  return m.map(row => row[n]);
}
// Huber IRLS: downweight peers whose log cap sits far from the curve, so a
// few outsized tokens cannot drag the whole scale estimate with them.
export function fitBeta(k, train, asOf) {
  if (k === 0) return null;
  const x = train.map(p => features(p, asOf).slice(0, k)), y = train.map(logCap);
  let w = train.map(() => 1), beta = new Array(k).fill(0);
  for (let iter = 0; iter < 20; iter++) {
    const a = Array.from({length: k}, () => new Array(k).fill(0)), b = new Array(k).fill(0);
    train.forEach((_, i) => {
      for (let r = 0; r < k; r++) {
        b[r] += w[i] * x[i][r] * y[i];
        for (let c = 0; c < k; c++) a[r][c] += w[i] * x[i][r] * x[i][c];
      }
    });
    for (let r = 0; r < k; r++) a[r][r] += 1e-8;
    beta = solve(a, b);
    const err = y.map((v, i) => abs(v - x[i].reduce((s, f, j) => s + f * beta[j], 0)));
    const t = 1.345 * max(0.1, 1.4826 * median(err));
    w = err.map(v => min(1, t / max(v, 1e-12)));
  }
  return beta;
}
export function predictLog(k, beta, p, asOf) {
  if (k === 0) return log(0.25 * max(1, p.tvl_usd)
    * (1 + 0.5 * growthInput(p))
    * (0.6 + 0.4 * min(1095, ageDays(p, asOf) ?? 365) / 1095));
  return features(p, asOf).slice(0, k).reduce((s, v, i) => s + v * beta[i], 0);
}
const residuals = (k, train, test, asOf) => {
  const beta = fitBeta(k, train, asOf);
  return test.map(p => logCap(p) - predictLog(k, beta, p, asOf));
};

// Score each model size three ways: slug-hash folds, a newer tracking cohort,
// and leaving whole sectors out. A larger model is adopted only when it
// improves both hash and newer medians without giving back over 8% on sectors.
export function calibrate(cs, asOf, bucket) {
  if (cs.length < 20) throw new Error('Too few priced comparables: ' + cs.length);
  const dated = datedSorted(cs), cut = floor(dated.length * 0.7);
  const rTrain = dated.slice(0, cut), recentTest = dated.slice(cut);
  const validation = [], cvRes = {}, cvPred = {}, recentPred = {};
  for (const k of MODEL_SIZES) {
    const pooled = [];
    for (let fold = 0; fold < 5; fold++) {
      const beta = fitBeta(k, cs.filter(p => bucket(p.slug) !== fold), asOf);
      for (const p of cs.filter(p => bucket(p.slug) === fold)) {
        const pred = predictLog(k, beta, p, asOf);
        pooled.push(logCap(p) - pred);
        (cvPred[p.slug] ??= {})[k] = pred;
      }
    }
    const rBeta = fitBeta(k, rTrain, asOf);
    const recent = recentTest.map(p => {
      const pred = predictLog(k, rBeta, p, asOf);
      (recentPred[p.slug] ??= {})[k] = pred;
      return logCap(p) - pred;
    });
    const group = [];
    for (const cat of new Set(cs.map(catOf))) {
      const train = cs.filter(p => catOf(p) !== cat);
      if (train.length) group.push(...residuals(k, train, cs.filter(p => catOf(p) === cat), asOf));
    }
    cvRes[k] = pooled;
    validation.push({k, random: errFactor(pooled, 0.5), recent: errFactor(recent, 0.5),
      group: errFactor(group, 0.5), tail: errFactor(pooled, 0.9),
      recentTail: errFactor(recent, 0.9), groupTail: errFactor(group, 0.9)});
  }
  let selected = 2;
  for (const k of [3, 4]) {
    const cur = validation.find(v => v.k === selected), next = validation.find(v => v.k === k);
    if (next.random < cur.random && next.recent < cur.recent && next.group <= 1.08 * cur.group)
      selected = k;
  }
  const sorted = asc(cvRes[selected]);
  return {validation, selected, beta: fitBeta(selected, cs, asOf),
    band: [quantile(sorted, 0.1), quantile(sorted, 0.9)], datedN: dated.length,
    recentN: recentTest.length, cvPred, recentPred, recentTest};
}
export function explain(p, asOf, k, beta) {
  const f = features(p, asOf);
  return {size: exp(beta[0] + beta[1] * f[1]),
    growth: k >= 3 ? exp(beta[2] * f[2]) : 1,
    age: k >= 4 ? exp(beta[3] * f[3]) : 1};
}
export function neighbors(p, cs, asOf) {
  const f = features(p, asOf);
  return cs.map(c => {
    const cf = features(c, asOf);
    return {slug: c.slug, name: c.name, category: c.category, tvl: c.tvl_usd,
      cap: c.mcap_usd, d: abs(f[1] - cf[1]) + 0.45 * abs(f[2] - cf[2])
        + (c.category === p.category ? 0 : 0.65)};
  }).sort((a, b) => a.d - b.d || (a.slug < b.slug ? -1 : 1)).slice(0, 4);
}

// Does the model order priced peers correctly, and beat the starter peer by
// peer? Ties are counted, not silently dropped.
function pairCounts(items, key) {
  const counts = [0, 0, 0];
  let observedTies = 0;
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const da = items[i].actual - items[j].actual, dp = items[i][key] - items[j][key];
    if (abs(da) <= 1e-10) observedTies++;
    else counts[abs(dp) <= 1e-10 ? 2 : (da > 0) === (dp > 0) ? 0 : 1]++;
  }
  return {counts, observedTies};
}
export function pairAudit(cs, cal, bucket) {
  const item = (p, preds) => ({actual: logCap(p),
    selected: preds[p.slug][cal.selected], starter: preds[p.slug][0]});
  const hash = {selected: [0, 0, 0], starter: [0, 0, 0], observedTies: 0};
  for (let fold = 0; fold < 5; fold++) {
    const items = cs.filter(p => bucket(p.slug) === fold).map(p => item(p, cal.cvPred));
    for (const key of ['selected', 'starter']) {
      const r = pairCounts(items, key);
      r.counts.forEach((v, i) => hash[key][i] += v);
      if (key === 'selected') hash.observedTies += r.observedTies;
    }
  }
  const newer = cal.recentTest.map(p => item(p, cal.recentPred));
  const wins = items => {
    let w = 0, t = 0, l = 0;
    for (const it of items) {
      const d = abs(it.actual - it.starter) - abs(it.actual - it.selected);
      if (abs(d) <= 1e-10) t++; else if (d > 0) w++; else l++;
    }
    return [w, t, l];
  };
  return {pairs: {hash, newer: {selected: pairCounts(newer, 'selected').counts,
      starter: pairCounts(newer, 'starter').counts,
      observedTies: pairCounts(newer, 'selected').observedTies}},
    errorWins: {hash: wins(cs.map(p => item(p, cal.cvPred))), newer: wins(newer)}};
}

// Interval audit: rebuild the P10-P90 band inside each training split (with
// same-asset rows kept out of training) and score it on untouched peers. A
// symmetric band is reported as a reference.
export function intervalAudit(cs, asOf, bucket, k) {
  const rep = new Map();
  for (const p of cs) if (!rep.has(assetId(p))) rep.set(assetId(p), p.slug);
  const foldOf = p => bucket(rep.get(assetId(p)));
  const dated = datedSorted(cs), cut = floor(dated.length * 0.7);
  const splits = {
    hash: [0, 1, 2, 3, 4].map(f => [cs.filter(p => foldOf(p) !== f),
      cs.filter(p => foldOf(p) === f)]),
    newer: [[dated.slice(0, cut), dated.slice(cut)]],
    sector: [...new Set(cs.map(catOf))].map(cat => [
      cs.filter(p => catOf(p) !== cat), cs.filter(p => catOf(p) === cat)]),
  };
  const primary = {}, reference = {};
  let misses = [];
  for (const [name, parts] of Object.entries(splits)) {
    const found = {signed: [], symmetric: []};
    for (const [rawTrain, test] of parts) {
      const testAssets = new Set(test.map(assetId));
      const train = rawTrain.filter(p => !testAssets.has(assetId(p)));
      if (!train.length || !test.length) continue;
      const inner = [];
      for (let f = 0; f < 5; f++) {
        const iTrain = train.filter(p => foldOf(p) !== f);
        const iTest = train.filter(p => foldOf(p) === f);
        if (iTrain.length && iTest.length)
          inner.push(...residuals(k, iTrain, iTest, asOf));
      }
      const sorted = asc(inner);
      const band = [quantile(sorted, 0.1), quantile(sorted, 0.9)];
      const radius = quantile(asc(inner.map(abs)), 0.8);
      const beta = fitBeta(k, train, asOf), tvls = train.map(p => p.tvl_usd);
      for (const p of test) {
        const r = logCap(p) - predictLog(k, beta, p, asOf);
        for (const [kind, [lo, hi]] of [['signed', band], ['symmetric', [-radius, radius]]])
          found[kind].push({slug: p.slug, r, lo, hi,
            gap: r < lo ? -exp(lo - r) : r > hi ? exp(r - hi) : 0,
            width: exp(hi - lo),
            score: (hi - lo) + 10 * max(0, lo - r) + 10 * max(0, r - hi),
            outside: p.tvl_usd < min(...tvls) || p.tvl_usd > max(...tvls)});
      }
    }
    const count = (list, fn) => list.filter(fn).length;
    const summarise = list => ({n: list.length,
      inside: count(list, x => x.gap === 0), below: count(list, x => x.r < x.lo),
      above: count(list, x => x.r > x.hi), width: median(list.map(x => x.width)),
      score: list.reduce((s, x) => s + x.score, 0) / max(1, list.length),
      outsideTVL: count(list, x => x.outside),
      missesOutsideTVL: count(list, x => x.outside && x.gap !== 0)});
    primary[name] = summarise(found.signed);
    reference[name] = summarise(found.symmetric);
    if (name === 'newer') misses = found.signed.filter(x => x.gap !== 0)
      .map(x => [x.slug, x.gap]).sort((a, b) => abs(b[1]) - abs(a[1]));
  }
  return {primary, reference, assetGroups: rep.size, misses};
}

// Rank stability: resample priced asset groups with replacement, refit, and
// see how much each board rank moves. Candidates stay fixed; only the peer
// evidence behind the curve is perturbed.
export function rankStress(cs, candidates, asOf, k, trials = 128) {
  const groups = new Map();
  for (const p of cs) {
    if (!groups.has(assetId(p))) groups.set(assetId(p), []);
    groups.get(assetId(p)).push(p);
  }
  const list = [...groups.values()];
  let state = 0x4da31b65;
  const rand = () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const ranks = candidates.map(() => []);
  for (let t = 0; t < trials; t++) {
    const sample = [];
    for (let i = 0; i < list.length; i++)
      sample.push(...list[floor(rand() * list.length)]);
    const beta = fitBeta(k, sample, asOf);
    candidates.map((p, i) => [predictLog(k, beta, p, asOf), i])
      .sort((a, b) => b[0] - a[0] || a[1] - b[1])
      .forEach(([, i], pos) => ranks[i].push(pos + 1));
  }
  const rows = {};
  candidates.forEach((p, i) => {
    const sorted = asc(ranks[i]);
    rows[p.slug] = [floor(quantile(sorted, 0.1)), ceil(quantile(sorted, 0.9)),
      ranks[i].filter(r => r <= 10).length, ranks[i].filter(r => r === 1).length];
  });
  return {trials, groups: list.length, rows};
}
