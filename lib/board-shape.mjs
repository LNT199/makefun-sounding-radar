// Shape guard for the published board: every ranked row must carry
// a short, readable set of farm steps before anything is written.

export function validateFarmSteps(rows) {
  for (const row of rows) {
    const steps = row.farm_steps;
    if (!Array.isArray(steps) || steps.length < 3 || steps.length > 12) {
      throw new Error(`farm steps out of range for ${row.slug}`);
    }
    for (const step of steps) {
      const text = String(step).trim();
      if (text.length < 20 || text.length > 600) {
        throw new Error(`farm step length out of range for ${row.slug}`);
      }
    }
  }
  return rows;
}
