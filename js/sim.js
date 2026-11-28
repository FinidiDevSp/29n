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

export function makeSim(geo, base, seed = Date.now()) {
  const rnd = mulberry32(seed);
  const normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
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
    plan.push({ code: m.c, census, blank: voters * blankR, nul: voters * nullR, votes, times });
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
      const v = {};
      for (const k in p.votes) v[k] = Math.round(p.votes[k] * f);
      munis[p.code] = [Math.round(f * 1e4) / 1e4, Math.round(p.census * f), Math.round(p.blank * f), Math.round(p.nul * f), v];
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
  return { frame, steps, seed };
}
