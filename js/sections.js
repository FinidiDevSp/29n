// The street view: a city's municipal districts (and, once the Ministry publishes the 29-N polling station by polling
// station, its census sections) drawn inside it on the map, coloured by the view on show with the same palettes as the
// municipalities; a card per district, and a street finder («calle y número → tu distrito»). Data: web/data/barrios/
// (tools/distritos.py: outlines, street finder, OpenStreetMap streets, and 2023 by district as the reference of the
// views that compare with 2023); the 29-N results come in live.json (`dists`, live.py), so they are always the latest.
//
// Only the 29-N is shown. When index.json says level «seccion» (tools/secciones.py with the 2026 polling stations;
// tools/vigila_mesas.py checks for them every day), the same code shows sections: results in each file (`r`, by
// party name), the place of a street is its section.

import { THEME } from "./map.js?v=958f98158a";
import { aggregate, hexToRgb, mix, prepare2023, spacesOf } from "./model.js?v=958f98158a";
import { contextOf, extraOf, withContext } from "./views.js?v=958f98158a";

const nf = new Intl.NumberFormat("es-ES");
const pct = (x, d = 1) => (x == null || !isFinite(x) ? "–" : `${(x * 100).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d })} %`);
const pts = (x) => (x == null || !isFinite(x) ? "" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}`);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
const BASE = THEME.empty;
const dot = (c) => `<span style="color:${c}">●</span>`;
const DIR = "data/barrios";
// «Más mapas» that make no sense inside one city (the last seat of a province)
const NOT_HERE = new Set(["seat"]);

let D = null; // {map, geo, base, main: () => {mode, snap, agg, year, preview}, TURNOUT, renderCard, select, onChange}
let INDEX = null;
const indexReady = fetch(`${DIR}/index.json`).then((r) => (r.ok ? r.json() : null)).then((x) => (INDEX = x)).catch(() => null);
const S = { i: -1, raw: null, data: null, sel: -1, hover: -1, streets: null, found: null, loading: null, osm: false };

export function init(deps) { D = deps; return indexReady; }
const codeOf = (i) => D.geo.munis[i].c;
const LEVEL = () => INDEX?.level || "distrito";
const isDist = () => LEVEL() === "distrito";
/** The unit's name, for «3 distritos» / «1 sección». */
export const unitName = (n) => (isDist() ? (n === 1 ? "distrito" : "distritos") : n === 1 ? "sección" : "secciones");
/** Does the municipality have a street view? */
export const has = (i) => i >= 0 && !!INDEX?.munis?.[codeOf(i)] && (!isDist() || !!D.main().snap?.dists?.[codeOf(i)]);
export const active = (i) => S.i === i && !!S.data;
export const sectionOpen = (i) => active(i) && S.sel >= 0;
/** The cities with a street view, by name (for the search box's hint). */
export const cities = () => Object.keys(INDEX?.munis || {}).map((c) => D.geo.munis.find((m) => m.c === c)?.n).filter(Boolean);
/** The place (district or section) a census section belongs to. */
const placeOf = (sec) => (isDist() ? sec.slice(0, 2) : sec);

// ------------------------------------------------------------------------------------------------- loading

/** Load and draw a municipality's districts (resolves when they are on the map; null if it has none). */
export function open(i) {
  if (S.i === i && (S.data || S.loading)) return S.loading || Promise.resolve(S.data);
  close();
  if (!has(i)) return Promise.resolve(null);
  S.i = i;
  const code = codeOf(i);
  S.loading = fetch(`${DIR}/${code}.json`).then((r) => r.json()).then((raw) => {
    if (S.i !== i) return null;
    S.raw = raw;
    S.data = build();
    S.loading = null;
    D.map.setSections({ i, p: D.geo.munis[i].p, unit: raw.unit, rings: raw.p.map((r) => r[2]) });
    recolor();
    // the streets and their names (OpenStreetMap: tools/calles_osm.py)
    fetch(`${DIR}/${code}-osm.json`).then((r) => (r.ok ? r.json() : null)).then((osm) => {
      if (osm && S.i === i && S.data) { D.map.setStreets({ p: D.geo.munis[i].p, ...osm }); S.osm = true; credit(); }
    }).catch(() => {});
    return S.data;
  }).catch(() => { S.loading = null; return null; });
  return S.loading;
}
export function close() {
  if (S.i < 0) return;
  Object.assign(S, { i: -1, raw: null, data: null, sel: -1, hover: -1, streets: null, found: null, loading: null, osm: false });
  D.map.setSections(null);
}

/** The places' snapshot and figures, from the snapshot on show (rebuilt when it changes). */
function build() {
  const raw = S.raw, main = D.main(), snap0 = main.snap, muni = raw.c;
  const parties = snap0?.parties || [];
  const geo = { provinces: {}, munis: raw.p.map(([c, n]) => ({ c, n, p: D.geo.munis[S.i].p, b: [0, 0, 0, 0], pop: 0 })) };
  const snap = { parties, munis: {} };
  if (raw.r) { // sections with their own results: votes by party name
    const at = new Map(parties.map((p, k) => [p.n, k]));
    for (const [c, [f, cen, b, n, votes]] of Object.entries(raw.r)) {
      const v = {};
      for (const [name, x] of Object.entries(votes)) if (at.has(name)) v[at.get(name)] = x;
      snap.munis[c] = [f, cen, b, n, v];
    }
  } else Object.assign(snap.munis, snap0?.dists?.[muni] || {});
  const agg = aggregate(geo, snap);
  // 2023 by place: only the reference of «Cambios vs 2023» and the other comparisons, as for the municipalities
  const base23 = { parties: D.base.parties, munis: raw.y23 || {} };
  const prev = prepare2023(geo, base23);
  const ctx = contextOf({ geo, base: base23, prev });
  const win = geo.munis.map((_, k) => (agg.mWin[k] >= 0 ? spacesOf(agg, snap, k, main.year)[0] || null : null));
  return { snap0, geo, snap, agg, prev, ctx, win, year: main.year, mesas: raw.p.map((r) => r[3] || 0) };
}
const place = (k) => S.data.geo.munis[k];
const placeName = (k) => (isDist() ? place(k).n : `Sección ${place(k).c.slice(2)}`);
const placeMeta = (k) => (isDist() ? `Distrito ${place(k).c}` : `Distrito ${place(k).c.slice(0, 2)}`);

// ------------------------------------------------------------------------------------------------- colours

/** How the places show the view on show: {kind, x?} */
function plan() {
  const { mode, snap, preview } = D.main();
  if (preview || !snap) return { kind: "winner" };
  if (mode === "turnout") return { kind: "turnout" };
  if (typeof mode === "number") return { kind: "party", k: mode };
  if (mode === "change") return { kind: "change" };
  const x = extraOf(mode, snap);
  if (x && !NOT_HERE.has(x.id)) return { kind: "view", x };
  return { kind: "winner" };
}

function colours() {
  const X = S.data, { agg, snap } = X, rgb = snap.parties.map((p) => hexToRgb(p.c)), n = X.geo.munis.length, p = plan();
  const T = D.TURNOUT, P = agg.P;
  if (p.kind === "view") return withContext(X.ctx, () => p.x.view.colors({ agg, snap, year: X.year }, p.x));
  const out = [];
  for (let k = 0; k < n; k++) {
    const w = agg.mWin[k];
    if (w < 0) { out.push(null); continue; }
    if (p.kind === "turnout") out.push(rampOf(T.ramp, (agg.mVoters[k] / agg.mCensus[k] - T.lo) / (T.hi - T.lo)));
    else if (p.kind === "party") out.push(mix(BASE, rgb[p.k], 0.08 + 0.92 * clamp(agg.mv[k * P + p.k] / agg.mValid[k] / 0.6)));
    else if (p.kind === "change") {
      const now = X.win[k], before = X.prev[k];
      out.push(before && now && now.id !== before.win ? hexToRgb(now.colour) : mix(BASE, rgb[w], 0.14));
    } else out.push(mix(BASE, rgb[w], 0.42 + 0.58 * clamp((agg.mShare[k] - 0.25) / 0.35)));
  }
  return out;
}
function rampOf(stops, t) {
  t = clamp(t) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(t));
  return mix(stops[k], stops[k + 1], t - k);
}
export function recolor() {
  if (!S.raw) return;
  if (S.data.snap0 !== D.main().snap) { // a new snapshot (a correction of the count): its figures
    S.data = build();
    if (S.sel >= 0) renderPlace();
  }
  D.map.setSectionColors(colours());
  const el = document.getElementById("sx-what");
  if (el) el.innerHTML = what();
}

/** What the map shows inside the city, in a line for the card. */
function what() {
  if (!S.data) return "";
  const p = plan(), u = isDist() ? "distrito" : "sección";
  if (p.kind === "turnout") return `Participación en cada ${u}.`;
  if (p.kind === "party") return `Voto a ${esc(S.data.snap.parties[p.k].n)} en cada ${u}.`;
  if (p.kind === "change") return `En color, los ${isDist() ? "distritos" : "secciones"} que cambian de ganador respecto a 2023.`;
  if (p.kind === "view") return `${esc(p.x.view.label)}, ${u} a ${u}.`;
  return `Partido más votado en cada ${u}.`;
}

// ------------------------------------------------------------------------------------------------- map interaction

export function hit(x, y) { return S.data ? D.map.hitSection(x, y) : -1; }
export function hover(k) {
  if (!S.data || k === S.hover) return;
  S.hover = k; D.map.sec.hover = k; D.map.requestDraw();
}
export function tip(k) {
  const X = S.data, { agg, snap } = X, w = agg.mWin[k], p = plan(), P = agg.P;
  let html = `<b>${esc(placeName(k))} · ${esc(D.geo.munis[S.i].n)}</b> <span class="m">${esc(placeMeta(k))}</span><br>`;
  if (w < 0) return html + `<span class="m">Sin escrutar</span>`;
  if (p.kind === "turnout") {
    const t = agg.mVoters[k] / agg.mCensus[k], t23 = X.prev[k]?.turnout;
    return html + `Participación <b>${pct(t)}</b>` + (t23 ? ` <span class="m">(2023: ${pct(t23)}, ${pts(t - t23)} p.)</span>` : "");
  }
  if (p.kind === "party") return html + `${dot(snap.parties[p.k].c)} ${esc(snap.parties[p.k].n)} <b>${pct(agg.mv[k * P + p.k] / agg.mValid[k])}</b> <span class="m">· gana ${esc(snap.parties[w].n)}</span>`;
  if (p.kind === "view") return html + withContext(X.ctx, () => p.x.view.tip({ agg, snap, year: X.year }, p.x, k));
  const win = `${dot(snap.parties[w].c)} ${esc(snap.parties[w].n)} ${pct(agg.mShare[k])}`;
  if (p.kind === "change") {
    const now = X.win[k], before = X.prev[k];
    return html + win + (before && now ? (now.id !== before.win ? ` <span class="was-hl">· ↻ antes ${esc(before.winName)}</span>` : ` <span class="m">· repite</span>`) : "");
  }
  return html + win;
}
/** A place picked on the map (or found by its street): its card. */
export function pick(k, found = null) {
  if (!S.data) return;
  S.sel = k; S.found = found;
  D.map.sec.sel = k;
  D.map.requestDraw();
  renderPlace();
  D.onChange?.();
}
export function unpick() {
  if (!S.data) return;
  S.sel = -1; S.found = null; D.map.sec.sel = -1; D.map.sec.marked = new Set(); D.map.requestDraw();
}
export const pickedCode = () => (S.data && S.sel >= 0 ? place(S.sel).c : null);
/** A place from a link (#m=…&s=…; a section's code goes to its district). */
export function pickCode(c) {
  if (!S.data || !c) return;
  const k = S.data.geo.munis.findIndex((m) => m.c === (isDist() && c.length === 5 ? c.slice(0, 2) : c));
  if (k >= 0) { pick(k); D.map.zoomToBox(boxWithRoom(D.map.sec.boxes[k]), 0.8, 3000); }
}
/** Where to zoom for the street view: the town, not the whole municipality. The places whose voters per km² are at
 *  least a fifth (districts: an eighth) of the median's (the countryside's are huge and nearly empty); their roll, from the 2023 reference
 *  when the count has none yet. */
export function focusBounds() {
  const sec = D.map.sec, X = S.data;
  if (!sec || !X) return null;
  const area = (b) => Math.max(1e-4, (b[2] - b[0]) * (b[3] - b[1]));
  const roll = (k) => X.agg.mCensus[k] || S.raw.y23?.[place(k).c]?.[0] || 0;
  const dens = sec.boxes.map((b, k) => roll(k) / area(b));
  const med = [...dens].sort((a, b) => a - b)[Math.floor(dens.length / 2)];
  const ks = dens.map((d, k) => k).filter((k) => dens[k] >= med / (isDist() ? 8 : 5)); // districts are big: only the emptiest out
  return (ks.length ? ks : dens.map((_, k) => k)).map((k) => sec.boxes[k])
    .reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])]);
}
const boxWithRoom = (b, min = 0.9) => { // a small place: some streets around it (min km across)
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, w = Math.max(min, b[2] - b[0]), h = Math.max(min, b[3] - b[1]);
  return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
};

// ------------------------------------------------------------------------------------------------- cards

const LATER = "Calle a calle, por sección censal, en cuanto el Ministerio del Interior publique los resultados de cada " +
  "mesa: lo comprobamos cada día.";
/** The street view's block in the municipality's card. */
export function cardBlock(i) {
  if (!has(i)) return "";
  const n = INDEX.munis[codeOf(i)];
  return `<div class="sx-block">
    <div class="sx-h"><b>${isDist() ? "Por distritos" : "Calle a calle"}</b><span>${nf.format(n)} ${unitName(n)} · resultados del 29-N</span></div>
    <div class="sx-search"><input id="sx-q" type="search" autocomplete="off" spellcheck="false" placeholder="Tu calle y número (p. ej. «Mayor 12»)" aria-label="Busca tu calle"></div>
    <div id="sx-hits" class="sx-hits" hidden></div>
    <div class="sx-what" id="sx-what">${S.data && S.i === i ? what() : "Cargando…"}</div>
    <div class="sx-note">Pulsa un ${isDist() ? "distrito" : "sección"} en el mapa para ver su resultado.${isDist() ? ` ${LATER}` : ""}</div>
    <div class="sx-credit" id="sx-credit">${S.osm && S.i === i ? CREDIT : ""}</div>
  </div>`;
}
const CREDIT = `Calles del mapa: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>`;
function credit() { const el = document.getElementById("sx-credit"); if (el) el.innerHTML = CREDIT; }
export function bindCard(i) {
  const q = document.getElementById("sx-q");
  if (!q) return;
  q.addEventListener("focus", () => loadStreets(i), { once: true });
  q.addEventListener("input", () => showHits(i));
  q.addEventListener("keydown", (e) => {
    const box = document.getElementById("sx-hits"), btns = [...box.querySelectorAll("button[data-k]")];
    if (!btns.length) return;
    const at = btns.findIndex((b) => b.classList.contains("on"));
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = (at + (e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length;
      btns.forEach((b, j) => b.classList.toggle("on", j === n));
    } else if (e.key === "Enter") (btns[at] || btns[0]).click();
    e.stopPropagation(); // Escape here closes the list, not the card
    if (e.key === "Escape") box.hidden = true;
  });
}

/** A place's card: as a municipality's (by space, against 2023 in the same place), with its figures. */
function renderPlace() {
  const X = S.data, k = S.sel, card = document.getElementById("card");
  if (!X || k < 0) return;
  const { agg, snap } = X, m = D.geo.munis[S.i], w = agg.mWin[k], before = X.prev[k], c = place(k).c;
  let html = `<button class="close" id="card-close" aria-label="Cerrar">✕</button>
    <button class="sx-back" id="sx-back">← ${esc(m.n)}</button>
    <h3>${esc(placeName(k))}</h3><div class="meta">${esc(placeMeta(k))} · ${esc(m.n)}${w >= 0 ? ` · escrutado ${pct(agg.mFrac[k], 0)}` : ""}</div>`;
  if (S.found) html += `<div class="sx-found">${S.found}</div>`;
  if (w < 0) html += `<div class="verdict">Aún sin datos del Ministerio para este ${isDist() ? "distrito" : "sección"}.</div>`;
  else {
    const now = X.win[k], same = before && now && now.id === before.win;
    html += `<div class="verdict">Gana <b style="color:${snap.parties[w].c}">${esc(snap.parties[w].n)}</b> con el ${pct(agg.mShare[k])}` +
      (before ? (same ? " · repite como en 2023" : ` · <b class="tag">cambio</b> en 2023 ganó ${esc(before.winName)}`) : "") + `</div>`;
    const rows = spacesOf(agg, snap, k, X.year).filter((s) => s.share > 0.004).slice(0, 8);
    html += rows.map((s) => {
      const isNew = !X.ctx.existed.has(s.id), old = isNew ? null : before?.spaces[s.id] || 0, d = old != null ? s.share - old : null;
      const label = s.names.join(" + "), was = before?.names[s.id]?.map((x) => x[0]).join(" + ");
      const note = !isNew && was && norm(was) !== norm(label) ? `<div class="was">en 2023: ${esc(was)} ${pct(old)}</div>` : "";
      return `<div class="row"><span class="name"><i style="background:${s.colour}"></i>${esc(label)}</span><span class="v">${pct(s.share)}</span>
        <span class="d ${d == null ? "new" : d >= 0 ? "up" : "down"}">${d == null ? "nuevo" : pts(d)}</span></div>${note}
        <div class="bar"><b style="width:${s.share * 100}%;background:${s.colour}"></b>${old ? `<u style="left:${old * 100}%"></u>` : ""}</div>`;
    }).join("");
    const t = agg.mVoters[k] / agg.mCensus[k], tc = agg.natVoters / agg.natCensus;
    html += `<div class="foot">Participación ${pct(t)}${before?.turnout ? ` (${pts(t - before.turnout)} puntos frente a 2023)` : ""};
      en todo ${esc(m.n)}, ${pct(tc)}. Escrutinio provisional del Ministerio del Interior. Diferencias en puntos respecto a
      2023 en el mismo ${isDist() ? "distrito (sus mesas de 2023, sumadas)" : "lugar"}; la marca blanca, el % de 2023.</div>`;
  }
  if (isDist()) html += `<div class="sx-note" style="margin-top:8px">${LATER}</div>`;
  if (S.osm) html += `<div class="sx-credit">${CREDIT}</div>`;
  const fresh = card.dataset.sx !== c;
  card.innerHTML = html;
  card.hidden = false;
  card.dataset.sx = c;
  if (fresh) card.scrollTop = 0;
  document.getElementById("card-close").onclick = () => D.select(-1);
  document.getElementById("sx-back").onclick = () => { unpick(); D.renderCard(S.i); D.onChange?.(); };
  card.querySelectorAll(".sx-found a[data-c]").forEach((a) => (a.onclick = (e) => {
    e.preventDefault();
    const j = S.data.geo.munis.findIndex((p) => p.c === a.dataset.c);
    if (j >= 0) pick(j, S.found);
  }));
}
export const renderSectionCard = renderPlace;

// ------------------------------------------------------------------------------------------------- streets

/** A municipality's street finder (INE's callejero: tools/distritos.py), loaded once. */
const streetCache = new Map();
function streetsFor(i) {
  const c = codeOf(i);
  if (!streetCache.has(c)) {
    streetCache.set(c, fetch(`${DIR}/${c}-calles.json`).then((r) => (r.ok ? r.json() : { types: [], streets: [] })).then((x) =>
      x.streets.map(([t, n, rows], j) => ({ j, type: x.types[t] || "", name: n, rows, key: norm(n) })))
      .catch(() => { streetCache.delete(c); return []; }));
  }
  return streetCache.get(c);
}
function loadStreets(i) {
  if (S.streets || S.i !== i) return Promise.resolve(S.streets);
  return streetsFor(i).then((list) => {
    if (S.i !== i) return null;
    S.streets = list;
    showHits(i);
    return list;
  });
}
const placesOf = (s) => new Set(s.rows.map((r) => placeOf(r[3]))).size;
/** The streets of a municipality that match a query («Mayor 12»), for the site's search box: {list: [{j, type,
 *  name, places}], num}. */
export async function findStreets(i, q) {
  if (!has(i)) return { list: [], num: null };
  const list = await streetsFor(i), { toks, num } = parseQuery(q);
  return { list: match(list, toks, num).map((s) => ({ j: s.j, type: s.type, name: s.name, places: placesOf(s) })), num };
}
/** Go to a street (and number) of a municipality whose card is open: its district, or those it runs through. */
export function goToStreet(i, j, num) {
  return open(i).then((d) => (d ? loadStreets(i) : null)).then((list) => { if (list && S.i === i) chooseStreet(list[j], num); });
}
/** Streets with every word of the query; first the whole name, then the name starting with it, then a street with
 *  the number asked for, then words that start as typed; shorter names first. */
function match(list, toks, num = null) {
  if (!toks.length) return [];
  const phrase = toks.join(" ");
  const hasNum = (s) => s.rows.some((r) => (r[0] === (num % 2 ? 1 : 2) && r[1] <= num && num <= r[2]));
  return list.filter((s) => toks.every((t) => s.key.includes(t)))
    .map((s) => {
      const words = s.key.split(" ");
      let score = s.key === phrase ? 0 : s.key.startsWith(phrase) ? 2 : s.key.includes(` ${phrase}`) ? 3 : 6;
      if (num && !hasNum(s)) score += 2;
      score += toks.filter((t) => !words.some((w) => w.startsWith(t))).length;
      return [score + s.key.length / 100, s];
    })
    .sort((a, b) => a[0] - b[0]).slice(0, 7).map((x) => x[1]);
}
function range(r) {
  const [par, a, b] = r;
  if (!par || (!a && !b)) return "sin numerar";
  const k = par === 1 ? "impares" : "pares";
  return b >= 9999 ? `${k} desde el ${a}` : a === b ? `nº ${a}` : `${k} ${a}–${b}`;
}
const STOP = new Set(["calle", "c", "cl", "avenida", "av", "avda", "plaza", "pl", "pza", "paseo", "po", "camino", "cm", "ronda",
  "travesia", "carretera", "ctra", "glorieta", "pasaje", "de", "del", "la", "las", "los", "el", "carrer", "rua", "kalea"]);
function parseQuery(q) {
  const m = q.match(/^(.*?)[\s,]+(?:n[ºo°.]?\s*)?(\d{1,4})\s*[a-z]?$/i);
  return { toks: norm(m ? m[1] : q).split(" ").filter((t) => t && !STOP.has(t)), num: m ? +m[2] : null };
}
function showHits(i) {
  const q = document.getElementById("sx-q"), box = document.getElementById("sx-hits");
  if (!q || !box || S.i !== i) return;
  const { toks, num } = parseQuery(q.value);
  if (!toks.length || !S.streets) { box.hidden = !toks.length; box.innerHTML = toks.length ? `<div class="sx-note">Cargando el callejero…</div>` : ""; return; }
  const list = match(S.streets, toks, num);
  box.innerHTML = list.map((s, j) => {
    const n = placesOf(s);
    return `<button data-k="${s.j}" class="${j ? "" : "on"}">${esc(s.type)} ${esc(s.name)}${num ? `, ${num}` : ""}<span>${n} ${unitName(n)}</span></button>`;
  }).join("") || `<div class="sx-note">No encuentro esa calle en ${esc(D.geo.munis[i].n)}.</div>`;
  box.hidden = false;
  box.querySelectorAll("button[data-k]").forEach((b) => (b.onclick = () => chooseStreet(S.streets[+b.dataset.k], num)));
}
function chooseStreet(s, num) {
  const X = S.data;
  if (!X || !s) return;
  const kOf = (c) => X.geo.munis.findIndex((m) => m.c === c);
  const name = `<b>${esc(s.type)} ${esc(s.name)}${num ? `, ${num}` : ""}</b>`;
  const where = (sec) => (isDist() ? `el distrito <b>${esc(place(kOf(placeOf(sec))).n)}</b> (sección censal ${sec.slice(0, 2)}-${sec.slice(2)})`
    : `la <b>sección ${sec.slice(2)}</b> (distrito ${sec.slice(0, 2)})`);
  let sec = null, near = "";
  if (num) {
    const par = num % 2 ? 1 : 2;
    let r = s.rows.find((r) => r[0] === par && r[1] <= num && num <= r[2]) || s.rows.find((r) => r[0] === 0);
    if (!r) { // a number with no voters registered: the closest stretch on the same side, if it is close
      const gap = (r) => (num < r[1] ? r[1] - num : num - r[2]);
      const best = s.rows.filter((r) => r[0] === par).sort((a, b) => gap(a) - gap(b))[0];
      if (best && gap(best) <= 12) { r = best; near = ` El ${num} no figura en el callejero del censo (sin electores en ese portal); va por el tramo más cercano, ${range(best)}.`; }
    }
    if (r) sec = r[3];
  }
  const places = [...new Set(s.rows.map((r) => placeOf(r[3])))];
  if (!sec && places.length === 1) sec = s.rows[0][3];
  const map = D.map.sec;
  if (sec && kOf(placeOf(sec)) >= 0) {
    map.marked = new Set();
    const k = kOf(placeOf(sec));
    pick(k, num || places.length > 1 ? `${name} vota en ${where(sec)}.${near}` : `${name} está en ${isDist() ? `el distrito <b>${esc(place(k).n)}</b>` : `la sección ${place(k).c}`}.`);
    D.map.zoomToBox(isDist() ? D.map.sec.boxes[k] : boxWithRoom(map.boxes[k]), 0.85, 3000);
    return;
  }
  // the street runs through several places: mark them, and say which stretch is which
  const ks = places.map(kOf).filter((k) => k >= 0);
  map.marked = new Set(ks);
  const rows = s.rows.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const u = isDist() ? "distritos" : "secciones";
  const msg = `${name} pasa por ${ks.length} ${u} (en amarillo).${num ? ` El número ${num} no está en el callejero del censo; sus tramos:` : " Con el número sabrás cuál es el tuyo:"}<br>` +
    rows.map((r) => `<a href="#" data-c="${placeOf(r[3])}">${range(r)}</a> → ${isDist() ? esc(place(kOf(placeOf(r[3])))?.n || r[3]) : `sección ${r[3].slice(2)}`}`).join("<br>");
  if (ks.length) {
    pick(ks[0], msg);
    const b = ks.map((k) => map.boxes[k]).reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])]);
    D.map.zoomToBox(boxWithRoom(b), 0.85, 3000);
  }
}
