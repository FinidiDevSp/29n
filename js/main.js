import { CAPITALS, MuniMap, THEME } from "./map.js?v=87188d3f0b";
import { aggregate, hexToRgb, ideology, mix, prepare2023, setSpaces, space, SPACE_LABEL, spacesOf } from "./model.js?v=87188d3f0b";
import { makeSim } from "./sim.js?v=87188d3f0b";
import { BRAND_NAME, paintSignature } from "./brand.js?v=87188d3f0b";
import { arrowsOf, extraOf, initViews, keyOf, paramsOf } from "./views.js?v=87188d3f0b";
import * as SX from "./sections.js?v=87188d3f0b";
import { COUNT as DISCOVER_COUNT, labelOf, renderDiscover } from "./discover.js?v=87188d3f0b";

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("es-ES");
const pct = (x, d = 1) => (x == null || !isFinite(x) ? "–" : `${(x * 100).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d })} %`);
/** A share counted: «100 %» only when it is, never rounded up to it (a 99,62 % is «99,6 %»). */
const scrPct = (x) => (x == null || !isFinite(x) ? "–" : x >= 1 ? "100 %" : pct(Math.min(x, 0.999)));
const pts = (x) => (x == null || !isFinite(x) ? "" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}`);
const clock = (iso) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const POLL_MS = 30_000;
const BASE = THEME.empty; // the same array in both themes (applyTheme changes its values)
// turnout: a grey ramp, dark to light (no party's hue; lighter than the uncounted municipalities)
const TURNOUT = { ramp: ["#4a5262", "#6f7787", "#9aa1ad", "#c9ccd2", "#f4f1ea"].map(hexToRgb), lo: 0.5, hi: 0.88 };
const TURNOUT_DARK = TURNOUT.ramp, TURNOUT_LIGHT = [...TURNOUT.ramp].reverse(); // on a light map, more turnout is darker
const SIM = new URLSearchParams(location.search).has("sim");
const params = new URLSearchParams(location.search);
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The link to the next election's page: the days left by Madrid's calendar, the same rules as countdown_text()
 *  (tools/elecciones2027.py) in a shorter form; never «Faltan 0» nor a negative count. */
function nextElection(now = new Date()) {
  const day = (d) => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
    const g = (t) => +p.find((x) => x.type === t).value;
    return Date.UTC(g("year"), g("month") - 1, g("day"));
  };
  const n = Math.round((Date.UTC(2027, 4, 23) - day(now)) / 864e5);
  return n > 1 ? `Faltan ${n} días para el 23-M` : n === 1 ? "Falta 1 día para el 23-M" : n === 0 ? "Hoy se vota" : "Elecciones del 23-M";
}
{ // before the data: it does not wait for them. On a phone only the icon shows: its name is the whole text
  const a = $("next-election"), text = nextElection();
  a.querySelector("span").textContent = text;
  a.setAttribute("aria-label", text);
}

const [geo, base, senado, PREV, , ELECTOS, PARL] = await Promise.all([fetch("data/map.json?v=87188d3f0b").then((r) => r.json()), fetch("data/base2023.json?v=87188d3f0b").then((r) => r.json()),
  fetch("data/senado.json?v=87188d3f0b").then((r) => (r.ok ? r.json() : null)).catch(() => null), // the Senate's constituencies
  // 2023's Congress and Senate (tools/export_prev2023.py): what the live page shows before the first votes
  fetch("data/prev2023.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  // the «espacios» that compare 2026 with 2023 (shared with the static pages): before any space() below
  fetch("data/espacios.json?v=87188d3f0b").then((r) => r.json()).then(setSpaces),
  // the provisional deputies by province (tools/electos.py: the Ministry's seats on the BOE's lists); only the real count
  SIM ? null : fetch("data/electos.json?v=87188d3f0b").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  // who has a profile (tools/parlamentarios.py): {congreso|senado: {constituency: {name: slug}}}; without it, no links.
  // Fetched with the rest, never after it: a slow or missing file does not hold the map back
  SIM ? null : fetch("data/parlamentarios.json?v=87188d3f0b").then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
/** A deputy's or senator's name, a link to their profile when there is one (only the real count of the 29-N). */
function profile(cam, terr, name) {
  const s = state.snap, slug = PARL?.[cam]?.[terr]?.[name];
  if (!slug || !s || s.mode !== "live" || s.test || state.preview) return name;
  return `<a href="${cam === "congreso" ? "diputados" : "senadores"}/${slug}/">${name}</a>`;
}
/** The deputies of a province, grouped by party in the order of the seats: [{p, l, c, names: [..]}], or null. */
function deputiesOf(prov) {
  const s = state.snap, x = ELECTOS?.congreso?.[prov];
  if (!x || !s || s.mode !== "live" || s.test || state.preview) return null;
  const out = new Map();
  for (const d of x.d) {
    const e = out.get(d.l) || { p: d.p, l: d.l, c: s.parties.find((q) => q.n === d.p)?.c || "#8c8c8c", names: [], r: {} };
    e.names.push(d.n); out.set(d.l, e);
    if (d.r) e.r[d.n] = d.r;
  }
  return [...out.values()];
}
/** Who has announced they will not take the seat (electos.json «r», from data/renuncias.json): the seat stays theirs
 *  until the proclamation. resignText: the sentence; resignMark: a discreet «*» with it as its title; resignNotes:
 *  the province's lines at the foot of its names. */
const dmyOf = (iso) => iso.split("-").reverse().map((x, k) => (k < 2 ? String(+x) : x)).join("-");
const resignText = (r) => `Ha anunciado que no recogerá el acta (${dmyOf(r.f)}, ${r.fuente}).` +
  (r.relevo ? ` Su escaño pasaría a ${r.relevo}, el siguiente de la lista, cuando se proclame.` : " Su escaño pasaría al siguiente de la lista cuando se proclame.");
const resignMark = (r) => (r ? `<sup class="resign" title="${resignText(r).replace(/"/g, "&quot;")}">*</sup>` : "");
function resignNotes(groups) {
  const all = groups.flatMap((g) => Object.entries(g.r || {}));
  return all.length ? `<span class="f resign-note">${all.map(([n, r]) => `* ${n}: ${resignText(r).replace(/^Ha/, "ha")}`).join("<br>")}</span>` : "";
}
/** The party, and the name of its list where it differs (PSOE · PSC, FA · Comuns-Front Amplí…). */
const bare = (s) => norm(s).replace(/[^a-z0-9]/g, "");
const listLabel = (g) => (bare(g.l) === bare(g.p) ? g.p : `${g.p} <span class="f">(${g.l})</span>`);
const prev = prepare2023(geo, base);
// the candidacies' year: a simulation and live.py --test-2023 (year: 2023) replay 2023's, the live map has 2026's
let YEAR = SIM ? 2023 : 2026;
const EXISTED = new Set(base.parties.map((p) => space(p.n, 2023))); // spaces that ran in 2023
// on a phone held upright and in the 9:16 layout the Canary Islands go under Andalusia (the width is what limits)
const PORTRAIT = new URLSearchParams(location.search).has("vertical") || (innerWidth < 900 && innerHeight > innerWidth * 1.2);
const map = new MuniMap($("map"), geo, { canary: PORTRAIT ? "portrait" : "landscape" });
window.qvmp = { map, state: null, nextElection }; // for the tests and the console (state and pageOf below)
// the map's labels are canvas text: once Inter (style.css) has arrived, drop the cached background and draw again
document.fonts.load('600 12px "Inter"').then(() => { map.bg = null; map.draw(); }).catch(() => {});
initViews({ geo, base, prev }); // «Más mapas» (views.js)
const state = { mode: "winner", snap: null, agg: null, lastFrac: null, ticker: [], selected: -1 };
window.qvmp.state = state;
// the street view (sections.js): a municipality's census sections, with the view on show; not in the video layouts
let pendingSection = null; // a section from a link (#m=…&s=…), once the sections are loaded
SX.init({
  map, geo, base, TURNOUT, renderCard, select: (i) => select(i), onChange: () => writeHash(),
  main: () => ({ mode: state.mode, snap: state.snap, agg: state.agg, year: YEAR, preview: state.preview }),
}).then(() => { if (state.selected >= 0 && SX.has(state.selected)) { renderCard(state.selected); openSections(state.selected, true); } });
/** Load a municipality's sections onto the map (and zoom to them). */
function openSections(i, zoom) {
  if (KIOSK || VERTICAL || !SX.has(i)) return;
  if (zoom) map.zoomToBox(geo.munis[i].b, 0.85, 400);
  SX.open(i).then((d) => {
    if (!d || state.selected !== i) return;
    if (pendingSection) { SX.pickCode(pendingSection); pendingSection = null; }
    else if (zoom) map.zoomToBox(SX.focusBounds(), 0.92, 400, 1100); // then into the town
  });
}
const commName = (m) => geo.communities[geo.provinces[m.p]?.k] || "";
const provName = (m) => geo.provinces[m.p]?.n || "";
const byCode = new Map(geo.munis.map((m, i) => [m.c, i]));
const sans = '"Inter","Segoe UI",system-ui,sans-serif';
// the public address (og:url, absolute once tools/publish.py init has run), for links and the images' signature
const OG_URL = document.querySelector('meta[property="og:url"]')?.content || "";
const SITE_URL = /^https?:/.test(OG_URL) ? OG_URL : /^(127\.|localhost)/.test(location.hostname) ? null : location.origin + location.pathname;
// contact, put together here so that it is not in the HTML for spam robots
const CONTACT = ["contacto", "quevotamipueblo.com"].join("@");
$("contact").href = `mailto:${CONTACT}?subject=${encodeURIComponent("Mapa del 29-N")}`;
$("contact-line").innerHTML = `¿Un error, una sugerencia o eres periodista? Escríbenos a <a href="${$("contact").href}">${CONTACT}</a>.`;
const SITE = SITE_URL ? SITE_URL.replace(/^https?:\/\//, "").replace(/\/(index\.html)?$/, "") : null;
/** Data that are not real results, named on a stripe, the map and every image: the simulation and the test snapshots. */
const fakeLabel = (snap) => (snap.mode === "sim" ? "SIMULACIÓN" : snap.test ? "PRUEBA" : null);
const fakeStripe = (snap) => (snap.mode === "sim" ? "SIMULACIÓN · DATOS FICTICIOS · NO SON RESULTADOS REALES"
  : `PRUEBA · ${String(snap.test).toUpperCase()} · NO SON RESULTADOS DEL 29-N`);

// ------------------------------------------------------------------------------------------------- colours

function ramp(stops, t) {
  t = clamp(t) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(t));
  return mix(stops[k], stops[k + 1], t - k);
}

/** 2023's winner in each municipality, as intense as its share (the left side of the 2023 | 2026 curtain). */
const colors2023 = () => prev.map((p) => (p ? mix(BASE, hexToRgb(p.winColor), 0.42 + 0.58 * clamp((p.share - 0.25) / 0.35)) : null));

/** The circles of the «Por votos» view: votes cast so far in each municipality, in its winner's colour. */
function bubbleLayer() {
  const { agg, snap } = state, rgb = snap.parties.map((p) => hexToRgb(p.c));
  return [agg.mVoters, geo.munis.map((m, i) => (agg.mWin[i] >= 0 ? rgb[agg.mWin[i]] : null))];
}
/** What the views of «Más mapas» (views.js) need: the snapshot of the moment and its candidacies' year. */
const viewState = () => ({ agg: state.agg, snap: state.snap, year: YEAR });
/** The view of «Más mapas» on show (with its parties), or null. */
const extra = (mode = state.mode) => (state.snap ? extraOf(mode, state.snap) : null);
/** The curtain, the circles and the arrows follow the view. */
function syncLayers(sweep = false) {
  if (!state.agg) return;
  map.setCompare(state.mode === "compare" && !state.preview ? colors2023() : null, sweep);
  if (state.mode === "bubbles" && !state.preview) map.setBubbles(...bubbleLayer()); else if (map.bubbles) map.setBubbles(null);
  map.setArrows(state.preview ? null : arrowsOf(viewState(), extra()));
}

// the polls close at 20:00 (Canary Islands: 21:00 peninsular time); until the first votes, a countdown
const CLOSE = new Date("2026-11-29T20:00:00+01:00").getTime();
function countdown() {
  const left = CLOSE - Date.now(), box = $("waiting");
  const h = Math.floor(left / 3.6e6), m = Math.floor((left % 3.6e6) / 6e4), s = Math.floor((left % 6e4) / 1000);
  const t = left > 0 ? `${h ? `${h} h ` : ""}${String(m).padStart(2, "0")} m ${String(s).padStart(2, "0")} s` : null;
  box.innerHTML = t
    ? `<strong>Los resultados del 29-N, desde las 20:00</strong><span class="cd">Faltan <b>${t}</b></span>
       <span>Mientras, el mapa muestra quién ganó en cada municipio en <b>2023</b>.</span>`
    : `<strong>Colegios cerrados · a la espera de los primeros datos</strong>
       <span>El Ministerio del Interior empieza a publicar el escrutinio en unos minutos (Canarias cierra a las 21:00). El mapa se actualiza solo; hasta entonces, 2023.</span>`;
}
setInterval(() => state.preview && countdown(), 1000);

// before the count: the Ministry's turnout updates of the day (14:00 and 18:00, tools/avances.py), never a result
let AVANCES = null;
/** «Actualizado» is the data's time; before the first votes, «Comprobado» and the time of the last check for new data
 *  (every 30 s), so that a still map does not look stuck at the morning's empty file. */
/** The count is over (the real one, not a simulation or a test): the page speaks of results, not of a live count. */
const isFinal = (snap = state.snap) => !!snap && snap.mode === "live" && !snap.test && snap.progress >= 0.999;
function showUpdated() {
  const el = $("updated"), lab = el.previousSibling;
  if (!state.snap) return;
  if (isFinal()) {
    lab.textContent = "Escrutinio ";
    el.textContent = "provisional";
    el.parentElement.title = `Escrutinio provisional del Ministerio del Interior (últimos datos: ${clock(state.snap.time)} h)`;
  } else if (state.preview && state.checked) {
    lab.textContent = "Comprobado ";
    el.textContent = clock(new Date(state.checked).toISOString());
    el.parentElement.title = "Última comprobación de datos nuevos (cada 30 s). El Ministerio del Interior aún no ha publicado escrutinio.";
  } else {
    lab.textContent = "Actualizado ";
    el.textContent = clock(state.snap.time);
    el.parentElement.title = "Hora de los últimos datos del Ministerio del Interior";
  }
}
function showAvance() {
  const el = $("turnout"), last = AVANCES?.nacional?.at(-1);
  el._v = null;
  if (SIM || !last) { el.textContent = "–"; el.parentElement.title = ""; return; }
  el.textContent = `${pct(last.p / 100, 2)} · avance ${last.hora}`;
  el.parentElement.title = `Avance de participación del Ministerio del Interior a las ${last.hora}` +
    (last.p2023 != null ? ` (2023: ${pct(last.p2023 / 100, 2)}, ${pts((last.p - last.p2023) / 100)} puntos)` : "") +
    ". Es el último avance de la jornada; con los primeros datos del escrutinio pasa a ser la participación escrutada.";
}
function loadAvances() {
  if (SIM) return;
  fetch(`data/avances.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).then((a) => {
    if (!a) return;
    AVANCES = a;
    if (!state.agg?.natCensus) showAvance();
  }).catch(() => {});
}
loadAvances();
setInterval(() => !state.agg?.natCensus && loadAvances(), 5 * 60e3);

function colors(mode = state.mode) {
  if (state.preview) return colors2023();
  const { agg, snap } = state, P = agg.P, rgb = snap.parties.map((p) => hexToRgb(p.c));
  if (mode === "senate") {
    // the party with most senators in each constituency; more intense the bigger its share of them
    const lead = new Map();
    for (const c of senado?.circs || []) {
      const l = senateLead(c.co);
      lead.set(c.co, l ? mix(BASE, hexToRgb(l.party.c), 0.3 + 0.65 * (l.seats / c.s)) : null);
    }
    return geo.munis.map((m, i) => (CIRC_OF[i] ? lead.get(CIRC_OF[i].co) : null));
  }
  const x = extra(mode);
  if (x) return x.view.colors(viewState(), x);
  return geo.munis.map((m, i) => {
    const w = agg.mWin[i];
    if (w < 0) return null;
    if (mode === "turnout") return ramp(TURNOUT.ramp, (agg.mVoters[i] / agg.mCensus[i] - TURNOUT.lo) / (TURNOUT.hi - TURNOUT.lo));
    if (typeof mode === "number") return mix(BASE, rgb[mode], 0.08 + 0.92 * clamp(agg.mv[i * P + mode] / agg.mValid[i] / 0.6));
    if (mode === "bubbles") return mix(BASE, rgb[w], 0.1); // faint: the circles say it
    if (mode === "change") {
      const now = state.win26[i], before = prev[i];
      return before && now && now.id !== before.win ? hexToRgb(now.colour) : mix(BASE, rgb[w], 0.14);
    }
    return mix(BASE, rgb[w], 0.42 + 0.58 * clamp((agg.mShare[i] - 0.25) / 0.35));
  });
}

// ------------------------------------------------------------------------------------------------- render

function render(snap, animate = true) {
  // «voto a» a party follows the party, not its position (live.py orders the parties by votes in each fetch)
  const party = typeof state.mode === "number" ? state.snap?.parties[state.mode]?.n : null;
  // what was on screen, to show what changes (by party name: the order of the parties changes between fetches)
  const old = state.agg ? { preview: state.preview, win: state.agg.mWin, frac: state.agg.mFrac, names: state.snap.parties.map((p) => p.n),
                            progress: state.snap.progress, seats: seatMap() } : null;
  state.snap = snap;
  if (party) {
    const k = snap.parties.findIndex((p) => p.n === party);
    if (k >= 0) state.mode = k; else markMode("winner");
  } else if (extraOf(state.mode) && !extraOf(state.mode, snap)) markMode("winner"); // a party of the view left the count
  state.agg = aggregate(geo, snap);
  YEAR = snap.mode === "sim" ? 2023 : snap.year || 2026;
  const { agg } = state;
  // before the first votes (the live page before 20:00): the map shows 2023, marked as such everywhere
  state.preview = !SIM && snap.mode === "live" && !snap.test && !(agg.natValid > 0);
  document.body.classList.toggle("preview", state.preview);
  if (state.preview && state.mode !== "winner") markMode("winner");
  state.running = new Set(snap.parties.map((p) => space(p.n, YEAR)));
  state.win26 = geo.munis.map((_, i) => (agg.mWin[i] >= 0 ? spacesOf(agg, snap, i, YEAR)[0] || null : null));
  map.watermark = state.preview ? "2023" : fakeLabel(snap);
  if (snap.test) { // a test snapshot (live.py --test-2023…) in the live page: say so, like the simulation
    $("sim-banner").textContent = `PRUEBA · ${snap.test} · no son resultados del 29-N`;
    $("sim-banner").hidden = false;
    $("badge").textContent = "Prueba"; $("badge").className = "badge sim";
    if (!document.body.classList.contains("sim")) { document.body.classList.add("sim"); map.fit(); }
  } else if (snap.mode === "live" && document.body.classList.contains("sim")) {
    $("sim-banner").hidden = true;
    document.body.classList.remove("sim"); map.fit();
  }
  if (snap.mode === "live" && !snap.test) {
    // once the count is over: «Resultados» instead of the pulsing «En directo»; the ticker shows the big cities
    const fin = isFinal(snap);
    $("badge").textContent = fin ? "Resultados" : "En directo"; $("badge").className = `badge ${fin ? "final" : "live"}`;
    document.querySelector(".ticker-label").textContent = fin ? "Grandes ciudades" : "Últimos escrutados";
    document.body.classList.toggle("final", fin);
  }
  // the Senate's joint candidacies led by the PSOE: a short name and a red of the PSOE's family (Interior gives them
  // a green that reads as another party next to the PSOE's own 14)
  for (const p of snap.senado?.parties || []) {
    if (p._fixed) continue;
    p._fixed = true;
    if (/^SDP \(/i.test(p.n)) p.n = "SDP (PSOE, IU y otros)";
    if (/PSOE/i.test(p.n) && p.n.trim().toUpperCase() !== "PSOE") p.c = "#f2787b";
  }
  // the Senate: its view and the Congreso | Senado switch, once there are Senate data
  const hasSenate = !!(src().senado && senado);
  $("senate-view").hidden = !hasSenate;
  document.querySelectorAll("[data-chamber-tabs]").forEach((t) => (t.hidden = !hasSenate));
  if (!hasSenate && state.chamber === "senado") state.chamber = "congreso";
  if (pendingMode) applyMode(pendingMode);
  if (!hasSenate && state.mode === "senate") markMode("winner");
  const cols = colors();
  if (!state.revealed) { state.revealed = true; map.reveal(cols); } // the first picture rises from the sea
  else if (!animate || !old) map.setColors(cols, 0);
  else updateEffects(old, cols);
  syncLayers(false);
  SX.recolor();
  // a city opened before its districts' results arrived (a link, on load): its street view now
  if (state.selected >= 0 && SX.has(state.selected) && !SX.active(state.selected)) { renderCard(state.selected); openSections(state.selected, true); }
  $("waiting").hidden = !state.preview;
  if (state.preview) countdown();
  tween($("progress-num"), snap.progress, (x) => pct(x));
  $("progress-bar").style.width = `${(snap.progress * 100).toFixed(1)}%`;
  showUpdated();
  if (agg.natCensus) { tween($("turnout"), agg.natVoters / agg.natCensus, (x) => pct(x)); $("turnout").parentElement.title = ""; }
  else showAvance();
  if (animate && old) bump($("count"));
  updateTicker();
  renderSeats();
  renderLegend();
  fillPartySelect();
  if (state.selected >= 0) renderCard(state.selected);
  if (!$("drawer").hidden) renderDrawer();
  if (!$("rank").hidden) renderRank();
  if (!$("pact").hidden) renderPact();
  if (!$("mesa").hidden) renderMesa();
  if (!$("size").hidden) renderSize();
  if (!$("age").hidden) renderAge();
  if (!$("thread").hidden) $("thread-stale").hidden = false; // its images are made on demand: «Actualizar»
  if (animate && old) announce(old);
  else trackProvinces(true);
  if (KIOSK) tour.say?.();
}

// ------------------------------------------------------------------------------------------------- update effects
//
// A new snapshot does not just repaint: the colours pour in with a sweep from west to east; what changed flashes
// (a municipality that changes its winner, strongly; one that gets its first votes or finishes its count, softly);
// rings spread from the most populated ones that turn; the figures count up to their new value; the seats show
// their +/−; and a few notices say what matters (new data, a province counted to 100 %, seats that change hands).

/** Congress seats by party name. */
const seatMap = () => new Map(state.agg ? ranked().map((p) => [p.n, p.seats || 0]) : []);

function updateEffects(old, cols) {
  const { agg, snap } = state, M = geo.munis.length, [x0, , x1] = map.bounds;
  const delay = new Float32Array(M), flash = new Float32Array(M), turned = [];
  for (let i = 0; i < M; i++) {
    const w0 = old.win[i], w1 = agg.mWin[i];
    const flip = w0 >= 0 && w1 >= 0 && old.names[w0] !== snap.parties[w1].n;
    if (flip) { flash[i] = 0.7; turned.push(i); }
    else if (w0 < 0 && w1 >= 0) flash[i] = 0.35;
    else if (old.frac[i] < 0.999 && agg.mFrac[i] >= 0.999) flash[i] = 0.2;
    delay[i] = ((geo.munis[i].l[0] - x0) / (x1 - x0)) * 650 + Math.random() * 180;
  }
  map.setColors(cols, 650, { delay, flash });
  // rings: the biggest municipalities that change winner, in the new winner's colour (only where the map shows winners)
  if (["winner", "change", "compare", "bubbles"].includes(state.mode)) {
    turned.sort((a, b) => geo.munis[b].pop - geo.munis[a].pop);
    map.ripple(turned.slice(0, 8).map((i) => ({ i, c: hexToRgb(snap.parties[agg.mWin[i]].c), big: geo.munis[i].pop > 50000 })));
  }
}

/** Count a number up (or down) to its new value in an element. */
function tween(el, to, fmt, ms = 900) {
  const from = el._v;
  el._v = to;
  cancelAnimationFrame(el._raf);
  if (REDUCED || from == null || !isFinite(from) || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms), e = 1 - (1 - t) ** 3;
    el.textContent = fmt(from + (to - from) * e);
    if (t < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}
/** A short highlight on a panel that has just been updated. */
function bump(el) {
  if (REDUCED) return;
  el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump");
}

// notices: at most three on screen, each for a few seconds
function notice(html) {
  if (VERTICAL) return;
  const box = $("alerts"), el = document.createElement("div");
  el.className = "alert";
  el.innerHTML = html;
  box.prepend(el);
  while (box.children.length > 3) box.lastElementChild.remove();
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 500); }, 7000);
}
/** Provinces counted to 100 %; `quiet`: only take note (the first picture, a jump of the simulation's slider). */
const PROV_MUNIS = (() => { const out = {}; geo.munis.forEach((m, i) => (out[m.p] ??= []).push(i)); return out; })();
function trackProvinces(quiet) {
  const done = [];
  for (const p in PROV_MUNIS) if (PROV_MUNIS[p].every((i) => state.agg.mFrac[i] >= 0.999)) done.push(p);
  const fresh = state.provDone ? done.filter((p) => !state.provDone.has(p)) : [];
  state.provDone = new Set(done);
  return quiet ? [] : fresh;
}
function announce(old) {
  const { snap } = state;
  const lines = [];
  if (!SIM && snap.progress > old.progress) lines.push(`<b>Datos nuevos · ${clock(snap.time)} h</b> · escrutado ${pct(snap.progress)} <span>(${pts(snap.progress - old.progress)} p.)</span>`);
  // seats that change hands, the biggest moves first
  const now = seatMap(), moves = [];
  for (const [n, s] of now) if (s !== (old.seats.get(n) || 0)) moves.push({ n, s, d: s - (old.seats.get(n) || 0) });
  for (const [n, s] of old.seats) if (s && !now.has(n)) moves.push({ n, s: 0, d: -s });
  moves.sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const colour = (n) => snap.parties.find((p) => p.n === n)?.c || "#93a3b8";
  if (moves.length && old.progress > 0 && !old.preview) {
    lines.push(`<b>Escaños</b> · ${moves.slice(0, 4).map((m) => `<i style="background:${colour(m.n)}"></i>${m.n} ${m.d > 0 ? "+" : "−"}${Math.abs(m.d)} <span>(${m.s})</span>`).join(" · ")}`);
  }
  const provs = trackProvinces(false);
  if (provs.length) lines.push(`<b>Escrutado al 100 %</b> · ${provs.slice(0, 3).map((p) => geo.provinces[p].n).join(", ")}${provs.length > 3 ? ` y ${provs.length - 3} más` : ""}`);
  // the simulation runs a night in minutes: only the seats and the provinces, never more than one notice at a time
  for (const l of SIM ? lines.slice(0, 1) : lines) notice(l);
  if (moves.length && old.progress > 0 && !old.preview) chime(2); else if (!SIM && lines.length) chime(1);
}

// a discreet sound when seats change (off by default; the choice is remembered)
const svg = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = { soundOn: svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>'),
  soundOff: svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 6 6M22 9l-6 6"/>'),
  theme: svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor"/>') };
$("theme-toggle").innerHTML = ICON.theme;
let audio = null, soundOn = localStorage.getItem("qvmp-sound") === "1";
function chime(kind) {
  if (!soundOn || KIOSK) return;
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    (kind === 2 ? [660, 880] : [740]).forEach((f, k) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + k * 0.12); g.gain.linearRampToValueAtTime(0.06, t + k * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + k * 0.12 + 0.5);
      o.connect(g).connect(audio.destination); o.start(t + k * 0.12); o.stop(t + k * 0.12 + 0.55);
    });
  } catch { /* no audio: nothing to do */ }
}
function setSound(on, quiet = false) {
  soundOn = on;
  if (!quiet) localStorage.setItem("qvmp-sound", on ? "1" : "0");
  $("sound-toggle").innerHTML = ICON[on ? "soundOn" : "soundOff"];
  $("sound-toggle").title = on ? "Sonido activado: suena cuando cambian los escaños" : "Sonido desactivado (actívalo para oír los cambios de escaños)";
  $("sound-toggle").setAttribute("aria-pressed", String(on));
  if (on && !quiet) chime(2);
}
setSound(soundOn, true);
$("sound-toggle").onclick = () => setSound(!soundOn);

/** Where the chambers come from: tonight's count, or before its first votes 2023's (prev2023.json), said as such. */
function src() {
  if (state.preview && PREV) return { y2023: true, parties: PREV.parties, nat: PREV.votes, seats: PREV.seats, valid: PREV.valid, senado: PREV.senado };
  const { agg, snap } = state;
  return { y2023: false, parties: snap.parties, nat: agg.nat, seats: agg.seats, valid: agg.natValid, senado: snap.senado };
}
function ranked() {
  const s = src();
  return s.parties.map((p, i) => ({ ...p, i, votes: s.nat[i], seats: s.seats[i] }))
    .filter((p) => p.votes > 0 || p.seats > 0).sort((a, b) => b.seats - a.seats || b.votes - a.votes);
}
/** The parties to choose in «Voto a…» and «Más mapas», by votes (not by seats: SALF has none and more votes than
 *  several that do): those with 0,3 % or more, and at least the 12 most voted. */
function byVotes() {
  const valid = src().valid || 1, list = ranked().sort((a, b) => b.votes - a.votes);
  return list.filter((p, k) => k < 12 || p.votes / valid >= 0.003);
}

/** The chamber on show (seats panel, drawer, images): its parties with seats, its size and its majority (the Senate
 *  has none tonight: the regional parliaments appoint more senators later). */
function chamber() {
  const s = src();
  if (state.chamber === "senado" && s.senado) {
    const t = senateTotals();
    return { senate: true, list: t.list.map((p) => ({ ...p, share: null })), size: t.size, majority: null, counted: t.counted, y2023: s.y2023,
      progress: s.y2023 ? null : s.senado.progress };
  }
  const list = ranked();
  return { senate: false, list: list.map((p) => ({ ...p, share: s.valid ? p.votes / s.valid : null })), size: 350, majority: 176,
    counted: list.reduce((n, p) => n + (p.seats || 0), 0), y2023: s.y2023 };
}

// Seats against 2023 (Congress), by «espacio» (model.js), since candidacies merged, split or changed name. A space
// that is mostly one 2026 candidacy (PP with UPN-PP: 98 %) shows its difference on it; one split among several of
// similar weight (the alternative left: FA, Compromís…) is compared as a whole, in the note above the parties.
const SEATS_2023 = (() => {
  if (!PREV) return null;
  const m = new Map();
  PREV.parties.forEach((p, i) => {
    if (!PREV.seats[i]) return;
    const k = space(p.n, 2023), e = m.get(k) || { seats: 0, names: [] };
    e.seats += PREV.seats[i]; e.names.push(p.n); m.set(k, e);
  });
  return m;
})();
function vs2023(ch) {
  if (!SEATS_2023 || ch.senate || ch.y2023) return null;
  const groups = new Map();
  for (const p of ch.list) { const k = space(p.n, YEAR); (groups.get(k) ?? groups.set(k, []).get(k)).push(p); }
  const per = new Map(), wholes = [];
  for (const [k, ps] of groups) {
    const now = ps.reduce((a, p) => a + (p.seats || 0), 0), was = SEATS_2023.get(k);
    if (!now && !was) continue;
    const top = ps.reduce((a, p) => ((p.seats || 0) > (a.seats || 0) ? p : a));
    const together = ps.filter((p) => p.seats > 0).map((p) => p.n);
    const title = (d) => `${together.join(" + ") || top.n}: ${now} escaños; en 2023 ${was ? `${was.names.join(" + ")}: ${was.seats}` : "no tenía"} (${d})`.replace(/"/g, "&quot;");
    if (!was) { if (now) per.set(top.n, { d: now, title: `${together.join(" + ")}: ${now} escaños; sin escaños en 2023`.replace(/"/g, "&quot;") }); continue; }
    const d = now - was.seats, ds = d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "igual";
    if (ps.length === 1 || (top.seats || 0) >= 0.8 * now) per.set(top.n, { d, title: title(ds) });
    else wholes.push({ label: SPACE_LABEL[k] || k, now, was: was.seats, wasNames: was.names, d, ds, title: title(ds) });
  }
  return { per, wholes };
}
const v23 = (x) => !x ? "" : `<span class="v23 ${x.d > 0 ? "up" : x.d < 0 ? "down" : "eq"}" title="${x.title}">${x.d > 0 ? `+${x.d}` : x.d < 0 ? `−${-x.d}` : "="}</span>`;

// the +/− of each party's seats stays a few seconds after it changes (per chamber, by party name)
const seatDelta = { congreso: new Map(), senado: new Map() }, seatLast = { congreso: null, senado: null };
const DELTA_MS = 9000;
function renderSeats() {
  const ch = chamber(), key = ch.senate ? "senado" : "congreso", now = performance.now();
  const withSeats = ch.list.filter((p) => p.seats > 0).sort((a, b) => ideology(a.n) - ideology(b.n));
  // the bar keeps its segments, so their widths slide to the new seats
  const bar = $("seats-bar"), segs = new Map([...bar.querySelectorAll(".seg")].map((e) => [e.dataset.n, e]));
  bar.querySelector(".majority-mark")?.remove();
  for (const p of withSeats) {
    let el = segs.get(p.n);
    const w = `${(p.seats / ch.size) * 100}%`;
    if (!el) { el = document.createElement("div"); el.className = "seg"; el.dataset.n = p.n; el.style.width = "0%"; requestAnimationFrame(() => (el.style.width = el.dataset.w)); }
    else segs.delete(p.n);
    el.dataset.w = w; el.title = `${p.n}: ${p.seats}`; el.style.background = p.c;
    if (el.isConnected) el.style.width = w;
    bar.append(el);
  }
  segs.forEach((e) => e.remove());
  if (ch.majority) bar.insertAdjacentHTML("beforeend", `<div class="majority-mark"><span>${ch.majority}</span></div>`);
  // the changes since the last picture
  const last = ch.y2023 ? null : seatLast[key], deltas = seatDelta[key]; // 2023 → tonight: no +/−
  const lastTotal = last ? [...last.values()].reduce((a, b) => a + b, 0) : 0; // from nothing (the first seats, a jump): no +/−
  if (last && lastTotal && seatLast.key === key) for (const p of ch.list) { const d = (p.seats || 0) - (last.get(p.n) || 0); if (d) deltas.set(p.n, { d, t: now }); }
  seatLast[key] = ch.y2023 ? null : new Map(ch.list.map((p) => [p.n, p.seats || 0]));
  seatLast.key = key;
  const badge = (n) => {
    const x = deltas.get(n);
    if (!x || now - x.t > DELTA_MS || REDUCED) return "";
    return `<em class="dl" style="animation-delay:-${Math.round(now - x.t)}ms">${x.d > 0 ? "+" : "−"}${Math.abs(x.d)}</em>`;
  };
  const cmp = ch.counted ? vs2023(ch) : null;
  const wholes = cmp?.wholes.map((w) => `<span class="vs-key" title="${w.title}">${w.label.replace("Izquierda", "Izq.")} ${w.now} ${v23(w)}</span>`).join(" · ");
  $("seats-note").innerHTML = ch.y2023 ? (ch.senate ? `Senado de 2023: ${ch.counted} senadores elegidos · el 29-N, desde las 20:00` : "Congreso de 2023 (23-J) · el 29-N, desde las 20:00")
    : ch.senate ? `${ch.counted} de ${ch.size} senadores elegidos · provisional` + (ch.progress != null && ch.progress < 1 ? ` · Senado escrutado al ${scrPct(ch.progress)}` : "")
    : cmp ? `<span class="vs-key">▲▼ escaños vs 2023</span>${wholes ? ` · ${wholes}` : ""}` : "";
  // the investiture weeks: the pact calculator, right where the majority is
  if (!ch.senate && !ch.y2023 && isFinal() && !KIOSK) $("seats-note").insertAdjacentHTML("afterbegin", `<button class="pact-cta" data-pact title="Calculadora de pactos: suma los escaños de los partidos que elijas">Σ ¿Quién suma 176?</button>`);
  // every party with seats (11 in 2023); before the first seats, the leaders in votes
  const shown = ch.list.some((p) => p.seats > 0) ? ch.list.filter((p) => p.seats > 0) : ch.list.slice(0, 9);
  // and, once there are seats, the candidacies without one but with a visible share (0,3 % or more), so none is missing
  const noSeat = !ch.senate && shown.some((p) => p.seats > 0) ? ch.list.filter((p) => !p.seats && p.share >= 0.003) : [];
  $("seats-parties").innerHTML = shown.map((p) => `<div class="sp"><i style="background:${p.c}"></i><span class="n">${p.n}</span>
      <span class="s">${p.seats || 0}${badge(p.n)}</span>${v23(cmp?.per.get(p.n))}${p.share != null ? `<span class="p">${pct(p.share)}</span>` : ""}</div>`).join("") +
    (noSeat.length ? `<div class="sp noseat" title="Candidaturas sin escaño con el 0,3 % o más de los votos válidos; todas, en «Escaños y partidos»">
      <span class="n">Sin escaño:</span><span class="p">${noSeat.map((p) => `${p.n} ${pct(p.share)}`).join(" · ")}</span></div>` : "") ||
    `<div class="sp"><span class="p">${ch.senate ? "Aún no hay senadores asignados" : "Sin votos escrutados todavía · mayoría absoluta: 176 escaños"}</span></div>`;
}

// ------------------------------------------------------------------------------------------------- Senate
//
// Open lists: each voter marks up to 3 of 4 candidates (2 of 3, 1 of 2 and 1 in the islands with one senator); the
// most voted are elected, so the first party usually takes 3 of a province's 4. live.py brings the Ministry's
// provisional senators by constituency (provinces; islands in the Balearic and Canary Islands; Ceuta, Melilla).

state.chamber = "congreso";
/** Each municipality's Senate constituency (an island's, or its province's). */
const CIRC_OF = (() => {
  if (!senado) return [];
  const isl = new Map(), prov = new Map();
  for (const c of senado.circs) { c.m?.forEach((m) => isl.set(m, c)); if (c.p) prov.set(c.p, c); }
  return geo.munis.map((m) => isl.get(m.c) || prov.get(m.c.slice(0, 2)) || null);
})();
const SENATE_SIZE = senado ? senado.circs.reduce((s, c) => s + c.s, 0) : 209;

function senateTotals() {
  const s = src().senado, seats = new Array(s.parties.length).fill(0);
  for (const co in s.circ) for (const k in s.circ[co][1]) seats[+k] += s.circ[co][1][k];
  const list = s.parties.map((p, i) => ({ ...p, i, seats: seats[i] })).filter((p) => p.seats > 0)
    .sort((a, b) => b.seats - a.seats || ideology(a.n) - ideology(b.n));
  return { list, size: SENATE_SIZE, counted: seats.reduce((a, b) => a + b, 0) };
}
/** The party with most senators in a constituency (a tie: the one of the most voted candidate), and how many. */
function senateLead(co) {
  const s = src().senado, c = s?.circ[co];
  if (!c) return null;
  const top = Math.max(0, ...Object.values(c[1]));
  if (!top) return null;
  const k = c[2].find((x) => c[1][x[1]] === top)?.[1] ?? +Object.keys(c[1]).find((q) => c[1][q] === top);
  return { party: s.parties[k], seats: top };
}
/** The Senate block of a municipality's card: its constituency, the elected and the next one. */
function senateCard(i) {
  const c = CIRC_OF[i], s = src().senado, d = c && s?.circ[c.co];
  if (!d) return "";
  const party = (k) => s.parties[k];
  const elected = d[2].filter((x) => x[3]);
  const next = d[2].find((x) => !x[3]);
  const y2023 = src().y2023, who = (x) => (y2023 ? x[0] : profile("senado", c.co, x[0]));
  const lines = elected.map((x) => `<i style="background:${party(x[1]).c}"></i>${who(x)} <span class="f">(${party(x[1]).n})</span>`).join("<br>");
  return `<div class="senate"><span class="t">${y2023 ? "Senado en 2023" : "Senado"} · ${c.n}: ${y2023 ? `${elected.length} elegidos` : `${c.s} ${c.s === 1 ? "senador" : "senadores"}`}</span>` +
    (elected.length ? lines : `<span class="f">Aún sin senadores asignados</span>`) +
    (next && elected.length ? `<br><span class="f">Siguiente: ${next[0]} (${party(next[1]).n}), a ${nf.format(elected.at(-1)[2] - next[2])} votos</span>` : "") +
    (y2023 ? `<br><span class="f">Elecciones de 2023 · los senadores del 29-N, desde las 20:00</span></div>`
      : `<br><span class="f">Senado: escrutado ${scrPct(d[0])} de la ${c.l === 70 ? "isla" : "provincia"} · provisional</span></div>`);
}
/** «Senadores más ajustados»: open lists, so candidate against candidate, the last one elected and the first one out
 * (they can be of the same party), with how much of the constituency is counted. */
function closestSenators(s) {
  const rows = [];
  for (const c of senado?.circs || []) {
    const d = s.circ[c.co];
    if (!d) continue;
    const last = d[2].filter((x) => x[3]).at(-1), next = d[2].find((x) => !x[3]);
    if (last && next) rows.push({ c, d, last, next, gap: last[2] - next[2] });
  }
  if (!rows.length) return "";
  rows.sort((a, b) => a.gap - b.gap);
  const dot = (x) => `<i style="background:${s.parties[x[1]].c}"></i>`, party = (x) => s.parties[x[1]].n;
  const pair = (a, b) => a[1] === b[1] ? `${dot(a)}${a[0]} sobre ${b[0]} <span class="f">(los dos de ${party(a)})</span>`
    : `${dot(a)}${a[0]} <span class="f">(${party(a)})</span> sobre ${dot(b)}${b[0]} <span class="f">(${party(b)})</span>`;
  return `<h4>Senadores más ajustados</h4><p class="rank-note">Votos entre el último elegido y el primero que se queda
    fuera. Donde el escrutinio no ha terminado, aún puede cambiar.</p>` +
    rows.slice(0, 4).map(({ c, d, last, next, gap }) => `<div class="flow"><span><b>${c.n.split("/").pop()}</b> · escrutado ${scrPct(d[0])}:
      ${pair(last, next)}</span><b>${nf.format(gap)}</b></div>`).join("");
}
/** The Congress block of a municipality's card: its province's deputies (provisional) and the seat that was closest. */
function deputiesCard(i) {
  const prov = geo.munis[i].p, groups = deputiesOf(prov), x = ELECTOS?.congreso?.[prov];
  if (!groups) return "";
  const n = groups.reduce((s, g) => s + g.names.length, 0);
  const lines = groups.map((g) => `<i style="background:${g.c}"></i><b>${listLabel(g)}</b> ${g.names.length}: ${g.names.map((n) => profile("congreso", prov, n) + resignMark(g.r[n])).join(", ")}`).join("<br>");
  const resign = resignNotes(groups);
  const counts = groups.map((g) => `${g.p} ${g.names.length}`).join(" · ");
  const air = x.last?.n && x.close?.n && x.close.faltan != null
    ? `<br><span class="f">Último escaño: ${x.last.n} (${x.last.p}). A ${x.close.p} le faltaron ${nf.format(x.close.faltan)} votos para ${x.close.n}${x.corr ? ", con el voto exterior (CERA)" : ", sin el voto exterior (CERA), que el Ministerio aún no ha publicado"}.</span>` : "";
  return `<div class="senate deputies"><span class="t">Congreso · ${provName(geo.munis[i])}: ${n} ${n === 1 ? "diputado" : "diputados"}</span>` +
    (n > 6 ? `<details><summary>${counts}</summary>${lines}</details>` : lines) + air + (resign ? `<br>${resign}` : "") +
    `<br><span class="f">Provisional: los primeros de cada lista del BOE según los escaños del Ministerio.</span></div>`;
}
function setChamber(ch) {
  state.chamber = ch;
  document.querySelectorAll("[data-chamber-tabs] button").forEach((b) => b.classList.toggle("on", b.dataset.ch === ch));
  renderSeats();
  if (!$("drawer").hidden) renderDrawer();
}
document.querySelectorAll("[data-chamber-tabs] button").forEach((b) => (b.onclick = () => setChamber(b.dataset.ch)));

/** Municipalities whose winning space changes from 2023, and the flows between spaces. A new space winning is
 *  tagged «nuevo»; a 2023 winner whose space does not run in 2026, «no se presenta». */
function changes() {
  const flows = new Map();
  let n = 0;
  geo.munis.forEach((m, i) => {
    const now = state.win26[i], before = prev[i];
    if (!now || !before || now.id === before.win) return;
    n++;
    const key = `${before.win}→${now.id}`;
    let f = flows.get(key);
    if (!f) {
      const from = before.names[before.win][0][0] + (state.running.has(before.win) ? "" : " (no se presenta)");
      const to = now.names.join(" + ") + (EXISTED.has(now.id) ? "" : " (nuevo)");
      f = { from, fromC: before.winColor, to, toC: now.colour, n: 0 };
      flows.set(key, f);
    }
    f.n++;
  });
  return { n, flows: [...flows.values()].sort((a, b) => b.n - a.n) };
}
const SPACES_NOTE = "Se compara por espacios: Sumar 2023 (con Nueva Canarias) frente a Frente Amplio + Podemos + " +
  "Compromís + NC-BC 2026; PP + UPN frente a PP + UPN-PP. Los demás, partido a partido.";

/** The legend of the view. Its title carries the key figure (on a phone it is folded to that line; a tap unfolds it). */
function renderLegend() {
  const { mode, agg, snap } = state;
  document.body.append($("mode-params")); // out of the legend before it is rewritten
  const title = (t) => `<div class="title"><span>${t}</span><span class="fold">${$("legend").classList.contains("open") ? "▴" : "▾"}</span></div>`;
  const sq = (c) => `<i style="background:${c}"></i>`;
  let html;
  if (state.preview) {
    const wins = new Map();
    prev.forEach((p) => { if (!p) return; const n = p.names[p.win][0][0]; wins.set(n, { c: p.winColor, n: (wins.get(n)?.n || 0) + 1 }); });
    const list = [...wins.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8);
    html = title("Así votó España en 2023") +
      `<div class="chips">${list.map(([n, w]) => `<span class="chip">${sq(w.c)}${n} <span style="color:#7d8da2">${nf.format(w.n)}</span></span>`).join("")}</div>
      <div class="note">Partido más votado en cada municipio en las generales de 2023 (número: municipios ganados). Los
      resultados del 29-N sustituyen este mapa desde las 20:00.</div>`;
    $("legend").innerHTML = html;
    placePanels();
    return;
  }
  const x = extra(mode);
  if (x) {
    const r = x.view.legend(viewState(), x);
    html = title(r.title) + r.body;
  } else if (mode === "turnout") {
    html = title(`Participación: ${agg.natCensus ? pct(agg.natVoters / agg.natCensus) : "–"}`) +
      `<div class="ramp" style="background:linear-gradient(90deg,${TURNOUT.ramp.map((c) => `rgb(${c})`).join(",")})"></div>
      <div class="ticks"><span>≤ ${pct(TURNOUT.lo, 0)}</span><span>≥ ${pct(TURNOUT.hi, 0)}</span></div>
      <div class="note">Votantes sobre el censo escrutado de cada municipio; más claro, más participación.</div>`;
  } else if (typeof mode === "number") {
    const p = snap.parties[mode];
    html = title(`Voto a ${p.n}: ${pct(agg.nat[mode] / agg.natValid)}`) +
      `<div class="ramp" style="background:linear-gradient(90deg,rgb(${BASE}),${p.c})"></div>
      <div class="ticks"><span>0 %</span><span>≥ 60 %</span></div><div class="note">Su porcentaje en cada municipio; el título, en toda España.</div>`;
  } else if (mode === "senate") {
    const t = snap.senado ? senateTotals() : null;
    html = title(t?.list.length ? `Senado: ${t.list.slice(0, 2).map((p) => `${p.n} ${p.seats}`).join(" · ")}` : "Senado") +
      `<div class="chips">${t?.list.map((p) => `<span class="chip">${sq(p.c)}${p.n} <b>${p.seats}</b></span>`).join("") || "Aún sin senadores"}</div>
      <div class="note">Color: la candidatura con más senadores en cada provincia o isla (más intenso, más de los que elige). ${t ? `${t.counted} de ${t.size} elegidos, provisional${snap.senado.progress < 1 ? ` (Senado escrutado al ${scrPct(snap.senado.progress)})` : ""}.` : ""}</div>`;
  } else if (mode === "compare") {
    const { n } = changes();
    html = title(`2023 | 2026 · ${nf.format(n)} ${n === 1 ? "cambia" : "cambian"} de ganador`) +
      `<div class="note">Arrastra la línea del mapa: a la izquierda, el ganador de 2023 en cada municipio; a la derecha, el de
      ahora. Más intenso, mayor porcentaje del ganador. Gris a la derecha: aún sin escrutar.</div>
      <details><summary>Cómo se compara con 2023</summary>${SPACES_NOTE}</details>`;
  } else if (mode === "bubbles") {
    const ref = [10000, 100000, 1000000].map((v) => ({ v, r: Math.sqrt(v) * (30 / Math.sqrt(2.2e6)) }));
    const votes = agg.natVoters;
    html = title(`Por votos: ${nf.format(Math.round(votes))} votos escrutados`) +
      `<div class="bub-ref">${ref.map((x) => `<span><i style="width:${(2 * x.r).toFixed(1)}px;height:${(2 * x.r).toFixed(1)}px"></i>${nf.format(x.v)}</span>`).join("")}</div>
      <div class="note">Un círculo por municipio, de área proporcional a sus votos y del color de su ganador: el peso real de
      cada lugar. El mapa por territorio exagera los municipios grandes y poco poblados.</div>`;
  } else if (mode === "change") {
    const { n, flows } = changes();
    html = title(`${nf.format(n)} ${n === 1 ? "municipio cambia" : "municipios cambian"} de ganador`) +
      (flows.slice(0, 8).map((f) => `<div class="flow-l"><span>${sq(f.fromC)}${f.from} → ${sq(f.toC)}${f.to}</span><b>${nf.format(f.n)}</b></div>`).join("") ||
        `<div class="note">Ninguno por ahora</div>`) +
      (flows.length > 8 ? `<div class="note">Y ${flows.length - 8} combinaciones más: todas en «Hemiciclo y detalle».</div>` : "") +
      `<div class="note">En color, el nuevo ganador; apagados, los que repiten.</div>
      <details><summary>Cómo se compara con 2023</summary>${SPACES_NOTE}</details>`;
  } else {
    const wins = new Map();
    agg.mWin.forEach((w) => w >= 0 && wins.set(w, (wins.get(w) || 0) + 1));
    // every party that wins somewhere (none left out), and the ties for first and the municipalities with no data
    const list = [...wins.entries()].sort((a, b) => b[1] - a[1]);
    const ties = agg.mTie.reduce((n, t, i) => n + (t && agg.mWin[i] >= 0 ? 1 : 0), 0);
    const none = agg.mWin.reduce((n, w) => n + (w < 0 ? 1 : 0), 0);
    const grey = !none ? "" : isFinal() ? ` Gris: sin datos del Ministerio (${nf.format(none)} ${none === 1 ? "municipio" : "municipios"}).` : " Gris: sin escrutar.";
    html = title("Partido más votado") + `<div class="chips">${list.map(([k, c]) => `<span class="chip">${sq(snap.parties[k].c)}${snap.parties[k].n} <span style="color:#7d8da2">${nf.format(c)}</span></span>`).join("") || "—"}</div>
      <div class="note">Más intenso, mayor % del ganador.${grey} Número: municipios ganados${ties ? `; ${nf.format(ties)} con empate en cabeza (cuentan para el más votado en España)` : ""}.</div>`;
  }
  $("legend").innerHTML = html;
  // its parties, under the title (taken out first: innerHTML would drop the element)
  if (x) { fillParams(); if (!$("mode-params").hidden) $("legend").querySelector(".title").after($("mode-params")); }
  placePanels();
}
// on a phone the legend is folded: a tap unfolds it. Rows of «Más mapas» take you to a municipality or a province.
$("legend").addEventListener("click", (e) => {
  const go = e.target.closest("[data-i], [data-b]");
  if (go) {
    if (go.dataset.i != null) select(+go.dataset.i, true);
    else { select(-1); map.zoomToBounds(go.dataset.b.split(",").map(Number)); }
    return;
  }
  if (!NARROW.matches || e.target.closest("summary, .mode-params")) return;
  $("legend").classList.toggle("open");
  renderLegend();
});

function fillPartySelect() {
  const sel = $("party-mode");
  const html = `<option value="">Voto a…</option>${byVotes().map((p) => `<option value="${p.i}">Voto a ${p.n}</option>`).join("")}`;
  if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
  sel.value = typeof state.mode === "number" ? String(state.mode) : "";
  fillParams();
}
/** The parties of a «Más mapas» view about one or two of them (the 12 most voted, and the ones of the view). */
function fillParams() {
  const x = extra(), box = $("mode-params"), n = x ? paramsOf(x.id) : 0;
  box.hidden = !n;
  if (!n) return;
  const names = byVotes().map((p) => p.n);
  for (const k of [x.a, x.b]) if (k && !names.includes(k)) names.push(k);
  const opts = names.map((s) => `<option value="${s.replace(/"/g, "&quot;")}">${s.replace(/</g, "&lt;")}</option>`).join("");
  for (const [id, v] of [["mp-a", x.a], ["mp-b", x.b]]) {
    const sel = $(id);
    if (sel.dataset.html !== opts) { sel.innerHTML = opts; sel.dataset.html = opts; }
    sel.value = v || "";
  }
  $("mp-b").hidden = $("mp-vs").hidden = n < 2;
}
/** A «Más mapas» view chosen in the list, with the parties of the one on show or the most voted (giro: PP and PSOE). */
function chooseExtra(id) {
  const n = paramsOf(id), top = ranked().map((p) => p.n), cur = extra();
  if (!n) return setMode(id);
  const keep = cur && paramsOf(cur.id) ? [cur.a, cur.b] : [];
  let a = keep[0] || top[0], b = keep[1] || top.find((t) => t !== a);
  if (id === "giro" && !keep.length) {
    const pick = (re) => top.find((t) => re.test(t));
    a = pick(/^PP$/) || a; b = pick(/PSOE/) || b;
  }
  if (n === 2 && a === b) b = top.find((t) => t !== a);
  if (!a || (n === 2 && !b)) return toast("Hacen falta votos escrutados");
  setMode(keyOf(id, a, b));
}

// ------------------------------------------------------------------------------------------------- ticker

function updateTicker() {
  const { agg, snap } = state, last = state.lastFrac;
  const fresh = [];
  geo.munis.forEach((m, i) => {
    if (agg.mFrac[i] >= 1 && agg.mWin[i] >= 0 && (!last || last[i] < 1)) fresh.push(i);
  });
  state.lastFrac = Float64Array.from(agg.mFrac);
  if (!fresh.length) return;
  fresh.sort((a, b) => geo.munis[b].pop - geo.munis[a].pop);
  state.fresh = fresh;
  const items = fresh.slice(0, last ? 18 : 12).map((i) => {
    const m = geo.munis[i], p = snap.parties[agg.mWin[i]], before = prev[i], now = state.win26[i];
    const turn = before && now && now.id !== before.win ? ` <span class="was-hl">↻ antes ${before.winName}</span>` : "";
    return `<span><b>${m.n}</b> · ${provName(m)}<i style="background:${p.c}"></i>${p.n} ${pct(agg.mShare[i])}${turn}</span>`;
  });
  state.ticker = [...items, ...state.ticker].slice(0, 30);
  const el = $("ticker-items");
  el.innerHTML = state.ticker.join("");
  el.style.animation = "none";
  void el.offsetWidth;
  el.style.animation = `tick ${Math.max(30, state.ticker.length * 4.5)}s linear infinite`;
}

// ------------------------------------------------------------------------------------------------- municipality card

function renderCard(i) {
  if (SX.sectionOpen(i)) return SX.renderSectionCard(); // a section's card stays until «← municipality»
  const { agg, snap } = state, P = agg.P, m = geo.munis[i], before = prev[i];
  const counted = agg.mWin[i] >= 0;
  let html = `<button class="close" id="card-close" aria-label="Cerrar">✕</button><h3>${m.n}</h3>
    <div class="meta">${provName(m)} · ${commName(m)} · ${nf.format(m.pop)} hab.</div>`;
  if (!counted) {
    html += `<div class="verdict">${isFinal() ? "Sin datos: el Ministerio del Interior no ha publicado el escrutinio de este municipio." : "Aún sin escrutar."}${before ? ` En 2023 ganó <b>${before.winName}</b> con el ${pct(before.share)}.` : ""}</div>`;
    if (!KIOSK && !VERTICAL) html += SX.cardBlock(i);
    html += deputiesCard(i) + senateCard(i);
  } else {
    const w = snap.parties[agg.mWin[i]], now = state.win26[i];
    const same = before && now && now.id === before.win;
    const tied = agg.mTie[i] ? snap.parties.filter((p, k) => agg.mv[i * P + k] === agg.mv[i * P + agg.mWin[i]]) : null;
    html += tied ? `<div class="verdict">Empate en cabeza: ${tied.map((p) => `<b style="color:${p.c}">${p.n}</b>`).join(" y ")}, ` +
        `con ${nf.format(agg.mv[i * P + agg.mWin[i]])} votos cada uno (${pct(agg.mShare[i])})` +
        (before ? ` · en 2023 ganó ${before.winName}` : "") + `</div>`
      : `<div class="verdict">Gana <b style="color:${w.c}">${w.n}</b> con el ${pct(agg.mShare[i])}` +
      (before ? (same ? ` · repite como en 2023` : ` · <b class="tag">cambio</b> en 2023 ganó ${before.winName}`) : "") + `</div>`;
    // one row per space: the 2026 candidacies of a space together, against the same space in 2023
    const rows = spacesOf(agg, snap, i, YEAR).filter((s) => s.share > 0.004).slice(0, 7);
    html += rows.map((s) => {
      const isNew = !EXISTED.has(s.id);
      const old = isNew ? null : before?.spaces[s.id] || 0;
      const d = old != null ? s.share - old : null;
      const label = s.names.join(" + ");
      const was = before?.names[s.id]?.map((x) => x[0]).join(" + ");
      const same = (a, b) => norm(a).replace(/[^a-z0-9]/g, "") === norm(b).replace(/[^a-z0-9]/g, "");
      const note = !isNew && was && !same(was, label) ? `<div class="was">en 2023: ${was} ${pct(old)}</div>` : "";
      return `<div class="row"><span class="name"><i style="background:${s.colour}"></i>${label}</span><span class="v">${pct(s.share)}<small>${nf.format(s.votes)} votos</small></span>
        <span class="d ${d == null ? "new" : d >= 0 ? "up" : "down"}">${d == null ? "nuevo" : pts(d)}</span></div>${note}
        <div class="bar"><b style="width:${s.share * 100}%;background:${s.colour}"></b>${old ? `<u style="left:${old * 100}%"></u>` : ""}</div>`;
    }).join("");
    // 2023 candidacies that do not run in 2026, so their vote does not vanish from the card
    const gone = before ? Object.entries(before.spaces).filter(([id, sh]) => sh >= 0.005 && !state.running.has(id))
      .sort((a, b) => b[1] - a[1]) : [];
    if (gone.length) {
      html += `<div class="gone">No se presentan en 2026: ${gone.map(([id, sh]) => `<b>${before.names[id].map((x) => x[0]).join(" + ")}</b> ${pct(sh)}`).join(" · ")} <span>(en 2023)</span></div>`;
    }
    const t = agg.mCensus[i] ? agg.mVoters[i] / agg.mCensus[i] : null;
    html += `<div class="foot">Escrutado ${pct(agg.mFrac[i], 0)} · participación ${pct(t)}${before?.turnout && t != null ? ` (${pts(t - before.turnout)} puntos)` : ""}${
      agg.mCensus[i] ? `: ${nf.format(agg.mVoters[i])} votantes de un censo de ${nf.format(agg.mCensus[i])}` : ""}.
      Diferencias en puntos respecto a 2023; la marca blanca, el % de 2023.</div>`;
    if (!KIOSK && !VERTICAL) html += SX.cardBlock(i); // the street view, before the deputies and senators
    html += deputiesCard(i) + senateCard(i);
  }
  html += `<div class="share"><button id="card-share">🔗 Enlace</button>` +
    `<a id="card-wa" href="${whatsapp(i)}" target="_blank" rel="noopener" title="Enviar por WhatsApp">WhatsApp</a>` +
    `<button id="card-image" ${counted ? "" : 'disabled title="Cuando haya votos escrutados"'}>⬇ Imagen</button></div>` +
    (KIOSK ? "" : `<a class="page-link" href="${pageOf(i)}">Página de ${m.n}: resultados de 2023 y del 29-N →</a>`) +
    // the weekly newsletter, where interest is highest: someone looking at their town (analisis/index.json «boletin»)
    (state.newsletter && !KIOSK && !VERTICAL ? `<a class="nl-card" href="boletin/" data-goatcounter-click="boletin-ficha"
      title="El boletín semanal de Qué vota mi pueblo">✉<span>Recibe cada viernes los datos de tu pueblo y de España</span><b>Apuntarme →</b></a>` : "");
  // a card that opens slides in and grows its bars; one that is updated marks the figures that change
  const card = $("card"), fresh = state.cardFor !== i || card.hidden;
  const rowsOf = () => new Map([...card.querySelectorAll(".row")].map((r) => [r.querySelector(".name").textContent, r.querySelector(".v")]));
  const shownBefore = fresh ? null : new Map([...rowsOf()].map(([k, v]) => [k, v.textContent]));
  const verdictBefore = fresh ? null : card.querySelector(".verdict")?.textContent;
  card.innerHTML = html;
  card.hidden = false;
  state.cardFor = i;
  if (fresh) { card.classList.remove("enter"); void card.offsetWidth; card.classList.add("enter"); }
  else {
    for (const [k, el] of rowsOf()) if (shownBefore.has(k) && shownBefore.get(k) !== el.textContent) el.classList.add("chg");
    if (verdictBefore !== card.querySelector(".verdict")?.textContent) bump(card.querySelector(".verdict"));
  }
  placePanels();
  $("card-close").onclick = () => select(-1);
  $("card-share").onclick = () => share(i);
  $("card-image").onclick = () => inDark(() => exportCard(i));
  SX.bindCard(i);
}

/** The static page of a municipality (tools/pages.py: the same slugs; a name repeated in its province gets its code). */
const slugify = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const PAGE_SLUG = (() => {
  const seen = new Map(), key = (m) => `${m.p}|${slugify(m.n)}`;
  geo.munis.forEach((m) => seen.set(key(m), (seen.get(key(m)) || 0) + 1));
  return geo.munis.map((m) => (seen.get(key(m)) > 1 ? `${slugify(m.n)}-${m.c}` : slugify(m.n)));
})();
const pageOf = (i) => {
  const m = geo.munis[i], prov = [...new Set(geo.provinces[m.p].n.split("/").map(slugify))].join("-");
  return `resultados/${prov}/${PAGE_SLUG[i]}/`;
};
window.qvmp.pageOf = pageOf;

const TITLE = document.title;
function select(i, zoom = false) {
  const was = state.selected;
  state.selected = i;
  map.selected = i;
  if (i !== was) SX.close(); // another municipality: the street view goes
  else SX.unpick(); // the same one again: back to its card
  document.title = i < 0 ? TITLE : `${geo.munis[i].n}: resultados de las elecciones generales del 29-N · Qué vota mi pueblo`;
  if (i < 0) { $("card").hidden = true; $("card").classList.remove("full"); map.draw(); writeHash(); return; }
  renderCard(i);
  // GoatCounter (public site only): which municipalities people open, as events «municipio/Nombre (Provincia)»
  if (!KIOSK) window.goatcounter?.count?.({ path: `municipio/${geo.munis[i].n} (${provName(geo.munis[i])})`, title: geo.munis[i].n, event: true });
  if (SX.has(i) && !KIOSK && !VERTICAL) openSections(i, zoom); // the street view: its sections, zoomed in
  else if (zoom) map.zoomTo(geo.munis[i].b);
  else map.draw();
  writeHash();
}

// ------------------------------------------------------------------------------------------------- drawer

/** Seats of a hemicycle of n, in rows, left to right. */
const seatLayout = (() => {
  const cache = new Map();
  return (n) => {
    if (cache.has(n)) return cache.get(n);
    const rows = n > 250 ? 12 : 9, r0 = 0.36, radii = Array.from({ length: rows }, (_, i) => r0 + ((1 - r0) * i) / (rows - 1));
    const sum = radii.reduce((a, b) => a + b, 0), per = radii.map((r) => Math.round((n * r) / sum));
    per[rows - 1] += n - per.reduce((a, b) => a + b, 0);
    const out = [];
    radii.forEach((r, i) => { for (let j = 0; j < per[i]; j++) { const a = Math.PI * (1 - j / (per[i] - 1)); out.push({ x: r * Math.cos(a), y: -r * Math.sin(a), a }); } });
    out.sort((p, q) => q.a - p.a);
    const l = { pts: out, dot: ((1 - r0) / (rows - 1)) * 0.42 };
    cache.set(n, l);
    return l;
  };
})();

function renderDrawer() {
  const ch = chamber(), L = seatLayout(ch.size);
  const colors = [];
  for (const p of ch.list.filter((p) => p.seats > 0).sort((a, b) => ideology(a.n) - ideology(b.n))) for (let k = 0; k < p.seats; k++) colors.push(p.c);
  $("hemicycle").innerHTML = L.pts.map((p, k) => `<circle cx="${p.x.toFixed(4)}" cy="${p.y.toFixed(4)}" r="${L.dot.toFixed(4)}" fill="${colors[k] || "#26313f"}"/>`).join("") +
    (ch.majority ? `<line x1="0" y1="-1.04" x2="0" y2="-0.3" stroke="#eef2f7" stroke-width="0.006" stroke-dasharray="0.02 0.015"/>` : "");
  $("drawer-title").textContent = (ch.senate ? "Reparto de senadores" : "Reparto de escaños") + (ch.y2023 ? " en 2023" : "");
  if (ch.senate) {
    $("majority-line").innerHTML = ch.y2023 ? `<b>${colors.length}</b> senadores elegidos en 2023. Los del 29-N, desde las 20:00.` : `<b>${colors.length}</b> de ${ch.size} senadores elegidos (provisional). Los parlamentos autonómicos designan después otros, que completan la cámara: aquí no hay mayoría que marcar.` +
      (ch.progress < 1 ? ` <span class="rank-note">El Ministerio ha escrutado el ${scrPct(ch.progress)} del voto al Senado (el Congreso, el 100 %): en las provincias e islas sin terminar, un senador ajustado aún puede cambiar.</span>` : "");
    $("party-head").innerHTML = `<tr><th></th><th>Candidatura</th><th class="num">Senadores</th></tr>`;
    $("party-rows").innerHTML = ch.list.map((p) => `<tr><td><i style="background:${p.c}"></i></td><td>${p.n}</td><td class="num s">${p.seats}</td></tr>`).join("") ||
      `<tr><td></td><td colspan="2">Aún no hay senadores asignados</td></tr>`;
    // the constituencies in a compact grid: a square per senator; a tap shows the names
    const s = src().senado, open = state.openCirc;
    $("flows").innerHTML = `<h4>Por provincia o isla</h4><p class="rank-note">Un cuadrado por senador. Toca una para ver los nombres.</p><div class="circ-grid">` +
      senado.circs.map((c) => {
        const d = s.circ[c.co], el = d ? d[2].filter((x) => x[3]) : [];
        const squares = Array.from({ length: c.s }, (_, k) => `<i style="background:${el[k] ? s.parties[el[k][1]].c : "#2a3442"}"></i>`).join("");
        return `<details class="circ" data-co="${c.co}" ${open === c.co ? "open" : ""}><summary><span class="n">${c.n.split("/").pop()}</span><span class="sq">${squares}</span></summary>
          <div class="names">${el.map((x) => `<i style="background:${s.parties[x[1]].c}"></i>${x[0]} <span class="f">${s.parties[x[1]].n}</span>`).join("<br>") || "Sin asignar"}
          <br><span class="f">${ch.y2023 ? "Elegidos en 2023" : `Escrutado ${d ? scrPct(d[0]) : "–"}`}</span></div></details>`;
      }).join("") + `</div>` + (ch.y2023 ? "" : closestSenators(s));
    $("flows").querySelectorAll("details.circ").forEach((el) => el.addEventListener("toggle", () => {
      if (el.open) { state.openCirc = el.dataset.co; $("flows").querySelectorAll("details.circ[open]").forEach((o) => o !== el && (o.open = false)); }
      else if (state.openCirc === el.dataset.co) state.openCirc = null;
    }));
    return;
  }
  const { agg } = state, list = ranked(), all = state.moreParties, allFlows = state.moreFlows;
  $("majority-line").innerHTML = ch.y2023 ? `Congreso elegido en 2023 (23-J) · mayoría absoluta 176 · el 29-N, desde las 20:00`
    : `<b>${colors.length}</b> de 350 escaños asignados · mayoría absoluta 176` +
      (state.snap.corr ? `<br><span class="corr-note">${state.snap.corr.note}</span>` : "");
  const cmp = ch.counted ? vs2023(ch) : null, cols = cmp ? 6 : 5;
  $("party-head").innerHTML = `<tr><th></th><th>Partido</th><th class="num">Votos</th><th class="num">%</th><th class="num">Esc.</th>${cmp ? `<th class="num" title="Escaños frente a 2023">vs 23</th>` : ""}</tr>`;
  $("party-rows").innerHTML = list.slice(0, all ? 30 : 8).map((p) => `<tr><td><i style="background:${p.c}"></i></td><td>${p.n}</td>
      <td class="num">${nf.format(Math.round(p.votes))}</td><td class="num">${pct(p.votes / src().valid)}</td><td class="num s">${p.seats || "–"}</td>${cmp ? `<td class="num">${v23(cmp.per.get(p.n))}</td>` : ""}</tr>`).join("") +
    (cmp?.wholes.length ? `<tr><td colspan="${cols}" class="rank-note">${cmp.wholes.map((w) => `${w.label}: ${w.now} escaños ${v23(w)} frente a ${w.wasNames.join(" + ")} en 2023 (${w.was})`).join("<br>")}</td></tr>` : "") +
    (list.length > 8 ? `<tr><td colspan="${cols}"><button class="more" id="more-parties">${all ? "Ver menos" : `Ver todas (${list.length})`}</button></td></tr>` : "");
  const { n, flows } = changes();
  $("flows").innerHTML = ch.y2023 ? "" : `<h4>Municipios que cambian de ganador · ${nf.format(n)}</h4>` +
    flows.slice(0, allFlows ? 60 : 6).map((f) => `<div class="flow"><span><i style="background:${f.fromC}"></i>${f.from} → <i style="background:${f.toC}"></i>${f.to}</span><b>${nf.format(f.n)}</b></div>`).join("") +
    (flows.length > 6 ? `<button class="more" id="more-flows">${allFlows ? "Ver menos" : `Ver todos (${flows.length})`}</button>` : "");
  // the deputies by province (provisional, tools/electos.py) and the seats that were closest
  if (!ch.y2023 && ELECTOS && deputiesOf("28")) {
    const provs = Object.entries(geo.provinces).sort((a, b) => norm(a[1].n).localeCompare(norm(b[1].n)));
    const air = Object.entries(ELECTOS.congreso).filter(([, x]) => x.close?.faltan != null && x.last?.n && x.close?.n)
      .sort((a, b) => a[1].close.faltan - b[1].close.faltan).slice(0, 8);
    // the Ministry's figures leave out the vote from abroad (CERA), but where the Juntas' general count brought it in
    const withCera = Object.entries(ELECTOS.congreso).filter(([, x]) => x.corr).map(([code]) => geo.provinces[code].n.split("/")[0]);
    $("flows").insertAdjacentHTML("beforeend", `<h4>Diputados por provincia · provisional</h4>
      <p class="rank-note">Un cuadrado por diputado: los primeros de cada lista del BOE según los escaños del Ministerio. Toca una
      provincia para ver los nombres. La lista oficial llega con la proclamación de las Juntas Electorales.</p><div class="circ-grid deps">` +
      provs.map(([code, p]) => {
        const g = deputiesOf(code) || [];
        const squares = g.flatMap((x) => x.names.map(() => `<i style="background:${x.c}"></i>`)).join("");
        return `<details class="circ" data-prov="${code}" ${state.openProv === code ? "open" : ""}><summary><span class="n">${p.n.split("/")[0]}</span><span class="sq">${squares}</span></summary>
          <div class="names">${g.map((x) => `<i style="background:${x.c}"></i><b>${listLabel(x)}</b>: ${x.names.map((n) => n + resignMark(x.r[n])).join(", ")}`).join("<br>")}${resignNotes(g) ? `<br>${resignNotes(g)}` : ""}</div></details>`;
      }).join("") + `</div>
      <h4>Escaños más ajustados</h4><p class="rank-note">Votos que le faltaron al siguiente partido para quitar el último escaño de la provincia,
      sin el voto exterior (CERA), que el Ministerio aún no ha publicado${withCera.length ? `; en ${withCera.join(", ")}, con él` : ""}.</p>` +
      air.map(([code, x]) => `<div class="flow"><span><b>${geo.provinces[code].n.split("/")[0]}</b>${x.corr ? " (con el voto CERA)" : ""}: último escaño para ${x.last.p} (${x.last.n}); a ${x.close.p} le faltaron</span><b>${nf.format(x.close.faltan)}</b></div>`).join(""));
    $("flows").querySelectorAll("details.circ[data-prov]").forEach((el) => el.addEventListener("toggle", () => {
      if (el.open) { state.openProv = el.dataset.prov; $("flows").querySelectorAll("details.circ[data-prov][open]").forEach((o) => o !== el && (o.open = false)); }
      else if (state.openProv === el.dataset.prov) state.openProv = null;
    }));
  }
  if ($("more-parties")) $("more-parties").onclick = () => { state.moreParties = !all; renderDrawer(); };
  if ($("more-flows")) $("more-flows").onclick = () => { state.moreFlows = !allFlows; renderDrawer(); };
}
$("drawer-close").onclick = () => ($("drawer").hidden = true);

// ------------------------------------------------------------------------------------------------- rankings
//
// «Lo más llamativo»: lists of municipalities counted to 100 % (a partial count can still turn), each one ready as an
// image. Sizes keep tiny villages from filling every list: changes of winner by population; swings in towns of more
// than 10,000; the rest in towns of more than 1,000.

const BIG = 10000, MID = 1000;
const chip = (c) => `<i style="background:${c}"></i>`;
const ptsP = (x) => `${pts(x)} p.`;

function rankings() {
  const { agg, snap } = state, P = agg.P, out = [];
  const done = geo.munis.map((m, i) => i).filter((i) => agg.mFrac[i] >= 0.999 && agg.mWin[i] >= 0);
  const pop = (i) => geo.munis[i].pop, where = (i) => `${provName(geo.munis[i])} · ${nf.format(pop(i))} hab.`;
  const sp = new Map(done.map((i) => [i, spacesOf(agg, snap, i, YEAR)]));
  // 1. changes of winner, biggest first
  out.push({ id: "change", title: "Cambian de ganador", sub: "Los más poblados, respecto a 2023 (por espacios)",
    rows: done.filter((i) => prev[i] && state.win26[i] && state.win26[i].id !== prev[i].win).sort((a, b) => pop(b) - pop(a)).slice(0, 10)
      .map((i) => ({ i, name: geo.munis[i].n, sub: `${where(i)} · gana con el ${pct(agg.mShare[i])}`,
        value: `${prev[i].winName} → ${state.win26[i].names.join(" + ")}`, colors: [prev[i].winColor, state.win26[i].colour] })) });
  // 2. biggest rises and falls of a space
  // one choice per space; a space of several candidacies by its name («Izquierda alternativa»)
  const bySpace = new Map();
  for (const p of ranked()) {
    const id = space(p.n, YEAR);
    if (!EXISTED.has(id)) continue;
    if (!bySpace.has(id)) bySpace.set(id, { id, names: [], c: p.c });
    bySpace.get(id).names.push(p.n);
  }
  const choices = [...bySpace.values()].slice(0, 10).map((s) => ({ ...s, n: s.names.length > 1 ? SPACE_LABEL[s.id] || s.names.join(" + ") : s.names[0] }));
  const pick = choices.find((p) => p.id === state.rankSpace) || choices[0];
  if (pick) {
    const id = pick.id;
    state.rankSpace = id;
    const sw = done.filter((i) => pop(i) >= BIG && prev[i]).map((i) => {
      const now = sp.get(i).find((s) => s.id === id);
      return { i, now: now?.share || 0, before: prev[i].spaces[id] || 0, colour: now?.colour || pick.c };
    }).map((r) => ({ ...r, d: r.now - r.before }));
    const label = prev.find((p) => p?.names[id])?.names[id].map((x) => x[0]).join(" + ") || pick.n;
    const row = (r) => ({ i: r.i, name: geo.munis[r.i].n, sub: `${where(r.i)} · ${pct(r.now)} (2023: ${pct(r.before)})`, value: ptsP(r.d), colors: [r.colour], tone: r.d >= 0 ? "up" : "down" });
    out.push({ id: "up", title: `Donde más sube ${pick.n}`, sub: `Municipios de más de ${nf.format(BIG)} habitantes; en puntos respecto a ${label} en 2023`,
      select: choices, rows: [...sw].sort((a, b) => b.d - a.d).filter((r) => r.d > 0).slice(0, 8).map(row) });
    out.push({ id: "down", title: `Donde más baja ${pick.n}`, sub: `Municipios de más de ${nf.format(BIG)} habitantes; en puntos respecto a ${label} en 2023`,
      select: choices, rows: [...sw].sort((a, b) => a.d - b.d).filter((r) => r.d < 0).slice(0, 8).map(row) });
  }
  const mid = done.filter((i) => pop(i) >= MID);
  // 3. the most loyal (same winner as 2023, with more than 70 %) and the closest races (by votes)
  out.push({ id: "loyal", title: "Los más fieles", sub: `Repiten ganador con más del 70 % · más de ${nf.format(MID)} habitantes`,
    rows: mid.filter((i) => prev[i] && state.win26[i]?.id === prev[i].win && agg.mShare[i] > 0.7).sort((a, b) => agg.mShare[b] - agg.mShare[a]).slice(0, 8)
      .map((i) => { const p = snap.parties[agg.mWin[i]]; return { i, name: geo.munis[i].n, sub: `${where(i)} · ${p.n} repite`, value: pct(agg.mShare[i]), colors: [p.c] }; }) });
  const close = mid.map((i) => {
    let a = -1, b = -1;
    for (let p = 0; p < P; p++) { const v = agg.mv[i * P + p]; if (a < 0 || v > agg.mv[i * P + a]) { b = a; a = p; } else if (b < 0 || v > agg.mv[i * P + b]) b = p; }
    return { i, a, b, gap: b >= 0 ? agg.mv[i * P + a] - agg.mv[i * P + b] : Infinity };
  }).filter((r) => r.b >= 0 && agg.mv[r.i * P + r.b] > 0).sort((x, y) => x.gap - y.gap || pop(y.i) - pop(x.i)).slice(0, 8);
  out.push({ id: "close", title: "Los más reñidos", sub: `Menos votos entre el primero y el segundo · más de ${nf.format(MID)} habitantes`,
    rows: close.map((r) => { const A = snap.parties[r.a], B = snap.parties[r.b];
      return { i: r.i, name: geo.munis[r.i].n, sub: `${where(r.i)} · ${A.n} ${nf.format(agg.mv[r.i * P + r.a])} – ${B.n} ${nf.format(agg.mv[r.i * P + r.b])}`,
        value: r.gap === 0 ? "empate" : `${nf.format(r.gap)} ${r.gap === 1 ? "voto" : "votos"}`, colors: [A.c, B.c] }; }) });
  // 4. turnout
  const turn = mid.filter((i) => agg.mCensus[i] > 0).map((i) => ({ i, t: agg.mVoters[i] / agg.mCensus[i] }));
  const trow = (r) => ({ i: r.i, name: geo.munis[r.i].n, sub: where(r.i) + (prev[r.i]?.turnout ? ` · 2023: ${pct(prev[r.i].turnout)}` : ""), value: pct(r.t), colors: [] });
  out.push({ id: "turn-hi", title: "Participación más alta", sub: `Más de ${nf.format(MID)} habitantes`, rows: [...turn].sort((a, b) => b.t - a.t).slice(0, 8).map(trow) });
  out.push({ id: "turn-lo", title: "Participación más baja", sub: `Más de ${nf.format(MID)} habitantes`, rows: [...turn].sort((a, b) => a.t - b.t).slice(0, 8).map(trow) });
  // 5. each party's record
  out.push({ id: "record", title: "El récord de cada partido", sub: `Su mejor porcentaje · más de ${nf.format(MID)} habitantes`,
    rows: ranked().slice(0, 10).map((p) => {
      let best = -1, bs = 0;
      for (const i of mid) { const s = agg.mv[i * P + p.i] / agg.mValid[i]; if (s > bs) { bs = s; best = i; } }
      return best < 0 ? null : { i: best, name: p.n, sub: `${geo.munis[best].n} · ${where(best)}`, value: pct(bs), colors: [p.c] };
    }).filter(Boolean) });
  return { sections: out, counted: done.length };
}

function renderRank() {
  const { sections, counted } = rankings();
  state.rankData = sections;
  // one list at a time, chosen with tabs (a long scroll of every list was hard to find things in)
  const TAB = { change: "Cambian", up: "Sube", down: "Baja", loyal: "Fieles", close: "Reñidos", "turn-hi": "+ Participación",
    "turn-lo": "− Participación", record: "Récords" };
  const tab = sections.some((s) => s.id === state.rankTab) ? state.rankTab : sections[0]?.id;
  state.rankTab = tab;
  $("rank-body").innerHTML = `<p class="rank-note"><b>${nf.format(counted)}</b> municipios escrutados al 100 %.</p>
    <div class="rk-tabs">${sections.map((s) => `<button data-tab="${s.id}" class="${s.id === tab ? "on" : ""}">${TAB[s.id] || s.title}</button>`).join("")}</div>` +
    sections.filter((s) => s.id === tab).map((s) => `
    <section class="rk-sec"><header><h4>${s.title}</h4><button data-img="${s.id}" ${s.rows.length ? "" : "disabled"}>⬇ Imagen</button></header>
      ${s.select ? `<select id="rank-space" aria-label="Partido">${s.select.map((p) => `<option value="${p.id}" ${p.id === state.rankSpace ? "selected" : ""}>${p.n}</option>`).join("")}</select>` : ""}
      <p class="sub">${s.sub}</p>
      ${s.rows.map((r, k) => `<button class="rk" data-i="${r.i}"><span class="n">${k + 1}</span><span class="m"><b>${r.name}</b><span>${r.sub}</span></span>
        <span class="v ${r.tone || ""}">${r.colors.length > 1 ? `${chip(r.colors[0])}${r.value.replace(" → ", ` → ${chip(r.colors[1])}`)}` : `${r.colors[0] ? chip(r.colors[0]) : ""}${r.value}`}</span></button>`).join("") ||
        `<div class="rk-empty">Ninguno por ahora</div>`}
    </section>`).join("");
  $("rank-body").querySelectorAll(".rk").forEach((b) => (b.onclick = () => { $("rank").hidden = true; select(+b.dataset.i, true); }));
  $("rank-body").querySelectorAll("button[data-img]").forEach((b) => (b.onclick = () => exportRank(state.rankData.find((s) => s.id === b.dataset.img))));
  $("rank-space")?.addEventListener("change", (e) => { state.rankSpace = e.target.value; renderRank(); });
  $("rank-body").querySelectorAll(".rk-tabs button").forEach((b) => (b.onclick = () => { state.rankTab = b.dataset.tab; renderRank(); }));
}
// the side panels: one at a time
const PANELS = { drawer: () => renderDrawer(), rank: () => renderRank(), pact: () => renderPact(), mesa: () => renderMesa(), size: () => renderSize(),
  thread: () => renderThread(), age: () => renderAge(), discover: () => renderDiscover($("discover-body"), { go: discoverGo, current: state.mode, hide: isFinal() && !KIOSK ? [] : ["mesa"] }) };
function togglePanel(id, open = $(id).hidden) {
  for (const k in PANELS) $(k).hidden = k !== id || !open;
  if (open) PANELS[id]();
  writeHash();
}
$("detail-toggle").onclick = () => togglePanel("drawer");
$("rank-toggle").onclick = () => togglePanel("rank");
$("pact-toggle").onclick = () => togglePanel("pact");
$("seats-note").addEventListener("click", (e) => { if (e.target.closest("[data-pact]")) togglePanel("pact", true); });
$("rank-close").onclick = () => togglePanel("rank", false);
$("discover-toggle").onclick = () => togglePanel("discover");
$("discover-close").onclick = () => togglePanel("discover", false);
/** A card of Descubre does what its button (hidden in the column) does: the same toasts before the first votes. */
function discoverGo(kind, id) {
  if (kind === "view") {
    togglePanel("discover", false);
    document.querySelector(`.views button[data-mode="${id}"]`)?.click();
  } else if (kind === "extra") {
    togglePanel("discover", false);
    const sel = $("more-mode");
    sel.value = id;
    sel.dispatchEvent(new Event("change"));
  } else if (kind === "panel") togglePanel(id, true);
}
$("discover-sub").textContent = `${DISCOVER_COUNT} mapas, rankings y herramientas`;
// «Análisis» in the site's menu once there is an article (tools/blog.py writes analisis/index.json)
fetch("analisis/index.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    if (d?.posts?.length) $("nav-analisis").hidden = false;
    if (d?.boletin) { $("nav-boletin").hidden = false; state.newsletter = true; if (state.selected >= 0 && !$("card").hidden) renderCard(state.selected); }
  }).catch(() => {});
$("pact-close").onclick = () => togglePanel("pact", false);
$("mesa-close").onclick = () => togglePanel("mesa", false);

// wide screens: the legend and the card on the right, under the count, as tall as the room above the bottom panel
// (they scroll inside when they do not fit: never cut). Phones: layoutNarrow.
function placePanels() {
  const legend = $("legend"), card = $("card");
  if (KIOSK || VERTICAL || NARROW.matches) { legend.style.top = legend.style.maxHeight = card.style.top = card.style.maxHeight = ""; return; }
  const top = $("count").getBoundingClientRect().bottom + 12;
  const limit = document.querySelector(".bottom").getBoundingClientRect().top - 12;
  for (const el of [legend, card]) { el.style.top = `${top}px`; el.style.maxHeight = `${Math.max(120, limit - top)}px`; }
}
addEventListener("resize", placePanels);

// ------------------------------------------------------------------------------------------------- pacts
//
// Seats of the moment; the chosen parties by name (their order changes between fetches). Minimal coalitions: those
// that reach 176 and stop reaching it without any one of their members. Arithmetic only.

const MAJ = 176;
state.pact = new Set();
function seatsNow() {
  return ranked().filter((p) => p.seats > 0).sort((a, b) => ideology(a.n) - ideology(b.n));
}
function minimalCoalitions(list) {
  const n = Math.min(list.length, 16), out = [];
  for (let mask = 1; mask < 1 << n; mask++) {
    let sum = 0, min = Infinity, size = 0;
    for (let k = 0; k < n; k++) if (mask & (1 << k)) { sum += list[k].seats; min = Math.min(min, list[k].seats); size++; }
    if (sum >= MAJ && sum - min < MAJ) out.push({ mask, sum, size });
  }
  return out.sort((a, b) => a.size - b.size || a.sum - b.sum).slice(0, 10)
    .map((c) => ({ ...c, parties: list.filter((_, k) => c.mask & (1 << k)) }));
}
function pactSummary(list = seatsNow()) {
  const chosen = list.filter((p) => state.pact.has(p.n)), sum = chosen.reduce((s, p) => s + p.seats, 0);
  const verdict = !chosen.length ? "" : sum >= MAJ ? `Mayoría absoluta: ${sum - MAJ + 1 === 1 ? "justo" : `${sum - MAJ} de margen`}`
    : `Faltan ${MAJ - sum} para la mayoría absoluta`;
  return { chosen, sum, verdict, ok: sum >= MAJ };
}
function renderPact() {
  const list = seatsNow(); // a chosen party with no seats yet stays chosen (a link opened early in the night)
  const { chosen, sum, verdict, ok } = pactSummary(list);
  const combos = minimalCoalitions([...list].sort((a, b) => b.seats - a.seats));
  $("pact-body").innerHTML = !list.length ? `<p class="rk-empty">Aún no hay escaños asignados.</p>` : `
    <div class="pact-parties">${list.map((p) => `<button data-n="${p.n}" class="${state.pact.has(p.n) ? "on" : ""}"><i style="background:${p.c}"></i>${p.n} <b>${p.seats}</b></button>`).join("")}</div>
    <div class="pact-sum">${chosen.length ? `${chosen.map((p) => p.n).join(" + ")} = ${sum}` : "Elige partidos"}</div>
    <div class="pact-verdict ${ok ? "ok" : "no"}">${verdict}</div>
    <div class="pact-bar">${chosen.map((p) => `<div style="width:${(p.seats / 350) * 100}%;background:${p.c}" title="${p.n}: ${p.seats}"></div>`).join("")}<div class="majority-mark"><span>176</span></div></div>
    <div class="pact-tools"><button id="pact-clear">Vaciar</button><button id="pact-share">🔗 Enlace</button><button id="pact-image" ${chosen.length ? "" : "disabled"}>⬇ Imagen</button></div>
    <h4>Combinaciones mínimas que suman ${MAJ}</h4>
    <p class="sub rank-note">Ningún partido sobra: sin cualquiera de ellos no llegan. Primero las de menos partidos.</p>
    <div class="pact-combos">${combos.map((c) => `<button data-c="${c.parties.map((p) => p.n).join("|")}"><span>${c.parties.map((p) => `<i style="background:${p.c}"></i>${p.n}`).join(" + ")}</span><b>${c.sum}</b></button>`).join("") ||
      `<p class="rk-empty">Ninguna: hace falta sumar más de ${list.length} partidos.</p>`}</div>
    <p class="source">La investidura necesita mayoría absoluta (${MAJ}) en la primera votación; en la segunda basta con más síes que noes.
      ${src().y2023 ? "Escaños: los del Congreso elegido en 2023. Con los del 29-N desde las 20:00." : "Escaños: reparto provisional del momento."}</p>
    ${isFinal() && !KIOSK ? `<div class="pact-tools"><button data-mesa title="Calculadora de la Mesa del Congreso">Mesa del Congreso (23 de diciembre) →</button></div>` : ""}`;
  $("pact-body").querySelector("[data-mesa]")?.addEventListener("click", () => togglePanel("mesa", true));
  $("pact-body").querySelectorAll(".pact-parties button").forEach((b) => (b.onclick = () => {
    state.pact.has(b.dataset.n) ? state.pact.delete(b.dataset.n) : state.pact.add(b.dataset.n);
    renderPact(); writeHash();
  }));
  $("pact-body").querySelectorAll(".pact-combos button").forEach((b) => (b.onclick = () => {
    state.pact = new Set(b.dataset.c.split("|")); renderPact(); writeHash();
  }));
  if ($("pact-clear")) {
    $("pact-clear").onclick = () => { state.pact.clear(); renderPact(); writeHash(); };
    $("pact-share").onclick = async () => {
      const url = shareLink(-1);
      try { await navigator.clipboard.writeText(url); toast("Enlace copiado"); } catch { prompt("Copia el enlace:", url); }
    };
    $("pact-image").onclick = () => inDark(exportPact);
  }
}

/** The pact as an image (1080×1350): the sum in big, the bar against 176 and the parties. */
function exportPact() {
  if (state.preview) return toast("La imagen de pactos, con los escaños del 29-N (desde las 20:00)");
  const { chosen, sum, verdict, ok } = pactSummary();
  if (!chosen.length) return;
  const W = 1080, H = 1350, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d"), { snap } = state;
  const g = ctx.createRadialGradient(W * 0.7, H * 0.2, 0, W * 0.7, H * 0.2, H);
  g.addColorStop(0, THEME.sea1); g.addColorStop(1, THEME.sea0);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const y = paintStripe(ctx, W, snap);
  paintKicker(ctx, snap, 56, y + 70);
  ctx.textAlign = "left"; ctx.fillStyle = "#eef2f7"; ctx.font = `700 60px Georgia, serif`;
  ctx.fillText("Calculadora de pactos", 56, y + 150);
  ctx.fillStyle = "#93a3b8"; ctx.font = `500 23px ${sans}`;
  ctx.fillText(`Escaños provisionales · ${pct(snap.progress)} escrutado, ${clock(snap.time)} h`, 56, y + 196, W - 112);
  // the sum
  let size = 76;
  const text = chosen.map((p) => p.n).join(" + ");
  do { ctx.font = `800 ${size}px ${sans}`; size -= 4; } while (ctx.measureText(text).width > W - 112 && size > 34);
  ctx.fillStyle = "#ffffff"; ctx.fillText(text, 56, y + 330);
  ctx.font = `800 170px ${sans}`; ctx.fillText(String(sum), 56, y + 520);
  const sw = ctx.measureText(String(sum)).width;
  ctx.font = `600 36px ${sans}`; ctx.fillStyle = "#93a3b8"; ctx.fillText("escaños", 56 + sw + 20, y + 520);
  ctx.font = `800 40px ${sans}`; ctx.fillStyle = ok ? "#ffffff" : "#93a3b8"; ctx.fillText((ok ? "✓ " : "") + verdict, 56, y + 600, W - 112);
  // the bar
  const bx = 56, bw = W - 112, by = y + 680;
  ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(bx, by, bw, 56);
  let x = bx;
  for (const p of chosen) { const w = (p.seats / 350) * bw; ctx.fillStyle = p.c; ctx.fillRect(x, by, Math.max(0, w - 2), 56); x += w; }
  ctx.fillStyle = "#ffffff"; ctx.fillRect(bx + bw * (MAJ / 350) - 2, by - 14, 4, 84);
  ctx.textAlign = "center"; ctx.font = `800 24px ${sans}`; ctx.fillText(`${MAJ} · mayoría absoluta`, bx + bw * (MAJ / 350), by - 24);
  // the parties
  ctx.textAlign = "left";
  chosen.forEach((p, k) => {
    const cx = 56 + (k % 3) * ((W - 112) / 3), cy = by + 160 + Math.floor(k / 3) * 110;
    ctx.fillStyle = p.c; ctx.fillRect(cx, cy - 38, 18, 18);
    ctx.fillStyle = "#c7d2df"; ctx.font = `600 26px ${sans}`; ctx.fillText(p.n, cx + 28, cy - 21, (W - 112) / 3 - 40);
    ctx.fillStyle = "#ffffff"; ctx.font = `800 54px ${sans}`; ctx.fillText(String(p.seats), cx, cy + 34);
  });
  ctx.fillStyle = "#5d6e84"; ctx.font = `400 19px ${sans}`;
  ctx.fillText("Solo aritmética: la suma de escaños no presupone ningún acuerdo.", 56, H - 66, W - 112);
  paintFooter(ctx, W, H, snap);
  download(cv, `${fileStem(snap)}-pacto-${chosen.map((p) => norm(p.n).replace(/[^a-z0-9]+/g, "")).join("-")}.png`);
}

// ------------------------------------------------------------------------------------------------- the Bureau (Mesa)
//
// Reglamento del Congreso, art. 37.2: the four Vice-Presidencies are elected at once, each deputy writes one name only and
// the four most voted are elected, in order; the four Secretaries the same way. 37.3: a tie, new votes among the tied.
// Each party splits its seats among its own candidates; the votes it leaves over go blank or to another's candidate.
// state.mesa: {party name: {v: [votes of each of its candidates], to: "PARTY.k" | ""}}; a party not in it: one
// candidate with all its seats. Only with the final results (isFinal), as the pact button. Arithmetic only.

const MESA_SEATS = 4, MESA_MAX = 4; // posts per vote; candidates a party may field here
const ORD = ["1.ª", "2.ª", "3.ª", "4.ª"];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
state.mesa = {};
state.mesaSum = new Set(); // the parties added up against the reference figures
const mesaList = () => ranked().filter((p) => p.seats > 0); // by seats
/** A party's plan, kept within its seats (a correction of the count may take one away). */
function mesaPlan(p) {
  const raw = state.mesa[p.n] || { v: [p.seats], to: "" };
  const v = [];
  let left = p.seats;
  for (const x of raw.v.slice(0, MESA_MAX)) { const y = clamp(Math.round(+x || 0), 0, left); v.push(y); left -= y; }
  return { v, to: raw.to || "", rest: left };
}
const candName = (p, k, n) => (n === 1 ? p.n : `${p.n} ${k + 1}`);
function mesaCount(list = mesaList()) {
  const cands = [], byKey = new Map();
  for (const p of list) {
    const plan = mesaPlan(p);
    plan.v.forEach((v, k) => {
      const c = { p, k, key: `${p.n}.${k + 1}`, name: candName(p, k, plan.v.length), own: v, lent: [], votes: v };
      cands.push(c); byKey.set(c.key, c);
    });
  }
  let blank = 0;
  for (const p of list) {
    const { rest, to } = mesaPlan(p), c = byKey.get(to);
    if (!rest) continue;
    if (c && c.p !== p) { c.lent.push({ p, n: rest }); c.votes += rest; } else blank += rest;
  }
  const order = cands.filter((c) => c.votes > 0).sort((a, b) => b.votes - a.votes || b.p.seats - a.p.seats || a.k - b.k);
  // the four most voted; a tie on the edge (4.º and 5.º with the same votes): art. 37.3, a new vote among the tied
  const edge = order.length > MESA_SEATS && order[MESA_SEATS - 1].votes === order[MESA_SEATS].votes ? order[MESA_SEATS].votes : null;
  for (const [k, c] of order.entries()) c.state = edge != null && c.votes === edge ? "tie" : k < MESA_SEATS && (edge == null || c.votes > edge) ? "in" : "out";
  // a tie inside the four changes only the order (1.ª, 2.ª…): it is said too
  for (const c of order) c.sameAs = order.filter((o) => o !== c && o.votes === c.votes && o.state === "in").length;
  const tied = order.filter((c) => c.state === "tie"), free = MESA_SEATS - order.filter((c) => c.state === "in").length;
  const total = list.reduce((s, p) => s + p.seats, 0);
  return { cands, order, blank, tied, free, total };
}
/** Posts sure for V votes of T with 4 posts, splitting them well: more than T/5 one, more than 2T/5 two… */
const mesaSure = (V, T) => (T ? clamp(Math.ceil((5 * V) / T) - 1, 0, MESA_SEATS) : 0);
const fmtRef = (x) => (Number.isInteger(x) ? nf.format(x) : x.toLocaleString("es-ES", { maximumFractionDigits: 1 }));
function renderMesa() {
  const body = $("mesa-body");
  if (!isFinal() || KIOSK) {
    body.innerHTML = `<p class="rk-empty">La calculadora de la Mesa, con los escaños definitivos del escrutinio del 29-N.</p>`;
    return;
  }
  const list = mesaList(), r = mesaCount(list), T = r.total, ref = (k) => (k * T) / 5;
  const targets = (p) => r.cands.filter((c) => c.p !== p);
  const row = (p) => {
    const { v, to, rest } = mesaPlan(p), opts = targets(p);
    return `<div class="mesa-p" data-n="${esc(p.n)}">
      <div class="mesa-h"><span><i style="background:${p.c}"></i><b>${esc(p.n)}</b> ${p.seats}</span>
        <span class="mesa-k" role="group" aria-label="Candidatos de ${esc(p.n)}"><button data-k="-1" aria-label="Un candidato menos" ${v.length ? "" : "disabled"}>−</button>
        <em>${v.length} ${v.length === 1 ? "candidato" : "candidatos"}</em><button data-k="1" aria-label="Un candidato más" ${v.length < MESA_MAX ? "" : "disabled"}>+</button></span></div>
      ${v.length > 1 ? `<div class="mesa-v">${v.map((x, k) => `<label>${esc(p.n)} ${k + 1} <input type="number" inputmode="numeric" min="0" max="${p.seats}" value="${x}" data-c="${k}"></label>`).join("")}</div>` : ""}
      ${rest ? `<div class="mesa-rest">${rest} ${rest === 1 ? "voto" : "votos"} sin candidato propio: <select aria-label="A quién van los votos sobrantes de ${esc(p.n)}">
        <option value="">en blanco</option>${opts.map((c) => `<option value="${esc(c.key)}" ${c.key === to ? "selected" : ""}>a ${esc(c.name)}</option>`).join("")}</select></div>` : ""}
    </div>`;
  };
  const tieNote = r.tied.length ? `<p class="mesa-tie">Empate a ${r.tied[0].votes} votos entre ${r.tied.map((c) => esc(c.name)).join(", ").replace(/, ([^,]*)$/, " y $1")} por
      ${r.free === 1 ? "el último puesto" : `los ${r.free} últimos puestos`}: el Reglamento manda repetir la votación entre ellos hasta deshacer el empate (art. 37.3).</p>` : "";
  const sum = list.filter((p) => state.mesaSum.has(p.n)), sv = sum.reduce((s, p) => s + p.seats, 0), sure = mesaSure(sv, T);
  const cand = (c, k) => `<div class="mesa-c ${c.state}"><span class="n">${k + 1}</span>
      <span class="m"><b><i style="background:${c.p.c}"></i>${esc(c.name)}</b>${c.lent.length ? `<span>${c.own} + ${c.lent.map((l) => `${l.n} de ${esc(l.p.n)}`).join(" + ")}</span>` : ""}
        <span class="mesa-bar"><u style="width:${(c.votes / (r.order[0]?.votes || 1)) * 100}%;background:${c.p.c}"></u></span></span>
      <span class="v">${c.votes}<small>${c.state === "in" ? `✓ ${ORD[k]}${c.sameAs ? " (empate)" : ""}` : c.state === "tie" ? "empate" : "fuera"}</small></span></div>`;
  // the elected and the tied, and the next two; the rest folded (a list of 14 candidates is two screens on a phone)
  const firstOut = r.order.findIndex((c) => c.state === "out"), shown = firstOut < 0 ? r.order.length : Math.min(r.order.length, firstOut + 2);
  body.innerHTML = !list.length ? `<p class="rk-empty">Aún no hay escaños asignados.</p>` : `
    <h4>Cómo vota cada partido</h4>
    <p class="sub rank-note">Cada diputado escribe un solo nombre. Elige cuántos candidatos presenta cada partido y cómo reparte sus votos.</p>
    <div class="mesa-parties">${list.map(row).join("")}</div>
    <h4>Quién entra: los cuatro más votados</h4>
    <div class="mesa-res">${r.order.slice(0, shown).map(cand).join("") || `<p class="rk-empty">Ningún candidato con votos.</p>`}
      ${r.order.length > shown ? `<details class="mesa-more"><summary>Y ${r.order.length - shown} más, con ${r.order[shown].votes} ${r.order[shown].votes === 1 ? "voto" : "votos"} o menos</summary>
        ${r.order.slice(shown).map((c, k) => cand(c, k + shown)).join("")}</details>` : ""}</div>
    ${tieNote}
    ${r.order.length && r.order.length < MESA_SEATS ? `<p class="mesa-tie">Solo ${r.order.length} ${r.order.length === 1 ? "candidato tiene" : "candidatos tienen"} votos: hacen falta cuatro.</p>` : ""}
    ${r.blank ? `<p class="rank-note">En blanco: ${r.blank} ${r.blank === 1 ? "voto" : "votos"}.</p>` : ""}
    <p class="rank-note">Los elegidos, por orden de votos: Vicepresidencias primera a cuarta (o Secretarías: se eligen igual, en otra votación).</p>
    <div class="pact-tools"><button id="mesa-reset">Un candidato por partido</button><button id="mesa-share">🔗 Enlace</button><button id="mesa-image" ${r.order.length ? "" : "disabled"}>⬇ Imagen</button></div>
    <h4>Cifras de referencia</h4>
    <p class="sub rank-note">Con ${nf.format(T)} votos y 4 puestos, quien tenga más de ${fmtRef(ref(1))} votos se asegura un puesto; más de ${fmtRef(ref(2))}, dos, y más de ${fmtRef(ref(3))}, tres
      (repartidos entre sus candidatos de forma que cada uno pase de ${fmtRef(ref(1))}). Elige partidos para sumarlos:</p>
    <div class="pact-parties mesa-sum">${list.map((p) => `<button data-n="${esc(p.n)}" class="${state.mesaSum.has(p.n) ? "on" : ""}"><i style="background:${p.c}"></i>${esc(p.n)} <b>${p.seats}</b></button>`).join("")}</div>
    <div class="pact-sum">${sum.length ? `${sum.map((p) => esc(p.n)).join(" + ")} = ${sv}` : "Elige partidos"}</div>
    ${sum.length ? `<div class="pact-verdict ${sure ? "ok" : "no"}">${sure ? `Más de ${fmtRef(ref(sure))}: ${sure === 1 ? "un puesto asegurado" : `${["", "", "dos", "tres", "cuatro"][sure]} puestos asegurados`}` : `No llega a ${fmtRef(ref(1))}: ningún puesto asegurado (depende de cómo voten los demás)`}</div>` : ""}
    <div class="pact-bar mesa-refs">${sum.map((p) => `<div style="width:${(p.seats / (T || 1)) * 100}%;background:${p.c}" title="${esc(p.n)}: ${p.seats}"></div>`).join("")}
      ${[1, 2, 3, 4].map((k) => `<div class="majority-mark" style="left:${k * 20}%"><span>${fmtRef(ref(k))}</span></div>`).join("")}</div>
    <h4>Presidencia</h4>
    <p class="sub rank-note">Es otra votación, también con un solo nombre: hace falta mayoría absoluta (${MAJ}) en la primera; si nadie la tiene, se repite entre los dos más votados y gana quien tenga más votos (art. 37.1).</p>
    <p class="source">Solo aritmética: los escaños son provisionales hasta la proclamación; cada diputado vota a una sola persona en cada votación (art. 37 del Reglamento del Congreso).</p>`;
  const plan = (n) => { const p = list.find((x) => x.n === n); return { p, ...mesaPlan(p) }; };
  const save = (n, v, to) => { state.mesa[n] = { v, to }; renderMesa(); writeHash(); };
  body.querySelectorAll(".mesa-p").forEach((el) => {
    const n = el.dataset.n;
    el.querySelectorAll(".mesa-k button").forEach((b) => (b.onclick = () => {
      const { p, v, to } = plan(n), k = clamp(v.length + +b.dataset.k, 0, MESA_MAX);
      save(n, Array.from({ length: k }, (_, j) => Math.floor(p.seats / k) + (j < p.seats % k ? 1 : 0)), to); // even split
    }));
    el.querySelectorAll(".mesa-v input").forEach((inp) => inp.addEventListener("change", () => {
      const { p, v, to } = plan(n), j = +inp.dataset.c, others = v.reduce((s, x, k) => s + (k === j ? 0 : x), 0);
      v[j] = clamp(Math.round(+inp.value || 0), 0, p.seats - others);
      save(n, v, to);
    }));
    el.querySelector(".mesa-rest select")?.addEventListener("change", (e) => { const { v } = plan(n); save(n, v, e.target.value); });
  });
  body.querySelectorAll(".mesa-sum button").forEach((b) => (b.onclick = () => {
    state.mesaSum.has(b.dataset.n) ? state.mesaSum.delete(b.dataset.n) : state.mesaSum.add(b.dataset.n);
    renderMesa();
  }));
  if ($("mesa-reset")) {
    $("mesa-reset").onclick = () => { state.mesa = {}; renderMesa(); writeHash(); };
    $("mesa-share").onclick = async () => {
      const url = shareLink(-1);
      try { await navigator.clipboard.writeText(url); toast("Enlace copiado"); } catch { prompt("Copia el enlace:", url); }
    };
    $("mesa-image").onclick = () => inDark(exportMesa);
  }
}
/** In the link: only the parties that do not field one candidate with all their seats. PP:67.67,SUMAR::PSOE.1 */
function mesaHash() {
  const parts = Object.entries(state.mesa).filter(([n, x]) => {
    const p = state.snap && mesaList().find((q) => q.n === n);
    return !p || x.v.length !== 1 || x.v[0] !== p.seats;
  }).map(([n, x]) => `${encodeURIComponent(n)}:${x.v.join(".")}${x.to ? `:${encodeURIComponent(x.to)}` : ""}`);
  return parts.length ? `mesa=${parts.join(",")}` : "panel=mesa";
}
function mesaParse(s) {
  const out = {};
  for (const part of s.split(",")) {
    const [n, v = "", to = ""] = part.split(":");
    if (!n) continue;
    out[decodeURIComponent(n)] = { v: v === "" ? [] : v.split(".").map((x) => Math.max(0, Math.round(+x || 0))).slice(0, MESA_MAX), to: decodeURIComponent(to) };
  }
  return out;
}

/** The Bureau's vote as an image (1080×1350): the candidates by votes, the four elected marked. */
function exportMesa() {
  const r = mesaCount();
  if (!r.order.length) return;
  const W = 1080, H = 1350, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d"), { snap } = state;
  const g = ctx.createRadialGradient(W * 0.7, H * 0.2, 0, W * 0.7, H * 0.2, H);
  g.addColorStop(0, THEME.sea1); g.addColorStop(1, THEME.sea0);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const y = paintStripe(ctx, W, snap);
  paintKicker(ctx, snap, 56, y + 70);
  ctx.textAlign = "left"; ctx.fillStyle = "#eef2f7"; ctx.font = `700 60px Georgia, serif`;
  ctx.fillText("Mesa del Congreso", 56, y + 150);
  ctx.fillStyle = "#93a3b8"; ctx.font = `500 23px ${sans}`;
  ctx.fillText("Vicepresidencias o Secretarías: un solo nombre por diputado; entran los cuatro más votados", 56, y + 196, W - 112);
  const rows = r.order.slice(0, 9), top = rows[0].votes || 1, rh = 86;
  rows.forEach((c, k) => {
    const ry = y + 280 + k * rh, on = c.state === "in";
    ctx.globalAlpha = c.state === "out" ? 0.55 : 1;
    ctx.fillStyle = "#5d6e84"; ctx.font = `800 30px ${sans}`; ctx.textAlign = "right"; ctx.fillText(String(k + 1), 96, ry + 10);
    ctx.textAlign = "left"; ctx.fillStyle = c.p.c; ctx.fillRect(120, ry - 12, 18, 18);
    ctx.fillStyle = "#ffffff"; ctx.font = `700 32px ${sans}`; ctx.fillText(c.name, 150, ry + 6, 520);
    ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(120, ry + 22, 640, 14);
    ctx.fillStyle = c.p.c; ctx.fillRect(120, ry + 22, 640 * (c.votes / top), 14);
    ctx.textAlign = "right"; ctx.fillStyle = "#ffffff"; ctx.font = `800 44px ${sans}`; ctx.fillText(String(c.votes), 880, ry + 20);
    ctx.font = `700 24px ${sans}`; ctx.fillStyle = on ? "#ffffff" : "#93a3b8";
    ctx.fillText(on ? `✓ ${ORD[k]}` : c.state === "tie" ? "empate" : "fuera", W - 56, ry + 16);
    ctx.textAlign = "left"; ctx.globalAlpha = 1;
  });
  ctx.fillStyle = "#c7d2df"; ctx.font = `600 24px ${sans}`;
  let ny = y + 280 + rows.length * rh + 20;
  if (r.tied.length) { ctx.fillText("Empate en el último puesto: se repite la votación entre los empatados (art. 37.3).", 56, ny, W - 112); ny += 40; }
  ctx.fillStyle = "#93a3b8"; ctx.font = `500 22px ${sans}`;
  const T = r.total;
  ctx.fillText(`Referencia: más de ${fmtRef(T / 5)} votos aseguran un puesto; más de ${fmtRef((2 * T) / 5)}, dos; más de ${fmtRef((3 * T) / 5)}, tres.`, 56, ny, W - 112);
  ctx.fillStyle = "#5d6e84"; ctx.font = `400 19px ${sans}`;
  ctx.fillText("Solo aritmética: escaños provisionales hasta la proclamación; un voto por diputado (art. 37 del Reglamento del Congreso).", 56, H - 66, W - 112);
  paintFooter(ctx, W, H, snap);
  download(cv, `${fileStem(snap)}-mesa-congreso.png`);
}

// ------------------------------------------------------------------------------------------------- interaction

$("map").addEventListener("pointermove", (e) => {
  const tip = $("tooltip");
  // touch: no hover; a tap opens the card instead of a tooltip stuck under the finger
  if (e.buttons || e.pointerType !== "mouse") { tip.hidden = true; return; }
  const k = SX.hit(e.clientX, e.clientY); // a section of the street view
  SX.hover(k);
  const i = k >= 0 ? -1 : map.hit(e.clientX, e.clientY);
  if (k >= 0 && state.agg) {
    if (map.hover !== -1) { map.hover = -1; map.draw(); }
    tip.innerHTML = SX.tip(k);
    tip.hidden = false;
    const o = document.body.getBoundingClientRect();
    tip.style.left = `${Math.min(e.clientX + 14, o.right - tip.offsetWidth - 8) - o.left}px`;
    tip.style.top = `${Math.min(e.clientY + 14, o.bottom - tip.offsetHeight - 8) - o.top}px`;
    return;
  }
  if (i !== map.hover) { map.hover = i; map.draw(); }
  if (i < 0 || !state.agg) { tip.hidden = true; return; }
  tip.innerHTML = tooltipHtml(i);
  tip.hidden = false;
  const o = document.body.getBoundingClientRect(); // the vertical layout is a column in the middle of the window
  tip.style.left = `${Math.min(e.clientX + 14, o.right - tip.offsetWidth - 8) - o.left}px`;
  tip.style.top = `${Math.min(e.clientY + 14, o.bottom - tip.offsetHeight - 8) - o.top}px`;
});
/** The tooltip says what the map shows: the winner, the turnout, a party's vote, the change or the Senate. */
function tooltipHtml(i) {
  const { agg, snap, mode } = state, m = geo.munis[i], w = agg.mWin[i], before = prev[i];
  const head = `<b>${m.n}</b> <span class="m">${provName(m)}</span><br>`;
  const dot = (c) => `<span style="color:${c}">●</span>`;
  const counted = ` <span class="m">· escrutado ${pct(agg.mFrac[i], 0)}</span>`;
  if (mode === "senate") {
    const c = CIRC_OF[i], d = c && snap.senado?.circ[c.co];
    const won = d ? Object.entries(d[1]).sort((a, b) => b[1] - a[1]) : [];
    return head + `<span class="m">Senado · ${c?.n || "–"}:</span> ` +
      (won.map(([k, n]) => `${dot(snap.senado.parties[k].c)} ${snap.senado.parties[k].n} ${n}`).join(" · ") || `<span class="m">sin asignar</span>`);
  }
  if (state.preview) return head + (before ? `<span class="m">En 2023:</span> ${dot(before.winColor)} ${before.winName} ${pct(before.share)}` : "");
  if (w < 0) return head + `<span class="m">Sin escrutar${before ? ` · 2023: ${before.winName}` : ""}</span>`;
  const x = extra(mode);
  if (x) return head + x.view.tip(viewState(), x, i) + counted;
  if (mode === "turnout") {
    const t = agg.mCensus[i] ? agg.mVoters[i] / agg.mCensus[i] : null;
    return head + `Participación <b>${pct(t)}</b>` +
      (before?.turnout && t != null ? ` <span class="m">(2023: ${pct(before.turnout)}, ${pts(t - before.turnout)} p.)</span>` : "") + counted;
  }
  if (typeof mode === "number") {
    const p = snap.parties[mode];
    return head + `${dot(p.c)} ${p.n} <b>${pct(agg.mv[i * agg.P + mode] / agg.mValid[i])}</b>` +
      ` <span class="m">· gana ${snap.parties[w].n}</span>` + counted;
  }
  const win = `${dot(snap.parties[w].c)} ${snap.parties[w].n} ${pct(agg.mShare[i])}`;
  if (mode === "compare") {
    return head + (before ? `<span class="m">2023:</span> ${dot(before.winColor)} ${before.winName} ${pct(before.share)}<br>` : "") +
      `<span class="m">Ahora:</span> ${win}` + counted;
  }
  if (mode === "bubbles") return head + win + `<br><span class="m">${nf.format(Math.round(agg.mVoters[i]))} votos escrutados</span>` + counted;
  if (mode === "change") {
    const now = state.win26[i];
    return head + win + (before && now ? (now.id !== before.win ? ` <span class="was-hl">· ↻ antes ${before.winName}</span>`
      : ` <span class="m">· repite</span>`) : "") + counted;
  }
  return head + win + counted;
}
$("map").addEventListener("pointerleave", () => { $("tooltip").hidden = true; map.hover = -1; SX.hover(-1); map.draw(); });
$("map").addEventListener("pick", (e) => {
  const k = SX.hit(e.detail.x, e.detail.y);
  if (k >= 0) { SX.pick(k); return; } // a section of the street view: its card
  const i = map.hit(e.detail.x, e.detail.y);
  // a municipality with a street view: a click takes you into it (its sections, zoomed in)
  select(i, i >= 0 && i !== state.selected && SX.has(i) && !KIOSK && !VERTICAL);
  // phones: the card covers the bottom of the map; the municipality slides above it if it was under it
  if (i >= 0 && NARROW.matches && !VERTICAL && !KIOSK) map.bringIntoView(i);
});

document.querySelectorAll(".views button[data-mode]").forEach((b) => b.addEventListener("click", () => {
  // before the first votes only 2023's winner makes sense; the other views say when they turn on
  if (state.preview && b.dataset.mode !== "winner") return toast(`«${b.textContent.trim()}» se activa con los primeros datos del 29-N, a las 20:00`);
  setMode(b.dataset.mode);
}));
$("party-mode").addEventListener("change", (e) => e.target.value !== "" && setMode(+e.target.value));
$("more-mode").addEventListener("change", (e) => {
  const id = e.target.value;
  if (!id) return;
  if (state.preview) { e.target.value = ""; return toast("«Más mapas» se activa con los primeros datos del 29-N, a las 20:00"); }
  chooseExtra(id);
});
for (const id of ["mp-a", "mp-b"]) $(id).addEventListener("change", () => {
  const x = extra();
  if (x) setMode(keyOf(x.id, $("mp-a").value, paramsOf(x.id) === 2 ? $("mp-b").value : null));
});
function markMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".views button[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  $("party-mode").classList.toggle("on", typeof mode === "number");
  const x = extraOf(mode);
  $("more-mode").value = x ? x.id : "";
  $("more-mode").classList.toggle("on", !!x);
  if (!x) $("mode-params").hidden = true;
  // the views only Descubre opens: its button says which one is on
  const label = labelOf(mode), hiddenView = !!label && !document.querySelector(`.views > button[data-mode="${mode}"]:not(.in-discover)`);
  $("discover-toggle").classList.toggle("on", hiddenView);
  $("discover-sub").textContent = hiddenView ? `Viendo: ${label}` : `${DISCOVER_COUNT} mapas, rankings y herramientas`;
}
function setMode(mode) {
  const was = state.mode;
  markMode(mode);
  // the Senate view shows the Senate's seats; leaving it brings back the Congress
  if (mode === "senate") setChamber("senado");
  else if (was === "senate") setChamber("congreso");
  if (state.snap) { map.setColors(colors(), 500); syncLayers(true); renderLegend(); fillPartySelect(); SX.recolor(); }
  writeHash();
}
window.qvmp.setMode = setMode; // for the tests and the console

// ------------------------------------------------------------------------------------------------- links
//
// The address keeps what is on screen, to share it: #m=28079 (a municipality: zoom and card), v=change|turnout|p:PP
// (the view; p: a party by its acronym) and z=zoom/x/y (the zoom and the centre, when no municipality is open).

const VIEWS = ["winner", "change", "turnout", "senate", "compare", "bubbles"];
let pendingMode = null; // a party from a link that has no votes yet
const modeKey = (mode) => (typeof mode === "number" ? `p:${state.snap.parties[mode].n}` : mode);
function applyMode(key) {
  pendingMode = null;
  if (key === "senate" && !state.snap?.senado) { pendingMode = key; return; } // until the Senate data arrive
  if (key === "senate") { markMode(key); return setChamber("senado"); }
  if (VIEWS.includes(key)) return markMode(key);
  if (extraOf(key)) { if (state.snap && extraOf(key, state.snap)) markMode(key); else pendingMode = key; return; }
  const k = key.startsWith("p:") ? state.snap.parties.findIndex((p) => p.n === key.slice(2)) : -1;
  if (k >= 0) markMode(k); else pendingMode = key;
}
function hashOf(i = state.selected) {
  const h = [];
  if (i >= 0) h.push(`m=${geo.munis[i].c}`);
  if (i >= 0 && i === state.selected && SX.pickedCode()) h.push(`s=${SX.pickedCode()}`);
  if (state.mode !== "winner" && state.snap) h.push(`v=${encodeURIComponent(modeKey(state.mode)).replace(/%3A/g, ":")}`);
  const pl = map.place;
  if (i < 0 && pl.zoom > 1.15) h.push(`z=${pl.zoom.toFixed(2)}/${Math.round(pl.cx)}/${Math.round(pl.cy)}`);
  if (!$("pact").hidden && state.pact.size) h.push(`pacto=${[...state.pact].map(encodeURIComponent).join(",")}`);
  if (!$("mesa").hidden) h.push(mesaHash());
  return h.join("&");
}
function writeHash() {
  if (state.noHash) return;
  const h = hashOf();
  if (h !== location.hash.slice(1)) history.replaceState(null, "", h ? `#${h}` : location.pathname + location.search);
}
let hashTimer = 0;
map.onview = () => { clearTimeout(hashTimer); hashTimer = setTimeout(writeHash, 400); };
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.has("v")) applyMode(h.get("v"));
  const i = byCode.get(h.get("m") || "");
  pendingSection = i != null && h.has("s") ? h.get("s") : null; // a section: once its municipality's are loaded
  if (i != null) select(i, true);
  else if (h.has("z")) {
    const [zoom, cx, cy] = h.get("z").split("/").map(Number);
    if ([zoom, cx, cy].every(isFinite)) map.place = { zoom: clamp(zoom, 0.7, 60), cx, cy };
  }
  if (state.snap) { map.setColors(colors(), 0); syncLayers(true); renderLegend(); fillPartySelect(); SX.recolor(); }
  if (h.has("pacto")) { state.pact = new Set(h.get("pacto").split(",").map(decodeURIComponent)); togglePanel("pact", true); }
  if (h.has("mesa")) { state.mesa = mesaParse(h.get("mesa")); togglePanel("mesa", true); }
  // a panel from a link (the articles of «Análisis»): #panel=descubre|destacados|pactos|mesa|campo|escanos
  const PANEL_OF = { descubre: "discover", destacados: "rank", pactos: "pact", mesa: "mesa", campo: "size", escanos: "drawer", edad: "age" };
  if (PANEL_OF[h.get("panel")]) togglePanel(PANEL_OF[h.get("panel")], true);
}
addEventListener("hashchange", readHash);

/** The link to a municipality, as on screen; the simulation keeps its ?sim&seed so it is always marked as one. */
function shareLink(i) {
  const base = SITE_URL ? SITE_URL.replace(/#.*$/, "") : location.origin + location.pathname;
  const search = SIM ? `?sim&seed=${state.seed}` : "";
  return `${base.replace(/\?.*$/, "")}${search}#${hashOf(i)}`;
}
function toast(text) {
  const t = $("toast");
  t.textContent = text; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 2600);
}
/** What a municipality's link says when shared. */
function shareText(i) {
  const m = geo.munis[i], { agg, snap } = state, w = agg.mWin[i];
  return w >= 0 ? `${m.n}: gana ${snap.parties[w].n} con el ${pct(agg.mShare[i])} (escrutado ${pct(agg.mFrac[i], 0)})` +
    (fakeLabel(snap) ? ` · ${fakeLabel(snap)}, datos no reales` : "") : `${m.n} en el mapa del 29-N`;
}
/** WhatsApp (how most people share in Spain): the text and the link, ready to send. */
const whatsapp = (i) => `https://wa.me/?text=${encodeURIComponent(`${shareText(i)}\n${shareLink(i)}`)}`;
async function share(i) {
  const m = geo.munis[i], url = shareLink(i), text = shareText(i);
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ title: `29-N · ${m.n}`, text, url }); return; } catch (err) { if (err.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); toast("Enlace copiado"); }
  catch { prompt("Copia el enlace:", url); }
}

// search
// municipalities and, with a comma, streets: «Mayor 12, Zaragoza» (or «Zaragoza, Mayor 12») goes to the census
// section where that number votes (sections.js); with a municipality's street view open, its streets come up too
const searchIndex = geo.munis.map((m, i) => ({ i, key: norm(m.n), pop: m.pop }));
const muniHits = (q) => searchIndex.filter((s) => s.key.includes(q))
  .sort((a, b) => (b.key === q) - (a.key === q) || (b.key.startsWith(q) - a.key.startsWith(q)) || b.pop - a.pop);
let hits = [], hitAt = 0, searchSeq = 0, searchHint = "";
async function streetHits(i, q) {
  const r = await SX.findStreets(i, q);
  return r.list.map((s) => ({ i, j: s.j, num: r.num, label: `${s.type} ${s.name}${r.num ? `, ${r.num}` : ""}`, places: s.places }));
}
$("search").addEventListener("input", async (e) => {
  const raw = e.target.value.trim(), seq = ++searchSeq;
  if (norm(raw).length < 2) { $("search-results").hidden = true; return; }
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  let list = [];
  searchHint = "";
  if (parts.length >= 2) {
    const a = parts.slice(0, -1).join(" "), b = parts.at(-1);
    for (const [street, town] of [[a, b], [b, a]]) {
      const t = muniHits(norm(town)).find((h) => SX.has(h.i));
      if (!t) continue;
      list = await streetHits(t.i, street);
      if (seq !== searchSeq) return;
      if (list.length) break;
      searchHint = `No encuentro esa calle en ${geo.munis[t.i].n}`;
    }
    if (!list.length && !searchHint) searchHint = `Por calle, de momento: ${SX.cities().join(", ")} (resultados del 29-N por distrito)`;
  } else {
    const q = norm(raw);
    list = muniHits(q).slice(0, 8).map((h) => ({ i: h.i }));
    const i = state.selected;
    if (i >= 0 && SX.has(i) && !list.some((h) => geo.munis[h.i].n && norm(geo.munis[h.i].n).startsWith(q))) {
      const st = await streetHits(i, raw);
      if (seq !== searchSeq) return;
      list = [...st.slice(0, 6), ...list].slice(0, 9);
    }
    if (!list.some((h) => h.j != null) && list.some((h) => SX.has(h.i))) searchHint = "¿Tu calle? Escribe «calle y número, municipio»: Mayor 12, Zaragoza";
  }
  hits = list;
  hitAt = 0;
  showHits();
});
function showHits() {
  const box = $("search-results");
  box.innerHTML = hits.map((h, k) => {
    const m = geo.munis[h.i], on = k === hitAt ? "on" : "";
    return h.j != null
      ? `<button data-k="${k}" class="${on} street">${h.label}<span>${m.n} · ${h.places} ${SX.unitName(h.places)}</span></button>`
      : `<button data-k="${k}" class="${on}">${m.n}<span>${provName(m)}</span></button>`;
  }).join("") + (searchHint ? `<div class="search-hint">${searchHint}</div>` : "") ||
    `<button disabled>Sin resultados</button>`;
  box.hidden = false;
  box.querySelectorAll("button[data-k]").forEach((b) => b.onclick = () => choose(hits[+b.dataset.k]));
}
function choose(h) {
  $("search-results").hidden = true;
  if (h.j == null) { $("search").value = geo.munis[h.i].n; select(h.i, true); return; }
  // a street: its municipality's card and street view, then the section of that number
  $("search").value = `${h.label}, ${geo.munis[h.i].n}`;
  select(h.i, false);
  SX.goToStreet(h.i, h.j, h.num);
}
$("search").addEventListener("keydown", (e) => {
  if ($("search-results").hidden || !hits.length) return;
  if (e.key === "ArrowDown") { hitAt = (hitAt + 1) % hits.length; showHits(); e.preventDefault(); }
  if (e.key === "ArrowUp") { hitAt = (hitAt - 1 + hits.length) % hits.length; showHits(); e.preventDefault(); }
  if (e.key === "Enter") choose(hits[hitAt]);
  if (e.key === "Escape") $("search-results").hidden = true;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== $("search")) { e.preventDefault(); $("search").focus(); }
  if (e.key === "Escape") { select(-1); map.reset(); }
});

// ------------------------------------------------------------------------------------------------- export

/** The stripe of data that are not real (simulation, test) across the top of an image; returns its height. */
function paintStripe(ctx, W, snap) {
  if (!fakeLabel(snap)) return 0;
  ctx.fillStyle = "#ffb000"; ctx.fillRect(0, 0, W, 48);
  ctx.fillStyle = "#14100a"; ctx.font = `800 20px ${sans}`; ctx.textAlign = "center";
  ctx.fillText(fakeStripe(snap), W / 2, 31, W - 40);
  return 48;
}
/** «● EN DIRECTO  ELECCIONES GENERALES · 29 NOV 2026» at (x, y). */
function paintKicker(ctx, snap, x, y) {
  const fake = fakeLabel(snap);
  ctx.textAlign = "left";
  ctx.fillStyle = fake ? "#ffb000" : "#ff3b4e"; ctx.font = `800 20px ${sans}`;
  const k = fake || (isFinal(snap) ? "● RESULTADOS" : "● EN DIRECTO");
  ctx.fillText(k, x, y);
  const kw = ctx.measureText(k).width;
  ctx.fillStyle = "#93a3b8"; ctx.font = `600 20px ${sans}`;
  ctx.fillText("ELECCIONES GENERALES · 29 NOV 2026", x + kw + 24, y);
}
/** Source on the left, the brand signature (symbol + public address, or the name if it is not known) on the right. */
function paintFooter(ctx, W, H, snap) {
  const sw = paintSignature(ctx, SITE || BRAND_NAME, W - 56, H - 26, 20);
  ctx.textAlign = "left"; ctx.fillStyle = "#5d6e84"; ctx.font = `400 17px ${sans}`;
  ctx.fillText(snap.mode === "sim" ? "Simulación con datos ficticios a partir de los resultados de 2023. No es una previsión."
    : snap.test ? `Prueba: ${snap.test}. No son resultados del 29-N.`
    : "Fuente: Ministerio del Interior, escrutinio provisional. Elaboración propia.", 56, H - 26, W - 112 - sw - 24);
}
function download(cv, name) {
  cv.toBlob((b) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
}
const viewTitle = (mode = state.mode) => extra(mode) ? extra(mode).view.title(viewState(), extra(mode)) : mode === "turnout" ? "Participación" : mode === "change" ? "Municipios que cambian de ganador vs 2023"
  : mode === "senate" ? "Senado: quién gana cada provincia o isla"
  : mode === "compare" ? "Ganador en 2023 (izquierda) y ahora (derecha)"
  : mode === "bubbles" ? "Un círculo por municipio, del tamaño de sus votos"
  : typeof mode === "number" ? `Voto a ${state.snap.parties[mode].n}` : "Partido más votado en cada municipio";
const fileStem = (snap) => `29N-${fakeLabel(snap) ? (snap.mode === "sim" ? "simulacion" : "prueba") : isFinal(snap) ? "resultados" : "directo"}`;

/** Paint with the map showing another view (its colours, curtain and circles), then put everything back. */
function withView(mode, fn) {
  if (mode == null || mode === state.mode) return fn();
  const keep = { shown: map.shown, compare: map.compare, bubbles: map.bubbles, arrows: map.arrows };
  map.shown = colors(mode).map((c) => c || BASE);
  map.compare = mode === "compare" ? { colors: colors2023().map((c) => c || BASE), x: 0.5 } : null;
  map.bubbles = mode === "bubbles" ? map.bubbleLayer(...bubbleLayer()) : null;
  map.arrows = arrowsOf(viewState(), extra(mode));
  try { return fn(); } finally { Object.assign(map, keep); }
}
/** The view that fits a box of the map [x0, y0, x1, y1] into a rectangle of an image. */
function boundsView(b, left, top, w, h) {
  const [x0, y0, x1, y1] = b, s = Math.min(w / (x1 - x0), h / (y1 - y0));
  return { s, ox: left + (w - (x1 - x0) * s) / 2 - x0 * s, oy: top + (h - (y1 - y0) * s) / 2 - y0 * s };
}

function exportImage(W, H) {
  // before the first votes the map is 2023's: no image that could pass for tonight's
  if (state.preview) return toast("Las imágenes del mapa, desde los primeros resultados (20:00)");
  const { cv, name } = makeMapImage(W, H);
  download(cv, name);
}
/** The map as an image: `mode` (a view other than the one on screen), `bounds` and `title` (a community…). */
function makeMapImage(W, H, { mode = state.mode, bounds = null, title = "Así vota España" } = {}) {
  return inDark(() => withView(mode, () => paintMapImage(W, H, mode, bounds, title)));
}
function paintMapImage(W, H, mode, bounds, title) {
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d"), { snap, agg } = state;
  const story = H / W > 1.5;
  const y = paintStripe(ctx, W, snap);
  // map first (it paints its own sea background on the whole canvas below the stripe)
  const mapTop = y + (story ? 250 : 190), mapH = story ? 1060 : 790;
  ctx.save();
  ctx.translate(0, y);
  const fullH = H - y;
  const keepSel = map.selected;
  ctx.beginPath(); ctx.rect(0, 0, W, fullH); ctx.clip();
  const v = bounds ? boundsView(bounds, 50, mapTop - y + 10, W - 100, mapH - 30)
    : map.fitView(W, mapTop - y + mapH, { left: 30, right: 30, top: mapTop - y, bottom: 0 });
  map.paint(ctx, W, fullH, v, { labels: true, focus: keepSel >= 0 && !bounds, hover: -1, ui: 1, band: [mapTop - y + 30, mapTop - y + mapH - 20] });
  ctx.restore();
  // header
  paintKicker(ctx, snap, 56, y + 70);
  ctx.fillStyle = "#eef2f7"; ctx.font = `700 ${story ? 58 : 50}px Georgia, serif`;
  ctx.fillText(title, 56, y + (story ? 140 : 128), W - 400);
  const what = viewTitle(mode);
  ctx.fillStyle = "#c7d2df"; ctx.font = `400 ${story ? 28 : 24}px ${sans}`;
  ctx.fillText(what, 56, y + (story ? 190 : 166));
  ctx.textAlign = "right"; ctx.fillStyle = "#eef2f7"; ctx.font = `800 ${story ? 54 : 46}px ${sans}`;
  ctx.fillText(pct(snap.progress), W - 56, y + (story ? 140 : 128));
  ctx.fillStyle = "#93a3b8"; ctx.font = `500 20px ${sans}`;
  ctx.fillText(`escrutado · ${clock(snap.time)} h`, W - 56, y + (story ? 175 : 160));
  // seats, right under where the map really ends
  const mapBottom = y + v.oy + map.bounds[3] * v.s;
  let by = Math.min(mapTop + mapH, mapBottom) + (story ? 50 : 24);
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(10,18,29,0.82)"; ctx.fillRect(30, by - 10, W - 60, H - by - 60);
  const bw = W - 112;
  let bx = 56;
  by += 22;
  // the chamber on show (Congreso, or the Senate: no majority mark, no vote share)
  const ch = chamber();
  ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(bx, by, bw, 30);
  for (const p of ch.list.filter((p) => p.seats > 0).sort((a, b) => ideology(a.n) - ideology(b.n))) {
    const w = (p.seats / ch.size) * bw;
    ctx.fillStyle = p.c; ctx.fillRect(bx, by, Math.max(0, w - 1), 30);
    bx += w;
  }
  if (ch.majority) {
    ctx.fillStyle = "#ffffff"; ctx.fillRect(56 + bw * (ch.majority / ch.size) - 1, by - 8, 3, 46);
    ctx.fillStyle = "#93a3b8"; ctx.font = `700 15px ${sans}`; ctx.textAlign = "center"; ctx.fillText(String(ch.majority), 56 + bw * (ch.majority / ch.size), by - 14);
  } else {
    ctx.fillStyle = "#93a3b8"; ctx.font = `700 15px ${sans}`;
    ctx.fillText(`SENADO · ${ch.counted} de ${ch.size} senadores elegidos (provisional)` +
      (ch.progress != null && ch.progress < 1 ? ` · escrutado ${scrPct(ch.progress)}` : ""), 56, by - 12);
  }
  ctx.textAlign = "left";
  const top = ch.list.slice(0, 8);
  const cols = 4, cw = (W - 112) / cols;
  top.forEach((p, k) => {
    const x = 56 + (k % cols) * cw, yy = by + 82 + Math.floor(k / cols) * (story ? 96 : 76);
    ctx.fillStyle = p.c; ctx.fillRect(x, yy - 34, 14, 14);
    ctx.fillStyle = "#c7d2df"; ctx.font = `600 20px ${sans}`; ctx.fillText(p.n.slice(0, 14), x + 22, yy - 21);
    ctx.fillStyle = "#ffffff"; ctx.font = `800 ${story ? 44 : 38}px ${sans}`; ctx.fillText(String(p.seats || 0), x, yy + 18);
    const numW = ctx.measureText(String(p.seats || 0)).width; // measured in the big font, before switching
    ctx.fillStyle = "#93a3b8"; ctx.font = `500 19px ${sans}`;
    if (p.share != null) ctx.fillText(pct(p.share), x + numW + 10, yy + 16);
  });
  // the parties with seats that do not fit the grid, in one line under it (none of them left out)
  const rest = ch.list.slice(8).filter((p) => p.seats > 0);
  if (rest.length) {
    ctx.fillStyle = "#c7d2df"; ctx.font = `500 20px ${sans}`;
    ctx.fillText(`Además: ${rest.map((p) => `${p.n} ${p.seats}`).join(" · ")}`, 56, by + 82 + (story ? 96 : 76) + 54, W - 112);
  }
  // stories: the municipalities each party wins, to fill the tall format
  if (story) {
    const wins = new Map();
    agg.mWin.forEach((w) => w >= 0 && wins.set(w, (wins.get(w) || 0) + 1));
    const all = [...wins.entries()].sort((a, b) => b[1] - a[1]), list = all.slice(0, 6);
    const others = all.slice(6).reduce((s, [, n]) => s + n, 0);
    let ly = by + 82 + 2 * 96 + 40 + (rest.length ? 24 : 0);
    ctx.fillStyle = "#eef2f7"; ctx.font = `700 30px Georgia, serif`; ctx.fillText("Municipios ganados", 56, ly);
    ly += 30;
    for (const [k, n] of list) {
      const p = snap.parties[k], w = ((W - 112 - 190) * n) / list[0][1];
      ctx.fillStyle = "#c7d2df"; ctx.font = `600 20px ${sans}`; ctx.fillText(p.n.slice(0, 12), 56, ly + 22);
      ctx.fillStyle = p.c; ctx.fillRect(56 + 150, ly + 4, w, 24);
      ctx.fillStyle = "#ffffff"; ctx.font = `700 20px ${sans}`; ctx.fillText(nf.format(n), 56 + 160 + w, ly + 23);
      ly += 40;
    }
    if (others) {
      ctx.fillStyle = "#93a3b8"; ctx.font = `500 19px ${sans}`;
      ctx.fillText(`Otros: ${all.slice(6).map(([k, n]) => `${snap.parties[k].n} ${nf.format(n)}`).join(" · ")}`, 56, ly + 20, W - 112);
      ly += 34;
    }
    if (ly > H - 60) console.warn("stories: the municipalities block runs past the footer", ly);
  }
  paintFooter(ctx, W, H, snap);
  return { cv, name: `${fileStem(snap)}-${story ? "stories" : "post"}-${clock(snap.time).replace(":", "")}.png` };
}

/** A municipality's card as an image (1080×1350): its name in big, the map of its area, the result by space with the
 *  change from 2023, and the turnout. */
function exportCard(i) {
  const W = 1080, H = 1350, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d"), { snap, agg } = state, m = geo.munis[i], before = prev[i];
  if (agg.mWin[i] < 0) return;
  ctx.fillStyle = "#08111c"; ctx.fillRect(0, 0, W, H);
  const y = paintStripe(ctx, W, snap);
  // the map of the area: the municipality about a quarter of the width, its neighbours around
  const mapTop = y + 236, mapH = 540;
  const [x0, y0, x1, y1] = m.b, fit = map.fitView(W, mapH).s;
  const s = Math.max(fit * 2.5, Math.min(fit * 16, (W * 0.24) / Math.max(3, x1 - x0), (mapH * 0.4) / Math.max(3, y1 - y0)));
  const view = { s, ox: W / 2 - ((x0 + x1) / 2) * s, oy: mapH / 2 - ((y0 + y1) / 2) * s };
  ctx.save(); ctx.translate(0, mapTop); ctx.beginPath(); ctx.rect(0, 0, W, mapH); ctx.clip();
  map.paint(ctx, W, mapH, view, { labels: true, focus: true, sel: i, hover: -1, ui: 1, band: [20, mapH - 20] });
  ctx.restore();
  // fade the map into the page at both ends
  for (const [a, b] of [[mapTop, mapTop + 70], [mapTop + mapH, mapTop + mapH - 110]]) {
    const g = ctx.createLinearGradient(0, a, 0, b);
    g.addColorStop(0, "#08111c"); g.addColorStop(1, "rgba(8,17,28,0)");
    ctx.fillStyle = g; ctx.fillRect(0, Math.min(a, b), W, Math.abs(b - a));
  }
  ctx.textAlign = "right"; ctx.font = `600 18px ${sans}`; ctx.fillStyle = "#93a3b8";
  const vt = viewTitle().replace("vs 2023", "respecto a 2023");
  ctx.fillText(`Mapa: ${vt[0].toLowerCase()}${vt.slice(1)}`, W - 56, mapTop + mapH - 14);
  // header: the name as big as it fits
  paintKicker(ctx, snap, 56, y + 66);
  ctx.textAlign = "left"; ctx.fillStyle = "#eef2f7";
  let size = 84;
  do { ctx.font = `700 ${size}px Georgia, serif`; size -= 4; } while (ctx.measureText(m.n).width > W - 112 && size > 36);
  ctx.fillText(m.n, 56, y + 156);
  ctx.fillStyle = "#93a3b8"; ctx.font = `500 24px ${sans}`;
  ctx.fillText(`${provName(m)} · ${commName(m)} · ${nf.format(m.pop)} hab.`, 56, y + 200, W - 112);
  // verdict
  const w = snap.parties[agg.mWin[i]], now = state.win26[i];
  let ty = mapTop + mapH + 30;
  ctx.fillStyle = "#eef2f7"; ctx.font = `700 38px ${sans}`;
  const g1 = "Gana ", g2 = w.n, g3 = ` con el ${pct(agg.mShare[i])}`;
  ctx.fillText(g1, 56, ty);
  let gx = 56 + ctx.measureText(g1).width;
  ctx.fillStyle = w.c; ctx.fillText(g2, gx, ty); gx += ctx.measureText(g2).width;
  ctx.fillStyle = "#eef2f7"; ctx.fillText(g3, gx, ty);
  ty += 42;
  ctx.font = `600 24px ${sans}`;
  if (before && now && now.id !== before.win) { ctx.fillStyle = "#ffffff"; ctx.fillText(`↻ Cambia de color: en 2023 ganó ${before.winName}`, 56, ty, W - 112); }
  else if (before) { ctx.fillStyle = "#93a3b8"; ctx.fillText("Repite el ganador de 2023", 56, ty); }
  // rows by space, with the 2023 share as a white mark and the change in points
  ty += 34;
  const rows = spacesOf(agg, snap, i, YEAR).filter((r) => r.share > 0.004).slice(0, 5);
  const barW = W - 112;
  for (const r of rows) {
    ty += 56;
    const isNew = !EXISTED.has(r.id), old = isNew ? null : before?.spaces[r.id] || 0, d = old != null ? r.share - old : null;
    ctx.fillStyle = r.colour; ctx.fillRect(56, ty - 21, 16, 16);
    ctx.fillStyle = "#eef2f7"; ctx.font = `600 26px ${sans}`; ctx.textAlign = "left";
    ctx.fillText(r.names.join(" + "), 84, ty - 4, W - 112 - 330);
    ctx.textAlign = "right"; ctx.font = `800 32px ${sans}`;
    ctx.fillText(pct(r.share), W - 56 - 140, ty - 2);
    ctx.font = `700 24px ${sans}`;
    // neutral: the arrow says up or down (green and red would read as party colours)
    ctx.fillStyle = d == null || d >= 0 ? "#ffffff" : "#9aa7b8";
    ctx.fillText(d == null ? "nuevo" : `${d >= 0 ? "▲" : "▼"} ${pts(d)} p.`, W - 56, ty - 3);
    ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(56, ty + 8, barW, 9);
    ctx.fillStyle = r.colour; ctx.fillRect(56, ty + 8, barW * clamp(r.share), 9);
    if (old) { ctx.fillStyle = "rgba(255,255,255,0.8)"; ctx.fillRect(56 + barW * clamp(old) - 1.5, ty + 4, 3, 17); }
  }
  // turnout and count
  ty += 54;
  const t = agg.mCensus[i] ? agg.mVoters[i] / agg.mCensus[i] : null;
  ctx.textAlign = "left"; ctx.fillStyle = "#93a3b8"; ctx.font = `500 21px ${sans}`;
  ctx.fillText(`Escrutado ${pct(agg.mFrac[i], 0)} · participación ${pct(t)}` +
    (before?.turnout && t != null ? ` (${pts(t - before.turnout)} p.)` : "") + ` · ${clock(snap.time)} h · Puntos: respecto a 2023; marca blanca: % de 2023`, 56, ty, W - 112);
  if (ty > H - 60) console.warn("card image: the rows run past the footer", ty);
  paintFooter(ctx, W, H, snap);
  const slug = norm(m.n).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  download(cv, `${fileStem(snap)}-${slug}-${clock(snap.time).replace(":", "")}.png`);
}
/** A ranking as an image (1080×1350): its title, what it measures and up to 10 rows. */
function exportRank(sec) {
  if (!sec?.rows.length) return;
  const { cv, name } = inDark(() => makeRankImage(sec));
  download(cv, name);
}
function makeRankImage(sec) {
  const W = 1080, H = 1350, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d"), { snap } = state;
  const g = ctx.createRadialGradient(W * 0.7, H * 0.2, 0, W * 0.7, H * 0.2, H);
  g.addColorStop(0, THEME.sea1); g.addColorStop(1, THEME.sea0);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const y = paintStripe(ctx, W, snap);
  paintKicker(ctx, snap, 56, y + 70);
  ctx.textAlign = "left"; ctx.fillStyle = "#eef2f7";
  let size = 62;
  do { ctx.font = `700 ${size}px Georgia, serif`; size -= 3; } while (ctx.measureText(sec.title).width > W - 112 && size > 34);
  ctx.fillText(sec.title, 56, y + 150);
  ctx.fillStyle = "#93a3b8"; ctx.font = `500 23px ${sans}`;
  ctx.fillText(`${sec.sub} · ${pct(snap.progress)} escrutado, ${clock(snap.time)} h`, 56, y + 196, W - 112);
  const rows = sec.rows.slice(0, 10), top = y + 250, rowH = Math.min(96, (H - 90 - top) / rows.length);
  rows.forEach((r, k) => {
    const ry = top + k * rowH;
    ctx.fillStyle = k % 2 ? "rgba(255,255,255,0.025)" : "rgba(255,255,255,0.055)"; ctx.fillRect(40, ry, W - 80, rowH - 8);
    const mid = ry + (rowH - 8) / 2;
    ctx.textAlign = "right"; ctx.fillStyle = "#5d6e84"; ctx.font = `800 30px ${sans}`; ctx.fillText(String(k + 1), 100, mid + 11);
    ctx.textAlign = "left"; ctx.fillStyle = "#eef2f7"; ctx.font = `700 31px ${sans}`;
    ctx.fillText(r.name, 124, mid - 6, 520);
    ctx.fillStyle = "#93a3b8"; ctx.font = `500 19px ${sans}`; ctx.fillText(r.sub, 124, mid + 24, 560);
    // value on the right, with the colours before it
    ctx.textAlign = "right"; ctx.font = `800 ${r.value.length > 18 ? 24 : 32}px ${sans}`;
    ctx.fillStyle = r.tone === "down" ? "#9aa7b8" : "#ffffff"; // neutral, with an arrow (see the card)
    const value = r.tone === "up" ? `▲ ${r.value}` : r.tone === "down" ? `▼ ${r.value}` : r.value;
    const vw = Math.min(ctx.measureText(value).width, 330);
    ctx.fillText(value, W - 64, mid + 11, 330);
    r.colors.slice(0, 2).forEach((c, j, arr) => { ctx.fillStyle = c; ctx.fillRect(W - 64 - vw - 26 - (arr.length - 1 - j) * 22, mid - 8, 16, 16); });
  });
  paintFooter(ctx, W, H, snap);
  return { cv, name: `${fileStem(snap)}-${sec.id}-${clock(snap.time).replace(":", "")}.png` };
}

$("export-post").onclick = () => { closeMenu(); exportImage(1080, 1350); };
$("export-story").onclick = () => { closeMenu(); exportImage(1080, 1920); };
// «⬇ Imágenes»: a small menu (fixed, so the scrolling row of buttons of a phone does not cut it)
function closeMenu() { $("img-pop").hidden = true; $("img-menu").setAttribute("aria-expanded", "false"); }
$("img-menu").onclick = (e) => {
  e.stopPropagation();
  const pop = $("img-pop");
  if (!pop.hidden) return closeMenu();
  pop.hidden = false;
  $("img-menu").setAttribute("aria-expanded", "true");
  const r = $("img-menu").getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  pop.style.left = `${Math.max(8, Math.min(innerWidth - pw - 8, NARROW.matches ? r.left : r.right + 8))}px`;
  pop.style.top = `${NARROW.matches ? r.bottom + 6 : Math.min(innerHeight - ph - 8, r.top)}px`;
};
document.addEventListener("click", (e) => { if (!$("img-pop").hidden && !e.target.closest("#img-pop")) closeMenu(); });
$("thread-toggle").onclick = () => { closeMenu(); togglePanel("thread", true); };
// the logo: back to the start (Spain, no card, no panel, the winner's view), without reloading the page
$("home").onclick = (e) => {
  e.preventDefault();
  closeMenu();
  for (const k in PANELS) $(k).hidden = true;
  $("search").value = ""; $("search-results").hidden = true;
  if (state.mode !== "winner") setMode("winner");
  select(-1);
  map.reset();
  history.replaceState(null, "", location.pathname + location.search);
};

// ------------------------------------------------------------------------------------------------- people on the site
//
// The corner of the ticker: how many people are on the site now (Plausible's visitors of the last 5 minutes) next to
// the X account. It reads the public figure of the Plausible dashboard (needs «Make stats publicly available» in its
// settings): until then, or if it fails, the figure is simply not shown. Only on the public site (no local noise).

const PUBLIC = !/^(localhost|127\.|\[::1\])/.test(location.hostname);
async function visitors() {
  try {
    const r = await fetch("https://plausible.io/api/stats/quevotamipueblo.com/current-visitors", { cache: "no-store" });
    const n = r.ok ? +(await r.text()) : NaN;
    const box = $("visitors");
    // a handful of people reads as an empty room: the figure only shows from 50 up
    if (!(n >= 50) && !params.has("visitantes")) { box.hidden = true; return; }
    const b = box.querySelector("b"), was = b._v;
    tween(b, n, (x) => nf.format(Math.round(x)), 1200);
    box.querySelector("span").textContent = n === 1 ? "visitante" : "visitantes";
    box.hidden = false;
    if (was != null && was !== n) { b.classList.remove("tick"); void b.offsetWidth; b.classList.add("tick"); }
  } catch { $("visitors").hidden = true; }
}
if ((PUBLIC || params.has("visitantes")) && !SIM) { visitors(); setInterval(visitors, 30_000); }

// ------------------------------------------------------------------------------------------------- light mode
//
// For the press and for printing: a light map and light panels (?claro, or the ◐ button; remembered). The images
// are always painted dark (the brand's look, and their texts are designed on it).

const DARK = Object.fromEntries(Object.entries(THEME).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
const LIGHT = { sea0: "#d9e1ea", sea1: "#f3f6f9", neighbour: "#e4e9ef", neighbourLine: "#c3cdd8", neighbourText: "rgba(70,86,108,0.55)",
  empty: [214, 220, 228], muniLine: "rgba(255,255,255,0.55)", prov: "rgba(40,56,78,0.32)", comm: "rgba(28,42,62,0.68)",
  coast: "rgba(50,72,100,0.55)", inset: "#e8edf2", insetLine: "#c3cdd8", label: "#0b1420", labelMinor: "#223042",
  halo: "rgba(255,255,255,0.92)", grid: "rgba(50,80,120,0.07)", glow: [80, 120, 170], shadow: "rgba(20,40,70,0.16)",
  provText: [50, 66, 88], dot: "#0b1420" };
let lightOn = false;
function themeValues(t) { for (const k in t) if (Array.isArray(t[k])) THEME[k].splice(0, t[k].length, ...t[k]); else THEME[k] = t[k]; }
function applyTheme(light, save = true) {
  lightOn = light;
  themeValues(light ? LIGHT : DARK);
  TURNOUT.ramp = light ? TURNOUT_LIGHT : TURNOUT_DARK;
  document.body.classList.toggle("light", light);
  document.querySelector('meta[name="theme-color"]').content = light ? "#f3f6f9" : "#08111c";
  $("theme-toggle").setAttribute("aria-pressed", String(light));
  $("theme-toggle").title = light ? "Volver al modo oscuro" : "Modo claro (prensa e impresión)";
  if (save) localStorage.setItem("qvmp-theme", light ? "light" : "dark");
  if (state.agg) { map.setColors(colors(), 0); syncLayers(); renderLegend(); SX.recolor(); } else map.draw();
}
/** Run fn with the dark theme (the images), then back to the light one if it was on. */
function inDark(fn) {
  if (!lightOn) return fn();
  const keep = { shown: map.shown, compare: map.compare };
  themeValues(DARK); TURNOUT.ramp = TURNOUT_DARK;
  map.shown = colors().map((c) => c || BASE);
  if (map.compare) map.compare = { ...map.compare, colors: colors2023().map((c) => c || BASE) };
  try { return fn(); } finally { themeValues(LIGHT); TURNOUT.ramp = TURNOUT_LIGHT; Object.assign(map, keep); }
}
$("theme-toggle").onclick = () => applyTheme(!lightOn);
if (params.has("claro") || params.has("light") || (!params.has("oscuro") && localStorage.getItem("qvmp-theme") === "light")) applyTheme(true, false);

// ------------------------------------------------------------------------------------------------- town and country
//
// The vote by the size of the municipality (its population): under 1,000, 1,000 to 10,000, 10,000 to 100,000 and over
// 100,000 inhabitants. Counted votes only, by space, with the change from 2023 in the same municipalities. No reading
// of it: the figures.

const SIZES = [{ max: 1000, n: "Menos de 1.000 hab.", s: "< 1.000" }, { max: 10000, n: "De 1.000 a 10.000 hab.", s: "1.000–10.000" },
  { max: 100000, n: "De 10.000 a 100.000 hab.", s: "10.000–100.000" }, { max: Infinity, n: "Más de 100.000 hab.", s: "> 100.000" }];
const SIZE_OF = geo.munis.map((m) => SIZES.findIndex((s) => m.pop < s.max));
const BASE_SPACE = base.parties.map((p) => space(p.n, 2023));
/** The vote of groups of municipalities (by size; «Edad y voto»: by age), by space, with 2023 in the same ones. */
function sizeData(groups = SIZES, groupOf = (i) => SIZE_OF[i]) {
  const { agg, snap } = state, P = agg.P, sp26 = snap.parties.map((p) => space(p.n, YEAR));
  const B = groups.map((s) => ({ ...s, munis: 0, counted: 0, valid: 0, voters: 0, census: 0, sp: new Map(), valid23: 0, sp23: new Map() }));
  geo.munis.forEach((m, i) => {
    const g = groupOf(i);
    if (g == null || g < 0) return;
    const b = B[g];
    b.munis++;
    if (agg.mWin[i] < 0) return;
    b.counted++; b.valid += agg.mValid[i]; b.voters += agg.mVoters[i]; b.census += agg.mCensus[i];
    for (let p = 0; p < P; p++) { const v = agg.mv[i * P + p]; if (v) b.sp.set(sp26[p], (b.sp.get(sp26[p]) || 0) + v); }
    const r = base.munis[m.c];
    if (r) { let c = r[1]; for (const k in r[3]) { c += r[3][k]; b.sp23.set(BASE_SPACE[+k], (b.sp23.get(BASE_SPACE[+k]) || 0) + r[3][k]); } b.valid23 += c; }
  });
  const tot = new Map();
  B.forEach((b) => b.sp.forEach((v, k) => tot.set(k, (tot.get(k) || 0) + v)));
  const top = [...tot.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => id);
  const info = new Map(top.map((id) => {
    const ps = snap.parties.map((p, k) => ({ p, v: agg.nat[k], id: sp26[k] })).filter((x) => x.id === id).sort((a, b) => b.v - a.v);
    return [id, { n: ps.length > 1 ? SPACE_LABEL[id] || ps.map((x) => x.p.n).join(" + ") : ps[0].p.n, c: ps[0].p.c }];
  }));
  const share = (b, id) => (b.valid ? (b.sp.get(id) || 0) / b.valid : null);
  const share23 = (b, id) => (EXISTED.has(id) && b.valid23 ? (b.sp23.get(id) || 0) / b.valid23 : null);
  return { B, top, info, share, share23, natCensus: agg.natCensus };
}
function renderSize() {
  if (!state.agg?.natValid) { $("size-body").innerHTML = `<p class="rk-empty">Aún no hay votos escrutados.</p>`; return; }
  renderGroups("size", sizeData(), `Votos escrutados según la población del municipio (padrón). Debajo, la diferencia en puntos con 2023 en los mismos
      municipios, por espacios. ${SPACES_NOTE}`, makeSizeImage);
}
/** A panel of groups of municipalities: a bar per group and the table of the main spaces (Campo y ciudad, Edad). */
function renderGroups(id, d, source, image) {
  const cell = (b, id) => {
    const s = d.share(b, id), o = d.share23(b, id);
    if (s == null) return `<td class="num">–</td>`;
    return `<td class="num"><b>${pct(s)}</b><span class="${o == null ? "new" : s - o >= 0 ? "up" : "down"}">${o == null ? "nuevo" : pts(s - o)}</span></td>`;
  };
  $(`${id}-body`).innerHTML = d.B.map((b) => {
    const segs = d.top.map((id) => ({ id, s: d.share(b, id) || 0 }));
    return `<div class="sz"><div class="sz-h"><b>${b.n}</b><span>${b.sub ? `${b.sub} · ` : ""}${nf.format(b.counted)} de ${nf.format(b.munis)} municipios · ${d.natCensus ? pct(b.census / d.natCensus, 0) : "–"} del censo escrutado</span></div>
      <div class="sz-bar">${segs.map((x) => `<i style="width:${x.s * 100}%;background:${d.info.get(x.id).c}" title="${d.info.get(x.id).n}: ${pct(x.s)}"></i>`).join("")}</div></div>`;
  }).join("") +
    `<table class="parties sz-t"><thead><tr><th></th>${d.B.map((b) => `<th class="num">${b.s}</th>`).join("")}</tr></thead><tbody>` +
    d.top.map((id) => `<tr><td><i style="background:${d.info.get(id).c}"></i> ${d.info.get(id).n}</td>${d.B.map((b) => cell(b, id)).join("")}</tr>`).join("") +
    `</tbody></table><div class="pact-tools"><button id="${id}-image">⬇ Imagen</button></div>
    <p class="source">${source}</p>`;
  $(`${id}-image`).onclick = () => { const { cv, name } = inDark(image); download(cv, name); };
}
/** Town and country as an image (1080×1350): for each of the main spaces, a bar per size of municipality. */
function makeSizeImage(d = sizeData(), o = { title: "Campo y ciudad", sub: "Voto según el tamaño del municipio", unit: " hab.",
  foot: "Marca blanca: el mismo espacio en 2023, en los mismos municipios. Tamaño: población del padrón.", file: "campo-y-ciudad" }) {
  const W = 1080, H = 1350, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d"), { snap } = state;
  const g = ctx.createRadialGradient(W * 0.7, H * 0.2, 0, W * 0.7, H * 0.2, H);
  g.addColorStop(0, THEME.sea1); g.addColorStop(1, THEME.sea0);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const y = paintStripe(ctx, W, snap);
  paintKicker(ctx, snap, 56, y + 70);
  ctx.textAlign = "left"; ctx.fillStyle = "#eef2f7"; ctx.font = `700 60px Georgia, serif`;
  ctx.fillText(o.title, 56, y + 150);
  ctx.fillStyle = "#93a3b8"; ctx.font = `500 23px ${sans}`;
  ctx.fillText(`${o.sub} · ${pct(snap.progress)} escrutado, ${clock(snap.time)} h`, 56, y + 196, W - 112);
  const spaces = d.top.slice(0, 5), top = y + 250, blockH = (H - 100 - top) / spaces.length;
  const max = Math.max(0.05, ...spaces.flatMap((id) => d.B.map((b) => d.share(b, id) || 0)));
  const barX = 290, barW = W - 56 - barX - 210;
  spaces.forEach((id, k) => {
    const by = top + k * blockH, inf = d.info.get(id), rowH = (blockH - 44) / 4;
    ctx.fillStyle = inf.c; ctx.fillRect(56, by + 6, 18, 18);
    ctx.fillStyle = "#ffffff"; ctx.font = `800 28px ${sans}`; ctx.textAlign = "left"; ctx.fillText(inf.n, 86, by + 24, W - 150);
    d.B.forEach((b, j) => {
      const ry = by + 40 + j * rowH, s = d.share(b, id), o = d.share23(b, id);
      ctx.fillStyle = "#93a3b8"; ctx.font = `600 19px ${sans}`; ctx.textAlign = "right"; ctx.fillText(b.s + o.unit, barX - 16, ry + rowH / 2 + 6);
      ctx.fillStyle = "rgba(255,255,255,0.06)"; ctx.fillRect(barX, ry + 4, barW, rowH - 8);
      ctx.fillStyle = inf.c; ctx.fillRect(barX, ry + 4, barW * ((s || 0) / max), rowH - 8);
      if (o != null) { ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.fillRect(barX + barW * Math.min(1, o / max) - 1.5, ry, 3, rowH); }
      ctx.textAlign = "left"; ctx.fillStyle = "#ffffff"; ctx.font = `800 22px ${sans}`;
      ctx.fillText(s == null ? "–" : pct(s), barX + barW + 14, ry + rowH / 2 + 7);
      if (s != null) {
        ctx.fillStyle = o == null || s - o >= 0 ? "#eef2f7" : "#9aa7b8"; ctx.font = `600 17px ${sans}`;
        ctx.fillText(o == null ? "nuevo" : `${s - o >= 0 ? "▲" : "▼"} ${pts(s - o)}`, barX + barW + 108, ry + rowH / 2 + 7);
      }
    });
  });
  ctx.textAlign = "left"; ctx.fillStyle = "#5d6e84"; ctx.font = `400 18px ${sans}`;
  ctx.fillText(o.foot, 56, H - 66, W - 112);
  paintFooter(ctx, W, H, snap);
  return { cv, name: `${fileStem(snap)}-${o.file}-${clock(snap.time).replace(":", "")}.png` };
}

// ------------------------------------------------------------------------------------------------- age and vote
//
// «Edad y voto»: the municipalities in five groups with the same valid votes, from the youngest to the most aged (share
// of people aged 65 or more, INE: data/edad.json, tools/ine_edad.py --web). A comparison of municipalities, not of
// people: nobody publishes the vote by age (the panel says so).

const dec = (x, d = 1) => x.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
let AGE = null; // {fecha, fuente, m: {code: [‰ aged 65+, ‰ aged 18-29, mean age × 10, people]}}
async function loadAge() {
  if (!AGE) AGE = await fetch("data/edad.json").then((r) => r.json());
  return AGE;
}
function ageData() {
  const { agg } = state, order = [];
  geo.munis.forEach((m, i) => { if (agg.mWin[i] >= 0 && AGE.m[m.c]) order.push(i); });
  order.sort((a, b) => AGE.m[geo.munis[a].c][0] - AGE.m[geo.munis[b].c][0]);
  const total = order.reduce((t, i) => t + agg.mValid[i], 0), of = new Int8Array(geo.munis.length).fill(-1);
  let acc = 0;
  for (const i of order) { of[i] = Math.min(4, Math.floor((acc / total) * 5)); acc += agg.mValid[i]; }
  const G = ["Los más jóvenes", "2.º grupo", "3.er grupo", "4.º grupo", "Los más envejecidos"].map((n, k) => ({ n, s: `${k + 1}.º`, o65: 0, pop: 0 }));
  for (const i of order) { const a = AGE.m[geo.munis[i].c], g = G[of[i]]; g.o65 += a[0] * a[3]; g.pop += a[3]; }
  G.forEach((g) => { g.sub = `${dec(g.o65 / g.pop / 10)} % de 65 años o más`; g.s = `${dec(g.o65 / g.pop / 10, 0)} % ≥65`; });
  return sizeData(G, (i) => of[i]);
}
async function renderAge() {
  if (!state.agg?.natValid) { $("age-body").innerHTML = `<p class="rk-empty">Aún no hay votos escrutados.</p>`; return; }
  $("age-body").innerHTML = `<p class="rk-empty">Cargando los datos del INE…</p>`;
  try { await loadAge(); } catch { $("age-body").innerHTML = `<p class="rk-empty">No se han podido cargar los datos de edad.</p>`; return; }
  renderGroups("age", ageData(), `Los municipios ordenados por su porcentaje de habitantes de 65 años o más (${AGE.fuente}, ${AGE.fecha}) y
    repartidos en cinco grupos con los mismos votos válidos. Debajo, la diferencia con 2023 en los mismos municipios. ${SPACES_NOTE}`,
    () => makeSizeImage(ageData(), { title: "Edad y voto", sub: "Municipios según su % de mayores de 65", unit: "",
      foot: "Marca blanca: 2023. Comparación entre municipios, no entre personas. Edad: INE.", file: "edad-y-voto" }));
}
$("age-close").onclick = () => togglePanel("age", false);
$("age-toggle").onclick = () => togglePanel("age");
$("size-toggle").onclick = () => togglePanel("size");
$("size-close").onclick = () => togglePanel("size", false);

// ------------------------------------------------------------------------------------------------- thread for social media
//
// Four to six images with a short text each, to publish a thread by hand (X, Threads, Bluesky…): Spain, the changes,
// the cities that turn, town and country, a community and the map by votes. Nothing is published from here; the
// texts are editable drafts with figures only.

function threadItems() {
  const { snap, agg } = state, fake = fakeLabel(snap), url = shareLink(-1).replace(/#$/, "");
  const head = fake ? `[${fake}: datos no reales] ` : "";
  const list = ranked().filter((p) => p.seats > 0).slice(0, 5);
  const items = [];
  items.push({ id: "espana", title: "España, municipio a municipio", make: () => makeMapImage(1080, 1350, { mode: "winner" }),
    text: `${head}Elecciones generales del 29-N: ${pct(snap.progress)} escrutado (${clock(snap.time)} h).\n\n` +
      list.map((p) => `${p.n}: ${p.seats} escaños (${pct(p.votes / agg.natValid)})`).join("\n") + `\n\nEl mapa de los 8.132 municipios 👇\n${url}` });
  const { n, flows } = changes();
  if (n) items.push({ id: "cambios", title: "Municipios que cambian", make: () => makeMapImage(1080, 1350, { mode: "change" }),
    text: `${head}${nf.format(n)} municipios cambian de partido ganador respecto a 2023.` +
      (flows[0] ? ` El cambio más repetido: ${flows[0].from} → ${flows[0].to} (${nf.format(flows[0].n)}).` : "") });
  const sec = rankings().sections.find((s) => s.id === "change");
  if (sec?.rows.length) items.push({ id: "ciudades", title: "Ciudades que cambian de color", make: () => makeRankImage(sec),
    text: `${head}Los municipios más poblados que cambian de ganador:\n` + sec.rows.slice(0, 4).map((r) => `· ${r.name}: ${r.value}`).join("\n") });
  if (agg.natValid) {
    const d = sizeData(), a = d.top[0], b = d.top[1], small = d.B[0], big = d.B[3];
    const line = (id) => d.share(small, id) != null && d.share(big, id) != null
      ? `${d.info.get(id).n}: ${pct(d.share(small, id))} en los municipios de menos de 1.000 habitantes y ${pct(d.share(big, id))} en los de más de 100.000.` : "";
    items.push({ id: "campo", title: "Campo y ciudad", make: makeSizeImage, text: `${head}Campo y ciudad (votos escrutados):\n${[line(a), b ? line(b) : ""].filter(Boolean).join("\n")}` });
  }
  const k = state.threadComm ?? (state.selected >= 0 ? geo.provinces[geo.munis[state.selected].p]?.k : hotCommunity()?.k);
  if (k != null && communityBounds[k]) {
    state.threadComm = k;
    const inC = geo.munis.map((m, i) => i).filter((i) => geo.provinces[geo.munis[i].p]?.k == k);
    const wins = new Map();
    inC.forEach((i) => agg.mWin[i] >= 0 && wins.set(agg.mWin[i], (wins.get(agg.mWin[i]) || 0) + 1));
    const best = [...wins.entries()].sort((x, y) => y[1] - x[1])[0], counted = [...wins.values()].reduce((x, y) => x + y, 0);
    items.push({ id: "comunidad", title: geo.communities[k], select: true,
      make: () => makeMapImage(1080, 1350, { mode: "winner", bounds: communityBounds[k], title: geo.communities[k] }),
      text: `${head}${geo.communities[k]}: ` + (best ? `${snap.parties[best[0]].n} gana en ${nf.format(best[1])} de los ${nf.format(counted)} municipios escrutados.` : "aún sin municipios escrutados.") });
  }
  if (agg.natValid) items.push({ id: "votos", title: "El mapa por votos", make: () => makeMapImage(1080, 1350, { mode: "bubbles" }),
    text: `${head}El mismo mapa, por votos: un círculo por municipio, de área proporcional a sus votos y del color de su ganador. Así pesan las ciudades.` });
  return items.slice(0, 6);
}
function renderThread() {
  if (!state.agg?.natValid) { $("thread-body").innerHTML = `<p class="rk-empty">Aún no hay votos escrutados.</p>`; return; }
  const items = threadItems();
  state.threadItems = items;
  $("thread-stale").hidden = true;
  const comms = Object.entries(geo.communities).filter(([k]) => communityBounds[k]).sort((a, b) => a[1].localeCompare(b[1], "es"));
  $("thread-body").innerHTML = `<p class="rank-note">Datos de las ${clock(state.snap.time)} h · ${pct(state.snap.progress)} escrutado. Revisa cada texto antes de publicarlo.</p>
    <div class="pact-tools"><button id="thread-all">⬇ Todas las imágenes (${items.length})</button></div>` +
    items.map((it, k) => `<section class="th" data-k="${k}"><div class="th-n">${k + 1}/${items.length}</div><div class="th-img"></div>
      <div class="th-m"><b>${it.title}</b>${it.select ? `<select class="th-comm" aria-label="Comunidad">${comms.map(([c, n]) => `<option value="${c}" ${c == state.threadComm ? "selected" : ""}>${n}</option>`).join("")}</select>` : ""}
      <textarea rows="5" aria-label="Texto ${k + 1}">${it.text}</textarea>
      <div class="pact-tools"><button data-copy="${k}">Copiar texto</button><button data-img="${k}">⬇ Imagen</button></div></div></section>`).join("");
  // the images: painted one by one after the panel shows (a frame each), as thumbnails
  items.forEach((it, k) => setTimeout(() => {
    const box = $("thread-body").querySelector(`.th[data-k="${k}"] .th-img`);
    if (!box || state.threadItems !== items) return;
    const out = inDark(it.make);
    it.out = out;
    box.append(out.cv);
  }, 30 + k * 60));
  const get = (k) => (items[k].out ??= inDark(items[k].make));
  $("thread-body").querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => {
    const text = b.closest(".th").querySelector("textarea").value;
    try { await navigator.clipboard.writeText(text); toast("Texto copiado"); } catch { prompt("Copia el texto:", text); }
  }));
  $("thread-body").querySelectorAll("[data-img]").forEach((b) => (b.onclick = () => { const o = get(+b.dataset.img); download(o.cv, `${+b.dataset.img + 1}-${o.name}`); }));
  $("thread-all").onclick = () => items.forEach((_, k) => setTimeout(() => { const o = get(k); download(o.cv, `${k + 1}-${o.name}`); }, k * 400));
  $("thread-body").querySelector(".th-comm")?.addEventListener("change", (e) => { state.threadComm = e.target.value; renderThread(); });
}
$("thread-close").onclick = () => togglePanel("thread", false);
$("thread-stale").onclick = () => renderThread();

// ------------------------------------------------------------------------------------------------- kiosk and vertical
//
// ?kiosk: no controls; a tour in a loop (Spain → the community with most changes → the city of the moment), the
// view alternating between «Ganador» and «Cambios» (fixed with #v=…). ?vertical: a 9:16 layout for recording phones
// or OBS (in a landscape window, a 9:16 column in the middle). Both sign with the public address when it is known.

const KIOSK = params.has("kiosk"), VERTICAL = params.has("vertical");
const DWELL = clamp(+(params.get("dwell") || 9), 4, 60) * 1000; // seconds on each stop of the tour
if (KIOSK) { document.body.classList.add("kiosk"); state.noHash = true; }
if (VERTICAL) {
  document.body.classList.add("vertical");
  const size = () => {
    const u = document.body.clientWidth / 540; // designed at 540×960, scaled to the real width (1080×1920 in OBS)
    document.body.style.setProperty("--u", `${u}px`);
    map.ui = u;
  };
  size();
  addEventListener("resize", size);
  // the map between the header and the seats
  map.padding = () => {
    const o = document.body.getBoundingClientRect(), u = map.ui;
    const top = $("count").getBoundingClientRect().bottom - o.top, bottom = o.bottom - $("seats").getBoundingClientRect().top;
    return { left: 8 * u, right: 8 * u, top: top + 8 * u, bottom: bottom + 44 * u };
  };
  map.resize(); map.fit(); map.draw();
}
else if (KIOSK) {
  // the tour centres its zooms in the room the legend (left), the card (right, at a city) and the caption leave
  map.padding = () => (map.w < 900 ? null : { left: 215, right: state.selected >= 0 ? 370 : 30, top: 110,
    bottom: document.body.getBoundingClientRect().bottom - $("seats").getBoundingClientRect().top + 80 });
  map.fit();
}
if (KIOSK || VERTICAL) { $("site-mark").querySelector("span").textContent = SITE || BRAND_NAME; $("site-mark").hidden = false; }

// ------------------------------------------------------------------------------------------------- phones
//
// Below 900 px (style.css): the header and a scrolling row of buttons on top, the count inside the seats panel, the
// card as a bottom sheet. The heights of those panels vary (the stripe wraps, the parties fill rows), so they are
// measured: the row of buttons goes under the header and the map fits in the room left between top and bottom.

const NARROW = matchMedia("(max-width: 899px)");
function layoutNarrow() {
  const banner = $("sim-banner");
  document.documentElement.style.setProperty("--bh", `${banner.hidden ? 0 : banner.offsetHeight}px`);
  if (VERTICAL) return;
  const narrow = NARROW.matches, count = $("count"), top = document.querySelector(".top");
  if (narrow && count.parentElement !== $("seats")) $("seats").prepend(count);
  if (!narrow && count.parentElement !== top) top.append(count);
  $("views").style.top = narrow ? `${top.getBoundingClientRect().bottom + 8}px` : "";
  // a dark band behind the header, so it reads over a zoomed map (phones: down to the row of buttons)
  document.documentElement.style.setProperty("--top-h", `${(narrow ? $("views") : document.querySelector(".brand")).getBoundingClientRect().bottom + (narrow ? 14 : 30)}px`);
  // the folded legend sits right above the bottom panel
  document.documentElement.style.setProperty("--legend-b", `${innerHeight - document.querySelector(".bottom").getBoundingClientRect().top + 8}px`);
}
if (!VERTICAL && !KIOSK) {
  map.padding = () => {
    const bottomTop = document.querySelector(".bottom").getBoundingClientRect().top;
    if (!NARROW.matches) {
      // wide: the views on the left, the legend (or the card) on the right, the seats below
      const side = [$("card"), $("legend")].map((e) => e.getBoundingClientRect()).find((r) => r.width > 0);
      return { left: $("views").getBoundingClientRect().right + 16, right: side ? innerWidth - side.left + 16 : 30,
        top: 96, bottom: Math.max(60, map.h - $("seats").getBoundingClientRect().top + 10) };
    }
    let bottom = Math.min(bottomTop, $("legend").getBoundingClientRect().top || bottomTop);
    // the card is a sheet at the bottom: its height, not its box (which slides while it enters or is dragged)
    if (!$("card").hidden) bottom = Math.min(bottom, map.h - $("card").offsetHeight);
    return { left: 8, right: 8, top: $("views").getBoundingClientRect().bottom + 6, bottom: Math.max(40, map.h - bottom + 6) };
  };
}
const relayout = () => {
  layoutNarrow();
  placePanels();
  if (map.place.zoom < 1.05) { map.fit(); map.draw(); } // a zoomed view stays where the user left it
};
// + − and «all of Spain» (style.css shows them on phones: not everyone knows the pinch, and one hand is enough)
$("zoom-in").onclick = () => map.zoomBy(2);
$("zoom-out").onclick = () => map.zoomBy(0.5);
$("zoom-reset").onclick = () => map.reset();

// phones: the card is a sheet. Swiped down it closes (from all open: it folds first); swiped up it opens all the way.
// Inside, the content scrolls as usual: the sheet only follows the finger from the top of its content.
(() => {
  const card = $("card");
  let t = null;
  const settle = (fn) => {
    card.style.transition = "transform .2s ease";
    fn();
    setTimeout(() => { card.style.transition = ""; }, 220);
  };
  card.addEventListener("touchstart", (e) => {
    t = NARROW.matches && !VERTICAL && !KIOSK && e.touches.length === 1
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dy: 0, mode: null } : null;
  }, { passive: true });
  card.addEventListener("touchmove", (e) => {
    if (!t) return;
    const dy = e.touches[0].clientY - t.y, dx = e.touches[0].clientX - t.x;
    if (!t.mode) {
      if (Math.hypot(dx, dy) < 8) return;
      const top = card.scrollTop <= 0, vertical = Math.abs(dy) > Math.abs(dx);
      t.mode = vertical && top && dy > 0 ? "down" : vertical && top && dy < 0 && !card.classList.contains("full") ? "up" : "scroll";
    }
    if (t.mode === "scroll") return;
    e.preventDefault();
    t.dy = dy;
    card.style.transform = t.mode === "down" ? `translateY(${dy}px)` : "";
  }, { passive: false });
  const release = () => {
    if (!t) return;
    const { mode, dy } = t;
    t = null;
    if (mode === "up") { if (dy < -30) card.classList.add("full"); return; }
    if (mode !== "down") return;
    if (card.classList.contains("full") && dy > 70 && dy < 260) {
      settle(() => { card.style.transform = ""; card.classList.remove("full"); });
    } else if (dy > 80) {
      settle(() => { card.style.transform = "translateY(100%)"; });
      setTimeout(() => { card.style.transform = ""; card.classList.remove("full"); select(-1); }, 200);
    } else settle(() => { card.style.transform = ""; });
  };
  card.addEventListener("touchend", release);
  card.addEventListener("touchcancel", release);
})();

layoutNarrow();
const panelsObserver = new ResizeObserver(relayout);
for (const el of [$("sim-banner"), document.querySelector(".top"), document.querySelector(".bottom")]) panelsObserver.observe(el);
NARROW.addEventListener("change", relayout);

const communityBounds = (() => {
  const out = {};
  geo.munis.forEach((m) => {
    const k = geo.provinces[m.p]?.k;
    if (k == null) return;
    const b = (out[k] ??= [Infinity, Infinity, -Infinity, -Infinity]);
    b[0] = Math.min(b[0], m.b[0]); b[1] = Math.min(b[1], m.b[1]); b[2] = Math.max(b[2], m.b[2]); b[3] = Math.max(b[3], m.b[3]);
  });
  return out;
})();
const tour = { k: 0, loop: 0, timer: 0, lastCity: -1, lastComm: null, fixedMode: false };

function caption(kicker, html) {
  $("kiosk-caption").innerHTML = `<small>${kicker}</small><b>${html}</b>`;
  $("kiosk-caption").hidden = false;
}
/** The community with most municipalities changing winner (else, in turn, those with votes counted). */
function hotCommunity() {
  const n = {}, counted = {};
  geo.munis.forEach((m, i) => {
    const k = geo.provinces[m.p]?.k, now = state.win26[i], before = prev[i];
    if (k == null || !now) return;
    counted[k] = (counted[k] || 0) + 1;
    if (before && now.id !== before.win) n[k] = (n[k] || 0) + 1;
  });
  const hot = Object.entries(n).sort((a, b) => b[1] - a[1]).find(([k]) => k !== tour.lastComm) || Object.entries(n)[0];
  if (hot) return { k: hot[0], changes: hot[1] };
  const keys = Object.keys(counted);
  return keys.length ? { k: keys[tour.loop % keys.length], changes: 0 } : null;
}
/** The biggest municipality of the latest batch counted to 100 %, else a big one that changes winner, else in turn
 *  the biggest counted ones; never the same twice in a row. */
function cityOfTheMoment() {
  const { agg } = state;
  const pick = (list) => list.find((i) => i !== tour.lastCity && agg.mWin[i] >= 0);
  const fresh = pick(state.fresh || []);
  if (fresh != null) return fresh;
  const byPop = geo.munis.map((_, i) => i).filter((i) => agg.mWin[i] >= 0).sort((a, b) => geo.munis[b].pop - geo.munis[a].pop);
  const turned = pick(byPop.filter((i) => prev[i] && state.win26[i] && state.win26[i].id !== prev[i].win).slice(0, 15));
  if (turned != null) return turned;
  const top = byPop.slice(0, 20);
  return top.length ? top[(tour.loop * 7) % top.length] : -1;
}
function kioskNext() {
  clearTimeout(tour.timer);
  const step = tour.k++ % 3;
  if (!state.snap || !state.agg) { tour.timer = setTimeout(kioskNext, 2000); return; }
  const what = () => viewTitle().replace("vs 2023", "respecto a 2023");
  if (step === 0) {
    if (!tour.fixedMode) setMode(tour.loop % 2 ? "change" : "winner");
    tour.loop++;
    select(-1); map.reset();
    tour.say = () => {
      if (state.preview) return caption("Resultados del 29-N desde las 20:00", "Así votó España en 2023");
      const n = state.mode === "change" ? changes().n : 0;
      caption(what(), `España · ${pct(state.snap.progress)} escrutado` +
        (n ? ` · <span class="hl">${nf.format(n)} municipios cambian de ganador</span>` : ""));
    };
  } else if (step === 1) {
    const c = hotCommunity();
    if (!c) return kioskNext();
    tour.lastComm = c.k;
    select(-1); map.zoomToBounds(communityBounds[c.k], 0.9);
    tour.say = () => {
      const n = geo.munis.reduce((s, m, i) => s + (geo.provinces[m.p]?.k === c.k && state.win26[i] && prev[i] && state.win26[i].id !== prev[i].win), 0);
      caption(what(), geo.communities[c.k] + (n ? ` · <span class="hl">${nf.format(n)} municipios cambian de ganador</span>` : ""));
    };
  } else {
    const i = cityOfTheMoment();
    if (i < 0) return kioskNext();
    tour.lastCity = i;
    state.selected = i; map.selected = i;
    if (!VERTICAL) renderCard(i);
    map.zoomTo(geo.munis[i].b, 1400);
    tour.say = () => {
      const { agg, snap } = state, p = snap.parties[agg.mWin[i]], before = prev[i], now = state.win26[i];
      if (!p) return;
      const turn = before && now && now.id !== before.win ? ` · <span class="hl">antes ${before.winName}</span>` : "";
      caption(`${geo.munis[i].n} · ${provName(geo.munis[i])} · escrutado ${pct(agg.mFrac[i], 0)}`,
        `Gana <i style="background:${p.c}"></i>${p.n} ${pct(agg.mShare[i])}${turn}`);
    };
  }
  tour.say(); // and again with each new snapshot (render)
  tour.timer = setTimeout(kioskNext, DWELL);
}
function startKiosk() {
  tour.fixedMode = new URLSearchParams(location.hash.slice(1)).has("v");
  kioskNext();
}

// ------------------------------------------------------------------------------------------------- live / simulation

if (SIM) {
  document.body.classList.add("sim");
  $("sim-banner").hidden = false;
  $("sim-controls").hidden = false;
  map.fit(); // the simulation's banner and controls take some room
  $("badge").textContent = "Simulación";
  $("badge").className = "badge sim";
  $("source").textContent = "Simulación: votos ficticios generados al azar a partir de los resultados de 2023 por municipio " +
    "(Ministerio del Interior), con cambios aleatorios por partido y municipio y un ritmo de escrutinio realista. No es una encuesta ni una previsión.";
  let sim, step = 0, timer = null, playing = true;
  const slider = $("sim-slider");
  const show = (k, animate = true) => {
    step = k; slider.value = k;
    const snap = sim.frame(sim.steps[k]);
    $("sim-clock").textContent = clock(snap.time);
    render(snap, animate);
  };
  const tick = () => {
    clearTimeout(timer);
    if (!playing) return;
    timer = setTimeout(() => {
      if (step < sim.steps.length - 1) { show(step + 1); tick(); }
      else { playing = false; $("sim-play").textContent = "Repetir"; }
    }, +$("sim-speed").value);
  };
  const start = (seed) => {
    sim = makeSim(geo, base, seed, senado);
    state.seed = seed;
    slider.max = sim.steps.length - 1;
    state.lastFrac = null; state.ticker = [];
    playing = true; $("sim-play").textContent = "Pausa";
    show(0, false); tick();
  };
  $("sim-play").onclick = () => {
    if (!playing && step >= sim.steps.length - 1) { state.lastFrac = null; state.ticker = []; show(0, false); }
    playing = !playing;
    $("sim-play").textContent = playing ? "Pausa" : "Seguir";
    tick();
  };
  slider.addEventListener("input", () => { playing = false; $("sim-play").textContent = "Seguir"; show(+slider.value); });
  $("sim-new").onclick = () => start(Date.now());
  start(+(params.get("seed") || Date.now()));
  readHash();
  placePanels();
  if (KIOSK) startKiosk();
} else {
  $("badge").textContent = "En directo";
  $("badge").className = "badge live";
  const liveSource = (snap) => "Fuente: Ministerio del Interior, escrutinio provisional de las elecciones al Congreso por municipio " +
    "(sin el voto CERA). Escaños: reparto provisional del Ministerio" +
    (snap?.corr ? `, salvo lo que ya ha cambiado el escrutinio general. ${snap.corr.note}` : ".") +
    " Comparación con los resultados definitivos de 2023 " +
    "(Infoelectoral). " + SPACES_NOTE + " Límites municipales: IGN. Se actualiza sola si el Ministerio publica datos nuevos.";
  $("source").textContent = liveSource(null);
  // A small version.json first (its URL changes every 30 s, so a CDN can cache it for everybody), then live.json only
  // when it is new, at a URL keyed by its time (cacheable too). Without version.json, live.json every time.
  let last = null;
  const poll = async () => {
    try {
      let key = Date.now();
      // no-cache: the browser always asks again (the CDN answers from its copy of this 30-s URL)
      const v = await fetch(`data/version.json?t=${Math.floor(Date.now() / POLL_MS)}`, { cache: "no-cache" }).catch(() => null);
      if (v?.ok) {
        const ver = await v.json();
        state.checked = Date.now();
        showUpdated();
        if (ver.time === last) return;
        key = encodeURIComponent(ver.time);
      }
      const r = await fetch(`data/live.json?v=${key}`);
      if (r.ok) {
        const snap = await r.json();
        if (snap.time !== last) { render(snap, last !== null); last = snap.time; $("source").textContent = liveSource(snap); }
      }
    } catch (err) { console.warn("live.json", err); }
  };
  await poll();
  if (!state.snap) render({ mode: "live", time: new Date().toISOString(), progress: 0, parties: [], munis: {} }, false);
  readHash();
  placePanels();
  if (KIOSK) startKiosk();
  // once the count is over the page is an archive: it only looks for corrections every 10 minutes, not every 30 s
  const again = () => setTimeout(async () => { await poll(); again(); }, isFinal() ? 10 * 60e3 : POLL_MS);
  again();
}
