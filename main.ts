// Sounding Radar: rank pre-token protocols from a sealed snapshot.
//
// Reads one pinned snapshot, accounts for every protocol in a
// ledger, values the ranked rows against priced comparables, and
// writes a static offline dashboard plus the board as JSON.

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ageDays,
  assetId,
  calibrate,
  CHANGE_BOUNDS,
  fitModel,
  predictLog,
  quantile,
} from "./lib/valuation.mjs";
import { carryRate, farm, modeledCarry } from "./lib/farm.mjs";
import { validateFarmSteps } from "./lib/board-shape.mjs";
import { buildDossier } from "./vendor/makefun-board.ts";

const SNAPSHOT_SHA256 =
  "42a71213519479f3a180cc5010cbbf6bd18a2447fa0ad29e4c5122b6c9184393";
const repoRoot = dirname(fileURLToPath(import.meta.url));

process.umask(0o022);

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--preview") args.preview = true;
    else if (argv[i] === "--input") args.input = argv[++i];
    else if (argv[i] === "--output") args.output = argv[++i];
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  return args;
}

// Write a file from scratch so output never inherits a read-only
// mode from a copied source file.
function writeFresh(path: string, content: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) unlinkSync(path);
  writeFileSync(path, content, { mode: 0o644 });
}

// Dashboard scripts ship without comment lines or indentation.
function trimmed(text: string) {
  return (
    text
      .split("\n")
      .map((line) => line.replace(/^ +/, ""))
      .filter((line) => line.trim() !== "" && !line.startsWith("//"))
      .join("\n") + "\n"
  );
}

const sha256 = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
const round3 = (x: number) => Math.round(x * 1000) / 1000;
const clampDollars = (x: number) =>
  Math.min(1e14, Math.max(1, Math.round(x)));

const EXCLUDED_CATEGORIES = new Set([
  "CEX",
  "Bridge",
  "Canonical Bridge",
  "Cross Chain Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
]);

// Editorial notes for three rows where the sealed snapshot alone
// would mislead a reader about what the row represents.
const CONTEXT: Record<string, { heading: string; text: string; source: string }> = {
  usdd: {
    heading: "Existing stablecoin, kept for coverage",
    text: "USDD already exists as a stablecoin according to its own documentation, so this is not a fresh launch candidate. The sealed watchlist place is preserved for coverage, but the row is held with no capital attached.",
    source: "USDD Docs · Core Features · reviewed 2026-12-07",
  },
  "sentora-curator": {
    heading: "Grouped under Sentora elsewhere",
    text: "DefiLlama now groups this curator under Sentora. That grouping does not establish the sealed snapshot's parent field, and it does not show a traded parent token, so the row stays as the snapshot recorded it.",
    source: "DefiLlama · Sentora profile · reviewed 2026-12-08",
  },
  "polymarket-international": {
    heading: "Identity review, unranked",
    text: "This row sits off the watchlist and stays unranked while its identity is reviewed. Settlement collateral and outcome positions are not a new protocol token and are not launch evidence; no wagering workflow is offered here.",
    source: "Polymarket Docs · Polymarket USD / Resolution · reviewed 2026-12-07",
  },
};

function classify(p: any, watchlist: Set<string>, floor: number) {
  if (watchlist.has(p.slug)) return { lane: "Ranked", reason: "Watchlist" };
  if (p.symbol || p.gecko_id || p.mcap_usd > 0) {
    return { lane: "Recorded token", reason: "Identifier or positive market cap" };
  }
  if (EXCLUDED_CATEGORIES.has(p.category)) {
    return { lane: "Excluded", reason: p.category };
  }
  if (
    /\b(wrapped|staked|staking|restaked|bridged)\b/i.test(p.name) ||
    /\s(v\d+(\.\d+)?|\d+\.\d+)$/i.test(p.name)
  ) {
    return { lane: "Excluded", reason: "Derivative or version marker" };
  }
  if (/^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i.test(p.name)) {
    return { lane: "Excluded", reason: "Exchange-linked name" };
  }
  if (p.tvl_usd >= floor) {
    return {
      lane: "Uncertain",
      reason:
        "At or above floor, off watchlist; parent field unavailable in sealed snapshot",
    };
  }
  if (!p.category) {
    return { lane: "Uncertain", reason: "No category to assess product lineage" };
  }
  return { lane: "Ranked", reason: "Early" };
}

// Median error factor of a model fitted on `train`, read on `test`.
function medianFactor(train: any[], test: any[], k: number, asOf: string) {
  const beta = fitModel(train, k, asOf);
  const errors = test
    .map((p) => Math.abs(Math.log(p.mcap_usd) - predictLog(p, k, beta, asOf)))
    .sort((a, b) => a - b);
  return round3(Math.exp(quantile(errors, 0.5)));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inputArg = String(args.input || process.env.MAKEFUN_INPUT_DIR || "/input");
  const outputDir = resolve(
    String(args.output || process.env.MAKEFUN_OUTPUT_DIR || "/output"),
  );
  const inputPath = statSync(inputArg).isDirectory()
    ? join(inputArg, "snapshot.json")
    : inputArg;

  const snapshotBytes = readFileSync(inputPath);
  const snapshotSha = sha256(snapshotBytes);
  if (snapshotSha !== SNAPSHOT_SHA256) {
    throw new Error(`snapshot sha256 mismatch: ${snapshotSha}`);
  }
  const snapshot = JSON.parse(snapshotBytes.toString("utf8"));
  const asOf: string = snapshot.as_of;
  const floor: number = snapshot.floor_usd;
  const protocols: any[] = snapshot.protocols;
  const watchlist: string[] = snapshot.watchlist;

  const slugs = new Set(protocols.map((p) => p.slug));
  if (slugs.size !== protocols.length) throw new Error("duplicate protocol slugs");
  for (const slug of watchlist) {
    if (!slugs.has(slug)) throw new Error(`watchlist slug missing: ${slug}`);
  }
  const watchSet = new Set(watchlist);

  // Account for the whole universe before ranking anything.
  const ledger = protocols.map((p) => {
    const { lane, reason } = classify(p, watchSet, floor);
    return {
      name: p.name,
      slug: p.slug,
      lane,
      reason,
      tvl: p.tvl_usd,
      category: p.category,
      context: CONTEXT[p.slug] || null,
    };
  });
  const laneOf = new Map(ledger.map((row) => [row.slug, row]));
  const rankedProtocols = protocols.filter(
    (p) => laneOf.get(p.slug)?.lane === "Ranked",
  );

  const model = calibrate(protocols, asOf, { candidates: rankedProtocols });

  // Nested selection: re-run model choice inside the older dated
  // comparables only, then read that choice on the newer holdout.
  const dated = model.comparables
    .filter((p: any) => p.listed_at)
    .sort((a: any, b: any) =>
      a.listed_at === b.listed_at
        ? a.slug < b.slug
          ? -1
          : 1
        : a.listed_at < b.listed_at
          ? -1
          : 1,
    );
  const holdout = dated.slice(-model.recentN);
  const holdoutIds = new Set(holdout.map(assetId));
  const nestedTrain = dated
    .slice(0, -model.recentN)
    .filter((p: any) => !holdoutIds.has(assetId(p)));
  const nestedChoice = calibrate(nestedTrain, asOf, { light: true }).selected;
  const nested = [
    nestedChoice,
    medianFactor(nestedTrain, holdout, nestedChoice, asOf),
    medianFactor(nestedTrain, holdout, 0, asOf),
  ];

  const rows = rankedProtocols
    .map((p) => {
      const est = model.estimate(p);
      const { plan, steps } = farm(p);
      return {
        slug: p.slug,
        name: p.name,
        tier: laneOf.get(p.slug)?.reason,
        category: p.category,
        chains: p.chains,
        tvl: p.tvl_usd,
        growth: p.change_7d,
        age: ageDays(p, asOf),
        implied_value_usd: clampDollars(est.value),
        low: clampDollars(est.low),
        high: clampDollars(est.high),
        explain: {
          size: clampDollars(est.sizeOnly),
          growth: Math.round(est.growthFactor * 10000) / 10000,
          age: Math.round(est.ageFactor * 10000) / 10000,
        },
        comps: model.neighbors(p),
        plan,
        farm_steps: steps,
      };
    })
    .sort(
      (a, b) =>
        b.implied_value_usd - a.implied_value_usd ||
        (a.slug < b.slug ? -1 : 1),
    )
    .map((row, index) => ({ rank: index + 1, ...row }));

  if (rows.length < 100 || rows.length > 4000) {
    throw new Error(`board size out of range: ${rows.length}`);
  }
  const boardSlugs = new Set(rows.map((r) => r.slug));
  for (const slug of watchlist) {
    if (!boardSlugs.has(slug)) throw new Error(`watchlist row missing: ${slug}`);
  }
  validateFarmSteps(rows);

  const boardJson = JSON.stringify({ rows }) + "\n";
  const boardSha = sha256(boardJson);

  // Tallies and audit figures shared by the summary and dashboard.
  const tallies: Record<string, number> = {};
  for (const row of ledger) tallies[row.lane] = (tallies[row.lane] || 0) + 1;
  const launchReview = JSON.parse(
    readFileSync(join(repoRoot, "lib", "launch-review.json"), "utf8"),
  );
  const clipped = rows.filter(
    (r) =>
      typeof r.growth === "number" &&
      (r.growth < CHANGE_BOUNDS[0] || r.growth > CHANGE_BOUNDS[1]),
  ).length;
  const documented = rows.filter((r) => r.plan.source);
  const missingUniverse = protocols.filter((p) => !p.listed_at).length;
  const missingWatchlist = protocols.filter(
    (p) => watchSet.has(p.slug) && !p.listed_at,
  ).length;
  const leaders = rows
    .slice(0, 5)
    .map((r) => [r.slug, ...model.rankStress.perSlug[r.slug]]);

  const audit = {
    snapshot_date: asOf,
    snapshot_sha256: snapshotSha,
    universe_total: protocols.length,
    classification: tallies,
    off_list_at_or_above_floor_on_hold: ledger.filter(
      (r) => r.lane === "Uncertain" && r.tvl >= floor,
    ).length,
    ranked: rows.length,
    watchlist_covered: rows.filter((r) => r.tier === "Watchlist").length,
    launch_review: [launchReview.reviewed, Object.keys(launchReview.rows).length],
    watchlist_total: watchlist.length,
    documented_routes: documented.length,
    documented_watchlist_routes: documented.filter((r) => r.tier === "Watchlist")
      .length,
    tvl_change: { bounds: CHANGE_BOUNDS, clipped_ranked: clipped },
    board_sha256: boardSha,
    valuation_proxy: "Snapshot cap, not launch price",
    fit_count: model.fitCount,
    cost_scenarios: {
      carry_rate: carryRate,
      gas_and_carry: rows.filter((r) => r.plan.fee).length,
      gas_unknown: rows.filter((r) => r.plan.tx > 0 && !r.plan.fee).length,
      no_capital: rows.filter((r) => r.plan.tx === 0).length,
    },
    pair_order: model.pairs,
    abs_error_vs_starter_win_tie_loss: model.errorWins,
    rank_resampling: {
      trials: model.rankStress.trials,
      asset_groups: model.rankStress.assetGroups,
      leaders,
    },
    tracking_age: {
      selected: model.selected === 4,
      missing_universe: missingUniverse,
      missing_watchlist: missingWatchlist,
      newer_error_with_age: model.validation.find((v: any) => v.k === 4)?.recent,
    },
    newer_nested: nested,
    interval_audit_newer: model.intervalAudit.newer,
    largest_newer_miss: model.largestNewerMiss,
    limitations: [
      "No launch odds or rewards",
      "No live route quotes",
      "Uncertain coverage",
    ],
  };

  const dashboardOut = join(outputDir, "dashboard");
  writeFresh(
    join(dashboardOut, "index.html"),
    readFileSync(join(repoRoot, "dashboard", "index.html")),
  );
  writeFresh(
    join(dashboardOut, "app.css"),
    readFileSync(join(repoRoot, "dashboard", "app.css")),
  );
  for (const file of ["app.js", "exit-model.js"]) {
    writeFresh(
      join(dashboardOut, file),
      trimmed(readFileSync(join(repoRoot, "dashboard", file), "utf8")),
    );
  }
  for (const file of ["valuation.mjs", "farm.mjs"]) {
    writeFresh(
      join(dashboardOut, file),
      trimmed(readFileSync(join(repoRoot, "lib", file), "utf8")),
    );
  }
  writeFresh(join(outputDir, "board.json"), boardJson);
  writeFresh(
    join(dashboardOut, "audit-summary.json"),
    JSON.stringify(audit, null, 2) + "\n",
  );

  const jsonForScript = (value: unknown) =>
    JSON.stringify(value).replaceAll("<", "\\u003c");
  const tracking: Record<string, string | null> = {};
  const carry: Record<string, number> = {};
  for (const p of rankedProtocols) tracking[p.slug] = p.listed_at;
  for (const r of rows) {
    carry[r.slug] = Math.round(modeledCarry(r.plan.cap, r.plan.days) * 100) / 100;
  }
  const zData = [
    `window.RADAR=${jsonForScript({
      nested,
      tvlChangeBounds: CHANGE_BOUNDS,
      clippedChanges: clipped,
      carryRate,
      asOf,
      watch: watchlist,
      floor,
      referenceCount: model.fitCount,
      validation: model.validation,
      pairs: model.pairs,
      errorWins: model.errorWins,
      intervalAudit: model.intervalAudit,
      selected: model.selected,
      recentN: model.recentN,
      datedN: model.datedN,
      coefficients: model.coefficients,
      digest: boardSha,
      tallies,
      trackingMissing: { universe: missingUniverse, watchlist: missingWatchlist },
    })};`,
    `window.RADAR.rows=${jsonForScript(rows)};`,
    `window.RADAR.ledger=${jsonForScript(ledger)};`,
    `window.RADAR.tracking=${jsonForScript(tracking)};`,
    `window.RADAR.rankStress=${jsonForScript(model.rankStress.perSlug)};`,
    `window.RADAR.carry=${jsonForScript(carry)};`,
    `window.RADAR.launch=${jsonForScript(launchReview)};`,
    "",
  ].join("\n");
  writeFresh(join(dashboardOut, "z-data.js"), zData);

  if (!args.preview) {
    for (const shot of ["1-board.jpg", "2-detail.jpg", "3-filtered.jpg", "4-farm-exit.jpg"]) {
      writeFresh(
        join(outputDir, "screenshots", shot),
        readFileSync(join(repoRoot, "screenshots", shot)),
      );
    }
    const dossier = await buildDossier(outputDir, { text_max_bytes: 65536 });
    writeFresh(join(outputDir, "dossier.json"), Buffer.from(dossier));
  }

  console.log(
    `Sounding Radar: ${rows.length} ranked, ${audit.watchlist_covered}/${watchlist.length} watchlist, ${ledger.length} accounted, board sha256 ${boardSha}`,
  );
}

await main();
