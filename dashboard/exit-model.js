// Offline exit accounting: split a hypothetical withdrawal into
// cash received, in-kind market position, balance left in the
// vault, and a modelled fee. Amounts are fictional fixtures for
// rehearsal, never a liquidity quote.
(function () {
  function clamp(value, low, high) {
    var n = Number(value);
    if (!Number.isFinite(n)) n = 0;
    return Math.min(high, Math.max(low, n));
  }
  function cents(value) {
    return Math.round(value * 100) / 100;
  }
  // amount: requested exit. direct: dollars the vault can pay
  // directly. capacity: optional ceiling on direct payment.
  // feePct: modelled fee percentage taken from the direct leg.
  function exitScenario(amount, direct, mode, capacity, feePct) {
    var requested = clamp(amount, 0, 1e12);
    var directAvailable = clamp(direct, 0, requested);
    var cap = clamp(capacity, 0, 1e12);
    var feeRate = clamp(feePct, 0, 100) / 100;
    var directGross = Math.min(directAvailable, cap > 0 ? cap : requested);
    var wallet = 0;
    var market = 0;
    var vault = requested;
    var fee = 0;
    var status;
    if (requested === 0) {
      status = "Nothing requested: enter an amount to rehearse the exit split.";
      vault = 0;
    } else if (mode === "queued") {
      status =
        "Queued: the full amount stays in the vault until settlement; a queued request is not cash received.";
    } else if (mode === "available") {
      fee = cents(directGross * feeRate);
      wallet = cents(directGross - fee);
      vault = cents(requested - directGross);
      status =
        vault > 0
          ? "Available-only: direct liquidity is paid to the wallet and the remainder stays in the vault."
          : "Available-only: direct liquidity covers the whole request, less the modelled fee.";
    } else {
      fee = cents(directGross * feeRate);
      wallet = cents(directGross - fee);
      market = cents(requested - directGross);
      vault = 0;
      status =
        market > 0
          ? "Full exit: the direct leg reaches the wallet and the rest leaves as an in-kind market position, not cash."
          : "Full direct exit: the whole request reaches the wallet, less the modelled fee.";
    }
    return { wallet: cents(wallet), market: cents(market), vault: cents(vault), fee: cents(fee), status: status };
  }
  window.ExitModel = { exitScenario: exitScenario };
})();
