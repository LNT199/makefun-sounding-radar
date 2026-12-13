# Sounding Radar
[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/LNT199/makefun-sounding-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/LNT199/makefun-sounding-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Sounding Radar ranks 178 pre-token protocols from a sealed snapshot by conditional implied launch cap.
It pairs each estimate with a costed, exit-first farm plan and an offline dashboard — no launch odds, live quotes, or trades.

## What it is

An offline research board built from one sealed DefiLlama snapshot dated
2026-11-14. Every one of the 758 protocols in the snapshot is accounted for
in an audit ledger, and the 178 that look genuinely pre-token — the 40
watchlist names plus 138 early signals below the floor — are ranked by a
conditional implied launch cap: what a token might be worth *if* one
launched and *if* it priced like similar protocols that already trade.
Each ranked row also carries a costed, exit-first farm plan: the route a
small test position would take, what gas and carry would cost, and how
the position would be unwound. The dashboard adds exit rehearsals that
split a hypothetical withdrawal into cash received, in-kind remainder,
and balance still inside the vault.

It is deliberately not a prediction machine. There is no launch
probability, no reward estimate, no live quote, no wallet connection,
and no trade execution anywhere in the output. The dashboard is static
and works offline.

## Running it

Requires Node 22 or newer (the entry point is TypeScript with erasable
types only, which modern Node runs directly). No dependencies.

```sh
node main.ts --input /path/to/input --output /path/to/output
```

`--input` accepts a directory containing `snapshot.json` or a direct
path to the JSON file; it defaults to `MAKEFUN_INPUT_DIR` or `/input`.
`--output` defaults to `MAKEFUN_OUTPUT_DIR` or `/output`. The snapshot
bytes are checked against a pinned SHA-256 before anything is parsed,
so the board always describes the same sealed universe. Outputs are
`board.json` (the ranked rows), a static `dashboard/` (board, detail,
ledger, and method views plus an audit summary), screenshots, and a
`dossier.json`. `--preview` skips the screenshots and dossier.

## Method

**Classification.** Watchlist protocols are ranked. Anything already
carrying a symbol, a price-feed id, or a positive market cap is recorded
as an existing token. Exchanges, bridges, and liquid staking/restaking
categories are excluded, as are wrapped/staked/versioned names and
exchange-linked names. Off-watchlist protocols at or above the $50M
floor, and rows with no category to judge lineage by, are held as
uncertain rather than guessed at. The result: 178 ranked, 416 recorded
tokens, 145 excluded, 19 uncertain.

**Valuation.** Ninety priced comparables (positive cap, outside the
excluded categories) fit a robust log-linear model of market cap on
centred log TVL, clipped seven-day TVL growth (bounded to [-60%, +120%]
so one noisy week cannot dominate), and log tracking age. Fitting is
weighted least squares with Huber reweighting. Candidate sizes — a
starter rule of thumb (a quarter of TVL, nudged by growth and age),
two, three, and four terms — are scored on hash folds,
leave-one-category-out folds, and a newer-cohort split that holds back
the 21 most recently listed comparables. A larger model only replaces
the two-term model if it wins on both hash folds and the newer cohort
without giving much back on category folds. The three-term model
(size plus growth) was selected; the published band is the 10th–90th
percentile of its out-of-fold residuals.

**Farm plans.** Forty-one protocols have individually documented
routes checked against project documentation in December 2026; the rest
follow a category template (lending, vault, liquidity, and so on, with
read-only templates for derivatives, RWA access checks, and prediction
markets). Only five documented routes are simulated with capital; the
rest are watch-only. Gas is a round-trip range per chain, carry is a
4% annual opportunity cost on a $100 test position held 14 days, and
every plan is five steps ending in an exit rehearsal.

## Validation, honestly

On the held-out newer cohort the fixed three-term model has a median
error factor of ×2.810, against ×4.626 for the starter rule. But that
flatters the process: when model size is re-selected inside the
training data alone (nested selection), it picks the two-term model
and the newer-cohort median error is ×4.321, barely better than the
starter's ×4.626. On hash folds the figures are ×3.696 nested, ×3.673
fixed three-term, and ×4.511 starter. The 80% interval covered 13 of
21 newer-cohort comparables. Head-to-head against the starter, the
selected model's absolute error wins 56, ties 0, and loses 34 on hash
folds, and wins 14, ties 0, loses 7 on the newer cohort.

Two checks cut against trusting the top of the board. In a shortlist
check, each model recovers only 1 of the 5 largest observed caps among
comparables, and Rain — the largest — ranks only around 20th–21st, so
a median-error edge does not validate the top five. And the result is
fragile: the error gap over the starter is positive in 19 of 21
leave-one-out deletions, but deleting Mansory or XSY reverses it.

## Limitations

The estimate is a snapshot cap proxy, not a launch price: it says
nothing about float, allocation, vesting, or whether a token ever
exists. Farm fees are illustrative ranges, not quotes, and the 4%
carry is an opportunity-cost assumption, not a yield. Documented
routes were checked in December 2026 and can change; several rows are
coverage holds kept only so the sealed watchlist stays fully accounted
for. Nineteen protocols remain uncertain because the sealed snapshot
has no parent field to resolve them.

The top estimate deserves a specific warning. It comes from a pooled
fit: Steakhouse Financial reports $2.754B of TVL, only 3 of the 90
comparables are that large, and the sole priced Risk Curator comparable
(API3) is much smaller, so the head of the board is an extrapolation
well beyond the priced evidence in its own category.
