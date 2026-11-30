// Results model: a snapshot (live.json or a simulated frame) laid onto the municipalities, the provinces and Spain,
// and compared with 2023.
//
// Snapshot: {mode, time, progress, parties: [{id, n, c}], munis: {INE code: [counted share, counted roll, blank, null,
// {party index: votes}]}, seats?: {province: {party index: seats}}}.

export function hexToRgb(h) {
  let s = String(h || "#888").replace("#", "");
  if (s.length === 3) s = [...s].map((c) => c + c).join("");
  const n = parseInt(s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Everything the map and the panels need from a snapshot. */
export function aggregate(geo, snap) {
  const P = snap.parties.length, M = geo.munis.length;
  const mv = new Float64Array(M * P), mValid = new Float64Array(M), mVoters = new Float64Array(M);
  const mCensus = new Float64Array(M), mFrac = new Float64Array(M), mWin = new Int16Array(M).fill(-1);
  const mShare = new Float64Array(M), mTie = new Uint8Array(M); // mTie: two or more parties tie for first
  const nat = new Float64Array(P);
  let natValid = 0, natVoters = 0, natCensus = 0;
  const prov = {};
  geo.munis.forEach((m, i) => {
    const r = snap.munis[m.c];
    if (!r) return;
    const [f, cen, blank, nul, votes] = r;
    let cand = 0, best = -1, bv = 0, tie = 0;
    const pv = (prov[m.p] ??= { votes: new Float64Array(P), valid: 0 });
    for (const k in votes) {
      const v = votes[k], p = +k;
      mv[i * P + p] = v; nat[p] += v; pv.votes[p] += v; cand += v;
      // a tie keeps the first in order (the most voted nationally) as the colour, and is flagged
      if (v > bv) { bv = v; best = p; tie = 0; } else if (v === bv && v > 0) tie = 1;
    }
    mTie[i] = tie;
    mValid[i] = cand + blank; mVoters[i] = cand + blank + nul; mCensus[i] = cen; mFrac[i] = Math.min(1, f);
    if (best >= 0 && mValid[i] > 0) { mWin[i] = best; mShare[i] = bv / mValid[i]; }
    natValid += mValid[i]; natVoters += mVoters[i]; natCensus += cen; pv.valid += mValid[i];
  });
  return { P, mv, mValid, mVoters, mCensus, mFrac, mWin, mShare, mTie, nat, natValid, natVoters, natCensus, prov,
           seats: seatsOf(geo, snap, prov, P) };
}

/** D'Hondt with the 3 % threshold of each province's valid votes (LOREG art. 163). */
export function dhondt(votes, valid, seats, threshold = 0.03) {
  const q = [];
  votes.forEach((v, i) => { if (v > 0 && v >= threshold * valid) for (let d = 1; d <= seats; d++) q.push([v / d, i]); });
  q.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const out = new Array(votes.length).fill(0);
  for (let k = 0; k < seats && k < q.length; k++) out[q[k][1]]++;
  return out;
}

/** Seats per party: Interior's provisional allocation when the snapshot has it, else D'Hondt on the counted votes. */
function seatsOf(geo, snap, prov, P) {
  const total = new Array(P).fill(0);
  const given = snap.seats && Object.values(snap.seats).some((s) => Object.keys(s).length);
  for (const [code, info] of Object.entries(geo.provinces)) {
    if (given) for (const [k, n] of Object.entries(snap.seats[code] || {})) total[+k] += n;
    else if (prov[code] && prov[code].valid > 0) dhondt([...prov[code].votes], prov[code].valid, info.s).forEach((n, k) => (total[k] += n));
  }
  return total;
}

/** A candidacy's political family, to compare 2026 with 2023 across renamings and coalitions. */
const FAMILIES = [["PP", /UPN-PP|^PP\b|PARTIDO POPULAR/i], ["PSOE", /PSOE|^PSC|PSIB|PSDEG|PSN|PSE/i], ["VOX", /VOX/i],
  ["ERC", /^ERC/i], ["PODEMOS", /PODEMOS/i], ["SUMAR", /SUMAR|^FA$|FRENTE AMPLIO|ARAM|CHA-IU|COMUNS|EN COM/i],
  ["JUNTS", /JUNTS|JXCAT/i], ["BILDU", /BILDU/i], ["PNV", /PNV/i], ["BNG", /B\.?N\.?G/i], ["CC", /CCA|^CC\b|1.?ºCAN/i],
  ["UPN", /U\.?P\.?N/i], ["SALF", /SALF|FIESTA/i], ["CUP", /CUP/i], ["EXISTE", /EXISTE/i]];
export function family(name) {
  const f = FAMILIES.find(([, re]) => re.test(name));
  return f ? f[0] : String(name).toUpperCase();
}

// ------------------------------------------------------------------------------------------------- 2023 ↔ 2026
//
// «Espacios»: the candidacies of each election that the comparison puts together, because they split, merged or
// changed name between 2023 and 2026 (checked against Interior's 2026 candidacies, 28-11-2026):
//   IZQ     2023: SUMAR (with Podemos, Compromís, Comuns, IU, CHA… inside) and Nueva Canarias
//           2026: Frente Amplio (with Comuns, CHA-IU, Aramés…), Podemos, Compromís-EUPV-Podem, NC-BC-Podemos-IU-Sumar
//   PP      2023: PP and UPN (separate in Navarra) · 2026: PP and UPN-PP (together in Navarra)
//   JUNTS   JxCAT-Junts → JxCat · CC  CCa → CCa-1ºCAN · EXISTE  Teruel/Aragón Existe → Teruel Existe
// Any other candidacy is a space of its own, matched by name: the same name in both years compares directly; one
// with no 2023 counterpart is «nuevo» (SALF…); a 2023 one with no 2026 counterpart «no se presenta» (CUP, PDeCAT…).
const SPACES = [
  ["IZQ", /^SUMAR|^NC-BC/i, /^FA$|FRENTE AMPLIO|^PODEMOS|PAZ,? ?CASA|COMPROMIS|COMPROMÍS|NC-BC|ARAM.S|CHA-IU|COMUNS/i],
  ["PP", /^PP$|^U\.?P\.?N\.?$/i, /^PP$|UPN-PP/i],
  ["PSOE", /PSOE|^PSC|PSIB|PSDEG|PSN|PSE/i, /PSOE|^PSC|PSIB|PSDEG|PSN|PSE/i],
  ["JUNTS", /JUNTS|JXCAT/i, /JUNTS|JXCAT/i],
  ["CC", /^CCA?$/i, /^CCA|1.?ºCAN/i],
  ["EXISTE", /EXISTE/i, /EXISTE/i],
  ["BILDU", /BILDU/i, /BILDU/i],
  ["BNG", /^B\.?N\.?G\.?$/i, /^B\.?N\.?G\.?$/i],
];
export const SPACE_LABEL = { IZQ: "Izquierda alternativa", PP: "PP", PSOE: "PSOE", JUNTS: "Junts", CC: "CC",
  EXISTE: "Teruel Existe", BILDU: "EH Bildu", BNG: "BNG" };
export function space(name, year) {
  const r = SPACES.find((s) => (year === 2023 ? s[1] : s[2]).test(String(name).trim()));
  return r ? r[0] : String(name).trim().toUpperCase().replace(/\./g, "");
}

/** 2023 by municipality (base2023.json), by space: {spaces: {id: share}, names: {id: [[party, share]]}, win, winName,
 *  winColor, share, turnout}. */
export function prepare2023(geo, base) {
  const sp = base.parties.map((p) => space(p.n, 2023));
  return geo.munis.map((m) => {
    const b = base.munis[m.c];
    if (!b) return null;
    const [census, blank, nul, votes] = b;
    let cand = 0;
    for (const k in votes) cand += votes[k];
    const valid = cand + blank;
    if (!valid) return null;
    const spaces = {}, names = {}, colours = {};
    for (const k in votes) {
      const s = sp[+k], v = votes[k] / valid, p = base.parties[+k];
      spaces[s] = (spaces[s] || 0) + v;
      (names[s] ??= []).push([p.n, v]);
      if (!colours[s] || v > colours[s][1]) colours[s] = [p.c, v];
    }
    for (const s in names) names[s].sort((a, b) => b[1] - a[1]);
    const win = Object.keys(spaces).reduce((a, c) => (spaces[c] > spaces[a] ? c : a));
    return { win, winName: names[win].map((x) => x[0]).join(" + "), winColor: colours[win][0], share: spaces[win],
             turnout: census ? (cand + blank + nul) / census : null, spaces, names };
  });
}

/** A municipality's 2026 result by space: [{id, share, names: [party…], colour, parties: [index…]}], largest first.
 *  `year` is 2023 for a simulation, whose candidacies are 2023's. */
export function spacesOf(agg, snap, i, year) {
  const P = agg.P, valid = agg.mValid[i], out = new Map();
  if (!(valid > 0)) return [];
  for (let p = 0; p < P; p++) {
    const v = agg.mv[i * P + p];
    if (!v) continue;
    const party = snap.parties[p], id = space(party.n, year);
    const e = out.get(id) || { id, share: 0, names: [], parties: [], colour: party.c, top: 0 };
    e.share += v / valid;
    e.names.push(party.n);
    e.parties.push(p);
    if (v > e.top) { e.top = v; e.colour = party.c; }
    out.set(id, e);
  }
  return [...out.values()].sort((a, b) => b.share - a.share);
}

/** Ideological order for the hemicycle and the seats bar, left to right; others sit in the centre. */
const ORDER = ["PODEMOS", "SUMAR", "CUP", "BILDU", "ERC", "BNG", "COMPROMIS", "ADELANTE", "PSOE", "*", "PNV", "CC",
  "EXISTE", "JUNTS", "UPN", "PP", "SALF", "VOX"];
export function ideology(name) {
  // the Senate's ERC + EH Bildu candidacy («Izquierdas por la Independencia») sits with them
  const f = /COMPROM/i.test(name) ? "COMPROMIS" : /ADELANTE/i.test(name) ? "ADELANTE" : /POR LA INDEPENDEN/i.test(name) ? "ERC" : family(name);
  const k = ORDER.indexOf(f);
  return k < 0 ? ORDER.indexOf("*") : k;
}
