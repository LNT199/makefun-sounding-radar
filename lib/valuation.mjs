// Robust log-linear valuation for pre-token protocols.
//
// The priced comparables are protocols that already carry a positive
// market cap and do not sit in a category whose value is mostly a
// wrapper, bridge, exchange, or staking claim on some other asset.
// A small set of candidate model sizes is scored out of sample and
// the winner is refit on every comparable.

import { createHash } from "node:crypto";

export const NON_COMPARABLE = new Set(["CEX", "Bridge", "Canonical Bridge", "Cross Chain Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC"]);

export const CHANGE_BOUNDS = [-60, 120];
export const CANDIDATE_SIZES = [0, 2, 3, 4];

// Whole days between the listing date and the snapshot date (UTC).
export function ageDays(p, asOf) {
  if (!p.listed_at) return null;
  const start = Date.parse(`${p.listed_at}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / 86400000));
}

// Seven-day TVL change, with missing values read as flat and extreme
// moves clipped so one noisy week cannot dominate the fit.
export function usedChange(p) {
  const raw = typeof p.change_7d === "number" ? p.change_7d : 0;
  return Math.min(CHANGE_BOUNDS[1], Math.max(CHANGE_BOUNDS[0], raw));
}

export function growthOf(p) {
  return usedChange(p) / 100;
}

// [intercept, centred log TVL, clipped growth, scaled log age]
export function features(p, asOf) {
  const age = ageDays(p, asOf);
  return [1, Math.log(p.tvl_usd) - 18, growthOf(p), Math.log1p(age === null ? 365 : age) / 6];
}

// Stable fold assignment: first eight hex digits of the slug hash.
export function bucketOf(slug) {
  const hex = createHash("sha256").update(slug).digest("hex");
  return parseInt(hex.slice(0, 8), 16) % 5;
}

// Two listings of one asset should never sit on both sides of an
// audit split, so identity prefers the price-feed id over the slug.
export function assetId(p) {
  return String(p.gecko_id || p.slug).toLowerCase();
}

export function quantile(sorted, q) {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const median = (values) => quantile([...values].sort((a, b) => a - b), 0.5);
const round3 = (x) => Math.round(x * 1000) / 1000;

// Gauss-Jordan with partial pivoting for the tiny normal equations.
function solve(matrix, rhs) {
  const n = rhs.length;
  const rows = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(rows[r][col]) > Math.abs(rows[pivot][col])) pivot = r;
    }
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    const div = rows[col][col];
    rows[col] = rows[col].map((x) => x / div);
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = rows[r][col];
      rows[r] = rows[r].map((x, j) => x - factor * rows[col][j]);
    }
  }
  return rows.map((row) => row[n]);
}

// Weighted least squares on log cap with Huber reweighting: large
// residuals are progressively down-weighted instead of deleted.
export function fitModel(train, k, asOf) {
  if (k === 0) return [];
  const x = train.map((p) => features(p, asOf).slice(0, k));
  const y = train.map((p) => Math.log(p.mcap_usd));
  let weights = train.map(() => 1);
  let beta = new Array(k).fill(0);
  for (let iter = 0; iter < 20; iter++) {
    const a = Array.from({ length: k }, (_, i) =>
      Array.from({ length: k }, (_, j) =>
        x.reduce((sum, row, r) => sum + weights[r] * row[i] * row[j], 0) +
        (i === j ? 1e-8 : 0),
      ),
    );
    const b = Array.from({ length: k }, (_, i) =>
      x.reduce((sum, row, r) => sum + weights[r] * row[i] * y[r], 0),
    );
    beta = solve(a, b);
    const residuals = y.map(
      (value, r) => value - x[r].reduce((sum, v, j) => sum + beta[j] * v, 0),
    );
    const scale = 1.345 * Math.max(0.1, 1.4826 * median(residuals.map(Math.abs)));
    weights = residuals.map((r) => Math.min(1, scale / Math.max(Math.abs(r), 1e-12)));
  }
  return beta;
}

// The starter rule of thumb: a quarter of TVL, nudged by growth and
// by how long the protocol has been tracked, capped at three years.
export function starterLog(p, asOf) {
  const age = ageDays(p, asOf);
  const tracked = Math.min(1095, age === null ? 365 : age);
  return Math.log(
    0.25 * p.tvl_usd * (1 + 0.5 * growthOf(p)) * (0.6 + (0.4 * tracked) / 1095),
  );
}

export function predictLog(p, k, beta, asOf) {
  if (k === 0) return starterLog(p, asOf);
  const f = features(p, asOf);
  return beta.reduce((sum, coef, j) => sum + coef * f[j], 0);
}

function datedSorted(list) {
  return list
    .filter((p) => p.listed_at)
    .sort((a, b) =>
      a.listed_at === b.listed_at
        ? a.slug < b.slug
          ? -1
          : 1
        : a.listed_at < b.listed_at
          ? -1
          : 1,
    );
}

// Outer splits used for scoring: hash folds, leave-one-category-out,
// and a newer-cohort split holding back the most recent listings.
function splitsFor(comparables) {
  const hash = [0, 1, 2, 3, 4].map((fold) => ({
    train: comparables.filter((p) => bucketOf(p.slug) !== fold),
    test: comparables.filter((p) => bucketOf(p.slug) === fold),
  }));
  const categories = [
    ...new Set(comparables.map((p) => p.category || "Unclassified")),
  ].sort();
  const group = categories.map((category) => ({
    train: comparables.filter((p) => (p.category || "Unclassified") !== category),
    test: comparables.filter((p) => (p.category || "Unclassified") === category),
  }));
  const dated = datedSorted(comparables);
  const cut = Math.floor(dated.length * 0.7);
  const recent = [{ train: dated.slice(0, cut), test: dated.slice(cut) }];
  return { hash, group, recent, dated, recentN: dated.length - cut };
}

// Out-of-fold log predictions and residuals (actual minus predicted).
function outOfFold(splits, k, asOf) {
  const predicted = new Map();
  const residual = new Map();
  for (const { train, test } of splits) {
    const beta = fitModel(train, k, asOf);
    for (const p of test) {
      const logPred = predictLog(p, k, beta, asOf);
      predicted.set(p.slug, logPred);
      residual.set(p.slug, Math.log(p.mcap_usd) - logPred);
    }
  }
  return { predicted, residual };
}

const errorFactor = (residuals, q) =>
  Math.exp(quantile([...residuals].map(Math.abs).sort((a, b) => a - b), q));

export function calibrate(protocols, asOf, options = {}) {
  const comparables = protocols.filter(
    (p) => p.mcap_usd > 0 && !NON_COMPARABLE.has(p.category),
  );
  const splits = splitsFor(comparables);

  // Score every candidate size on all three split schemes.
  const scored = {};
  const validation = CANDIDATE_SIZES.map((k) => {
    const hash = outOfFold(splits.hash, k, asOf);
    const group = outOfFold(splits.group, k, asOf);
    const recent = outOfFold(splits.recent, k, asOf);
    scored[k] = { hash, group, recent };
    return {
      k,
      random: round3(errorFactor(hash.residual.values(), 0.5)),
      recent: round3(errorFactor(recent.residual.values(), 0.5)),
      group: round3(errorFactor(group.residual.values(), 0.5)),
      tail: round3(errorFactor(hash.residual.values(), 0.9)),
    };
  });
  const bySize = Object.fromEntries(validation.map((v) => [v.k, v]));

  // Prefer the two-term model unless a larger one wins on both the
  // hash folds and the newer cohort without giving much back when a
  // whole category is held out.
  let selected = 2;
  for (const k of [3, 4]) {
    const cand = bySize[k];
    const current = bySize[selected];
    if (
      cand.random < current.random &&
      cand.recent < current.recent &&
      cand.group <= current.group * 1.08
    ) {
      selected = k;
    }
  }

  const beta = fitModel(comparables, selected, asOf);
  const cvResiduals = [...scored[selected].hash.residual.values()].sort((a, b) => a - b);
  const band = [quantile(cvResiduals, 0.1), quantile(cvResiduals, 0.9)];

  const estimate = (p) => {
    const f = features(p, asOf);
    const dot = predictLog(p, selected, beta, asOf);
    const sizeOnly =
      selected === 0 ? Math.exp(dot) : Math.exp(beta[0] * f[0] + beta[1] * f[1]);
    return {
      value: Math.exp(dot),
      low: Math.exp(dot + band[0]),
      high: Math.exp(dot + band[1]),
      sizeOnly,
      growthFactor: selected > 2 ? Math.exp(beta[2] * f[2]) : 1,
      ageFactor: selected > 3 ? Math.exp(beta[3] * f[3]) : 1,
    };
  };

  // Closest priced neighbours in size/growth space, with a penalty
  // for crossing into a different category.
  const neighbors = (p) => {
    const f = features(p, asOf);
    return comparables
      .map((c) => {
        const cf = features(c, asOf);
        const d =
          Math.abs(cf[1] - f[1]) +
          0.45 * Math.abs(cf[2] - f[2]) +
          (c.category === p.category ? 0 : 0.65);
        return {
          slug: c.slug,
          name: c.name,
          category: c.category,
          tvl: c.tvl_usd,
          cap: c.mcap_usd,
          d: Math.round(d * 10000) / 10000,
        };
      })
      .sort((a, b) => a.d - b.d || (a.slug < b.slug ? -1 : 1))
      .slice(0, 4);
  };

  const result = {
    comparables,
    fitCount: comparables.length,
    selected,
    beta,
    coefficients: beta.map(round3),
    band,
    validation,
    datedN: splits.dated.length,
    recentN: splits.recentN,
    estimate,
    neighbors,
  };
  if (options.light) return result;

  result.pairs = pairAudit(comparables, splits, scored, selected);
  result.errorWins = errorAudit(scored, selected);
  const interval = intervalAudit(comparables, splits, selected, asOf);
  result.intervalAudit = interval.summary;
  result.largestNewerMisses = interval.misses;
  result.largestNewerMiss = interval.misses[0] || null;
  if (options.candidates?.length) {
    result.rankStress = rankStress(comparables, options.candidates, selected, asOf);
  }
  return result;
}

// Does the model at least order priced protocols the way their caps
// actually fall? Counted over every pair, selected model vs starter.
function pairAudit(comparables, splits, scored, selected) {
  const count = (test, predicted) => {
    const tally = { correct: 0, wrong: 0, tie: 0 };
    for (let i = 0; i < test.length; i++) {
      for (let j = i + 1; j < test.length; j++) {
        const actual = Math.sign(test[i].mcap_usd - test[j].mcap_usd);
        const model = Math.sign(
          predicted.get(test[i].slug) - predicted.get(test[j].slug),
        );
        if (model === 0 || actual === 0) tally.tie++;
        else if (model === actual) tally.correct++;
        else tally.wrong++;
      }
    }
    return tally;
  };
  const newerTest = splits.recent[0].test;
  return {
    hash: {
      selected: count(comparables, scored[selected].hash.predicted),
      starter: count(comparables, scored[0].hash.predicted),
    },
    newer: {
      selected: count(newerTest, scored[selected].recent.predicted),
      starter: count(newerTest, scored[0].recent.predicted),
    },
  };
}

// Head-to-head absolute log error against the starter rule.
function errorAudit(scored, selected) {
  const count = (scheme) => {
    const tally = { win: 0, tie: 0, loss: 0 };
    for (const [slug, residual] of scored[selected][scheme].residual) {
      const starter = Math.abs(scored[0][scheme].residual.get(slug));
      if (Math.abs(residual) < starter) tally.win++;
      else if (Math.abs(residual) > starter) tally.loss++;
      else tally.tie++;
    }
    return tally;
  };
  return { hash: count("hash"), newer: count("recent") };
}

// Interval honesty check. For each outer split the band is built
// only from inner hash-fold residuals inside the training side,
// after dropping training rows that share an asset identity with
// the test side, then applied to the held-out rows.
function intervalAudit(comparables, splits, selected, asOf) {
  const runScheme = (outerSplits) => {
    const signed = { n: 0, inside: 0, below: 0, above: 0, outsideTvl: 0 };
    const symmetric = { n: 0, inside: 0, below: 0, above: 0 };
    const widths = [];
    const scores = [];
    const misses = [];
    for (const { train: rawTrain, test } of outerSplits) {
      const testIds = new Set(test.map(assetId));
      const train = rawTrain.filter((p) => !testIds.has(assetId(p)));
      const inner = [0, 1, 2, 3, 4].map((fold) => ({
        train: train.filter((p) => bucketOf(p.slug) !== fold),
        test: train.filter((p) => bucketOf(p.slug) === fold),
      }));
      const innerResiduals = [...outOfFold(inner, selected, asOf).residual.values()];
      const sorted = [...innerResiduals].sort((a, b) => a - b);
      const lo = quantile(sorted, 0.1);
      const hi = quantile(sorted, 0.9);
      const sym = quantile(innerResiduals.map(Math.abs).sort((a, b) => a - b), 0.8);
      const beta = fitModel(train, selected, asOf);
      const tvls = train.map((p) => p.tvl_usd);
      const minTvl = Math.min(...tvls);
      const maxTvl = Math.max(...tvls);
      widths.push(Math.exp(hi - lo));
      for (const p of test) {
        const logPred = predictLog(p, selected, beta, asOf);
        const residual = Math.log(p.mcap_usd) - logPred;
        signed.n++;
        symmetric.n++;
        if (p.tvl_usd < minTvl || p.tvl_usd > maxTvl) signed.outsideTvl++;
        if (residual < lo) signed.below++;
        else if (residual > hi) signed.above++;
        else signed.inside++;
        if (residual < -sym) symmetric.below++;
        else if (residual > sym) symmetric.above++;
        else symmetric.inside++;
        let score = hi - lo;
        if (residual < lo) score += 10 * (lo - residual);
        if (residual > hi) score += 10 * (residual - hi);
        scores.push(score);
        if (residual < lo || residual > hi) {
          misses.push({
            slug: p.slug,
            name: p.name,
            actual: p.mcap_usd,
            predicted: Math.round(Math.exp(logPred)),
            factor: round3(Math.exp(Math.abs(residual))),
            direction: residual > hi ? "above" : "below",
          });
        }
      }
    }
    const finish = (tally) => ({
      ...tally,
      medianWidth: round3(median(widths)),
      intervalScore: round3(scores.reduce((a, b) => a + b, 0) / scores.length),
    });
    return { signed: finish(signed), symmetric: finish(symmetric), misses };
  };

  const hash = runScheme(splits.hash);
  const newer = runScheme(splits.recent);
  const group = runScheme(splits.group);
  const misses = newer.misses.sort((a, b) => b.factor - a.factor).slice(0, 5);
  return {
    summary: {
      hash: { ...hash.signed, symmetric: hash.symmetric },
      newer: { ...newer.signed, symmetric: newer.symmetric },
      group: { ...group.signed, symmetric: group.symmetric },
      largestNewerMisses: misses,
    },
    misses,
  };
}

// Bootstrap the comparable asset groups, refit, and re-rank the
// board each time. A fixed-seed xorshift keeps the run repeatable.
function rankStress(comparables, candidates, selected, asOf) {
  const groups = new Map();
  for (const p of comparables) {
    const id = assetId(p);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(p);
  }
  const groupList = [...groups.values()];
  let state = 0x4da31b65;
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const ranks = new Map(candidates.map((p) => [p.slug, []]));
  for (let trial = 0; trial < 128; trial++) {
    const sample = [];
    for (let i = 0; i < groupList.length; i++) {
      sample.push(...groupList[Math.floor(random() * groupList.length)]);
    }
    const beta = fitModel(sample, selected, asOf);
    const ordered = candidates
      .map((p) => ({ slug: p.slug, value: predictLog(p, selected, beta, asOf) }))
      .sort((a, b) => b.value - a.value || (a.slug < b.slug ? -1 : 1));
    ordered.forEach((row, index) => ranks.get(row.slug).push(index + 1));
  }
  const perSlug = {};
  for (const [slug, list] of ranks) {
    const sorted = [...list].sort((a, b) => a - b);
    perSlug[slug] = [
      Math.floor(quantile(sorted, 0.1)),
      Math.ceil(quantile(sorted, 0.9)),
      list.filter((r) => r <= 10).length,
      list.filter((r) => r === 1).length,
    ];
  }
  return { trials: 128, assetGroups: groupList.length, perSlug };
}
