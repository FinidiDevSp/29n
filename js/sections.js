// The street view: a municipality's census sections drawn inside it on the map, coloured by the view on show with the
// same palettes as the municipalities, a card per section and a street finder («calle y número → tu sección»).
// Data: tools/secciones.py (web/data/secciones/).
//
// The finest results the Ministry has published polling station by polling station are those of 2023 (its 2026 ones
// are not out yet): the sections show 2023, and say so. When a 2026 file comes (index.year === 2026), the same views
// show 2026 and the views that compare with 2023 work too, place by place.

import { THEME } from "./map.js?v=203e5c9308";
import { aggregate, hexToRgb, mix, prepare2023, space, SPACE_LABEL } from "./model.js?v=203e5c9308";
import { contextOf, extraOf, withContext } from "./views.js?v=203e5c9308";

const nf = new Intl.NumberFormat("es-ES");
const pct = (x, d = 1) => (x == null || !isFinite(x) ? "–" : `${(x * 100).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d })} %`);
const pts = (x) => (x == null || !isFinite(x) ? "" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}`);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
const BASE = THEME.empty;
const dot = (c) => `<span style="color:${c}">●</span>`;

// views that work on any set of places with the data of one election (no comparison with another)
const OWN = new Set(["mirror", "abst", "margin", "second", "frag", "blank", "strong", "sorpasso"]);
// views about 2023 against now: by section only once there are two elections by section
const VERSUS = new Set(["change", "compare", "turnchg", "swing", "giro"]);

let D = null; // {map, geo, main: () => {mode, snap, agg, year, preview}, TURNOUT, renderCard, onChange}
let INDEX = null;
const indexReady = fetch("data/secciones/index.json").then((r) => (r.ok ? r.json() : null)).then((x) => (INDEX = x)).catch(() => null);
const S = { i: -1, data: null, sel: -1, hover: -1, streets: null, found: null, loading: null };

export function init(deps) { D = deps; return indexReady; }
const codeOf = (i) => D.geo.munis[i].c;
/** Does the municipality have a street view? */
export const has = (i) => i >= 0 && !!INDEX?.munis?.[codeOf(i)];
export const active = (i) => S.i === i && !!S.data;
export const sectionOpen = (i) => active(i) && S.sel >= 0;
export const year = () => INDEX?.year;

// ------------------------------------------------------------------------------------------------- loading

/** Load and draw a municipality's sections (resolves when they are on the map; null if it has none). */
export function open(i) {
  if (S.i === i && (S.data || S.loading)) return S.loading || Promise.resolve(S.data);
  close();
  if (!has(i)) return Promise.resolve(null);
  S.i = i;
  const code = codeOf(i);
  S.loading = fetch(`data/secciones/${code}.json`).then((r) => r.json()).then((raw) => {
    if (S.i !== i) return null;
    S.data = build(raw, i);
    S.loading = null;
    D.map.setSections({ i, p: D.geo.munis[i].p, unit: raw.unit, rings: raw.s.map((r) => r[1]) });
    recolor();
    // the streets and their names (OpenStreetMap: tools/calles_osm.py), when there are
    fetch(`data/secciones/${code}-osm.json`).then((r) => (r.ok ? r.json() : null)).then((osm) => {
      if (osm && S.i === i && S.data) { D.map.setStreets({ p: D.geo.munis[i].p, ...osm }); S.osm = true; credit(); }
    }).catch(() => {});
    return S.data;
  }).catch(() => { S.loading = null; return null; });
  return S.loading;
}
export function close() {
  if (S.i < 0) return;
  Object.assign(S, { i: -1, data: null, sel: -1, hover: -1, streets: null, found: null, loading: null, osm: false });
  D.map.setSections(null);
}

function build(raw, i) {
  const parties = INDEX.parties, yr = raw.year;
  const geo = { provinces: {}, munis: raw.s.map(([c]) => ({ c, p: D.geo.munis[i].p, n: label(c), b: [0, 0, 0, 0], pop: 0 })) };
  const snap = { parties, munis: {} };
  for (const [c, , r] of raw.s) if (r) snap.munis[c] = r;
  const agg = aggregate(geo, snap);
  // the views' context: as base2023 by place ([census, blank, null, votes]) when the data are 2023's, so «Más mapas»
  // know which spaces ran then; no 2023 by place to compare with until the sections carry 2026
  const base = { parties, munis: {} };
  const ctx = contextOf({ geo, base, prev: geo.munis.map(() => null) });
  const mesas = raw.s.map((r) => r[3]);
  const sp = parties.map((p) => space(p.n, yr));
  return { raw, geo, snap, agg, ctx, year: yr, mesas, sp, dists: raw.d || {}, code: raw.c };
}
function label(c) { return `Sección ${c.slice(2)}`; }
function distLabel(c) {
  const d = c.slice(0, 2), n = S.data?.dists[d];
  return n ? `Distrito ${d} · ${n.replace(/\b\p{L}+/gu, (w) => w[0] + w.slice(1).toLowerCase())}` : `Distrito ${d}`;
}

// ------------------------------------------------------------------------------------------------- colours

/** A 2026 party (or space) in the sections' election: the parties of its space there. */
function membersOf(name) {
  const { main } = D, X = S.data, id = space(name, main().year);
  return X.snap.parties.map((p, k) => (X.sp[k] === id ? k : -1)).filter((k) => k >= 0);
}
function shareOf(ps, k) {
  const { agg } = S.data, P = agg.P;
  if (!(agg.mValid[k] > 0)) return null;
  let v = 0;
  for (const p of ps) v += agg.mv[k * P + p];
  return v / agg.mValid[k];
}
/** The sections' party most voted of a 2026 party's space (for the views about one or two parties). */
function partyHere(name) {
  const ps = membersOf(name), nat = S.data.agg.nat;
  return ps.length ? S.data.snap.parties[ps.reduce((a, b) => (nat[b] > nat[a] ? b : a))].n : null;
}
const sameElection = () => S.data && S.data.year === D.main().year;

/** How the sections show the view on show: {kind, x?, ps?, colour?} */
function plan() {
  const { mode, snap, preview } = D.main();
  if (preview || !snap) return { kind: "winner" };
  if (mode === "turnout" || mode === "turnchg") return { kind: "turnout" };
  const one = (name, colour) => { const ps = membersOf(name); return ps.length ? { kind: "party", name, ps, colour } : { kind: "absent", name }; };
  if (typeof mode === "number") return one(snap.parties[mode].n, snap.parties[mode].c);
  const x = extraOf(mode, snap);
  if (x && x.id === "swing" && !sameElection()) return one(x.a, snap.parties.find((p) => p.n === x.a)?.c);
  if (x && (OWN.has(x.id) || (sameElection() && VERSUS.has(x.id)))) {
    const a = x.a && partyHere(x.a), b = x.b && partyHere(x.b);
    if ((x.a && !a) || (x.b && !b)) return { kind: "absent", name: !a ? x.a : x.b };
    return { kind: "view", x: { ...x, a, b } };
  }
  return { kind: "winner" };
}

function colours() {
  const X = S.data, { agg, snap } = X, rgb = snap.parties.map((p) => hexToRgb(p.c)), n = X.geo.munis.length, p = plan();
  const T = D.TURNOUT;
  if (p.kind === "view") return withContext(X.ctx, () => p.x.view.colors({ agg, snap, year: X.year }, p.x));
  const out = [];
  for (let k = 0; k < n; k++) {
    const w = agg.mWin[k];
    if (w < 0) { out.push(null); continue; }
    if (p.kind === "turnout") out.push(rampOf(T.ramp, (agg.mVoters[k] / agg.mCensus[k] - T.lo) / (T.hi - T.lo)));
    else if (p.kind === "party") out.push(mix(BASE, hexToRgb(p.colour || "#888"), 0.08 + 0.92 * clamp(shareOf(p.ps, k) / 0.6)));
    else if (p.kind === "absent") out.push(mix(BASE, rgb[w], 0.1));
    else out.push(mix(BASE, rgb[w], 0.42 + 0.58 * clamp((agg.mShare[k] - 0.25) / 0.35)));
  }
  return out;
}
function rampOf(stops, t) {
  t = clamp(t) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(t));
  return mix(stops[k], stops[k + 1], t - k);
}
export function recolor() {
  if (!S.data) return;
  D.map.setSectionColors(colours());
  const el = document.getElementById("sx-what");
  if (el) el.innerHTML = what();
}

/** What the sections show, in a line for the card. */
function what() {
  if (!S.data) return "";
  const p = plan(), y = S.data.year, { mode } = D.main(), x = extraOf(mode, D.main().snap);
  const later = y !== 2026 ? " La comparación con 2023 sección a sección llegará cuando el Ministerio publique los resultados de 2026 mesa a mesa." : "";
  if (p.kind === "turnout") return `Participación en cada sección en ${y}.${mode === "turnchg" ? later : ""}`;
  if (p.kind === "party") {
    const names = p.ps.map((k) => S.data.snap.parties[k].n).join(" + "), id = space(p.name, D.main().year);
    return `Voto a ${esc(names)} en cada sección en ${y}` + (names !== p.name ? ` (el espacio de ${esc(SPACE_LABEL[id] || p.name)})` : "") + ".";
  }
  if (p.kind === "absent") return `${esc(p.name)} no se presentó en ${y}: las secciones muestran, apagado, el ganador de ${y}.`;
  if (p.kind === "view") return `${esc(p.x.view.label)}, con los datos de ${y} de cada sección (comparada con todo el municipio).`;
  return `Partido más votado en cada sección en ${y}.` + (x || ["change", "compare"].includes(mode) ? later : "");
}

// ------------------------------------------------------------------------------------------------- map interaction

export function hit(x, y) { return S.data ? D.map.hitSection(x, y) : -1; }
export function hover(k) {
  if (!S.data || k === S.hover) return;
  S.hover = k; D.map.sec.hover = k; D.map.requestDraw();
}
export function tip(k) {
  const X = S.data, { agg, snap } = X, w = agg.mWin[k], c = X.geo.munis[k].c, p = plan();
  let html = `<b>${label(c)} · ${esc(D.geo.munis[S.i].n)}</b> <span class="m">${esc(distLabel(c))} · ${X.year}</span><br>`;
  if (w < 0) return html + `<span class="m">Sin votos</span>`;
  if (p.kind === "turnout") return html + `Participación <b>${pct(agg.mVoters[k] / agg.mCensus[k])}</b>`;
  if (p.kind === "party") return html + `${esc(p.ps.map((q) => snap.parties[q].n).join(" + "))} <b>${pct(shareOf(p.ps, k))}</b> <span class="m">· gana ${esc(snap.parties[w].n)}</span>`;
  if (p.kind === "view") return html + withContext(X.ctx, () => p.x.view.tip({ agg, snap, year: X.year }, p.x, k));
  return html + `${dot(snap.parties[w].c)} ${esc(snap.parties[w].n)} ${pct(agg.mShare[k])}`;
}
/** A section picked on the map (or found by its street): its card. */
export function pick(k, found = null) {
  if (!S.data) return;
  S.sel = k; S.found = found;
  D.map.sec.sel = k;
  D.map.requestDraw();
  renderSection();
  D.onChange?.();
}
export function unpick() {
  if (!S.data) return;
  S.sel = -1; S.found = null; D.map.sec.sel = -1; D.map.sec.marked = new Set(); D.map.requestDraw();
}
export const pickedCode = () => (S.data && S.sel >= 0 ? S.data.geo.munis[S.sel].c : null);
export function pickCode(c) {
  const k = S.data ? S.data.geo.munis.findIndex((m) => m.c === c) : -1;
  if (k >= 0) { pick(k); D.map.zoomToBox(boxWithRoom(D.map.sec.boxes[k])); }
}
/** Where to zoom for the street view: the town, not the whole municipality (the smallest sections that hold 80 % of
 *  the voters; the countryside's are huge and nearly empty). */
export function focusBounds() {
  const sec = D.map.sec, X = S.data;
  if (!sec || !X) return null;
  const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  const ks = sec.boxes.map((_, k) => k).sort((a, b) => area(sec.boxes[a]) - area(sec.boxes[b]));
  const total = X.agg.natCensus;
  let acc = 0, n = 0;
  while (n < ks.length && acc < total * 0.8) acc += X.agg.mCensus[ks[n++]];
  return ks.slice(0, Math.max(1, n)).map((k) => sec.boxes[k])
    .reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])]);
}
const boxWithRoom = (b, min = 0.9) => { // a small section: some streets around it (min km across)
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, w = Math.max(min, b[2] - b[0]), h = Math.max(min, b[3] - b[1]);
  return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
};

// ------------------------------------------------------------------------------------------------- cards

/** The street view's block in the municipality's card. */
export function cardBlock(i) {
  if (!has(i)) return "";
  const n = INDEX.munis[codeOf(i)];
  return `<div class="sx-block">
    <div class="sx-h"><b>Calle a calle</b><span>${nf.format(n)} secciones censales · generales ${INDEX.year}</span></div>
    <div class="sx-search"><input id="sx-q" type="search" autocomplete="off" spellcheck="false" placeholder="Tu calle y número (p. ej. «Mayor 12»)" aria-label="Busca tu calle"></div>
    <div id="sx-hits" class="sx-hits" hidden></div>
    <div class="sx-what" id="sx-what">${S.data && S.i === i ? what() : "Cargando las secciones…"}</div>
    <div class="sx-note">Pulsa una sección en el mapa para ver su resultado.</div>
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

function renderSection() {
  const X = S.data, k = S.sel, card = document.getElementById("card");
  if (!X || k < 0) return;
  const { agg, snap } = X, P = agg.P, c = X.geo.munis[k].c, m = D.geo.munis[S.i], w = agg.mWin[k];
  let html = `<button class="close" id="card-close" aria-label="Cerrar">✕</button>
    <button class="sx-back" id="sx-back">← ${esc(m.n)}</button>
    <h3>${label(c)}</h3><div class="meta">${esc(distLabel(c))} · ${esc(m.n)} · ${X.mesas[k]} ${X.mesas[k] === 1 ? "mesa" : "mesas"}</div>`;
  if (S.found) html += `<div class="sx-found">${S.found}</div>`;
  if (w < 0) html += `<div class="verdict">Sin votos en esta sección.</div>`;
  else {
    const all = agg.natValid;
    html += `<div class="verdict">En ${X.year} ganó <b style="color:${snap.parties[w].c}">${esc(snap.parties[w].n)}</b> con el ${pct(agg.mShare[k])}</div>`;
    const rows = [];
    for (let p = 0; p < P; p++) { const v = agg.mv[k * P + p]; if (v > 0) rows.push([p, v / agg.mValid[k]]); }
    rows.sort((a, b) => b[1] - a[1]);
    html += rows.filter((r) => r[1] > 0.004).slice(0, 8).map(([p, s]) => {
      const city = agg.nat[p] / all, d = s - city, q = snap.parties[p];
      return `<div class="row"><span class="name"><i style="background:${q.c}"></i>${esc(q.n)}</span><span class="v">${pct(s)}</span>
        <span class="d ${d >= 0 ? "up" : "down"}" title="Puntos de diferencia con todo ${esc(m.n)}">${pts(d)}</span></div>
        <div class="bar"><b style="width:${s * 100}%;background:${q.c}"></b><u style="left:${city * 100}%"></u></div>`;
    }).join("");
    const t = agg.mVoters[k] / agg.mCensus[k], tc = agg.natVoters / agg.natCensus;
    html += `<div class="foot">Censo ${nf.format(agg.mCensus[k])} · participación ${pct(t)} (${pts(t - tc)} puntos frente a ${esc(m.n)}).
      Diferencias en puntos con todo el municipio; la marca blanca, su %. Generales de ${X.year}, mesa a mesa (Ministerio del Interior).
      ${X.year !== 2026 ? "Los resultados de 2026 por mesa aún no se han publicado." : ""}</div>`;
  }
  html += `<div class="sx-streets" id="sx-streets">${S.streets ? streetsOf(c) : "Cargando sus calles…"}</div>`;
  if (S.osm) html += `<div class="sx-credit">${CREDIT}</div>`;
  const fresh = card.dataset.sx !== c;
  card.innerHTML = html;
  card.hidden = false;
  card.dataset.sx = c;
  if (fresh) card.scrollTop = 0;
  document.getElementById("card-close").onclick = () => D.select(-1);
  document.getElementById("sx-back").onclick = () => { unpick(); D.renderCard(S.i); D.onChange?.(); };
  if (!S.streets) loadStreets(S.i).then(() => { const el = document.getElementById("sx-streets"); if (el && S.sel === k) el.innerHTML = streetsOf(c); });
}
export const renderSectionCard = renderSection;

// ------------------------------------------------------------------------------------------------- streets

/** A municipality's street finder (INE's callejero: tools/secciones.py), loaded once: {list, bySec}. */
const streetCache = new Map();
function streetsFor(i) {
  const c = codeOf(i);
  if (!streetCache.has(c)) {
    streetCache.set(c, fetch(`data/secciones/${c}-calles.json`).then((r) => (r.ok ? r.json() : { types: [], streets: [] })).then((x) => {
      const list = x.streets.map(([t, n, rows], j) => ({ j, type: x.types[t] || "", name: n, rows, key: norm(n) }));
      const bySec = new Map();
      for (const s of list) for (const r of s.rows) {
        const m = bySec.get(r[3]) || new Map();
        m.set(s.j, [...(m.get(s.j) || []), r]);
        bySec.set(r[3], m);
      }
      return { list, bySec };
    }).catch(() => { streetCache.delete(c); return { list: [], bySec: new Map() }; }));
  }
  return streetCache.get(c);
}
function loadStreets(i) {
  if (S.streets || S.i !== i) return Promise.resolve(S.streets);
  return streetsFor(i).then((x) => {
    if (S.i !== i) return null;
    S.streets = x.list; S.bySec = x.bySec;
    showHits(i);
    return S.streets;
  });
}
/** The streets of a municipality that match a query («Mayor 12»), for the site's search box: {list: [{j, type,
 *  name, secs}], num}. */
export async function findStreets(i, q) {
  if (!has(i)) return { list: [], num: null };
  const { list } = await streetsFor(i), { toks, num } = parseQuery(q);
  return { list: match(list, toks, num).map((s) => ({ j: s.j, type: s.type, name: s.name, secs: new Set(s.rows.map((r) => r[3])).size })), num };
}
/** Go to a street (and number) of a municipality whose card is open: its section, or the sections it runs through. */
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
function streetsOf(c) {
  const list = [...(S.bySec?.get(c) || new Map())].map(([j, rows]) => [S.streets[j], rows])
    .sort((a, b) => a[0].name.localeCompare(b[0].name, "es"));
  if (!list.length) return "";
  return `<div class="sx-sh">Calles de esta sección (${list.length})</div>` + list.map(([s, rows]) =>
    `${esc(s.type)} ${esc(s.name)} <span>(${rows.map(range).join(", ")})</span>`).join("<br>");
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
    const n = new Set(s.rows.map((r) => r[3])).size;
    return `<button data-k="${s.j}" class="${j ? "" : "on"}">${esc(s.type)} ${esc(s.name)}${num ? `, ${num}` : ""}<span>${n} ${n === 1 ? "sección" : "secciones"}</span></button>`;
  }).join("") || `<div class="sx-note">No encuentro esa calle en ${esc(D.geo.munis[i].n)}.</div>`;
  box.hidden = false;
  box.querySelectorAll("button[data-k]").forEach((b) => (b.onclick = () => chooseStreet(S.streets[+b.dataset.k], num)));
}
function chooseStreet(s, num) {
  const X = S.data;
  if (!X) return;
  const kOf = (c) => X.geo.munis.findIndex((m) => m.c === c);
  const secs = [...new Set(s.rows.map((r) => r[3]))];
  const name = `<b>${esc(s.type)} ${esc(s.name)}${num ? `, ${num}` : ""}</b>`;
  let code = null, near = "";
  if (num) {
    const par = num % 2 ? 1 : 2;
    let r = s.rows.find((r) => r[0] === par && r[1] <= num && num <= r[2]) || s.rows.find((r) => r[0] === 0);
    if (!r) { // a number with no voters registered: the closest stretch on the same side, if it is close
      const gap = (r) => (num < r[1] ? r[1] - num : num - r[2]);
      const best = s.rows.filter((r) => r[0] === par).sort((a, b) => gap(a) - gap(b))[0];
      if (best && gap(best) <= 12) { r = best; near = ` El ${num} no figura en el callejero del censo (sin electores en ese portal); el tramo más cercano, ${range(best)}, vota aquí.`; }
    }
    if (r) code = r[3];
  } else if (secs.length === 1) code = secs[0];
  const sec = D.map.sec;
  if (code && kOf(code) >= 0) {
    sec.marked = new Set();
    const k = kOf(code);
    pick(k, `${name} vota en la <b>${label(code).toLowerCase()}</b> (${esc(distLabel(code).replace(/^Distrito/, "distrito"))}).${near}`);
    D.map.zoomToBox(boxWithRoom(sec.boxes[k]));
    return;
  }
  // the street runs through several sections: mark them, and say which stretch is which
  const ks = secs.map(kOf).filter((k) => k >= 0);
  sec.marked = new Set(ks);
  const rows = s.rows.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const where = ks.length === 1 ? "está en una sola sección (en amarillo)" : `pasa por ${ks.length} secciones (en amarillo)`;
  const msg = `${name} ${where}.${num ? ` El número ${num} no está en el callejero del INE; sus tramos:` : " Con el número sabrás cuál es la tuya:"}<br>` +
    rows.map((r) => `<a href="#" data-c="${r[3]}">${range(r)}</a> → ${label(r[3]).toLowerCase()}`).join("<br>");
  if (ks.length) {
    pick(ks[0], msg);
    const b = ks.map((k) => sec.boxes[k]).reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])]);
    D.map.zoomToBox(boxWithRoom(b));
    document.querySelectorAll(".sx-found a[data-c]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); const k = kOf(a.dataset.c); if (k >= 0) { pick(k, msg); bindFound(msg); } }));
  }
  function bindFound(m) {
    document.querySelectorAll(".sx-found a[data-c]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); const k = kOf(a.dataset.c); if (k >= 0) { pick(k, m); bindFound(m); } }));
  }
}
