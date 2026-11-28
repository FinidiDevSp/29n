import { CAPITALS, MuniMap, THEME } from "./map.js?v=31542038df";
import { aggregate, hexToRgb, ideology, mix, prepare2023, space, SPACE_LABEL, spacesOf } from "./model.js?v=31542038df";
import { makeSim } from "./sim.js?v=31542038df";

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("es-ES");
const pct = (x, d = 1) => (x == null || !isFinite(x) ? "–" : `${(x * 100).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d })} %`);
const pts = (x) => (x == null || !isFinite(x) ? "" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toLocaleString("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}`);
const clock = (iso) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const POLL_MS = 30_000;
const BASE = THEME.empty;
const TURNOUT = { ramp: ["#132238", "#1d4e89", "#3b82c4", "#7fb3ff", "#e6f0ff"].map(hexToRgb), lo: 0.5, hi: 0.88 };
const SIM = new URLSearchParams(location.search).has("sim");
const params = new URLSearchParams(location.search);

const [geo, base] = await Promise.all([fetch("data/map.json?v=31542038df").then((r) => r.json()), fetch("data/base2023.json?v=31542038df").then((r) => r.json())]);
const prev = prepare2023(geo, base);
// the candidacies' year: a simulation and live.py --test-2023 (year: 2023) replay 2023's, the live map has 2026's
let YEAR = SIM ? 2023 : 2026;
const EXISTED = new Set(base.parties.map((p) => space(p.n, 2023))); // spaces that ran in 2023
const map = new MuniMap($("map"), geo);
const state = { mode: "winner", snap: null, agg: null, lastFrac: null, ticker: [], selected: -1 };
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

function colors() {
  const { agg, snap, mode } = state, P = agg.P, rgb = snap.parties.map((p) => hexToRgb(p.c));
  return geo.munis.map((m, i) => {
    const w = agg.mWin[i];
    if (w < 0) return null;
    if (mode === "turnout") return ramp(TURNOUT.ramp, (agg.mVoters[i] / agg.mCensus[i] - TURNOUT.lo) / (TURNOUT.hi - TURNOUT.lo));
    if (typeof mode === "number") return mix(BASE, rgb[mode], 0.08 + 0.92 * clamp(agg.mv[i * P + mode] / agg.mValid[i] / 0.6));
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
  state.snap = snap;
  if (party) {
    const k = snap.parties.findIndex((p) => p.n === party);
    if (k >= 0) state.mode = k; else markMode("winner");
  }
  state.agg = aggregate(geo, snap);
  YEAR = snap.mode === "sim" ? 2023 : snap.year || 2026;
  const { agg } = state;
  state.running = new Set(snap.parties.map((p) => space(p.n, YEAR)));
  state.win26 = geo.munis.map((_, i) => (agg.mWin[i] >= 0 ? spacesOf(agg, snap, i, YEAR)[0] || null : null));
  map.watermark = fakeLabel(snap);
  if (snap.test) { // a test snapshot (live.py --test-2023…) in the live page: say so, like the simulation
    $("sim-banner").textContent = `PRUEBA · ${snap.test} · no son resultados del 29-N`;
    $("sim-banner").hidden = false;
    $("badge").textContent = "Prueba"; $("badge").className = "badge sim";
    if (!document.body.classList.contains("sim")) { document.body.classList.add("sim"); map.fit(); }
  } else if (snap.mode === "live" && document.body.classList.contains("sim")) {
    $("sim-banner").hidden = true;
    $("badge").textContent = "En directo"; $("badge").className = "badge live";
    document.body.classList.remove("sim"); map.fit();
  }
  if (pendingMode) applyMode(pendingMode);
  map.setColors(colors(), animate ? 750 : 0);
  $("waiting").hidden = agg.natValid > 0 || snap.mode === "sim";
  $("progress-num").textContent = pct(snap.progress);
  $("progress-bar").style.width = `${(snap.progress * 100).toFixed(1)}%`;
  $("updated").textContent = clock(snap.time);
  $("turnout").textContent = agg.natCensus ? pct(agg.natVoters / agg.natCensus) : "–";
  updateTicker();
  renderSeats();
  renderLegend();
  fillPartySelect();
  if (state.selected >= 0) renderCard(state.selected);
  if (!$("drawer").hidden) renderDrawer();
  if (!$("rank").hidden) renderRank();
  if (!$("pact").hidden) renderPact();
  if (KIOSK) tour.say?.();
}

function ranked() {
  const { agg, snap } = state;
  return snap.parties.map((p, i) => ({ ...p, i, votes: agg.nat[i], seats: agg.seats[i] }))
    .filter((p) => p.votes > 0 || p.seats > 0).sort((a, b) => b.seats - a.seats || b.votes - a.votes);
}

function renderSeats() {
  const { agg } = state, list = ranked();
  const withSeats = list.filter((p) => p.seats > 0).sort((a, b) => ideology(a.n) - ideology(b.n));
  $("seats-bar").innerHTML = withSeats.map((p) => `<div class="seg" title="${p.n}: ${p.seats}" style="width:${(p.seats / 350) * 100}%;background:${p.c}"></div>`).join("") +
    `<div class="majority-mark"><span>176</span></div>`;
  $("seats-parties").innerHTML = list.slice(0, 9).map((p) => `<div class="sp"><i style="background:${p.c}"></i><span class="n">${p.n}</span>
      <span class="s">${p.seats || 0}</span><span class="p">${pct(p.votes / agg.natValid)}</span></div>`).join("") ||
    `<div class="sp"><span class="p">Sin votos escrutados todavía · mayoría absoluta: 176 escaños</span></div>`;
}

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

function renderLegend() {
  const { mode, agg, snap } = state;
  let html;
  if (mode === "turnout") {
    html = `<div class="title">Participación</div><div class="ramp" style="background:linear-gradient(90deg,${TURNOUT.ramp.map((c) => `rgb(${c})`).join(",")})"></div>
      <div class="ticks"><span>≤ ${pct(TURNOUT.lo, 0)}</span><span>≥ ${pct(TURNOUT.hi, 0)}</span></div>
      <div class="note">Votantes sobre el censo escrutado. España: <b>${agg.natCensus ? pct(agg.natVoters / agg.natCensus) : "–"}</b></div>`;
  } else if (typeof mode === "number") {
    const p = snap.parties[mode];
    html = `<div class="title">Voto a ${p.n}</div><div class="ramp" style="background:linear-gradient(90deg,rgb(${BASE}),${p.c})"></div>
      <div class="ticks"><span>0 %</span><span>≥ 60 %</span></div><div class="note">España: <b>${pct(agg.nat[mode] / agg.natValid)}</b></div>`;
  } else if (mode === "change") {
    const { n, flows } = changes();
    html = `<div class="title">Cambios respecto a 2023</div><div><span class="big">${nf.format(n)}</span> municipios cambian de ganador</div>
      <div class="note">${flows.slice(0, 5).map((f) => `<i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${f.fromC}"></i> ${f.from} → <i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${f.toC}"></i> ${f.to}: <b>${nf.format(f.n)}</b>`).join("<br>") || "Ninguno por ahora"}</div>
      <div class="note">En color, el nuevo ganador; apagados, los que repiten. ${SPACES_NOTE}</div>`;
  } else {
    const wins = new Map();
    agg.mWin.forEach((w) => w >= 0 && wins.set(w, (wins.get(w) || 0) + 1));
    const list = [...wins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    html = `<div class="title">Partido más votado</div><div class="chips">${list.map(([k, c]) => `<span class="chip"><i style="background:${snap.parties[k].c}"></i>${snap.parties[k].n} <span style="color:#7d8da2">${nf.format(c)}</span></span>`).join("") || "—"}</div>
      <div class="note">Más intenso, mayor % del ganador. Gris: sin escrutar. Número: municipios ganados.</div>`;
  }
  $("legend").innerHTML = html;
}

function fillPartySelect() {
  const sel = $("party-mode");
  const html = `<option value="">Voto a…</option>${ranked().slice(0, 12).map((p) => `<option value="${p.i}">Voto a ${p.n}</option>`).join("")}`;
  if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
  sel.value = typeof state.mode === "number" ? String(state.mode) : "";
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
    const turn = before && now && now.id !== before.win ? ` <span style="color:#ffd23f">(antes ${before.winName})</span>` : "";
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
  const { agg, snap } = state, P = agg.P, m = geo.munis[i], before = prev[i];
  const counted = agg.mWin[i] >= 0;
  let html = `<button class="close" id="card-close" aria-label="Cerrar">✕</button><h3>${m.n}</h3>
    <div class="meta">${provName(m)} · ${commName(m)} · ${nf.format(m.pop)} hab.</div>`;
  if (!counted) {
    html += `<div class="verdict">Aún sin escrutar.${before ? ` En 2023 ganó <b>${before.winName}</b> con el ${pct(before.share)}.` : ""}</div>`;
  } else {
    const w = snap.parties[agg.mWin[i]], now = state.win26[i];
    const same = before && now && now.id === before.win;
    html += `<div class="verdict">Gana <b style="color:${w.c}">${w.n}</b> con el ${pct(agg.mShare[i])}` +
      (before ? (same ? ` · repite como en 2023` : ` · <b style="color:#ffd23f">cambio</b>: en 2023 ganó ${before.winName}`) : "") + `</div>`;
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
      return `<div class="row"><span class="name"><i style="background:${s.colour}"></i>${label}</span><span class="v">${pct(s.share)}</span>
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
    html += `<div class="foot">Escrutado ${pct(agg.mFrac[i], 0)} · participación ${pct(t)}${before?.turnout && t != null ? ` (${pts(t - before.turnout)} puntos)` : ""}.
      Diferencias en puntos respecto a 2023; la marca blanca, el % de 2023.</div>`;
  }
  html += `<div class="share"><button id="card-share">🔗 Compartir enlace</button>` +
    `<button id="card-image" ${counted ? "" : 'disabled title="Cuando haya votos escrutados"'}>⬇ Imagen</button></div>`;
  $("card").innerHTML = html;
  $("card").hidden = false;
  $("card-close").onclick = () => select(-1);
  $("card-share").onclick = () => share(i);
  $("card-image").onclick = () => exportCard(i);
}

function select(i, zoom = false) {
  state.selected = i;
  map.selected = i;
  if (i < 0) { $("card").hidden = true; map.draw(); writeHash(); return; }
  renderCard(i);
  if (zoom) map.zoomTo(geo.munis[i].b);
  else map.draw();
  writeHash();
}

// ------------------------------------------------------------------------------------------------- drawer

const SEATS = (() => {
  const rows = 12, r0 = 0.36, radii = Array.from({ length: rows }, (_, i) => r0 + ((1 - r0) * i) / (rows - 1));
  const sum = radii.reduce((a, b) => a + b, 0), per = radii.map((r) => Math.round((350 * r) / sum));
  per[rows - 1] += 350 - per.reduce((a, b) => a + b, 0);
  const out = [];
  radii.forEach((r, i) => { for (let j = 0; j < per[i]; j++) { const a = Math.PI * (1 - j / (per[i] - 1)); out.push({ x: r * Math.cos(a), y: -r * Math.sin(a), a }); } });
  out.sort((p, q) => q.a - p.a);
  return { pts: out, dot: ((1 - r0) / (rows - 1)) * 0.42 };
})();

function renderDrawer() {
  const { agg } = state, list = ranked();
  const colors = [];
  for (const p of list.filter((p) => p.seats > 0).sort((a, b) => ideology(a.n) - ideology(b.n))) for (let k = 0; k < p.seats; k++) colors.push(p.c);
  $("hemicycle").innerHTML = SEATS.pts.map((p, k) => `<circle cx="${p.x.toFixed(4)}" cy="${p.y.toFixed(4)}" r="${SEATS.dot.toFixed(4)}" fill="${colors[k] || "#26313f"}"/>`).join("") +
    `<line x1="0" y1="-1.04" x2="0" y2="-0.3" stroke="#eef2f7" stroke-width="0.006" stroke-dasharray="0.02 0.015"/>`;
  $("seats-counted").textContent = colors.length;
  $("party-rows").innerHTML = list.slice(0, 16).map((p) => `<tr><td><i style="background:${p.c}"></i></td><td>${p.n}</td>
      <td class="num">${nf.format(Math.round(p.votes))}</td><td class="num">${pct(p.votes / agg.natValid)}</td><td class="num s">${p.seats || "–"}</td></tr>`).join("");
  const { n, flows } = changes();
  $("flows").innerHTML = `<h4>Municipios que cambian de ganador · ${nf.format(n)}</h4>` +
    flows.slice(0, 12).map((f) => `<div class="flow"><span><i style="background:${f.fromC}"></i>${f.from} → <i style="background:${f.toC}"></i>${f.to}</span><b>${nf.format(f.n)}</b></div>`).join("");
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
      rows: [...sw].sort((a, b) => a.d - b.d).filter((r) => r.d < 0).slice(0, 8).map(row) });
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
  $("rank-body").innerHTML = `<p class="rank-note"><b>${nf.format(counted)}</b> municipios escrutados al 100 %.</p>` + sections.map((s) => `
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
}
// the side panels: one at a time
const PANELS = { drawer: () => renderDrawer(), rank: () => renderRank(), pact: () => renderPact() };
function togglePanel(id, open = $(id).hidden) {
  for (const k in PANELS) $(k).hidden = k !== id || !open;
  if (open) PANELS[id]();
  writeHash();
}
$("detail-toggle").onclick = () => togglePanel("drawer");
$("rank-toggle").onclick = () => togglePanel("rank");
$("pact-toggle").onclick = () => togglePanel("pact");
$("rank-close").onclick = () => togglePanel("rank", false);
$("pact-close").onclick = () => togglePanel("pact", false);

// the legend right under the column of views (it grows with the tools)
function placeLegend() {
  if (KIOSK || innerWidth < 900) return;
  const top = $("views").getBoundingClientRect().bottom + 12;
  $("legend").style.top = `${top}px`;
  $("legend").style.maxHeight = `${Math.max(80, innerHeight - top - 200)}px`;
}
addEventListener("resize", placeLegend);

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
      Escaños: reparto provisional del momento.</p>`;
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
    $("pact-image").onclick = exportPact;
  }
}

/** The pact as an image (1080×1350): the sum in big, the bar against 176 and the parties. */
function exportPact() {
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
  ctx.font = `800 40px ${sans}`; ctx.fillStyle = ok ? "#5fd39b" : "#ffd23f"; ctx.fillText(verdict, 56, y + 600, W - 112);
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

// ------------------------------------------------------------------------------------------------- interaction

$("map").addEventListener("pointermove", (e) => {
  const tip = $("tooltip");
  if (e.buttons) { tip.hidden = true; return; }
  const i = map.hit(e.clientX, e.clientY);
  if (i !== map.hover) { map.hover = i; map.draw(); }
  if (i < 0 || !state.agg) { tip.hidden = true; return; }
  const { agg, snap } = state, m = geo.munis[i];
  const w = agg.mWin[i];
  tip.innerHTML = `<b>${m.n}</b> <span class="m">${provName(m)}</span><br>` +
    (w >= 0 ? `<span style="color:${snap.parties[w].c}">●</span> ${snap.parties[w].n} ${pct(agg.mShare[i])} <span class="m">· escrutado ${pct(agg.mFrac[i], 0)}</span>`
            : `<span class="m">Sin escrutar${prev[i] ? ` · 2023: ${prev[i].winName}` : ""}</span>`);
  tip.hidden = false;
  const o = document.body.getBoundingClientRect(); // the vertical layout is a column in the middle of the window
  tip.style.left = `${Math.min(e.clientX + 14, o.right - tip.offsetWidth - 8) - o.left}px`;
  tip.style.top = `${Math.min(e.clientY + 14, o.bottom - tip.offsetHeight - 8) - o.top}px`;
});
$("map").addEventListener("pointerleave", () => { $("tooltip").hidden = true; map.hover = -1; map.draw(); });
$("map").addEventListener("pick", (e) => select(map.hit(e.detail.x, e.detail.y)));

document.querySelectorAll(".views button[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("party-mode").addEventListener("change", (e) => e.target.value !== "" && setMode(+e.target.value));
function markMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".views button[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  $("party-mode").classList.toggle("on", typeof mode === "number");
}
function setMode(mode) {
  markMode(mode);
  if (state.snap) { map.setColors(colors(), 500); renderLegend(); fillPartySelect(); }
  writeHash();
}

// ------------------------------------------------------------------------------------------------- links
//
// The address keeps what is on screen, to share it: #m=28079 (a municipality: zoom and card), v=change|turnout|p:PP
// (the view; p: a party by its acronym) and z=zoom/x/y (the zoom and the centre, when no municipality is open).

const VIEWS = ["winner", "change", "turnout"];
let pendingMode = null; // a party from a link that has no votes yet
const modeKey = (mode) => (typeof mode === "number" ? `p:${state.snap.parties[mode].n}` : mode);
function applyMode(key) {
  pendingMode = null;
  if (VIEWS.includes(key)) return markMode(key);
  const k = key.startsWith("p:") ? state.snap.parties.findIndex((p) => p.n === key.slice(2)) : -1;
  if (k >= 0) markMode(k); else pendingMode = key;
}
function hashOf(i = state.selected) {
  const h = [];
  if (i >= 0) h.push(`m=${geo.munis[i].c}`);
  if (state.mode !== "winner" && state.snap) h.push(`v=${encodeURIComponent(modeKey(state.mode)).replace(/%3A/g, ":")}`);
  const pl = map.place;
  if (i < 0 && pl.zoom > 1.15) h.push(`z=${pl.zoom.toFixed(2)}/${Math.round(pl.cx)}/${Math.round(pl.cy)}`);
  if (!$("pact").hidden && state.pact.size) h.push(`pacto=${[...state.pact].map(encodeURIComponent).join(",")}`);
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
  if (i != null) select(i, true);
  else if (h.has("z")) {
    const [zoom, cx, cy] = h.get("z").split("/").map(Number);
    if ([zoom, cx, cy].every(isFinite)) map.place = { zoom: clamp(zoom, 0.7, 60), cx, cy };
  }
  if (state.snap) { map.setColors(colors(), 0); renderLegend(); fillPartySelect(); }
  if (h.has("pacto")) { state.pact = new Set(h.get("pacto").split(",").map(decodeURIComponent)); togglePanel("pact", true); }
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
async function share(i) {
  const m = geo.munis[i], url = shareLink(i), { agg, snap } = state, w = agg.mWin[i];
  const text = w >= 0 ? `${m.n}: gana ${snap.parties[w].n} con el ${pct(agg.mShare[i])} (escrutado ${pct(agg.mFrac[i], 0)})` +
    (fakeLabel(snap) ? ` · ${fakeLabel(snap)}, datos no reales` : "") : `${m.n} en el mapa del 29-N`;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ title: `29-N · ${m.n}`, text, url }); return; } catch (err) { if (err.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); toast("Enlace copiado"); }
  catch { prompt("Copia el enlace:", url); }
}

// search
const searchIndex = geo.munis.map((m, i) => ({ i, key: norm(m.n), pop: m.pop }));
let hits = [], hitAt = 0;
$("search").addEventListener("input", (e) => {
  const q = norm(e.target.value.trim());
  if (q.length < 2) { $("search-results").hidden = true; return; }
  hits = searchIndex.filter((s) => s.key.includes(q))
    .sort((a, b) => (b.key.startsWith(q) - a.key.startsWith(q)) || b.pop - a.pop).slice(0, 8);
  hitAt = 0;
  showHits();
});
function showHits() {
  const box = $("search-results");
  box.innerHTML = hits.map((h, k) => `<button data-i="${h.i}" class="${k === hitAt ? "on" : ""}">${geo.munis[h.i].n}<span>${provName(geo.munis[h.i])}</span></button>`).join("") ||
    `<button disabled>Sin resultados</button>`;
  box.hidden = false;
  box.querySelectorAll("button[data-i]").forEach((b) => b.onclick = () => choose(+b.dataset.i));
}
function choose(i) { $("search-results").hidden = true; $("search").value = geo.munis[i].n; select(i, true); }
$("search").addEventListener("keydown", (e) => {
  if ($("search-results").hidden || !hits.length) return;
  if (e.key === "ArrowDown") { hitAt = (hitAt + 1) % hits.length; showHits(); e.preventDefault(); }
  if (e.key === "ArrowUp") { hitAt = (hitAt - 1 + hits.length) % hits.length; showHits(); e.preventDefault(); }
  if (e.key === "Enter") choose(hits[hitAt].i);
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
  const k = fake || "● EN DIRECTO";
  ctx.fillText(k, x, y);
  const kw = ctx.measureText(k).width;
  ctx.fillStyle = "#93a3b8"; ctx.font = `600 20px ${sans}`;
  ctx.fillText("ELECCIONES GENERALES · 29 NOV 2026", x + kw + 24, y);
}
function paintFooter(ctx, W, H, snap) {
  ctx.textAlign = "left"; ctx.fillStyle = "#5d6e84"; ctx.font = `400 17px ${sans}`;
  ctx.fillText(snap.mode === "sim" ? "Simulación con datos ficticios a partir de los resultados de 2023. No es una previsión."
    : snap.test ? `Prueba: ${snap.test}. No son resultados del 29-N.`
    : "Fuente: Ministerio del Interior, escrutinio provisional. Elaboración propia.", 56, H - 26, SITE ? W - 112 - 300 : W - 112);
  if (SITE) {
    ctx.textAlign = "right"; ctx.fillStyle = "#c7d2df"; ctx.font = `700 19px ${sans}`;
    ctx.fillText(SITE, W - 56, H - 26);
  }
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
const viewTitle = () => state.mode === "turnout" ? "Participación" : state.mode === "change" ? "Municipios que cambian de ganador vs 2023"
  : typeof state.mode === "number" ? `Voto a ${state.snap.parties[state.mode].n}` : "Partido más votado en cada municipio";
const fileStem = (snap) => `29N-${fakeLabel(snap) ? (snap.mode === "sim" ? "simulacion" : "prueba") : "directo"}`;

function exportImage(W, H) {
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
  const keepSel = map.selected, keepHover = map.hover;
  map.hover = -1;
  ctx.beginPath(); ctx.rect(0, 0, W, fullH); ctx.clip();
  const v = map.fitView(W, mapTop - y + mapH, { left: 30, right: 30, top: mapTop - y, bottom: 0 });
  map.paint(ctx, W, fullH, v, { labels: true, focus: keepSel >= 0, ui: 1 });
  map.hover = keepHover;
  ctx.restore();
  // header
  paintKicker(ctx, snap, 56, y + 70);
  ctx.fillStyle = "#eef2f7"; ctx.font = `700 ${story ? 58 : 50}px Georgia, serif`;
  ctx.fillText("Así vota España", 56, y + (story ? 140 : 128));
  const what = viewTitle();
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
  ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(bx, by, bw, 30);
  for (const p of ranked().filter((p) => p.seats > 0).sort((a, b) => ideology(a.n) - ideology(b.n))) {
    const w = (p.seats / 350) * bw;
    ctx.fillStyle = p.c; ctx.fillRect(bx, by, Math.max(0, w - 1), 30);
    bx += w;
  }
  ctx.fillStyle = "#ffffff"; ctx.fillRect(56 + bw * (176 / 350) - 1, by - 8, 3, 46);
  ctx.fillStyle = "#93a3b8"; ctx.font = `700 15px ${sans}`; ctx.textAlign = "center"; ctx.fillText("176", 56 + bw * (176 / 350), by - 14);
  ctx.textAlign = "left";
  const top = ranked().slice(0, story ? 8 : 8);
  const cols = 4, cw = (W - 112) / cols;
  top.forEach((p, k) => {
    const x = 56 + (k % cols) * cw, yy = by + 82 + Math.floor(k / cols) * (story ? 96 : 76);
    ctx.fillStyle = p.c; ctx.fillRect(x, yy - 34, 14, 14);
    ctx.fillStyle = "#c7d2df"; ctx.font = `600 20px ${sans}`; ctx.fillText(p.n.slice(0, 14), x + 22, yy - 21);
    ctx.fillStyle = "#ffffff"; ctx.font = `800 ${story ? 44 : 38}px ${sans}`; ctx.fillText(String(p.seats || 0), x, yy + 18);
    const numW = ctx.measureText(String(p.seats || 0)).width; // measured in the big font, before switching
    ctx.fillStyle = "#93a3b8"; ctx.font = `500 19px ${sans}`;
    ctx.fillText(pct(p.votes / agg.natValid), x + numW + 10, yy + 16);
  });
  // stories: the municipalities each party wins, to fill the tall format
  if (story) {
    const wins = new Map();
    agg.mWin.forEach((w) => w >= 0 && wins.set(w, (wins.get(w) || 0) + 1));
    const list = [...wins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const total = list.reduce((s, [, n]) => s + n, 0) || 1;
    let ly = by + 82 + 2 * 96 + 40;
    ctx.fillStyle = "#eef2f7"; ctx.font = `700 30px Georgia, serif`; ctx.fillText("Municipios ganados", 56, ly);
    ly += 30;
    for (const [k, n] of list) {
      const p = snap.parties[k], w = ((W - 112 - 190) * n) / list[0][1];
      ctx.fillStyle = "#c7d2df"; ctx.font = `600 20px ${sans}`; ctx.fillText(p.n.slice(0, 12), 56, ly + 22);
      ctx.fillStyle = p.c; ctx.fillRect(56 + 150, ly + 4, w, 24);
      ctx.fillStyle = "#ffffff"; ctx.font = `700 20px ${sans}`; ctx.fillText(nf.format(n), 56 + 160 + w, ly + 23);
      ly += 40;
    }
    if (ly > H - 60) console.warn("stories: the municipalities block runs past the footer", ly);
  }
  paintFooter(ctx, W, H, snap);
  download(cv, `${fileStem(snap)}-${story ? "stories" : "post"}-${clock(snap.time).replace(":", "")}.png`);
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
  const keepHover = map.hover, keepSel = map.selected;
  map.hover = -1; map.selected = i;
  ctx.save(); ctx.translate(0, mapTop); ctx.beginPath(); ctx.rect(0, 0, W, mapH); ctx.clip();
  map.paint(ctx, W, mapH, view, { labels: true, focus: true, ui: 1 });
  ctx.restore();
  map.hover = keepHover; map.selected = keepSel;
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
  if (before && now && now.id !== before.win) { ctx.fillStyle = "#ffd23f"; ctx.fillText(`Cambia de color: en 2023 ganó ${before.winName}`, 56, ty, W - 112); }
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
    ctx.fillStyle = d == null ? "#ffd23f" : d >= 0 ? "#5fd39b" : "#ff7a85";
    ctx.fillText(d == null ? "nuevo" : `${pts(d)} p.`, W - 56, ty - 3);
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
    ctx.fillStyle = r.tone === "up" ? "#5fd39b" : r.tone === "down" ? "#ff7a85" : "#ffffff";
    const vw = Math.min(ctx.measureText(r.value).width, 330);
    ctx.fillText(r.value, W - 64, mid + 11, 330);
    r.colors.slice(0, 2).forEach((c, j, arr) => { ctx.fillStyle = c; ctx.fillRect(W - 64 - vw - 26 - (arr.length - 1 - j) * 22, mid - 8, 16, 16); });
  });
  paintFooter(ctx, W, H, snap);
  download(cv, `${fileStem(snap)}-${sec.id}-${clock(snap.time).replace(":", "")}.png`);
}

$("export-post").onclick = () => exportImage(1080, 1350);
$("export-story").onclick = () => exportImage(1080, 1920);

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
if ((KIOSK || VERTICAL) && SITE) { $("site-mark").textContent = SITE; $("site-mark").hidden = false; }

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
    sim = makeSim(geo, base, seed);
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
  placeLegend();
  if (KIOSK) startKiosk();
} else {
  $("badge").textContent = "En directo";
  $("badge").className = "badge live";
  $("source").textContent = "Fuente: Ministerio del Interior, escrutinio provisional de las elecciones al Congreso por municipio " +
    "(sin el voto CERA). Escaños: reparto provisional del Ministerio. Comparación con los resultados definitivos de 2023 " +
    "(Infoelectoral). " + SPACES_NOTE + " Límites municipales: IGN. Se actualiza cada 10 minutos.";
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
        if (ver.time === last) return;
        key = encodeURIComponent(ver.time);
      }
      const r = await fetch(`data/live.json?v=${key}`);
      if (r.ok) {
        const snap = await r.json();
        if (snap.time !== last) { render(snap, last !== null); last = snap.time; }
      }
    } catch (err) { console.warn("live.json", err); }
  };
  await poll();
  if (!state.snap) render({ mode: "live", time: new Date().toISOString(), progress: 0, parties: [], munis: {} }, false);
  readHash();
  placeLegend();
  if (KIOSK) startKiosk();
  setInterval(poll, POLL_MS);
}
