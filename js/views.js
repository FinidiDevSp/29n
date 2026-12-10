// «Más mapas»: what the municipalities say beyond who won. Each view gives the colours of the 8,132 municipalities,
// its legend (a title with the key figure, and a body) and its tooltip line. Views about one party or a pair carry
// them in their key, by name (as «p:PP»): «swing:PP», «strong:VOX», «sorpasso:VOX|PP», «giro:PSOE|PP».
//
// Everything comes from the snapshot already loaded (live.json or the simulation) and 2023 (base2023.json): no new
// data. Comparisons with 2023 go by «espacios» (model.js), as «Cambios vs 2023». No view puts parties in blocks.

import { THEME } from "./map.js?v=87188d3f0b";
import { family, hexToRgb, ideology, mix, space } from "./model.js?v=87188d3f0b";

const nf = new Intl.NumberFormat("es-ES");
const num = (x, d = 1) => x.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x, d = 1) => (x == null || !isFinite(x) ? "–" : `${num(x * 100, d)} %`);
const pts = (x) => (x == null || !isFinite(x) ? "–" : `${x >= 0 ? "+" : "−"}${num(Math.abs(x * 100))}`);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const BASE = THEME.empty; // the same array in both themes
const light = () => document.body.classList.contains("light");
/** The colour of «no party» (abstention, blank votes, a party falling): off-white on the dark map, ink on the light. */
const neutral = () => (light() ? [38, 48, 64] : [238, 233, 222]);
const css = (c) => `rgb(${c.map((x) => Math.round(x)).join(",")})`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const sq = (c) => `<i style="background:${c}"></i>`;
const dot = (c) => `<span style="color:${c}">●</span>`;
function ramp(stops, t) {
  t = clamp(t) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(t));
  return mix(stops[k], stops[k + 1], t - k);
}
const gradient = (stops, lo, hi, mid = null) =>
  `<div class="ramp" style="background:linear-gradient(90deg,${stops.map(css).join(",")})"></div>` +
  `<div class="ticks"><span>${lo}</span>${mid != null ? `<span>${mid}</span>` : ""}<span>${hi}</span></div>`;
const note = (t) => `<div class="note">${t}</div>`;
const head = (t) => `<div class="lg-h">${t}</div>`;

let E = null; // {geo, prev, b23, existed, provBounds}

/** Once, after the map is made (the Canary Islands' boxes have moved by then). */
export function initViews(args) { E = contextOf(args); }
/** Run fn with the views computing over another set of places (the census sections of the street view: sections.js). */
export function withContext(ctx, fn) {
  const keep = E;
  E = ctx;
  try { return fn(); } finally { E = keep; }
}
/** What the views need of a set of places: geo ({munis: [{c, p, b}], provinces}), 2023 by place (base: base2023.json
 *  shape) and its prepare2023. */
export function contextOf({ geo, base, prev }) {
  const b23 = geo.munis.map((m) => {
    const b = base.munis[m.c];
    if (!b) return null;
    const [census, blank, nul, votes] = b;
    let cand = 0;
    for (const k in votes) cand += votes[k];
    return { census, valid: cand + blank, voters: cand + blank + nul };
  });
  const provBounds = {};
  for (const m of geo.munis) {
    const b = (provBounds[m.p] ??= [Infinity, Infinity, -Infinity, -Infinity]);
    b[0] = Math.min(b[0], m.b[0]); b[1] = Math.min(b[1], m.b[1]); b[2] = Math.max(b[2], m.b[2]); b[3] = Math.max(b[3], m.b[3]);
  }
  return { geo, prev, b23, existed: new Set(base.parties.map((p) => space(p.n, 2023))), provBounds };
}

const idx = (snap, n) => snap.parties.findIndex((p) => p.n === n);
const rgbOf = (snap) => snap.parties.map((p) => hexToRgb(p.c));
const provName = (m) => (E.geo.provinces[m.p]?.n || "").split("/").pop().trim();
const row = (i, value) => {
  const m = E.geo.munis[i];
  return `<button class="lg-row" data-i="${i}"><span>${esc(m.n)} <em>${esc(provName(m))}</em></span><b>${value}</b></button>`;
};
const counted = (agg, i) => agg.mWin[i] >= 0 && agg.mValid[i] > 0;
const pop = (i) => E.geo.munis[i].pop;
/** The municipalities to rank: counted (fully, when there are enough of those) and with some votes. */
function rankable(agg, minVotes = 300) {
  const all = [];
  for (let i = 0; i < agg.mWin.length; i++) if (counted(agg, i) && agg.mVoters[i] >= minVotes) all.push(i);
  const full = all.filter((i) => agg.mFrac[i] >= 0.999);
  return full.length >= 20 ? full : all;
}

// ------------------------------------------------------------------------------------------------- shared figures

const cache = new WeakMap();
/** Per snapshot: candidates' votes, the second party and its votes, each party's space. */
function D({ agg, snap, year }) {
  let d = cache.get(agg);
  if (d) return d;
  const P = agg.P, M = agg.mValid.length;
  const cand = new Float64Array(M), sec = new Int16Array(M).fill(-1), v2 = new Float64Array(M);
  for (let i = 0; i < M; i++) {
    const w = agg.mWin[i];
    if (w < 0) continue;
    let c = 0, b = -1, bv = 0;
    for (let p = 0; p < P; p++) { const v = agg.mv[i * P + p]; c += v; if (p !== w && v > bv) { bv = v; b = p; } }
    cand[i] = c; sec[i] = b; v2[i] = bv;
  }
  d = { cand, sec, v2, sp: snap.parties.map((p) => space(p.n, year)), mem: new Map() };
  cache.set(agg, d);
  return d;
}
/** The 2026 parties of a party's space (Frente Amplio, Podemos, Compromís… for the alternative left). */
function members(d, id) {
  if (!d.mem.has(id)) d.mem.set(id, d.sp.flatMap((s, p) => (s === id ? [p] : [])));
  return d.mem.get(id);
}
function spaceNow(agg, ps, i) {
  let v = 0;
  for (const p of ps) v += agg.mv[i * agg.P + p];
  return v / agg.mValid[i];
}
const space23 = (i, id) => (E.prev[i] ? E.prev[i].spaces[id] || 0 : null);
/** A party's space: its id, its 2026 parties, its label («Frente Amplio + Podemos…») and whether it ran in 2023. */
function spaceInfo(st, name) {
  const d = D(st), id = space(name, st.year), ps = members(d, id);
  const label = ps.map((p) => st.snap.parties[p].n).join(" + ") || name;
  return { id, ps, label, existed: E.existed.has(id), d };
}
/** 2023's share of a space over the municipalities counted tonight (weighted by 2023's valid votes). */
function nat23(agg, id) {
  let v = 0, n = 0;
  for (let i = 0; i < agg.mWin.length; i++) {
    if (!counted(agg, i) || !E.prev[i] || !E.b23[i]) continue;
    v += (E.prev[i].spaces[id] || 0) * E.b23[i].valid; n += E.b23[i].valid;
  }
  return n ? v / n : null;
}
function natNow(agg, ps) {
  let v = 0;
  for (const p of ps) v += agg.nat[p];
  return agg.natValid ? v / agg.natValid : null;
}

// ------------------------------------------------------------------------------------------------- the views

const V = {};

// The «pueblo espejo»: how far each municipality's vote is from Spain's (half the sum of the differences of every
// party's share: the % of votes that would have to change party for it to vote exactly like Spain).
const MIRROR_DARK = ["#fff4cf", "#a9ded3", "#4f9db0", "#2b5a74", "#1f2b3b"].map(hexToRgb);
const MIRROR_LIGHT = ["#0b3a52", "#2a7c92", "#86bcc6", "#c9d9dd", "#e4e8eb"].map(hexToRgb);
function mirror(st) {
  const d = D(st);
  if (d.mirror) return d.mirror;
  const { agg } = st, P = agg.P, M = agg.mValid.length, out = new Float64Array(M).fill(NaN);
  if (!agg.natValid) return (d.mirror = out);
  const nat = Array.from(agg.nat, (v) => v / agg.natValid), natBlank = 1 - nat.reduce((a, b) => a + b, 0);
  for (let i = 0; i < M; i++) {
    if (!counted(agg, i)) continue;
    const V = agg.mValid[i];
    let s = Math.abs((V - d.cand[i]) / V - natBlank);
    for (let p = 0; p < P; p++) s += Math.abs(agg.mv[i * P + p] / V - nat[p]);
    out[i] = s / 2;
  }
  return (d.mirror = out);
}
V.mirror = {
  label: "El pueblo espejo de España",
  title: () => "Cuánto se parece cada municipio al voto de toda España",
  colors(st) {
    const dist = mirror(st), stops = light() ? MIRROR_LIGHT : MIRROR_DARK;
    return E.geo.munis.map((_, i) => (isNaN(dist[i]) ? null : ramp(stops, (dist[i] - 0.1) / 0.3)));
  },
  legend(st) {
    const dist = mirror(st), list = rankable(st.agg, 500).sort((a, b) => dist[a] - dist[b]).slice(0, 6);
    const top = list[0];
    return {
      title: top != null ? `Pueblo espejo: ${esc(E.geo.munis[top].n)}` : "El pueblo espejo de España",
      body: gradient(light() ? MIRROR_LIGHT : MIRROR_DARK, "igual que España", "muy distinto") +
        (list.length ? head("Los que más se parecen") + list.map((i) => row(i, pct(dist[i]))).join("") : "") +
        note("La cifra: el % de votos que tendría que cambiar de partido para que el municipio votara exactamente como " +
          "toda España. Más claro, más parecido. Municipios con más de 500 votos."),
    };
  },
  tip(st, x, i) {
    const dist = mirror(st), w = st.snap.parties[st.agg.mWin[i]];
    return `Diferencia con España: <b>${pct(dist[i])}</b> <span class="m">· gana ${dot(w.c)} ${esc(w.n)}</span>`;
  },
};

// Abstention as a party: where those who did not vote outnumber the votes of the most voted party.
V.abst = {
  label: "Si la abstención fuera un partido",
  title: () => "Si la abstención fuera un partido: dónde ganaría",
  data(st) {
    const { agg } = st, out = [];
    for (let i = 0; i < agg.mWin.length; i++) {
      if (!counted(agg, i) || !(agg.mCensus[i] > 0)) { out.push(null); continue; }
      out.push({ ab: Math.max(0, agg.mCensus[i] - agg.mVoters[i]), top: agg.mShare[i] * agg.mValid[i] });
    }
    return out;
  },
  colors(st) {
    const rgb = rgbOf(st.snap), n = neutral();
    return this.data(st).map((x, i) => (!x ? null : x.ab > x.top ? mix(BASE, n, 0.45 + 0.55 * clamp((x.ab / x.top - 1) / 1.5))
      : mix(BASE, rgb[st.agg.mWin[i]], 0.16)));
  },
  legend(st) {
    const { agg, snap } = st, data = this.data(st);
    const wins = data.map((x, i) => (x && x.ab > x.top ? i : -1)).filter((i) => i >= 0);
    const big = [...wins].sort((a, b) => pop(b) - pop(a)).slice(0, 5);
    const ab = agg.natCensus - agg.natVoters, k = agg.nat.indexOf(Math.max(...agg.nat)), p = snap.parties[k];
    return {
      title: `La abstención ganaría en ${nf.format(wins.length)} ${wins.length === 1 ? "municipio" : "municipios"}`,
      body: `<div class="chips"><span class="chip">${sq(css(neutral()))}Gana la abstención <b>${nf.format(wins.length)}</b></span>` +
        `<span class="chip">${sq(css(mix(BASE, hexToRgb(p?.c || "#888"), 0.5)))}Gana un partido</span></div>` +
        (agg.natCensus && p ? note(`En lo escrutado de toda España: abstención <b>${pct(ab / agg.natCensus)}</b> del censo; ` +
          `${esc(p.n)}, el más votado, <b>${pct(agg.nat[k] / agg.natCensus)}</b>.`) : "") +
        (big.length ? head("Los más poblados donde ganaría") + big.map((i) => row(i, pct(data[i].ab / agg.mCensus[i]))).join("") : "") +
        note("Abstención: censo menos votantes de las mesas escrutadas. Más intenso, más ventaja sobre el partido más votado."),
    };
  },
  tip(st, x, i) {
    const { agg, snap } = st, w = snap.parties[agg.mWin[i]], c = agg.mCensus[i], ab = c - agg.mVoters[i], top = agg.mShare[i] * agg.mValid[i];
    return `Abstención <b>${nf.format(Math.round(ab))}</b> <span class="m">(${pct(ab / c)} del censo)</span><br>` +
      `${dot(w.c)} ${esc(w.n)} ${nf.format(Math.round(top))} <span class="m">(${pct(top / c)} del censo)</span>` +
      (ab > top ? ` <span class="was-hl">· gana la abstención</span>` : "");
  },
};

// Margin of victory: the winner's colour, faint where it was close, intense where it swept.
V.margin = {
  label: "Margen de victoria",
  title: () => "Margen de victoria: ventaja del ganador sobre el segundo",
  margin: (st, i) => (D(st).v2[i] >= 0 ? (st.agg.mShare[i] * st.agg.mValid[i] - D(st).v2[i]) / st.agg.mValid[i] : null),
  colors(st) {
    const rgb = rgbOf(st.snap);
    return E.geo.munis.map((_, i) => (counted(st.agg, i) ? mix(BASE, rgb[st.agg.mWin[i]], 0.16 + 0.84 * clamp(this.margin(st, i) / 0.3)) : null));
  },
  legend(st) {
    const { agg } = st, all = rankable(agg, 0), tight = all.filter((i) => this.margin(st, i) < 0.02);
    const big = rankable(agg, 1000).filter((i) => this.margin(st, i) < 0.02).sort((a, b) => pop(b) - pop(a)).slice(0, 5);
    const n = neutral();
    return {
      title: `${nf.format(tight.length)} ${tight.length === 1 ? "municipio" : "municipios"} a menos de 2 puntos`,
      body: gradient([mix(BASE, n, 0.16), mix(BASE, n, 0.58), n], "reñido", "+30 p.", "+15") +
        (big.length ? head("Los más poblados y más reñidos") + big.map((i) => row(i, `${num(this.margin(st, i) * 100)} p.`)).join("") : "") +
        note("Puntos de ventaja del partido más votado sobre el segundo, en su color: pálido, reñido; intenso, holgado."),
    };
  },
  tip(st, x, i) {
    const { agg, snap } = st, d = D(st), w = snap.parties[agg.mWin[i]], s = d.sec[i] >= 0 ? snap.parties[d.sec[i]] : null;
    const gap = agg.mShare[i] * agg.mValid[i] - d.v2[i];
    return `${dot(w.c)} ${esc(w.n)} gana por <b>${num((gap / agg.mValid[i]) * 100)} p.</b>` +
      (s ? ` <span class="m">a ${esc(s.n)} (${nf.format(Math.round(gap))} votos)</span>` : "");
  },
};

// Second party: a map nobody makes, and very different from the winner's.
V.second = {
  label: "Segundo partido",
  title: () => "Segundo partido más votado en cada municipio",
  colors(st) {
    const rgb = rgbOf(st.snap), d = D(st);
    return E.geo.munis.map((_, i) => (counted(st.agg, i) && d.sec[i] >= 0
      ? mix(BASE, rgb[d.sec[i]], 0.3 + 0.7 * clamp((d.v2[i] / st.agg.mValid[i] - 0.1) / 0.3)) : null));
  },
  legend(st) {
    const d = D(st), n = new Map();
    for (let i = 0; i < d.sec.length; i++) if (counted(st.agg, i) && d.sec[i] >= 0) n.set(d.sec[i], (n.get(d.sec[i]) || 0) + 1);
    const list = [...n].sort((a, b) => b[1] - a[1]).slice(0, 8);
    return {
      title: list.length ? `Segundo: ${esc(st.snap.parties[list[0][0]].n)} en ${nf.format(list[0][1])}` : "Segundo partido",
      body: `<div class="chips">${list.map(([k, c]) => `<span class="chip">${sq(st.snap.parties[k].c)}${esc(st.snap.parties[k].n)} <span class="m">${nf.format(c)}</span></span>`).join("") || "—"}</div>` +
        note("El partido que queda segundo en cada municipio (número: en cuántos). Más intenso, mayor porcentaje."),
    };
  },
  tip(st, x, i) {
    const { agg, snap } = st, d = D(st), w = snap.parties[agg.mWin[i]];
    if (d.sec[i] < 0) return `Solo ha votado a ${esc(w.n)}`;
    const s = snap.parties[d.sec[i]];
    return `2.º ${dot(s.c)} <b>${esc(s.n)}</b> ${pct(d.v2[i] / agg.mValid[i])} <span class="m">· 1.º ${esc(w.n)} ${pct(agg.mShare[i])}</span>`;
  },
};

// Turnout against 2023, in points: where people turned out more and where less.
const TDOWN = () => (light() ? [178, 96, 38] : [218, 142, 84]), TUP = () => (light() ? [20, 124, 148] : [98, 202, 218]);
V.turnchg = {
  label: "Participación vs 2023",
  title: () => "Participación: diferencia con 2023 (puntos)",
  diff(st, i) {
    const { agg } = st, t23 = E.prev[i]?.turnout;
    return counted(st.agg, i) && agg.mCensus[i] > 0 && t23 ? agg.mVoters[i] / agg.mCensus[i] - t23 : null;
  },
  colors(st) {
    return E.geo.munis.map((_, i) => {
      const d = this.diff(st, i);
      return d == null ? null : mix(BASE, d < 0 ? TDOWN() : TUP(), 0.12 + 0.88 * clamp(Math.abs(d) / 0.08));
    });
  },
  legend(st) {
    const { agg } = st;
    let v = 0, c = 0, v23 = 0, c23 = 0, up = 0, down = 0;
    for (let i = 0; i < agg.mWin.length; i++) {
      const d = this.diff(st, i);
      if (d == null || !E.b23[i]) continue;
      v += agg.mVoters[i]; c += agg.mCensus[i]; v23 += E.b23[i].voters; c23 += E.b23[i].census;
      if (d > 0) up++; else if (d < 0) down++;
    }
    const nat = c && c23 ? v / c - v23 / c23 : null;
    const pool = rankable(agg, 3000).filter((i) => this.diff(st, i) != null).sort((a, b) => this.diff(st, b) - this.diff(st, a));
    const p = (i) => `${pts(this.diff(st, i))} p.`;
    return {
      title: `Participación: ${pts(nat)} puntos vs 2023`,
      body: gradient([TDOWN(), BASE, TUP()], "−8 p.", "+8 p.", "=") +
        `<div class="chips"><span class="chip">${sq(css(TUP()))}Sube en <b>${nf.format(up)}</b></span><span class="chip">${sq(css(TDOWN()))}Baja en <b>${nf.format(down)}</b></span></div>` +
        // the lists only rank municipalities with more than 3,000 votes: when none of those falls, «Sube menos»
        (pool.length >= 6 ? head("Más sube (más de 3.000 votos)") + pool.slice(0, 3).map((i) => row(i, p(i))).join("") +
          head(this.diff(st, pool[pool.length - 1]) < 0 ? "Más baja" : "Sube menos") +
          pool.slice(-3).reverse().map((i) => row(i, p(i))).join("") : "") +
        note("Votantes sobre el censo de lo escrutado, frente a 2023 en el mismo municipio. Con el escrutinio a medias puede moverse."),
    };
  },
  tip(st, x, i) {
    const { agg } = st, t = agg.mVoters[i] / agg.mCensus[i], t23 = E.prev[i]?.turnout;
    return `Participación <b>${pct(t)}</b>` + (t23 ? ` <span class="m">(2023: ${pct(t23)}, ${pts(t - t23)} p.)</span>` : "");
  },
};

// Fragmentation: the effective number of parties (1 / Σ shares²; Laakso-Taagepera).
const FRAG = ["#2f2a4f", "#36578a", "#2f8f9b", "#6fc29a", "#e5ee9a"].map(hexToRgb);
V.frag = {
  label: "Fragmentación del voto",
  title: () => "Fragmentación: número efectivo de partidos",
  nep(st, i) {
    const { agg } = st, c = D(st).cand[i], P = agg.P;
    if (!(c > 0)) return null;
    let s = 0;
    for (let p = 0; p < P; p++) { const x = agg.mv[i * P + p] / c; s += x * x; }
    return 1 / s;
  },
  colors(st) { return E.geo.munis.map((_, i) => (counted(st.agg, i) ? ramp(FRAG, (this.nep(st, i) - 1.5) / 4) : null)); },
  legend(st) {
    const { agg } = st, tot = agg.nat.reduce((a, b) => a + b, 0);
    const nat = tot ? 1 / agg.nat.reduce((s, v) => s + (v / tot) ** 2, 0) : null;
    const pool = rankable(agg, 10000).sort((a, b) => this.nep(st, b) - this.nep(st, a));
    const f = (i) => num(this.nep(st, i));
    return {
      title: `Fragmentación: ${nat ? num(nat) : "–"} partidos efectivos en España`,
      body: gradient(FRAG, "1,5 · concentrado", "5,5 · repartido") +
        (pool.length >= 6 ? head("Más repartidos (más de 10.000 votos)") + pool.slice(0, 3).map((i) => row(i, f(i))).join("") +
          head("Más concentrados") + pool.slice(-3).reverse().map((i) => row(i, f(i))).join("") : "") +
        note("A cuántos partidos «de igual tamaño» equivale el reparto del voto: 1, uno solo se lo lleva todo; 4, cuatro partidos parecidos."),
    };
  },
  tip(st, x, i) { return `Partidos efectivos: <b>${num(this.nep(st, i))}</b>`; },
};

// Blank and null votes, of all voters.
V.blank = {
  label: "Voto en blanco y nulo",
  title: () => "Voto en blanco y nulo (% de los votantes)",
  parts(st, i) {
    const { agg } = st, c = D(st).cand[i], vo = agg.mVoters[i];
    return vo > 0 ? { blank: (agg.mValid[i] - c) / vo, nul: (vo - agg.mValid[i]) / vo } : null;
  },
  colors(st) {
    const n = neutral();
    return E.geo.munis.map((_, i) => {
      const x = counted(st.agg, i) && this.parts(st, i);
      return x ? mix(BASE, n, 0.1 + 0.9 * clamp((x.blank + x.nul) / 0.05)) : null;
    });
  },
  legend(st) {
    const { agg } = st, c = D(st).cand.reduce((a, b) => a + b, 0);
    const bl = agg.natVoters ? (agg.natValid - c) / agg.natVoters : null, nu = agg.natVoters ? (agg.natVoters - agg.natValid) / agg.natVoters : null;
    const r = (i) => { const x = this.parts(st, i); return x.blank + x.nul; };
    const pool = rankable(agg, 3000).sort((a, b) => r(b) - r(a)).slice(0, 5);
    const n = neutral();
    return {
      title: `En blanco ${pct(bl)} · nulo ${pct(nu)}`,
      body: gradient([mix(BASE, n, 0.1), n], "0 %", "≥ 5 %") +
        (pool.length ? head("Más blanco y nulo (más de 3.000 votos)") + pool.map((i) => row(i, pct(r(i)))).join("") : "") +
        note("Votos en blanco más nulos sobre el total de votantes de cada municipio; más claro, más."),
    };
  },
  tip(st, x, i) { const p = this.parts(st, i); return `En blanco <b>${pct(p.blank)}</b> · nulo <b>${pct(p.nul)}</b>`; },
};

// The last seat of each province: who takes it (D'Hondt with the 3 % threshold on the counted votes) and how many
// votes the next party is short of taking it.
function lastSeats(st) {
  const d = D(st);
  if (d.seats) return d.seats;
  const out = {};
  for (const [code, pv] of Object.entries(st.agg.prov)) {
    const S = E.geo.provinces[code]?.s;
    let valid = pv.valid, votes = pv.votes;
    if (!S || !(valid > 0)) continue;
    // where the Juntas' general count moved a seat (live.py: snap.corr), with the CERA votes it published
    const cera = st.snap.corr?.prov?.[code]?.cera;
    if (cera) {
      votes = [...votes];
      for (const [k, v] of Object.entries(cera)) { votes[+k] = (votes[+k] || 0) + v; valid += v; }
    }
    const q = [];
    votes.forEach((v, k) => { if (v > 0 && v >= 0.03 * valid) for (let j = 1; j <= S; j++) q.push([v / j, k]); });
    q.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    if (q.length < S) continue;
    const seats = new Map();
    for (let j = 0; j < S; j++) seats.set(q[j][1], (seats.get(q[j][1]) || 0) + 1);
    const [lastQ, holder] = q[S - 1];
    let best = null;
    votes.forEach((v, k) => {
      if (k === holder || !(v > 0)) return;
      const need = Math.max(lastQ * ((seats.get(k) || 0) + 1) - v, 0.03 * valid - v);
      if (!best || need < best.need) best = { k, need };
    });
    // to take the seat it has to beat the quotient, not tie it (a tie goes to the party with more votes): the next
    // whole vote above the exact need, as the Ministry's «votosFaltantes» (Asturias, 29-N: 122, not 121)
    if (best) out[code] = { S, holder, next: best.k, gap: Math.max(1, Math.floor(best.need) + 1), valid };
  }
  return (d.seats = out);
}
V.seat = {
  label: "Último escaño de cada provincia",
  title: () => "Último escaño de cada provincia y los votos que faltan para quitarlo",
  colors(st) {
    const L = lastSeats(st), rgb = rgbOf(st.snap);
    return E.geo.munis.map((m) => {
      const x = L[m.p];
      return x ? mix(BASE, rgb[x.holder], 0.18 + 0.82 * (1 - clamp(x.gap / x.valid / 0.03))) : null;
    });
  },
  legend(st) {
    const L = lastSeats(st), P = st.snap.parties;
    const list = Object.entries(L).sort((a, b) => a[1].gap - b[1].gap).slice(0, 7);
    const pname = (c) => E.geo.provinces[c].n.split("/").pop().trim();
    const corr = Object.keys(st.snap.corr?.prov || {}).map(pname);
    // the Ministry's votes leave out the vote from abroad (CERA), save where the Juntas' general count brought it in
    // (live.py: snap.corr); only the real count says so, not a simulation or a test
    const real = st.snap.mode === "live" && !st.snap.test;
    const noCera = (c) => real && !st.snap.corr?.prov?.[c];
    return {
      title: list.length ? `El más ajustado: ${esc(pname(list[0][0]))}, a ${nf.format(list[0][1].gap)} votos` +
        (noCera(list[0][0]) ? " sin el voto exterior" : "") : "Último escaño",
      body: head("Último escaño · le faltan al siguiente") + list.map(([c, x]) =>
        `<button class="lg-row" data-b="${E.provBounds[c].map(Math.round).join(",")}"><span>${esc(pname(c))} <em>${sq(P[x.holder].c)}${esc(P[x.holder].n)} → ${sq(P[x.next].c)}${esc(P[x.next].n)}</em></span><b>${nf.format(x.gap)}</b></button>`).join("") +
        note("Con D'Hondt y el umbral del 3 % sobre los votos escrutados de cada provincia: quién se lleva el último escaño " +
          "y cuántos votos más necesita el siguiente para quitárselo. Más intenso, más ajustado. Con el escrutinio a medias, cambia." +
          (real ? " Sin el voto exterior (CERA), que el Ministerio aún no ha publicado" +
            (corr.length ? `; en ${esc(corr.join(", "))}, con él, del escrutinio general (según la prensa).` : ".")
            : corr.length ? ` En ${esc(corr.join(", "))}, con el voto CERA del escrutinio general (según la prensa).` : "")),
    };
  },
  tip(st, x, i) {
    const m = E.geo.munis[i], s = lastSeats(st)[m.p], P = st.snap.parties;
    if (!s) return `<span class="m">Provincia aún sin reparto</span>`;
    return `<span class="m">${esc(E.geo.provinces[m.p].n)} · escaño ${s.S}.º:</span> ${dot(P[s.holder].c)} ${esc(P[s.holder].n)}<br>` +
      `a ${dot(P[s.next].c)} ${esc(P[s.next].n)} le faltan <b>${nf.format(s.gap)}</b> votos`;
  },
};

// A party's rise and fall against 2023, in points (by space).
V.swing = {
  label: "Sube o baja un partido", params: 1,
  title: (st, x) => `${spaceInfo(st, x.a).label}: puntos que gana o pierde respecto a 2023`,
  diff(st, s, i) { return counted(st.agg, i) && E.prev[i] ? spaceNow(st.agg, s.ps, i) - space23(i, s.id) : null; },
  colors(st, x) {
    const s = spaceInfo(st, x.a), c = hexToRgb(st.snap.parties[idx(st.snap, x.a)].c), n = neutral();
    if (!s.existed) return E.geo.munis.map((_, i) => (counted(st.agg, i) ? mix(BASE, c, 0.08 + 0.92 * clamp(spaceNow(st.agg, s.ps, i) / 0.3)) : null));
    return E.geo.munis.map((_, i) => {
      const d = this.diff(st, s, i);
      return d == null ? null : mix(BASE, d >= 0 ? c : n, 0.1 + 0.9 * clamp(Math.abs(d) / 0.15));
    });
  },
  legend(st, x) {
    const s = spaceInfo(st, x.a), p = st.snap.parties[idx(st.snap, x.a)];
    if (!s.existed) return { title: `${esc(s.label)}: nuevo`, body: note(`${esc(s.label)} no se presentó en 2023: el mapa muestra su porcentaje.`) };
    let up = 0, down = 0;
    for (let i = 0; i < st.agg.mWin.length; i++) { const d = this.diff(st, s, i); if (d > 0) up++; else if (d < 0) down++; }
    const nat = natNow(st.agg, s.ps) - nat23(st.agg, s.id);
    const pool = rankable(st.agg, 3000).filter((i) => E.prev[i]).sort((a, b) => this.diff(st, s, b) - this.diff(st, s, a));
    const f = (i) => `${pts(this.diff(st, s, i))} p.`;
    return {
      title: `${esc(s.label)}: ${pts(nat)} puntos vs 2023`,
      body: gradient([neutral(), BASE, hexToRgb(p.c)], "−15 p.", "+15 p.", "=") +
        `<div class="chips"><span class="chip">${sq(p.c)}Sube en <b>${nf.format(up)}</b></span><span class="chip">${sq(css(neutral()))}Baja en <b>${nf.format(down)}</b></span></div>` +
        (pool.length >= 6 ? head("Donde más sube (más de 3.000 votos)") + pool.slice(0, 3).map((i) => row(i, f(i))).join("") +
          head(this.diff(st, s, pool[pool.length - 1]) < 0 ? "Donde más baja" : "Donde menos sube") +
          pool.slice(-3).reverse().map((i) => row(i, f(i))).join("") : "") +
        note(`Su porcentaje en cada municipio menos el de 2023${s.ps.length > 1 ? " (todo su espacio)" : ""}. En España, sobre lo escrutado.`),
    };
  },
  tip(st, x, i) {
    const s = spaceInfo(st, x.a), now = spaceNow(st.agg, s.ps, i);
    if (!s.existed || !E.prev[i]) return `${esc(s.label)} <b>${pct(now)}</b>`;
    const b = space23(i, s.id);
    return `${esc(s.label)} <b>${pct(now)}</b> <span class="m">(2023: ${pct(b)}, ${pts(now - b)} p.)</span>`;
  },
};

// Feudos and sorpasso count each party with the candidacies that are the same party somewhere (its family, model.js):
// the PP with UPN-PP, its coalition in Navarra, where no candidacy is called «PP». Not by space (Frente Amplio is not
// Podemos), nor lists of several parties; two parties of the same family are compared on their own.
function side(st, name, other = null) {
  const f = family(name), k = idx(st.snap, name);
  const own = other != null && family(other) === f;
  // not the lists of several parties («NC-BC, PODEMOS, IU, SUMAR» is not Podemos)
  const fam = st.snap.parties.map((p, j) => (family(p.n) === f && (j === k || !p.n.includes(",")) ? j : -1)).filter((j) => j >= 0);
  const ps = own || !fam.length ? [k] : fam;
  return { ps, label: ps.length > 1 ? ps.map((p) => st.snap.parties[p].n).join(" + ") : name, c: st.snap.parties[k].c,
           id: own ? null : space(name, st.year) };
}

// A party's strongholds: its share against its share in all Spain («×2: el doble de su media»).
V.strong = {
  label: "Feudos de un partido", params: 1,
  title: (st, x) => `Feudos de ${side(st, x.a).label}: su voto frente a su media en España`,
  ratio(st, s, i) {
    const nat = natNow(st.agg, s.ps);
    return counted(st.agg, i) && nat > 0 ? spaceNow(st.agg, s.ps, i) / nat : null;
  },
  colors(st, x) {
    const s = side(st, x.a), c = hexToRgb(s.c);
    return E.geo.munis.map((_, i) => {
      const r = this.ratio(st, s, i);
      return r == null ? null : r < 1 ? mix(BASE, c, 0.1 * r) : mix(BASE, c, 0.2 + 0.8 * clamp(Math.log2(r) / 2));
    });
  },
  legend(st, x) {
    const s = side(st, x.a), c = hexToRgb(s.c);
    const all = rankable(st.agg, 0), dbl = all.filter((i) => this.ratio(st, s, i) >= 2).length;
    const pool = rankable(st.agg, 3000).sort((a, b) => this.ratio(st, s, b) - this.ratio(st, s, a)).slice(0, 5);
    const f = (i) => `×${num(this.ratio(st, s, i))}`;
    return {
      title: `${esc(s.label)}: ${pct(natNow(st.agg, s.ps))} en España · doble en ${nf.format(dbl)}`,
      body: gradient([BASE, mix(BASE, c, 0.1), mix(BASE, c, 0.6), c], "por debajo", "×4", "×1 · ×2") +
        (pool.length ? head("Sus feudos (más de 3.000 votos)") + pool.map((i) => row(i, f(i))).join("") : "") +
        note("Su porcentaje en cada municipio dividido por el de toda España: ×2, el doble de su media. Muestra dónde es fuerte aunque no gane." +
          (s.ps.length > 1 ? ` ${esc(s.label)}: el partido con sus coaliciones.` : "")),
    };
  },
  tip(st, x, i) {
    const s = side(st, x.a), r = this.ratio(st, s, i);
    return `${dot(s.c)} ${esc(s.label)} <b>${pct(spaceNow(st.agg, s.ps, i))}</b> <span class="m">· ×${num(r)} su media en España</span>`;
  },
};

// Sorpasso: where A is ahead of B (and in 2023, by spaces).
V.sorpasso = {
  label: "Sorpasso: quién supera a quién", params: 2,
  title: (st, x) => `${side(st, x.a, x.b).label} frente a ${side(st, x.b, x.a).label}: quién queda por delante`,
  colors(st, x) {
    const { agg } = st, A = side(st, x.a, x.b), B = side(st, x.b, x.a), ca = hexToRgb(A.c), cb = hexToRgb(B.c);
    if (x.a === x.b) return E.geo.munis.map(() => null);
    return E.geo.munis.map((_, i) => {
      if (!counted(agg, i)) return null;
      const d = spaceNow(agg, A.ps, i) - spaceNow(agg, B.ps, i);
      return d === 0 ? mix(BASE, neutral(), 0.25) : mix(BASE, d > 0 ? ca : cb, 0.25 + 0.75 * clamp(Math.abs(d) / 0.2));
    });
  },
  legend(st, x) {
    const { agg } = st, A = side(st, x.a, x.b), B = side(st, x.b, x.a);
    if (x.a === x.b) return { title: "Elige dos partidos distintos", body: "" };
    const both = A.id && B.id && E.existed.has(A.id) && E.existed.has(B.id);
    let na = 0, nb = 0, na23 = 0, nb23 = 0;
    for (let i = 0; i < agg.mWin.length; i++) {
      if (!counted(agg, i)) continue;
      const d = spaceNow(agg, A.ps, i) - spaceNow(agg, B.ps, i);
      if (d > 0) na++; else if (d < 0) nb++;
      if (both && E.prev[i]) { const e = space23(i, A.id) - space23(i, B.id); if (e > 0) na23++; else if (e < 0) nb23++; }
    }
    const was = (n) => (both ? ` <span class="m">(2023: ${nf.format(n)})</span>` : "");
    return {
      title: `${esc(A.label)} supera a ${esc(B.label)} en ${nf.format(na)} ${na === 1 ? "municipio" : "municipios"}`,
      body: `<div class="flow-l"><span>${sq(A.c)}${esc(A.label)} por delante</span><b>${nf.format(na)}${was(na23)}</b></div>` +
        `<div class="flow-l"><span>${sq(B.c)}${esc(B.label)} por delante</span><b>${nf.format(nb)}${was(nb23)}</b></div>` +
        note(`En toda España: ${esc(A.label)} ${pct(natNow(agg, A.ps))} · ${esc(B.label)} ${pct(natNow(agg, B.ps))}. ` +
          `Más intenso, más ventaja.${A.ps.length + B.ps.length > 2 ? " Cada partido con sus coaliciones (el PP con UPN-PP en Navarra)." : ""}` +
          `${both ? " 2023, en los mismos municipios y por espacios." : ""}`),
    };
  },
  tip(st, x, i) {
    const { agg } = st, A = side(st, x.a, x.b), B = side(st, x.b, x.a);
    const sa = spaceNow(agg, A.ps, i), sb = spaceNow(agg, B.ps, i);
    return `${dot(A.c)} ${esc(A.label)} ${pct(sa)} · ${dot(B.c)} ${esc(B.label)} ${pct(sb)} <span class="m">(${pts(sa - sb)} p.)</span>`;
  },
};

// Swing arrows between two parties: how the gap between them moved since 2023, one arrow per municipality; to the
// right, towards the party on the right of the pair (in the seats bar's order), and to the left, the other way.
const GIRO_PX = 22; // the arrow of a swing of 20 points or more at the fitted zoom
function giro(st, x) {
  const sa = spaceInfo(st, x.a), sb = spaceInfo(st, x.b);
  if (!sa.existed || !sb.existed || sa.id === sb.id) return null;
  const { agg } = st, out = new Float64Array(agg.mWin.length).fill(NaN);
  for (let i = 0; i < out.length; i++) {
    if (!counted(agg, i) || !E.prev[i]) continue;
    out[i] = (spaceNow(agg, sb.ps, i) - spaceNow(agg, sa.ps, i)) - (space23(i, sb.id) - space23(i, sa.id));
  }
  return { sa, sb, shift: out };
}
V.giro = {
  label: "Flechas de giro entre dos partidos", params: 2, ordered: true,
  title: (st, x) => `Giro ${x.a} ↔ ${x.b} respecto a 2023`,
  colors(st) {
    const rgb = rgbOf(st.snap);
    return E.geo.munis.map((_, i) => (counted(st.agg, i) ? mix(BASE, rgb[st.agg.mWin[i]], 0.1) : null));
  },
  legend(st, x) {
    const g = giro(st, x), pa = st.snap.parties[idx(st.snap, x.a)], pb = st.snap.parties[idx(st.snap, x.b)];
    if (!g) return { title: `Giro ${esc(x.a)} ↔ ${esc(x.b)}`, body: note("Hacen falta dos partidos distintos que ya se presentaran en 2023.") };
    let ta = 0, tb = 0;
    for (const v of g.shift) if (v > 0) tb++; else if (v < 0) ta++;
    const nat = (natNow(st.agg, g.sb.ps) - natNow(st.agg, g.sa.ps)) - (nat23(st.agg, g.sb.id) - nat23(st.agg, g.sa.id));
    const to = nat >= 0 ? pb : pa;
    return {
      title: `Giro hacia ${esc(to.n)}: ${num(Math.abs(nat) * 100)} puntos`,
      body: `<div class="flow-l"><span>${sq(pa.c)}← hacia ${esc(pa.n)}</span><b>${nf.format(ta)}</b></div>` +
        `<div class="flow-l"><span>${sq(pb.c)}hacia ${esc(pb.n)} →</span><b>${nf.format(tb)}</b></div>` +
        note(`Una flecha por municipio: cuánto ha cambiado desde 2023 la diferencia entre ${esc(g.sa.label)} y ${esc(g.sb.label)}. ` +
          "Más larga, más giro (20 puntos o más, la más larga). Con toda España, solo los municipios con más votos: acércate para ver todos."),
    };
  },
  tip(st, x, i) {
    const g = giro(st, x);
    if (!g || isNaN(g.shift[i])) return `<span class="m">Sin comparación con 2023</span>`;
    const v = g.shift[i], to = v >= 0 ? x.b : x.a;
    return `Giro de <b>${num(Math.abs(v) * 100)} p.</b> hacia ${esc(to)} <span class="m">· ${esc(x.a)} ${pts(spaceNow(st.agg, g.sa.ps, i) - space23(i, g.sa.id))} p., ${esc(x.b)} ${pts(spaceNow(st.agg, g.sb.ps, i) - space23(i, g.sb.id))} p.</span>`;
  },
};
/** The arrows layer of «giro» for the map ({dx, dy, c, order}), or null. */
export function arrowsOf(st, x) {
  const g = x?.id === "giro" ? giro(st, x) : null;
  if (!g) return null;
  const M = g.shift.length, dx = new Float32Array(M), dy = new Float32Array(M), c = new Array(M).fill(null);
  const ca = hexToRgb(st.snap.parties[idx(st.snap, x.a)].c), cb = hexToRgb(st.snap.parties[idx(st.snap, x.b)].c);
  const cos = Math.cos(Math.PI / 6), sin = Math.sin(Math.PI / 6);
  for (let i = 0; i < M; i++) {
    const v = g.shift[i];
    if (isNaN(v) || !v) continue;
    const L = Math.sqrt(clamp(Math.abs(v) / 0.2)) * GIRO_PX; // square root: a moderate swing still shows
    dx[i] = Math.sign(v) * L * cos; dy[i] = -L * sin; c[i] = v > 0 ? cb : ca;
  }
  const order = [...dx.keys()].filter((i) => c[i]).sort((a, b) => Math.abs(dx[a]) - Math.abs(dx[b]));
  return { dx, dy, c, order, w: st.agg.mVoters };
}

// ------------------------------------------------------------------------------------------------- keys

/** The view of a mode key («mirror», «swing:PP», «sorpasso:VOX|PP»), or null; with `snap`, null too if a party in
 *  the key is not in it. */
export function extraOf(mode, snap = null) {
  if (typeof mode !== "string") return null;
  const j = mode.indexOf(":"), id = j < 0 ? mode : mode.slice(0, j), view = Object.hasOwn(V, id) ? V[id] : null;
  if (!view) return null;
  const [a = null, b = null] = j < 0 ? [] : mode.slice(j + 1).split("|");
  if (view.params && (!a || (view.params === 2 && !b))) return null;
  if (snap && view.params && [a, b].slice(0, view.params).some((n) => idx(snap, n) < 0)) return null;
  return { id, a, b, view, key: mode };
}
/** The key of a view with its parties; «giro» puts them in the seats bar's order (the arrows point that way). */
export function keyOf(id, a, b) {
  const v = V[id];
  if (!v.params) return id;
  if (v.params === 1) return `${id}:${a}`;
  if (v.ordered && ideology(a) > ideology(b)) [a, b] = [b, a];
  return `${id}:${a}|${b}`;
}
export const paramsOf = (id) => (Object.hasOwn(V, id) ? V[id].params || 0 : 0);
export const extraIds = Object.keys(V);
