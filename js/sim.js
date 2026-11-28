// Simulated election night: FICTITIOUS results, for testing the map before the real data arrive.
//
// Start: each municipality's 2023 result. Each run draws at random a national swing per candidacy, a national change
// in turnout and a local variation per municipality (nothing comes from polls). The count: each polling station
// reports at a random time after 20:00, small towns earlier than big cities and the Canary Islands an hour later, as
// on a real night; the counted votes of a municipality grow with its stations.

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeSim(geo, base, seed = Date.now(), senado = null) {
  const rnd = mulberry32(seed);
  const normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const rnd2 = mulberry32(seed ^ 0x5bd1e995); // the polling stations' own draws (see stationsOf)
  const normal2 = () => Math.sqrt(-2 * Math.log(rnd2() || 1e-9)) * Math.cos(2 * Math.PI * rnd2());
  const parties = base.parties.map((p) => ({ id: p.id, n: p.n, c: p.c }));
  const P = parties.length;
  const swing = parties.map(() => Math.exp(normal() * 0.2));
  const turnoutShift = 1 + normal() * 0.04;

  const plan = [];
  for (const m of geo.munis) {
    const b = base.munis[m.c];
    if (!b) continue;
    const [census23, blank23, null23, votes23] = b;
    let cand23 = 0;
    for (const k in votes23) cand23 += votes23[k];
    const voters23 = cand23 + blank23 + null23;
    if (!census23 || !voters23 || !cand23) continue;
    const census = m.e || census23;
    const turnout = Math.min(0.95, Math.max(0.3, (voters23 / census23) * turnoutShift * Math.exp(normal() * 0.03)));
    const voters = census * turnout;
    const nullR = null23 / voters23, blankR = blank23 / voters23;
    const w = new Float64Array(P);
    let sw = 0;
    for (const k in votes23) {
      w[+k] = (votes23[k] / cand23) * swing[+k] * Math.exp(normal() * 0.12);
      sw += w[+k];
    }
    const cand = voters * (1 - nullR - blankR);
    const votes = {};
    for (let k = 0; k < P; k++) if (w[k] > 0) votes[k] = (cand * w[k]) / sw;
    // polling stations: report times in minutes after 20:00
    const n = Math.max(1, m.m || 1);
    const median = 24 + 6.5 * Math.log(1 + n); // ~30 min for a village, ~75 for Madrid
    const late = m.p === "35" || m.p === "38" ? 60 : 0;
    const times = Array.from({ length: n }, () => Math.min(late + 230, late + 5 + median * Math.exp(normal() * 0.42))).sort((a, b) => a - b);
    plan.push({ code: m.c, census, blank: voters * blankR, nul: voters * nullR, votes, times, ...stationsOf(votes, n) });
  }

  /** Each polling station votes differently (neighbourhoods do): station sizes and votes per party drawn around the
   *  municipality's result, rescaled so that all its stations add up exactly to it. Returns the running totals in
   *  report order, so a partial count shows shares that move and settle on the final result. Its own random
   *  generator: the same seed keeps the same final results and report times as before. */
  function stationsOf(votes, n) {
    const keys = Object.keys(votes), K = keys.length;
    if (n === 1) return { keys, cum: null, cumSize: null };
    const size = Array.from({ length: n }, () => Math.exp(normal2() * 0.3));
    const sizeSum = size.reduce((a, b) => a + b, 0);
    const v = new Float64Array(n * K);
    keys.forEach((k, c) => {
      // the stations come in report order: the early ones lean one way (as on a real night), the late ones correct it
      const lean = normal2() * 0.18;
      let sum = 0;
      for (let j = 0; j < n; j++) {
        v[j * K + c] = size[j] * Math.exp(normal2() * 0.25 + lean * (1 - (2 * j) / (n - 1)));
        sum += v[j * K + c];
      }
      for (let j = 0; j < n; j++) v[j * K + c] *= votes[k] / sum;
    });
    const cum = new Float64Array((n + 1) * K), cumSize = new Float64Array(n + 1);
    for (let j = 0; j < n; j++) {
      for (let c = 0; c < K; c++) cum[(j + 1) * K + c] = cum[j * K + c] + v[j * K + c];
      cumSize[j + 1] = cumSize[j] + size[j] / sizeSum;
    }
    return { keys, cum, cumSize };
  }
  const stations = plan.reduce((s, p) => s + p.times.length, 0);

  /** The snapshot at `minutes` after 20:00. */
  function frame(minutes) {
    const munis = {};
    let counted = 0;
    for (const p of plan) {
      let lo = 0, hi = p.times.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (p.times[mid] <= minutes) lo = mid + 1; else hi = mid; }
      counted += lo;
      const f = lo / p.times.length;
      if (!f) { munis[p.code] = [0, 0, 0, 0, {}]; continue; }
      // the stations counted so far: their own votes (one station: the whole result)
      const v = {}, K = p.keys.length, s = p.cum ? p.cumSize[lo] : 1;
      p.keys.forEach((k, c) => (v[k] = Math.round(p.cum ? p.cum[lo * K + c] : p.votes[k])));
      munis[p.code] = [Math.round(f * 1e4) / 1e4, Math.round(p.census * s), Math.round(p.blank * s), Math.round(p.nul * s), v];
    }
    const d = new Date(2026, 10, 29, 20, 0, 0);
    d.setMinutes(d.getMinutes() + minutes);
    return { mode: "sim", time: d.toISOString(), progress: counted / stations, parties, munis };
  }

  // the night in 10-minute steps, until everything is counted
  const steps = [];
  for (let t = 0; t <= 360; t += 10) {
    steps.push(t);
    if (plan.every((p) => p.times[p.times.length - 1] <= t)) break;
  }
  const senateFrame = senado ? makeSenate(senado, plan, parties, rnd2) : null;
  const withSenate = (minutes) => {
    const snap = frame(minutes);
    if (senateFrame) snap.senado = senateFrame(snap);
    return snap;
  };
  return { frame: withSenate, steps, seed };
}

/** The simulated Senate (web/data/senado.json gives the constituencies): open lists, each party's candidates get its
 *  votes in the constituency (from the simulated municipalities, as they are counted) with a small spread between
 *  them; the most voted are elected. Each voter can vote for one less than the seats (3 of 4, 2 of 3, 1 of 2; 1 of 1),
 *  so a party fields that many. Candidates' names are fictitious («Cand. 1»). */
function makeSenate(senado, plan, parties, rnd) {
  const circOf = new Map(); // municipality code → constituency
  senado.circs.forEach((c, k) => {
    if (c.m) c.m.forEach((m) => circOf.set(m, k));
  });
  const prov = new Map(senado.circs.map((c, k) => [c.p, k]).filter(([p]) => p));
  const where = plan.map((p) => circOf.get(p.code) ?? prov.get(p.code.slice(0, 2)) ?? -1);
  // a party's candidates, a little apart (the first on the ballot gets the most)
  const spread = senado.circs.map(() => parties.map(() => Array.from({ length: 3 }, () => 1 - rnd() * 0.04).sort((a, b) => b - a)));
  return (snap) => {
    const C = senado.circs.length, P = parties.length;
    const v = new Float64Array(C * P), st = new Float64Array(C), done = new Float64Array(C);
    plan.forEach((p, i) => {
      const k = where[i];
      if (k < 0) return;
      const m = snap.munis[p.code], n = p.times.length;
      st[k] += n; done[k] += m[0] * n;
      for (const q in m[4]) v[k * P + +q] += m[4][q];
    });
    const circ = {};
    senado.circs.forEach((c, k) => {
      const per = Math.max(1, c.s - 1), cands = [];
      for (let q = 0; q < P; q++) {
        if (!v[k * P + q]) continue;
        for (let j = 0; j < per; j++) cands.push([`Cand. ${j + 1}`, q, Math.round(v[k * P + q] * spread[k][q][j]), 0]);
      }
      cands.sort((a, b) => b[2] - a[2]);
      const won = {};
      if (done[k]) cands.slice(0, c.s).forEach((x) => { x[3] = 1; won[x[1]] = (won[x[1]] || 0) + 1; });
      circ[c.co] = [st[k] ? Math.round((done[k] / st[k]) * 1e4) / 1e4 : 0, won, cands.slice(0, c.s + 3)];
    });
    return { parties, progress: snap.progress, circ };
  };
}
