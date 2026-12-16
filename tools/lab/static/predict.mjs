/**
 * Small-data, offline ranking helper for configuration sweeps.
 *
 * Input rows are individual runs. Runs sharing the same parameter values are
 * grouped before fitting, so repeated seeds estimate a setting's mean rather
 * than giving that setting extra influence. The model is a standardized ridge
 * linear regression; it is deliberately simple and does not model interactions.
 */

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const keyFor = (values, paths) => JSON.stringify(paths.map((p) => values[p]));

function solve(matrix, vector) {
  const n = vector.length;
  const a = matrix.map((row, i) => [...row, vector[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-10) { a[col][col] += 1e-6; }
    else [a[col], a[pivot]] = [a[pivot], a[col]];
    const d = a[col][col];
    for (let j = col; j <= n; j++) a[col][j] /= d;
    for (let r = 0; r < n; r++) if (r !== col) {
      const f = a[r][col];
      for (let j = col; j <= n; j++) a[r][j] -= f * a[col][j];
    }
  }
  return a.map((row) => row[n]);
}

function fit(groups, paths, ridge = 1) {
  const means = paths.map((p) => groups.reduce((s, g) => s + g.values[p], 0) / groups.length);
  const scales = paths.map((p, i) => {
    const variance = groups.reduce((s, g) => s + (g.values[p] - means[i]) ** 2, 0) / groups.length;
    return Math.sqrt(variance) || 1;
  });
  const yMean = groups.reduce((s, g) => s + g.target, 0) / groups.length;
  const cols = paths.length + 1;
  const xtx = Array.from({ length: cols }, () => Array(cols).fill(0));
  const xty = Array(cols).fill(0);
  for (const g of groups) {
    const x = [1, ...paths.map((p, i) => (g.values[p] - means[i]) / scales[i])];
    const y = g.target - yMean;
    for (let i = 0; i < cols; i++) {
      xty[i] += x[i] * y;
      for (let j = 0; j < cols; j++) xtx[i][j] += x[i] * x[j];
    }
  }
  // Leave the intercept unpenalized. A modest fixed penalty limits unstable
  // coefficients when there are many knobs relative to tested configurations.
  for (let i = 1; i < cols; i++) xtx[i][i] += ridge;
  const beta = solve(xtx, xty);
  return (values) => clamp(yMean + paths.reduce((s, p, i) => s + beta[i + 1] * ((values[p] - means[i]) / scales[i]), 0), 0, 100);
}

function groupRows(rows, paths) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFor(row.values, paths);
    let g = map.get(key);
    if (!g) { g = { values: Object.fromEntries(paths.map((p) => [p, row.values[p]])), total: 0, n: 0, seeds: new Set() }; map.set(key, g); }
    g.total += row.target; g.n++; g.seeds.add(row.seed);
  }
  return [...map.values()].map((g) => ({ ...g, target: g.total / g.n }));
}

/** Rank candidate parameter configurations using completed runs as evidence. */
export function rank(rows, candidates) {
  const warnings = [];
  if (!Array.isArray(rows) || !Array.isArray(candidates)) throw new TypeError('rows and candidates must be arrays');
  if (!rows.length || !candidates.length) return { recommendations: [], validation: { status: 'unvalidated', reason: 'Need at least one run and one candidate.' }, warnings: ['No prediction was made because the input is empty.'] };
  const paths = Object.keys(candidates[0] ?? {}).sort();
  if (!paths.length) throw new TypeError('each candidate must include at least one parameter value');
  for (const [i, row] of rows.entries()) {
    if (!Number.isFinite(row?.seed) || !Number.isFinite(row?.target) || row.target < 0 || row.target > 100 || !row.values || paths.some((p) => !Number.isFinite(row.values[p]))) {
      throw new TypeError(`invalid row at index ${i}: expected finite seed, target 0..100, and every candidate parameter`);
    }
  }
  for (const [i, c] of candidates.entries()) if (!c || paths.some((p) => !Number.isFinite(c[p]))) throw new TypeError(`invalid candidate at index ${i}: expected finite values for ${paths.join(', ')}`);

  const groups = groupRows(rows, paths);
  if (groups.length < 3) warnings.push('Fewer than three distinct tested configurations; ranking is weakly supported.');
  const allSeeds = new Set(rows.map((r) => r.seed));
  if (allSeeds.size < 3) warnings.push('Fewer than three distinct seeds; seed-to-seed variability is poorly measured.');
  warnings.push('The model is additive and linear; it does not learn parameter interactions or nonlinear effects.');
  const ranges = Object.fromEntries(paths.map((p) => [p, [Math.min(...groups.map((r) => r.values[p])), Math.max(...groups.map((r) => r.values[p]))]]));
  const outOfRangePaths = new Set();
  for (const c of candidates) for (const p of paths) if (c[p] < ranges[p][0] || c[p] > ranges[p][1]) outOfRangePaths.add(p);
  if (outOfRangePaths.size) warnings.push(`Some candidate values are outside the tested range (${[...outOfRangePaths].join(', ')}); their predictions are extrapolations.`);

  const predict = fit(groups, paths);
  const scored = candidates.map((values) => ({ values: { ...values }, prediction: Number(predict(values).toFixed(2)), extrapolated: paths.some((p) => values[p] < ranges[p][0] || values[p] > ranges[p][1]) }));
  // Keep tested territory ahead of extrapolations even when the linear model
  // assigns an extrapolated point a deceptively high score.
  scored.sort((a, b) => Number(a.extrapolated) - Number(b.extrapolated) || b.prediction - a.prediction);

  let validation;
  if (groups.length >= 3) {
    const errors = [], baselineErrors = [];
    const folds=groups.length>100?10:groups.length;
    for (let i = 0; i < folds; i++) {
      const train = groups.filter((_, j) => j % folds !== i);
      const predictor = fit(train, paths);
      const baseline = train.reduce((s, g) => s + g.target, 0) / train.length;
      for(let j=i;j<groups.length;j+=folds){errors.push(Math.abs(predictor(groups[j].values)-groups[j].target));baselineErrors.push(Math.abs(baseline-groups[j].target))}
    }
    const mae = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const rmse = (xs) => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length);
    const modelMae = mae(errors), baselineMae = mae(baselineErrors);
    validation = {
      status: folds===groups.length?'leave-one-configuration-out':'10-fold by configuration', configurations: groups.length,
      games: rows.length, distinctSeeds: allSeeds.size,
      mae: Number(modelMae.toFixed(2)), rmse: Number(rmse(errors).toFixed(2)),
      baselineMae: Number(baselineMae.toFixed(2)),
      beatsNaiveBaseline: modelMae < baselineMae,
      note: 'Each held-out point is a configuration mean across its seeds; this checks interpolation across settings, not transfer to unseen seeds or interactions.'
    };
  } else {
    validation = { status: 'unvalidated', reason: 'Leave-one-configuration-out validation requires at least three distinct tested configurations.', configurations: groups.length, games: rows.length, distinctSeeds: allSeeds.size };
    warnings.push('Predictions are unvalidated; treat the ranking as exploratory.');
  }
  return { recommendations: scored, validation, warnings };
}

export default { rank };
