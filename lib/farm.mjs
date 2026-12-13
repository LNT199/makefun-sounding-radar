// Farm plans: a rehearsed, costed path in and out for each ranked protocol.
// Gas figures are scenario ranges, carry is a simple opportunity-cost model,
// and no yield, points, or reward is ever credited against the hurdle.
export const CARRY_RATE = 0.04;
export const modeledCarry = (cap, days) => cap * CARRY_RATE * days / 365;
const GAS = {ethereum: [3, 20], solana: [0.02, 0.75], arbitrum: [0.1, 1.5],
  base: [0.06, 1.25], optimism: [0.08, 1.5], polygon: [0.04, 1],
  bsc: [0.1, 2], avalanche: [0.1, 2]};
// Category templates, pipe-delimited: keywords, route, tx, risk, pre, exit.
// Keyword alternation also uses pipes, so fields are popped from the end and
// whatever remains rejoins into the keyword pattern.
const CATEGORY = `lending|cdp|collateral|single-asset lending|2|liquidity and collateral|Compare deposit-only market and utilization; stay unlevered in the original asset.|Recheck withdrawal liquidity/utilization; withdraw original asset via same market.
risk curator|vault|yield|allocator|basis|vault deposit|3|strategy, queue and share price|Check share token, mandate, assets, fees, redemption queue, waiting period.|Request redemption, record queue/cooldown, redeem when eligible, reconcile shares.
dex|liquidity manager|liquidity position|4|impermanent loss and slippage|Check pool depth, volume, fee tier, exposure; simulate adding/removing small position first.|Remove liquidity, collect fees, compare exit basket with holding original assets.
derivative|options|leveraged|risk-first observation|0|liquidation and funding|Read margin/liquidation rules; model on paper; no levered position for eligibility.|Close observation window; check for official qualifying activity.
rwa|payments|asset|access and redemption check|0|access restrictions and redemption|Confirm country restrictions, identity checks, minimum, redemption days first.|Use contractual redemption window/fees; assume no secondary liquidity.
prediction|gambl|bet|read-only review|0|settlement and jurisdiction|Read terms/official docs only; no wager, no capital.|Close review: no wager, no unverified reward counted.`
  .split('\n').map(line => {
    const parts = line.split('|'), exit = parts.pop(), pre = parts.pop();
    const risk = parts.pop(), tx = Number(parts.pop()), route = parts.pop();
    return [new RegExp(parts.join('|'), 'i'), route, tx, risk, pre, exit];
  });
const FALLBACK = ['verification only', 0, 'unknown product path',
  'Identify actual product in official docs; never substitute a similarly named protocol.',
  'Stay read-only unless entry and exit are both verified officially.'];
// Source-backed routes, one per line, pipe-delimited: slug, source, checked
// December day, route, preflight, exit, risk, overrides (s=paper sim,
// c=chain, t=timing, h=coverage hold, x=exit model). Read-only unless s.
const DOCUMENTED = new Map(`steakhouse-financial|Steakhouse · Prime Instant; Morpho · Vault App; Dec 8 vault assessment|10|Steakhouse Prime Instant USDC|Base Morpho V2 vault 0xbeef0e0834849aCC03f0089F01f4F1Eeb06873C9; preview exact withdrawal.|Rehearse Base USDC receipt; adapter fees only if forced; stop if liquidity short.|S&P Dec 8 Base assessment: liquidity mismatch weakest point|s,c=Base,x=morpho-v2
veda|Veda · Architecture & Flow of Funds|7|BoringVault withdrawal rehearsal|Exact Teller/underlying; Accountant rate/fee, BoringQueue rules, configurable wait.|Paper: queued/mature ≠ paid; check Ink output token/wallet receipt; conversion separate.|queue maturity, solver fulfillment, underlying exposure|s
gauntlet|Morpho · Gauntlet USDC Prime V2; Morpho · Vault App|7|Gauntlet USDC Prime V2|Base V2 vault ending 56f0, not V1; preview exact withdrawal.|Simulate redeeming to USDC; high utilization may delay exit.|utilization, collateral exposure, stablecoin risk|s,c=Base,x=morpho-v2
upshift|Upshift USDC app + Vault Contract Interface|8|Upshift USDC on Ethereum|Verify vault 0x80E1048eDE66ec4c364b4F22C8768fc657FF6A42/upUSDC; preview redemption; standard fee none ≠ zero gas.|Request burns shares; track receiver/epoch until USDC arrives; zero shares can leave claim; claimable ≠ paid.|queue, pause controls, share-rate risk|s,c=Ethereum,t=App lists 24h; epoch governs claim; 30d is accrual, not lock.
rockawayx|Kamino · RWA USDC|11|RockawayX Kamino RWA vault|Solana vault DWSX…7KaP, not rxUSDCy/mROX; Binance S2 USDC boost ended Dec 1 2026 UTC — exclude.|Preview exact USDC exit; liquidity limits it; shares ≠ wallet USDC.|RWA liquidity, credit, curator allocation|s,c=Solana,t=Yield/fees/timing unverified; gas+carry excludes them.
onre|OnRe · ONyc and FAQ|7|ONyc eligibility and redemption review|ONyc: existing Solana token; check direct redemption eligibility/windows/holding vs secondary market.|Paper-compare direct vs secondary exit; liquidity/eligibility ≠ snapshot.|holding windows, access eligibility, reinsurance-linked exposure|c=Solana
opentrade|OpenTrade · Vault products / V5 protocol integrations|7|OpenTrade flexible vs notice-term review|Compare flexible/notice terms; verify onboarding/wallet eligibility; advertised exit may not fit all vaults.|Paper preview, sample shares; notice/unavailable onboarding = no capital.|eligibility, product-specific notice period, asset counterparty exposure|
nonce-capital|ether.fi · Reserve, supported networks and withdrawal timelines|8|Nonce-curated Liquid Reserve|Reserve: US members outside New York; liquidReserve on OP Mainnet; allocations ≠ share network.|Read redemption asset/rate; shares ≠ 1:1 cash; Nonce curates, Midas powers product.|strategy, share rate, redemption liquidity|c=Optimism,t=~3 days estimated, not promised; liquidity/settlement can delay.
symbiotic|Symbiotic Core · Vault and Epochs and Delays|7|Core vault epoch review|Vault version, epoch duration/end, slashing; displayed rewards ≠ entitlement.|Current-epoch request ≠ claimable after next epoch; confirm vault rules.|slashing, vault configuration, epoch-based exit|c=Ethereum,t=After next epoch ends, not fixed days.
lagoon|Lagoon Docs · Deposit and Withdraw flows|7|Lagoon request-settle-claim review|Deployment, underlying, deposit policy, last valuation; shares ≠ unsettled request.|Track requested/settled/claimable; count nothing pre-claim; review liquidity/valuation.|settlement liquidity, valuation, curator permissions|t=Asynchronous; settlement/claim separate.
curvance|Curvance Docs · Loans and Collateral / Withdraw|7|Curvance collateral exit rehearsal|Match Monad isolated market/underlying; deposit-only; screen debt/collateral.|Share-conversion estimate ≠ withdrawal preview/liquidity; read-only if collateral stuck/no quote.|liquidity, rounding of share redemption, outstanding debt|c=Monad,t=No fixed timing; preview/liquidity separate.
plume-vaults|Plume · Vaults, Redemptions and Token docs|8|Plume vault redemption review|Formerly Nest; shares=receipts, pUSD stablecoin, PLUME gas/governance — not new launch.|Instant exit needs reserves, may carry fee; queued ≠ proceeds; check exact terms.|reserve shortfall, underlying RWA liquidity, variable terms|t=Queue vault-specific; some 30–90 days; not a quote.
tydro|Tydro FAQ / Merkl USDC campaign|11|Ink USDC supply review|Merkl: supply less eligible debt (USDC/USDe/USDG/USD₮0/GHO); equal offset = no net supply; points ≠ APR/payout.|Pool withdrawal ≠ swap exit; low liquidity can delay either.|liquidity, collateral constraints, swap execution|t=Pool-liquidity dependent; no fixed time.
hyperithm|Morpho · Hyperithm USDC Apex and Vault App|8|Hyperithm USDC Apex on Monad|Monad USDC Apex ending F371; other Hyperithm vault terms do not apply.|Direct redemption ≠ in-kind; lending position ≠ wallet USDC.|collateral exposure and liquidity at selected deployment|c=Monad
k3-capital|Morpho · K3 Capital curator and Vault App|8|K3 cbMaxxxing USDC on Base|Base vault: one example, not whole K3/Monad deployment.|Base preview/reserve liquidity; HyperEVM liquidity/fees N/A.|deployment mismatch, vault collateral, redemption liquidity|c=Base
clearstar|Morpho · Clearstar cbAssets Vault|8|Clearstar cbAssets USDC on Base|Base vault ending 3a3c; USDC deposit; wrapped assets=collateral, not rewards.|Vault liquidity ≠ total deposits; in-kind ≠ wallet USDC; wrapped collateral thin.|wrapped collateral liquidity, deployment mismatch|c=Base
armitage-by-wintermute|Armitage · Select vault and Deposit guide|8|Wintermute USDC Select on Ethereum|Core Select USDC, not Prime/USDT/Ecosystem.|No force-deallocation penalty at review; gas/cash at high utilization not guaranteed.|market utilization, collateral, liquidity|c=Ethereum
bittensor-dtao|Bittensor · Staking and pools|8|dTAO subnet exit review|Netuid/existing alpha; TAO/alpha ≠ future dTAO award.|Unstaking swaps alpha→TAO, slippage; root stake differs, no pool swap.|subnet liquidity, price impact|c=Bittensor
lightning-network|Lightning Labs · Payment channel lifecycle|8|Lightning BTC channel exit review|Capacity=existing BTC, not launch token/verified reward.|Cooperative vs force close differ; watch closer output lock after force close.|confirmation, settlement delay, channel state|c=Bitcoin,t=Force-close delay channel-specific, in blocks.
saturn|Saturn · sUSDat withdrawal queue|8|Saturn sUSDat on Ethereum|Keep USDat/sUSDat distinct; Gravity points unpriced.|Queued withdrawal NFT is receipt, not settled USDat.|STRC exposure, settlement|c=Ethereum,t=Request and settlement separate.
firelight|Firelight · stXRP redemption|8|Firelight stXRP on Flare|stXRP over FXRP; early FXRP claim closed Dec 7 15:00 UTC.|Swap at market; unstaking stops accrual, ceiling can be slashed.|slashing, market liquidity|c=Flare,t=Rest of cover period + full next 30d, then manual FXRP withdrawal.
galaxy-curation|Galaxy · Arc USDC vault|9|Galaxy USDC on Arc|Morpho V2 vault ending 12AF.|Ceiling ≠ cash ready; curator moves may be needed; exact preview.|allocation, usable liquidity|c=Arc
r25|R25 · rcUSD redemption agreement|9|Sui rcUSD issuer exit|rcUSDp=staking receipt; mrcUSD 4d label ≠ rcUSD.|Token delivery + issuer KYC for USDC; payout time/fee unverified.|eligibility, settlement|c=Sui
yuzu-money|Yuzu Alpha · yzUSD docs|9|Plasma syzUSD exit review|Unstake syzUSD→yzUSD, not USDT0.|yzUSD→USDT0 needs investor screening; swap separate; no quote verified.|eligibility, exit liquidity|c=Plasma
infinifi|Yearn · Ethereum exit review|11|infiniFi / coverage only|INFI traded; siUSD→iUSD on Ethereum; liUSD separate.|USDC received ≠ queued remainder; funded=claimable, not paid.|post-snapshot token; liquidity|h
shift-defi|Shift DeFi · Vault V1|9|Ethereum Liquid USDC|Match proxy ending e4b3.|Operator settles each withdrawal batch before USDC claimable.|batch settlement, liquidity|
keyrock|Morpho · Arc Prime USDC|9|Arc Keyrock Prime USDC|Match V2 vault ending 3123.|0.5% only on force-deallocated assets.|exit liquidity, penalty|
gami-labs|Upshift · Stellar earnUSDC|10|Gami earnUSDC|Match Stellar contract ending XRUTY.|Check max_withdraw; if short, no queued claim; count only Stellar USDC received.|2-day label not a verified wait|c=Stellar
tulipa-capital|Lagoon · Tulipa USDC|9|Ethereum Tulipa USDC|Match Lagoon v0.6.0 vault ending 74f3.|Cancel only before epoch valuation proposed; claimable USDC not yet in wallet.|RWA settlement, liquidity|c=Ethereum
valos|Accountable · vUSD|9|Monad vUSD|Check whitelist; vault ends c365.|Pending vUSD ≠ settled Agora AUSD.|access, settlement|
reti-pooling|TxnLab · Réti Rewards|9|Réti ALGO pools|Check validator minimum/gates.|Full unstake need not wait for reward epoch; early exit may forfeit uncredited rewards.|pool eligibility, rewards|
noble|Noble Dollar · Redeem|9|Legacy Noble USDN|Check USDN, not Noble USDC.|Redemption delivers wM on Ethereum; USDC swap separate.|relay, swap liquidity|
hive-protocol|B² · BTC staking|10|B² Hive BTC|Keep B2 rewards separate from staked BTC.|Unstake/withdraw when ready; Bitcoin L1 bridge separate.|lock, bridge|
b14g|b14g · Babylon tool|10|Babylon BTC via b14g|Check Babylon delegation, not Core.|Early unbond; wait out lock; withdraw BTC.|timelock, slashing|
axis|Axis · Stake & Unstake|10|Ethereum sUSDx V2|sUSDx is USDx receipt.|Cooldown ends; servicer must act before USDx claimable.|queue, backing|
mezo-earn|Mezo · veBTC|10|Mezo veBTC|MEZO launched Apr 1 2026; existing-token coverage, not fresh launch.|After lock expiry withdraw BTC on Mezo; Bitcoin L1 bridge separate.|lock, bridge|h
tori-finance|Tori · strUSD / Redemption|10|Ethereum strUSD|Match vault ending 5815.|Unstake to trUSD first; direct USDC redemption needs approval.|cooldown, eligibility|
ember|Bluefin · Ember Sui|10|Sui eEARN|eEARN is USDC receipt.|Queued/skipped ≠ paid; check receiver USDC.|queue liquidity|c=Sui
lofty|Lofty · Marketplace|9|Algorand property shares|Property share, not payment token USDL.|Sale pays USDL, not USD; USDC conversion separate.|fill, fees, conversion|t=Order may not fill; conversion may take business days.
doppler-finance|Doppler · XDP recap / XRP Vault|0|XRP Vault / coverage only|XDP pre-snapshot; vault XRP ≠ XDP.|XRPL withdrawals: 7d wait, batches.|custody, counterparty exposure|c=XRP Ledger,h
usdd|USDD Docs · Core Features and Vault Guide|7|data discrepancy / read-only|Existing stablecoin documented; watchlist row kept for coverage; not fresh opportunity; do not mint.|Record discrepancy, pause; verify asset identity before interpreting valuation.|snapshot blind spot; collateral and peg risk|h`
  .split('\n').map(line => {
    const [slug, source, day, route, pre, exit, risk, over = ''] = line.split('|');
    const o = {}, tAt = over.search(/(^|,)t=/);
    const head = tAt < 0 ? over : over.slice(0, tAt);
    if (tAt >= 0) o.t = over.slice(tAt + (over[tAt] === ',' ? 3 : 2));
    for (const token of head.split(',').filter(Boolean)) {
      const at = token.indexOf('=');
      if (at < 0) o[token] = 1; else o[token.slice(0, at)] = token.slice(at + 1);
    }
    return [slug, {source, day: Number(day), route, pre, exit, risk, o}];
  }));
function categoryRoute(category) {
  const hit = CATEGORY.find(([re]) => category && re.test(category));
  const [, route, tx, risk, pre, exit] = hit || [null, ...FALLBACK];
  return {route, tx, risk, pre, exit};
}
const money = v => '$' + v.toFixed(2);

// Assemble one plan: documented routes override the category template, gas is
// quoted only where a scenario range exists, and every step carries its own
// cost and time so the reader can audit the hurdle line by line.
export function buildPlan(p) {
  const cat = categoryRoute(p.category), doc = DOCUMENTED.get(p.slug);
  const o = doc ? doc.o : {};
  const chain = o.c || (p.chains && p.chains[0]) || 'not specified';
  const tx = doc && !o.s ? 0 : cat.tx;
  const gas = GAS[String(chain).toLowerCase()];
  const fee = tx > 0 && gas
    ? [Math.round(tx * gas[0] * 100) / 100, Math.round(tx * gas[1] * 100) / 100] : null;
  const cap = tx ? 100 : 0, days = tx ? 14 : 7, hold = !!o.h;
  const carry = modeledCarry(cap, days);
  const steps = [
    `Verify ${p.name}/${chain} deployment in official docs, incl. access/withdrawal. Cost: $0. Time: 5 min.`,
    `${doc ? doc.pre : cat.pre} Cost: $0 for the preflight. Time: 7 min.`,
    tx > 0 && fee
      ? `Simulate $100 position without signing; review approvals/fees. Cost: estimated round-trip gas ${money(fee[0])}–${money(fee[1])}. Time: 8 min.`
      : tx > 0
        ? 'Paper-only $100 example; no capital while gas unknown. Cost: no gas estimate. Time: 8 min.'
        : 'No deposit; record published participation criteria. Cost: $0. Time: 3 min.',
    tx > 0
      ? `Monitor 14d; stop if exit liquidity/terms/risk worsen. Cost: ~${money(carry)} modeled carry, excl. risk losses. Time: 5 min hands-on.`
      : 'Read official updates after 7d; no terms ≠ eligibility evidence. Cost: $0. Time: 5 min.',
    `${doc ? doc.exit : cat.exit} Cost: ${tx > 0 && fee
      ? 'exit gas in range, slippage excluded'
      : tx > 0 ? 'no exit gas estimate; rehearsal only' : '$0'}. Time: 5–10 min.`,
  ];
  const minutes = steps.reduce((sum, s) =>
    sum + Number(s.match(/Time: (?:\d+–)?(\d+) min/)[1]), 0);
  return {steps, plan: {route: doc ? doc.route : cat.route, chain,
    risk: doc ? doc.risk : cat.risk, cap, days, minutes, tx, fee,
    high: fee ? fee[1] + carry : null,
    source: doc ? doc.source + (doc.day
      ? ` (checked 2026-12-${String(doc.day).padStart(2, '0')})` : '') : null,
    timing: o.t || null, hold, exitModel: o.x || null,
    status: hold ? 'Coverage hold' : tx > 0 && gas ? 'Model only' : 'Watch / no capital'}};
}