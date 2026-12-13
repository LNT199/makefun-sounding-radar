// Board shape guard: every ranked row must carry a readable, bounded set of
// farm steps before anything is written out.
export function validateFarmSteps(steps, slug) {
  if (!Array.isArray(steps) || steps.length < 3 || steps.length > 12)
    throw new Error(`Farm steps for ${slug}: expected 3..12, got ${steps && steps.length}`);
  for (const step of steps) {
    const n = String(step).trim().length;
    if (n < 20 || n > 600)
      throw new Error(`Farm step for ${slug} is ${n} chars, outside 20..600`);
  }
  return steps;
}
export function validateBoard(rows, watchlist) {
  if (rows.length < 100 || rows.length > 4000)
    throw new Error('Board size outside 100..4000: ' + rows.length);
  const slugs = new Set(rows.map(r => r.slug));
  const missing = watchlist.filter(s => !slugs.has(s));
  if (missing.length) throw new Error('Watchlist not fully covered: ' + missing.join(', '));
  rows.forEach((row, i) => {
    if (row.rank !== i + 1) throw new Error('Rank gap at ' + row.slug);
    validateFarmSteps(row.farm_steps, row.slug);
  });
  return rows;
}
