// Paper rehearsals: a Morpho-style vault withdrawal that can fall back to an
// in-kind lending position, and a queued exit where maturity alone does not
// put assets in the wallet. Nothing here is a quote.
(function () {
  var cents = function (v) {
    var n = Math.min(100000000, Math.max(0, Number(v) || 0));
    return Math.round(n * 100);
  };
  window.exitScenario = function (input) {
    var request = cents(input.request), direct = cents(input.direct);
    var capacity = cents(input.capacity);
    var feeRate = Math.max(0, Number(input.feePct) || 0) / 100;
    var out = {wallet: 0, market: 0, vault: 0, fee: 0, status: ''};
    if (request === 0) {
      out.status = 'Enter a positive request amount.';
      return out;
    }
    var directPart = Math.min(request, direct), remainder = request - directPart;
    out.wallet = directPart / 100;
    if (remainder === 0) {
      out.status = 'Full direct exit: preview covers request in wallet USDC.';
      return out;
    }
    if (input.mode !== 'available') {
      out.vault = remainder / 100;
      out.status = 'Partial direct exit: remainder stays in vault'
        + (input.mode === 'unavailable' ? '; no in-kind route.' : '.');
      return out;
    }
    var gross = Math.min(remainder, capacity);
    var net = Math.round(gross / (1 + feeRate));
    out.market = net / 100;
    out.fee = (gross - net) / 100;
    out.vault = (remainder - gross) / 100;
    out.status = gross < remainder
      ? 'Capacity-limited: part in kind, rest stays in vault.'
      : 'In-kind conversion: shortfall as lending position, net of fee.';
    return out;
  };
  // Fixed queue fixture: 100 shares, 24h maturity, 12h to solve. The states
  // separate queued, eligible, and actually paid.
  window.queueFixture = function (state) {
    var table = {
      pending: [100, 0, 0, 12, 'Pending, hour 12: queued, unmatured, wallet empty.'],
      eligible: [100, 0, 0, 30, 'Eligible, hour 30, unfilled: matured, still queued, wallet empty.'],
      expired: [100, 0, 0, 37, 'Expired, hour 37: lapsed unfilled, still queued here, unpaid.'],
      cancelled: [0, 100, 0, 37, 'Cancelled after hour 37: 100 shares returned, no output.'],
      filled: [0, 0, 99, 30, 'Filled, hour 30: queue empty, 99 assets in wallet (paper).'],
    };
    var r = table[state] || table.pending;
    return {queued: r[0], returned: r[1], wallet: r[2], hour: r[3], status: r[4]};
  };
})();
