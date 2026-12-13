# Sounding Radar
[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/LNT199/makefun-sounding-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/LNT199/makefun-sounding-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)


[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/LNT199/makefun-sounding-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://makefun/badge/token-radar-01/LNT199/makefun-sounding-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard)

Sounding Radar ranks 178 pre-token protocols by estimated market cap if a token launches, working from a sealed DefiLlama snapshot dated 2026-11-14.
Every row carries a costed farm plan and an exit rehearsal, with no launch odds or rewards assumed anywhere.

## What it does

The radar audits all 758 protocols in the snapshot, assigns each one a lane with a stated reason, and ranks the 178 that pass as pre-token candidates. Every ranked row shows a conditional launch-cap estimate with an 80% target band, the closest priced comparables behind the estimate, and a costed plan for rehearsing entry and exit. Nothing on the board is a launch forecast: the estimate answers "how large might a token be if one existed", never "will one launch" or "what will farming pay".

## How to run

Node 24 runs the entry directly, with no installs and no network:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

The snapshot path can also come from `MAKEFUN_INPUT_DIR` (a directory holding `snapshot.json`, or a `.json` file), defaulting to `/input/snapshot.json`; output defaults to `/output`. The run verifies the snapshot sha256 before doing anything, then writes `board.json`, a static dashboard under `dashboard/`, the screenshots, and `dossier.json`. Add `--preview` to skip screenshots and the dossier. Two runs on the same snapshot are byte-identical.

## Method

Classification runs in a fixed order: watchlist first, then protocols with a recorded token identifier or positive market cap, then non-comparable categories (bridges, liquid staking, exchanges, and similar), derivative or version-marked names, and exchange-linked names. Large off-watchlist protocols and uncategorised ones are held as uncertain rather than guessed at. The result is 178 ranked (40 watchlist, 138 early), 416 recorded tokens, 145 excluded, and 19 uncertain, each with its reason in the audit ledger.

Valuation fits a robust Huber regression of log market cap on log TVL and clipped 7-day TVL change across 90 priced, comparable peers. Model size is chosen by three checks — slug-hash folds, a newer tracking cohort, and leaving whole sectors out — and a larger model must earn its place on all three. The band comes from out-of-fold residuals. Honesty checks include a nested holdout where selection is rerun on training data only, an interval audit that rebuilds the band inside each split with same-asset rows kept out of training, pair-order and error-win counts against the kit starter formula, and 128 bootstrap refits that show how much each rank moves when the peer evidence is perturbed.

## Headline numbers

- 178 of 758 protocols ranked, including all 40 required watchlist rows.
- Held-out median error ×4.32 on 21 newer peers, against ×4.63 for the starter formula, with the model size chosen on training data only.
- The 80% target band covered 13 of 21 newer peers in the separate interval audit.
- 41 ranked rows carry a source-backed route review; 4 rows are coverage holds where a token or product asset already exists.

## Farm plan cost model

Each row carries five steps: verify, preflight, simulate, monitor, exit. Where a route is documented in official sources, the plan follows that route and stays read-only unless a paper simulation is supported. Costs are scenario ranges, not quotes: round-trip gas by chain plus a 4%-per-year carry charge on a $100 test position over 14 days. The hurdle is the amount a future reward would have to clear before the position broke even on modeled costs alone; no yield, points, or reward is credited anywhere.

## Limitations

Snapshot market caps are not launch prices, and peer caps move after the snapshot date. No launch odds, eligibility, or rewards are forecast. Gas ranges are scenarios rather than live quotes, and exit liquidity, queues, and access restrictions can change or block an exit entirely. Eligibility for any future distribution is unverified for every row. Uncertain protocols are held out because the sealed snapshot lacks the parent fields needed to judge them.

## Layout

- `main.ts` — classification, valuation wiring, audits, and output writing.
- `lib/valuation.mjs` — the robust log-cap model, selection checks, and audits.
- `lib/farm.mjs` — category routes, documented routes, and the cost model.
- `lib/board-shape.mjs` — board and farm-step validation.
- `lib/launch-review.json` — dated launch-evidence review data.
- `dashboard/` — the static research terminal (`index.html`, `app.css`, `app.js`, `exit-model.js`).
- `screenshots/` — board, detail, and filtered views.
- `vendor/makefun-board.ts` — the kit dossier library, included unchanged.

## License

MIT. See `LICENSE`.
