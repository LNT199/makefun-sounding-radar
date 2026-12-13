// Exit-first farm plans.
//
// Every ranked protocol gets a five-step plan that starts with
// verification, rehearses the exit before any capital moves, and
// prices the round trip. Most plans are watch-only: capital is only
// modelled where a documented route was simulated or a generic
// category template has a known gas range.

export const carryRate = 0.04;

// Opportunity cost of tying up capital, at a flat 4% a year.
export function modeledCarry(capital, days) {
  return (capital * carryRate * days) / 365;
}

// Category templates: [pattern, route, preflight, exit, tx, risk]
const GENERIC = [
  [
    /lending|cdp|collateral/,
    "single-asset lending",
    "Compare deposit-only markets and utilisation; keep leverage out.",
    "Check withdrawal liquidity, withdraw the original asset from the same market, reconcile.",
    2,
    "liquidity and collateral",
  ],
  [
    /risk curator|vault|yield|allocator|basis/,
    "vault deposit",
    "Check share token, mandate, assets, fees, and redemption queue first.",
    "Request redemption, record queue/cooldown, redeem, and reconcile shares vs assets received.",
    3,
    "strategy, queue and share price",
  ],
  [
    /dex|liquidity manager/,
    "liquidity position",
    "Inspect pool depth, volume, fee tier, exposure; simulate add/remove small.",
    "Remove liquidity, collect fees, compare with simply holding both assets.",
    4,
    "impermanent loss and slippage",
  ],
  [
    /derivative|options|leveraged/,
    "risk-first observation",
    "Read margin/liquidation rules; paper-model only, no levered position for eligibility.",
    "Close the observation; check for any official qualifying activity.",
    0,
    "liquidation and funding",
  ],
  [
    /rwa|payments|asset/,
    "access and redemption check",
    "Verify country, identity, minimum, and redemption days before assuming access.",
    "Use the contractual redemption window/fees; assume no secondary liquidity.",
    0,
    "access restrictions and redemption",
  ],
  [
    /prediction|gambl|bet/,
    "read-only review",
    "Review terms/docs only; no wager, no capital.",
    "Close the review: no wager, no unverified rewards assumed.",
    0,
    "settlement and jurisdiction",
  ],
];

const FALLBACK = [
  null,
  "verification only",
  "Identify the actual product in official docs; no similarly named substitute.",
  "Stay read-only unless entry and exit are both verified in official docs.",
  0,
  "unknown product path",
];

// Round-trip gas per transaction, in dollars, by chain.
const GAS = { ethereum: [3, 20], solana: [0.02, 0.75], arbitrum: [0.1, 1.5], base: [0.06, 1.25], optimism: [0.08, 1.5], polygon: [0.04, 1], bsc: [0.1, 2], avalanche: [0.1, 2] };

// Documented routes researched against project docs in Dec 2026.
// [source, checked day, route, preflight, exit, risk, options]
// options: sim (simulate with capital), c (chain), time (timing
// note), hold (coverage hold), exitModel (dashboard rehearsal kind)
const DOCUMENTED = {
  "steakhouse-financial": ["Steakhouse · Prime Instant; Morpho · Vault App; Dec 8 vault assessment", 10, "Steakhouse Prime Instant USDC", "Match the Base Morpho V2 vault 0xbeef0e0834849aCC03f0089F01f4F1Eeb06873C9 and preview a withdrawal of the exact amount.", "Rehearse USDC actually arriving on Base; adapter fees apply only to forced assets, and stop if liquidity cannot fill the exit.", "S&P Dec 8 Base assessment, liquidity mismatch weakest", { sim: 1, c: "Base", exitModel: "morpho-v2" }],
  veda: ["Veda · Architecture & Flow of Funds", 7, "BoringVault withdrawal rehearsal", "Identify the exact vault Teller and underlying, the Accountant share rate and fee, and the BoringQueue rules with their configurable wait.", "Paper-exit only: queued or mature is not paid, so check the exact Ink output token and wallet receipt; onward conversion is separate.", "queue maturity, solver fulfillment, underlying exposure", { sim: 1 }],
  gauntlet: ["Morpho · Gauntlet USDC Prime V2; Morpho · Vault App", 7, "Gauntlet USDC Prime V2", "Match the Base V2 vault ending 56f0, not the V1 vault, and preview a withdrawal of the exact amount in the app.", "Simulate redeeming shares into USDC and note that high utilisation may delay the exit.", "utilization, collateral, stablecoin", { sim: 1, c: "Base", exitModel: "morpho-v2" }],
  upshift: ["Upshift USDC app + Vault Contract Interface", 8, "Upshift USDC on Ethereum", "Verify vault 0x80E1048eDE66ec4c364b4F22C8768fc657FF6A42 and upUSDC, preview redemption, and note the standard fee is reported as none, which is not zero gas.", "A request burns shares; track the receiver and returned epoch until USDC arrives, since zero shares can still leave a claim and claimable is not paid.", "queue, pause controls, share rate", { sim: 1, c: "Ethereum", time: "App lists 24h; the actual epoch governs. 30 days is interest accrual, not a lock." }],
  rockawayx: ["Kamino · RWA USDC", 11, "RockawayX Kamino RWA vault", "Match the Solana vault DWSX…7KaP, not Morpho rxUSDCy or Midas mROX, and exclude the Binance Wallet S2 USDC boost that ended Dec 1 2026 UTC.", "Preview an exact USDC exit; market liquidity limits it and shares are not wallet USDC.", "RWA liquidity, credit, curator allocation", { sim: 1, c: "Solana", time: "Yield, exit fees and timing unverified; excluded from gas+carry." }],
  onre: ["OnRe · FAQ and terms", 12, "ONyc eligibility and redemption review", "ONyc is an existing Solana product token and the issuer excludes Vietnam; check direct redemption windows and holding rules, since a secondary quote is not access. Read-only.", "Compare direct redemption with a secondary exit on paper only; neither liquidity nor legal eligibility follows from the snapshot.", "holding windows, access eligibility, reinsurance exposure", { c: "Solana" }],
  opentrade: ["OpenTrade · Vault products / V5 protocol integrations", 7, "flexible vs notice-term review", "Compare the exact product terms and verify onboarding and wallet eligibility; an advertised exit may not apply to every vault.", "Paper-preview redemption; a notice period or unavailable onboarding means no capital.", "eligibility, notice period, counterparty", {}],
  "nonce-capital": ["ether.fi · Reserve, supported networks and withdrawal timelines", 8, "Nonce-curated Liquid Reserve", "Reserve is for US members outside New York and liquidReserve sits on OP Mainnet; allocations do not set the share network.", "Read the redemption asset and rate; shares are not 1:1 cash. Nonce curates and Midas powers the product.", "strategy, share rate, redemption liquidity", { c: "Optimism", time: "~3 days estimated, not promised." }],
  symbiotic: ["Symbiotic Core · Vault and Epochs and Delays", 7, "Core vault epoch review", "Check the vault version, epoch duration and end, and slashing exposure; rewards are not an entitlement.", "Separate a request made in the current epoch from claimable funds after the next epoch, and confirm the exact vault rules.", "slashing, configuration, epoch exit", { c: "Ethereum", time: "After the end of the next epoch, not a fixed number of days." }],
  lagoon: ["Lagoon Docs · Deposit and Withdraw flows", 7, "request-settle-claim review", "Check the deployment, underlying, deposit policy, and last valuation, and separate shares from an unsettled request.", "Track requested, settled, and claimable states; do not count anything before a completed claim.", "settlement liquidity, valuation, curator permissions", { time: "Asynchronous; settlement and claim are separate steps." }],
  curvance: ["Curvance Docs · Loans and Collateral / Withdraw", 7, "collateral exit rehearsal", "Match the exact Monad isolated market and underlying, stay deposit-only, and screen for active debt or collateral.", "Compare the share-conversion estimate, withdrawal preview, and available liquidity; stay read-only if collateral cannot be freed or no quote exists.", "liquidity, rounding, outstanding debt", { c: "Monad", time: "No fixed timing assumed." }],
  "plume-vaults": ["Plume · Vaults, Redemptions and Token docs", 8, "vault redemption review", "Formerly Nest; shares are receipts, pUSD is the stablecoin, and PLUME is the gas and governance token, not a new vault launch.", "An instant exit needs reserves and may carry a liquidity fee; a queued request is not proceeds, so check the vault terms.", "reserve shortfall, RWA liquidity, variable terms", { time: "Queue is vault-specific, some 30-90 days; not a quote." }],
  tydro: ["Tydro FAQ / Merkl USDC campaign", 11, "Ink USDC supply review", "The Merkl example nets USDC supply against eligible debt (USDC/USDe/USDG/USD₮0/GHO), so an equal offset leaves no positive net; points are not APR or payout.", "Keep a same-asset pool withdrawal separate from a swap exit, and expect low liquidity to delay either.", "liquidity, collateral constraints, swap execution", { time: "Depends on pool liquidity." }],
  hyperithm: ["Morpho · Hyperithm USDC Apex and Vault App", 8, "Hyperithm USDC Apex on Monad", "Match the listing ending F371; other vaults' terms do not apply to this one.", "Keep a direct redemption separate from an in-kind outcome; a lending position is not spendable USDC.", "collateral, liquidity at deployment", { c: "Monad" }],
  "k3-capital": ["Morpho · K3 Capital curator and Vault App", 8, "K3 cbMaxxxing USDC on Base", "The Base vault is one example, not the whole row and not Monad.", "Use the Base redemption preview and reserve liquidity; HyperEVM fees and liquidity do not apply.", "deployment mismatch, collateral, redemption liquidity", { c: "Base" }],
  clearstar: ["Morpho · Clearstar cbAssets Vault", 8, "Clearstar cbAssets USDC on Base", "Match the vault ending 3a3c with USDC as the deposit asset; wrapped assets are collateral, not rewards.", "Check vault liquidity rather than total deposits; an in-kind position is separate and wrapped collateral may be thin.", "wrapped collateral liquidity, deployment mismatch", { c: "Base" }],
  "armitage-by-wintermute": ["Armitage · Select vault and Deposit guide", 8, "Wintermute USDC Select on Ethereum", "Match the Core Select USDC vault, not Prime, USDT, or Ecosystem.", "No force-deallocation penalty was listed at review, but gas still applies and cash is not guaranteed at high utilisation.", "utilization, collateral, liquidity", { c: "Ethereum" }],
  "bittensor-dtao": ["Bittensor · Staking and pools", 8, "dTAO subnet exit review", "Identify the netuid and subnet alpha; neither TAO nor alpha implies a future award.", "Unstaking swaps alpha to TAO with slippage; root stake is different and has no pool swap.", "subnet liquidity, price impact", { c: "Bittensor" }],
  "lightning-network": ["Lightning Labs · Payment channel lifecycle", 8, "BTC channel exit review", "Channel capacity is existing BTC, not a launch token or a verified reward.", "Cooperative and force closes differ; after a force close, watch the closer output lock.", "confirmation, settlement delay, channel state", { c: "Bitcoin", time: "Force-close delay is channel-specific, measured in blocks." }],
  saturn: ["Saturn · sUSDat withdrawal queue", 8, "Saturn sUSDat / coverage only", "STRN traded after the seal and points are unpriced; the Active sSTRN fee perk and loyalty points are separate from the sUSDat exit.", "A queued withdrawal NFT is a receipt, not settled USDat.", "STRC and settlement", { c: "Ethereum", hold: 1, time: "Request and settlement are separate." }],
  firelight: ["Firelight · stXRP redemption", 13, "Firelight stXRP on Flare", "Premiums and boosts compound into the stXRP share rate rather than paying out twice, so never add them to the redemption ceiling; the early FXRP claim closed Dec 7 15:00 UTC.", "A swap is a market quote while unstaking gives an FXRP ceiling that slashing can lower.", "slashing, swap liquidity", { c: "Flare", time: "Rest of the current cover period plus the next 30-day period, then manual withdrawal to FXRP." }],
  "galaxy-curation": ["Galaxy · Arc USDC vault", 9, "Galaxy USDC on Arc", "Match the Morpho V2 vault ending 12AF.", "The liquidity ceiling shown is not cash ready; curator moves may be needed, so use an exact-amount preview.", "allocation, usable liquidity", { c: "Arc" }],
  r25: ["R25 · rcUSD redemption agreement", 9, "Sui rcUSD issuer exit", "rcUSDp is the staking receipt and the mrcUSD 4-day label is not for rcUSD.", "rcUSD terms need token delivery plus issuer KYC approval for USDC, with no payout time or fee verified.", "eligibility, settlement", { c: "Sui" }],
  "yuzu-money": ["Yuzu Alpha · yzUSD docs", 9, "Plasma syzUSD exit review", "Unstaking syzUSD returns yzUSD, not USDT0.", "Primary yzUSD to USDT0 redemption needs eligible-investor screening and a secondary swap is separate; no quote is verified.", "eligibility, exit liquidity", { c: "Plasma" }],
  infinifi: ["Yearn · Ethereum exit review", 11, "infiniFi / coverage only", "INFI already trades; siUSD exits to iUSD and liUSD is a separate unwind.", "Separate USDC received from the queued remainder; funded means claimable, not paid.", "post-snapshot token, liquidity", { hold: 1 }],
  "shift-defi": ["Shift DeFi · Vault V1", 9, "Ethereum Liquid USDC", "Match the proxy ending e4b3.", "The operator settles each withdrawal batch before USDC becomes claimable.", "batch settlement, liquidity", { c: "Ethereum" }],
  keyrock: ["Morpho · Arc Prime USDC", 9, "Arc Keyrock Prime USDC", "Match the V2 vault ending 3123.", "The 0.5% charge applies only to force-deallocated assets.", "exit liquidity, penalty", { c: "Arc" }],
  "gami-labs": ["Upshift · Stellar earnUSDC", 10, "Gami earnUSDC", "Match the Stellar contract ending XRUTY.", "Check max_withdraw; if it falls short there is no queued claim, so count only Stellar USDC received.", "2-day label not verified wait", { c: "Stellar" }],
  "tulipa-capital": ["Lagoon · Tulipa USDC", 13, "Ethereum Tulipa USDC", "Vault 74f3 (v0.6.0) charges 1% management and 10% performance fees; these are not exit fees and are separate from any live quote. Read-only.", "Cancel before the NAV proposal if needed; claimable USDC is not paid USDC.", "RWA settlement, liquidity", { c: "Ethereum" }],
  valos: ["Accountable · vUSD", 9, "Monad vUSD", "Whitelist listing; the vault ends c365.", "Pending vUSD is not settled Agora AUSD.", "access, settlement", { c: "Monad" }],
  "reti-pooling": ["TxnLab · Réti rules", 13, "Réti ALGO pools", "Check the pool minimum and gates, and the stake that would remain in the pool after any partial exit.", "Exit fully at any time or leave at least the pool minimum; an early exit can forfeit uncredited rewards.", "pool eligibility, rewards", { c: "Algorand" }],
  noble: ["Noble Dollar · Redeem", 9, "Legacy Noble USDN", "Check USDN, not Noble USDC.", "Redemption delivers wM on Ethereum; swapping to USDC is a separate step.", "relay, swap liquidity", {}],
  "hive-protocol": ["B² · BTC staking", 10, "B² Hive BTC", "B2 rewards are separate from the staked BTC.", "Unstake, then withdraw when ready; the Bitcoin L1 bridge is a separate step.", "lock, bridge", {}],
  b14g: ["b14g · Babylon tool", 10, "Babylon BTC via b14g", "Check the delegation, not Core.", "Early-unbond if needed, wait out the lock, then withdraw BTC.", "timelock, slashing", {}],
  axis: ["Axis · Stake & Unstake", 10, "Ethereum sUSDx V2", "sUSDx is the USDx receipt.", "After the cooldown ends a servicer must act before USDx becomes claimable.", "queue, backing", { c: "Ethereum" }],
  "mezo-earn": ["Mezo · veBTC", 10, "Mezo veBTC", "MEZO launched Apr 1 2026, so this is coverage, not a fresh launch.", "After lock expiry withdraw BTC on Mezo; the L1 bridge is separate.", "lock, bridge", { hold: 1 }],
  "tori-finance": ["Tori · strUSD / Redemption", 10, "Ethereum strUSD", "Match the vault ending 5815.", "Unstake to trUSD first; direct USDC redemption needs approval.", "cooldown, eligibility", { c: "Ethereum" }],
  ember: ["Bluefin · Ember Sui", 10, "Sui eEARN", "eEARN is the USDC receipt.", "Queued or skipped is not paid; check the receiver's USDC balance.", "queue liquidity", { c: "Sui" }],
  lofty: ["Lofty · Marketplace", 9, "Algorand property shares", "Match the property-specific share, not the payment token USDL.", "A filled sale pays USDL, not USD; conversion to USDC is separate.", "fill, fees, conversion", { c: "Algorand", time: "A limit order may not fill; conversion may take business days." }],
  "doppler-finance": ["Doppler · XDP recap / XRP Vault", null, "XRP Vault / coverage only", "XDP launched before the snapshot and vault XRP is not XDP.", "XRPL XRP withdrawals wait 7 days plus batch processing.", "custody, counterparty", { c: "XRP Ledger", hold: 1 }],
  usdd: ["USDD Docs · Core Features and Vault Guide", 7, "data discrepancy / read-only", "USDD is an existing stablecoin; keep the watchlist row for sealed coverage, treat it as no fresh opportunity, and do not mint.", "Record the discrepancy and pause; check asset identity before interpreting the valuation.", "snapshot blind spot, collateral, peg", { hold: 1 }],
};

const cents = (x) => Math.round(x * 100) / 100;
const money = (x) => `$${x.toFixed(2)}`;

export function farm(p) {
  const category = String(p.category || "").toLowerCase();
  const generic = GENERIC.find(([pattern]) => pattern.test(category)) || FALLBACK;
  const doc = DOCUMENTED[p.slug];
  const opts = doc ? doc[6] : {};
  const chain = opts.c || p.chains?.[0] || "not specified";
  const route = doc ? doc[2] : generic[1];
  const preflight = doc ? doc[3] : generic[2];
  const exit = doc ? doc[4] : generic[3];
  const risk = doc ? doc[5] : generic[5];
  const tx = doc && !opts.sim ? 0 : generic[4];
  const gas = GAS[String(chain).toLowerCase()];
  const fee = tx > 0 && gas ? [cents(tx * gas[0]), cents(tx * gas[1])] : null;
  const cap = tx > 0 ? 100 : 0;
  const days = tx > 0 ? 14 : 7;
  const high = fee ? cents(fee[1] + modeledCarry(cap, days)) : null;
  const hold = Boolean(opts.hold);
  const source = doc
    ? doc[1]
      ? `${doc[0]} (checked 2026-12-${String(doc[1]).padStart(2, "0")})`
      : doc[0]
    : null;

  const steps = [
    `Verify ${p.name} and its ${chain} deployment in official docs, incl. access and withdrawals. Cost $0, 5 min.`,
    `${preflight} Cost $0 preflight, 7 min.`,
  ];
  if (tx > 0 && fee) {
    steps.push(
      `Simulate a $100 test position without signing; review approvals and fees first. Cost ${money(fee[0])}–${money(fee[1])} gas, 8 min.`,
    );
  } else if (tx > 0) {
    steps.push(
      "Paper-only $100 example; do not commit while gas on this chain is unknown. Cost $0, 8 min.",
    );
  } else {
    steps.push(
      "Set no deposit; record published participation criteria and revisit triggers. Cost $0, 3 min.",
    );
  }
  if (tx > 0) {
    steps.push(
      `Monitor 14 days; stop early if exit liquidity, terms, or risk worsen. Cost ~${money(modeledCarry(cap, days))} carry, 5 min hands-on.`,
    );
  } else {
    steps.push(
      "Re-read official updates after 7 days; absent terms are not eligibility evidence. Cost $0, 5 min.",
    );
  }
  const exitCost =
    tx > 0 && fee
      ? `Exit gas sits inside the ${money(fee[0])}–${money(fee[1])} round-trip range; slippage excluded.`
      : tx > 0
        ? "No exit gas estimate exists for this chain, so this stays a rehearsal only."
        : "Cost $0.";
  steps.push(`${exit} ${exitCost} Time 5-10 min.`);

  const plan = {
    route,
    chain,
    risk,
    cap,
    days,
    minutes: 5 + 7 + (tx > 0 ? 8 : 3) + 5 + 10,
    tx,
    fee,
    high,
    source,
    timing: opts.time || null,
    hold,
    exitModel: opts.exitModel || null,
    status: hold ? "Coverage hold" : tx > 0 && fee ? "Model only" : "Watch / no capital",
  };
  return { plan, steps };
}
