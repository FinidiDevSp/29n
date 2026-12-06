// The map of real municipalities on a canvas (dark «election night» theme): sea with a faint grid, neighbouring
// countries, the 8,132 municipalities coloured by the caller, a glow along the coast and a shadow under the land,
// province and community lines, Canary Islands inset, province names and city labels that appear with zoom without
// overlapping. Wheel zoom, drag pan, double click to reset.
//
// Effects (one animation loop, `animate`): the map rises from the sea in a wave from the centre (`reveal`), colours
// pour in municipality by municipality with a flash where something changed (`setColors` with `delay` and `flash`),
// rings spread from the municipalities that turn (`ripple`), the selected one glows and pulses. Three optional layers:
// a 2023 | 2026 curtain (`compare`), circles sized by votes (`bubbles`) and swing arrows (`arrows`). Effects only on the screen: the exported
// images paint the still map. `prefers-reduced-motion` turns them off.

export const THEME = {
  sea0: "#08111c", sea1: "#0f2133", neighbour: "#172230", neighbourLine: "#2a3a4c", neighbourText: "rgba(150,168,190,0.42)",
  empty: [38, 49, 64], muniLine: "rgba(6,10,16,0.42)", prov: "rgba(225,232,242,0.30)", comm: "rgba(235,240,248,0.62)",
  coast: "rgba(200,214,232,0.55)", inset: "#0c1a2a", insetLine: "#2b3d52", label: "#eef2f7", labelMinor: "#c9d3df",
  halo: "rgba(6,10,16,0.88)", grid: "rgba(140,170,205,0.05)", glow: [120, 165, 220], shadow: "rgba(0,0,0,0.45)",
  provText: [205, 218, 235], dot: "#ffffff",
};
// where the land rises from in the reveal: the sea (THEME.sea1, of the theme in use)
const seaRgb = () => { const n = parseInt(THEME.sea1.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// Provincial capitals (INE codes): always labelled.
export const CAPITALS = new Set(("01059 02003 03014 04013 05019 06015 07040 08019 09059 10037 11012 12040 13034 14021 15030 " +
  "16078 17079 18087 19130 20069 21041 22125 23050 24089 25120 26089 27028 28079 29067 30030 31201 32054 33044 34120 " +
  "35016 36038 37274 38038 39075 40194 41091 42173 43148 44216 45168 46250 47186 48020 49275 50297 51001 52001").split(" "));

const REDUCED = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const ease2 = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const ease3 = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const FONT = '"Inter","Segoe UI",system-ui,sans-serif';

function decode(enc, unit) {
  const a = new Float32Array(enc.length);
  let x = 0, y = 0;
  for (let i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; a[i] = x / unit; a[i + 1] = y / unit; }
  return a;
}
// The Canary Islands come from map.json at the bottom left, far from the mainland: moved (same scale) so the map of
// Spain fits bigger on the screen. Their municipalities, coast, boxes and label points move with them. Landscape:
// up, by the Gulf of Cádiz. Portrait (phones, where the width is what limits): under Andalusia, so the map is no wider
// than the mainland.
export const CANARY_SHIFT = { landscape: [100, -160], portrait: [470, 20] };
let CANARY = CANARY_SHIFT.landscape; // the one in use (chosen by the first map of a map.json)
const isCanary = (m) => m.p === "35" || m.p === "38";
let canaryBox = null; // their bounding box in map.json, before the shift: the coast rings inside it move too

function pathOf(rings, unit, closed = true, into = new Path2D(), shift = null) {
  for (const r of rings) {
    const a = decode(r, unit);
    let dx = 0, dy = 0;
    if (shift === true || (shift && shift(a))) [dx, dy] = CANARY;
    into.moveTo(a[0] + dx, a[1] + dy);
    for (let i = 2; i < a.length; i += 2) into.lineTo(a[i] + dx, a[i + 1] + dy);
    if (closed) into.closePath();
  }
  return into;
}
const inCanaryBox = (a) => {
  const [x0, y0, x1, y1] = canaryBox;
  for (let i = 0; i < a.length; i += 2) if (a[i] < x0 || a[i] > x1 || a[i + 1] < y0 || a[i + 1] > y1) return false;
  return true;
};

/** Move the Canary municipalities' boxes and label points, once per map.json (several maps can share it). */
function shiftCanaries(data, shift) {
  if (data.canaryBox) { canaryBox = data.canaryBox; CANARY = data.canaryShift; return; }
  const can = data.munis.filter(isCanary);
  canaryBox = data.canaryBox = [Math.min(...can.map((m) => m.b[0])) - 5, Math.min(...can.map((m) => m.b[1])) - 5,
                                Math.max(...can.map((m) => m.b[2])) + 5, Math.max(...can.map((m) => m.b[3])) + 5];
  CANARY = data.canaryShift = shift;
  const [dx, dy] = shift;
  for (const m of can) {
    m.b = [m.b[0] + dx, m.b[1] + dy, m.b[2] + dx, m.b[3] + dy];
    m.l = [m.l[0] + dx, m.l[1] + dy];
  }
}

const rgbCss = (c, a = 1) => (a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`);

export class MuniMap {
  /** `canary`: "landscape" (default) or "portrait", where the Canary Islands go (see CANARY_SHIFT). */
  constructor(canvas, data, { canary = "landscape" } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.data = data;
    const u = data.unit;
    this.n = data.munis.length;
    shiftCanaries(data, CANARY_SHIFT[canary] || CANARY_SHIFT.landscape);
    this.paths = data.munis.map((m) => pathOf(m.g, u, true, new Path2D(), isCanary(m)));
    this.allMunis = new Path2D();
    this.paths.forEach((p) => this.allMunis.addPath(p));
    this.shared = pathOf(data.shared, u);
    this.land = new Path2D(); // municipalities and shared land: the shadow under Spain
    this.land.addPath(this.allMunis); this.land.addPath(this.shared);
    this.lines = Object.fromEntries(Object.entries(data.lines).map(([k, v]) => [k, pathOf(v, u, false, new Path2D(), inCanaryBox)]));
    this.neighbours = data.neighbours.map((n) => ({ n: n.n, l: n.l, path: pathOf(n.g, u) }));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of data.munis) { x0 = Math.min(x0, m.b[0]); y0 = Math.min(y0, m.b[1]); x1 = Math.max(x1, m.b[2]); y1 = Math.max(y1, m.b[3]); }
    this.bounds = [x0, y0, x1, y1];
    // the countries around are drawn inside this rectangle (tools/export_map.py): the view never looks past it, so
    // their cut edges never show, however far one zooms out or drags
    this.window = data.window || null;
    // the Canary inset frame around the islands
    const can = data.munis.filter((m) => m.p === "35" || m.p === "38");
    const pad = 22;
    this.inset = [Math.min(...can.map((m) => m.b[0])) - pad, Math.min(...can.map((m) => m.b[1])) - pad,
                  Math.max(...can.map((m) => m.b[2])) + pad, Math.max(...can.map((m) => m.b[3])) + pad];
    // hit index: 25 km buckets of bounding boxes
    this.cell = 25;
    this.index = new Map();
    data.munis.forEach((m, i) => {
      for (let gx = Math.floor(m.b[0] / this.cell); gx <= Math.floor(m.b[2] / this.cell); gx++)
        for (let gy = Math.floor(m.b[1] / this.cell); gy <= Math.floor(m.b[3] / this.cell); gy++) {
          const k = gx * 100000 + gy;
          (this.index.get(k) ?? this.index.set(k, []).get(k)).push(i);
        }
    });
    this.hitCtx = document.createElement("canvas").getContext("2d");
    // label candidates: capitals first, then the rest by population
    // bilingual names are long for a label: the last form («Alacant/Alicante» → «Alicante», as most Spanish maps)
    this.labels = data.munis.map((m, i) => ({ i, cap: CAPITALS.has(m.c), pop: m.pop, x: m.l[0], y: m.l[1], n: m.n.split("/").pop().trim() }))
      .filter((l) => l.cap || l.pop >= 400)
      .sort((a, b) => (b.cap - a.cap) || b.pop - a.pop);
    // province names at middle zooms: at the area-weighted centre of their municipalities
    const prov = new Map();
    for (const m of data.munis) {
      const a = Math.max(1, (m.b[2] - m.b[0]) * (m.b[3] - m.b[1])), e = prov.get(m.p) || { x: 0, y: 0, w: 0, k: 0 };
      e.x += ((m.b[0] + m.b[2]) / 2) * a; e.y += ((m.b[1] + m.b[3]) / 2) * a; e.w += a; e.k++;
      prov.set(m.p, e);
    }
    this.provLabels = [...prov.entries()].filter(([p, e]) => e.k > 1 && data.provinces?.[p])
      .map(([p, e]) => ({ x: e.x / e.w, y: e.y / e.w, n: data.provinces[p].n.split("/").pop().trim().toUpperCase() }));
    this.shown = new Array(this.n).fill(THEME.empty);
    this._sel = -1;
    this.hover = -1;
    this.watermark = null;
    this.onview = null; // called when the user or an animation has moved the view
    this.padding = null; // () => {left, right, top, bottom}: room the caller's panels take over the map
    this.ui = 1; // size of the labels (bigger in the vertical layout for video)
    this.anims = new Map(); // key → (now) => keep going?
    this.raf = 0;
    this.ripples = [];
    this.compare = null; // {colors, x}: 2023 on the left of x (a fraction of the width), the shown colours on the right
    this.bubbles = null; // {r: radius in px at the fitted zoom per municipality, c: colours, order, t0}
    this.arrows = null; // {dx, dy: px at the fitted zoom per municipality, c: colours, order, w: votes, t0}
    this.sec = null; // the street view of a municipality: its census sections (setSections)
    this.maxZoom = 60; // times the fitted scale; more with a street view (sections are a few hundred metres)
    this.intro = null; // time the reveal started: lines and labels fade in with it
    this.groupCache = new WeakMap(); // colours array → fills grouped by colour
    this.colorVersion = 0; // bumped whenever `shown` changes
    this.resize();
    this.fit();
    this.listen();
    // on a resize (a phone's address bar, a rotated screen…) a zoomed view keeps its zoom and centre
    new ResizeObserver(() => {
      const keep = this.place;
      this.resize(); this.fit();
      if (keep.zoom > 1.05 && isFinite(keep.cx)) this.place = keep; else this.draw();
    }).observe(canvas);
  }

  /** The view ({s, ox, oy}: screen = world × s + offset), always kept inside the countries' window. */
  get view() { return this._view; }
  set view(v) { this._view = v ? this.clampView(v) : v; }
  clampView({ s, ox, oy }) {
    const b = this.window, w = this.w, h = this.h;
    if (!b || !w || !h) return { s, ox, oy };
    const [x0, y0, x1, y1] = b;
    s = Math.max(s, w / (x1 - x0), h / (y1 - y0));
    return { s, ox: Math.min(-x0 * s, Math.max(w - x1 * s, ox)), oy: Math.min(-y0 * s, Math.max(h - y1 * s, oy)) };
  }

  get selected() { return this._sel; }
  /** Selecting a municipality makes it pulse twice (screen only). */
  set selected(i) {
    if (i === this._sel) return;
    this._sel = i;
    if (i >= 0 && !REDUCED) { this.selT0 = performance.now(); this.animate("pulse", (now) => now - this.selT0 < 1700); }
  }

  // ----------------------------------------------------------------------------------------------- animation loop

  /** Run fn(now) every frame until it returns false; one draw per frame for all of them. */
  animate(key, fn) {
    this.anims.set(key, fn);
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }
  frame = (now) => {
    this.raf = 0;
    for (const [k, f] of [...this.anims]) if (f(now) === false && this.anims.get(k) === f) this.anims.delete(k);
    this.draw();
    if (this.anims.size) this.raf = requestAnimationFrame(this.frame);
  };
  /** A draw on the next frame (several requests in a frame: one draw). */
  requestDraw() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }
  get animating() { return this.anims.size > 0; }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    // at most 2 pixels per CSS pixel: phones of ×3 would paint 2.25 times as many for no visible gain
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.snap = null;
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  /** The view that fits Spain into the box (x, y, w, h) of a w×h drawing. */
  fitView(w, h, box = { left: 40, right: 40, top: 40, bottom: 40 }) {
    const [x0, y0, x1, y1] = this.bounds;
    const W = w - box.left - box.right, H = h - box.top - box.bottom;
    const s = Math.min(W / (x1 - x0), H / (y1 - y0));
    return { s, ox: box.left + (W - (x1 - x0) * s) / 2 - x0 * s, oy: box.top + (H - (y1 - y0) * s) / 2 - y0 * s };
  }
  fit() {
    // leave room for the floating panels: header on top, seats bar and ticker below (or the caller's `padding`)
    const narrow = this.w < 900;
    this.view = this.fitView(this.w, this.h, this.padding?.() || (narrow ? { left: 10, right: 10, top: 150, bottom: 210 }
                                                     : { left: 215, right: 30, top: 96, bottom: document.body.classList.contains("sim") ? 200 : 150 }));
    this.fitScale = this.view.s;
  }
  /** Zoom so that a box [x0, y0, x1, y1] fills a fraction of the free area (inside the fitted padding). */
  zoomToBounds(b, frac = 0.85) {
    const [x0, y0, x1, y1] = b, pad = this.padding?.() || { left: 0, right: 0, top: 0, bottom: 0 };
    const W = (this.w - pad.left - pad.right) * frac, H = (this.h - pad.top - pad.bottom) * frac;
    const s = Math.min(this.fitScale * 20, W / Math.max(1, x1 - x0), H / Math.max(1, y1 - y0));
    const cx = pad.left + (this.w - pad.left - pad.right) / 2, cy = pad.top + (this.h - pad.top - pad.bottom) / 2;
    this.animateView({ s, ox: cx - ((x0 + x1) / 2) * s, oy: cy - ((y0 + y1) / 2) * s }, 1400);
  }
  zoomTo(b, ms = 700) {
    const [x0, y0, x1, y1] = b;
    // the municipality takes about a fifth of the screen, with its neighbours around it for context
    const s = Math.max(this.fitScale * 2.5, Math.min(this.fitScale * 14, (this.w * 0.2) / Math.max(4, x1 - x0), (this.h * 0.22) / Math.max(4, y1 - y0)));
    // centred in the free area when the caller keeps panels on the map (the vertical layout)
    const pad = this.padding?.(), cx = pad ? pad.left + (this.w - pad.left - pad.right) / 2 : this.w / 2;
    const cy = pad ? pad.top + (this.h - pad.top - pad.bottom) / 2 : this.h / 2;
    this.animateView({ s, ox: cx - ((x0 + x1) / 2) * s, oy: cy - ((y0 + y1) / 2) * s }, ms);
  }
  /** The view at scale s (clamped) that keeps the screen point (mx, my) of `base` where it is. */
  scaledView(mx, my, s, base = this.view) {
    s = Math.max(this.fitScale * 0.7, Math.min(this.fitScale * this.maxZoom, s));
    const kk = s / base.s;
    return { s, ox: mx - (mx - base.ox) * kk, oy: my - (my - base.oy) * kk };
  }
  /** The middle of the free area (inside the caller's padding). */
  freeCentre() {
    const pad = this.padding?.() || { left: 0, right: 0, top: 0, bottom: 0 };
    return [pad.left + (this.w - pad.left - pad.right) / 2, pad.top + (this.h - pad.top - pad.bottom) / 2, pad];
  }
  /** Zoom by k about the middle of the free area (the + and − buttons); presses in a row add up. */
  zoomBy(k, ms = 280) {
    const base = this.anims.has("view") && this.viewTarget ? this.viewTarget : this.view, [cx, cy] = this.freeCentre();
    this.animateView(this.scaledView(cx, cy, base.s * k, base), ms);
  }
  /** A municipality out of the free area (behind the card, off the screen): slide it into the middle, same zoom. */
  bringIntoView(i, ms = 420) {
    const l = this.data.munis[i].l, { s, ox, oy } = this.view, [cx, cy, pad] = this.freeCentre(), M = 28;
    const X = l[0] * s + ox, Y = l[1] * s + oy;
    if (X > pad.left + M && X < this.w - pad.right - M && Y > pad.top + M && Y < this.h - pad.bottom - M) return;
    this.animateView({ s, ox: cx - l[0] * s, oy: cy - l[1] * s }, ms);
  }
  animateView(to, ms = 700) {
    const from = this.view, t0 = performance.now();
    this.viewTarget = to;
    const ls0 = Math.log(from.s), ls1 = Math.log(to.s);
    this.animate("view", (now) => {
      const t = Math.min(1, (now - t0) / ms), e = ease3(t);
      const s = Math.exp(ls0 + (ls1 - ls0) * e);
      // keep the world point at the centre moving linearly
      const c0x = (this.w / 2 - from.ox) / from.s, c0y = (this.h / 2 - from.oy) / from.s;
      const c1x = (this.w / 2 - to.ox) / to.s, c1y = (this.h / 2 - to.oy) / to.s;
      const cx = c0x + (c1x - c0x) * e, cy = c0y + (c1y - c0y) * e;
      this.view = { s, ox: this.w / 2 - cx * s, oy: this.h / 2 - cy * s };
      if (t < 1) return true;
      this.onview?.();
      return false;
    });
  }

  /** Zoom (relative to the fitted view) and the world point at the centre, to keep in a link. */
  get place() {
    const { s, ox, oy } = this.view;
    return { zoom: s / this.fitScale, cx: (this.w / 2 - ox) / s, cy: (this.h / 2 - oy) / s };
  }
  set place({ zoom, cx, cy }) {
    const s = this.fitScale * zoom;
    this.anims.delete("view");
    this.view = { s, ox: this.w / 2 - cx * s, oy: this.h / 2 - cy * s };
    this.draw();
  }

  // ----------------------------------------------------------------------------------------------- colours

  /** New colours ([r, g, b] or null per municipality), faded in over `ms`. Options: `delay` (ms per municipality: a
   *  wave), `flash` (0-1 per municipality: a white flash halfway, for what changed), `from` (start colours). */
  setColors(colors, ms = 700, { delay = null, flash = null, from = null, reveal = false } = {}) {
    const to = colors.map((c) => c || THEME.empty);
    const cur = this.colorAnim;
    // a still recolouring (a link read, a view switch on load) during the reveal: the wave goes on, to the new colours
    if (!ms && cur?.reveal && this.anims.has("colors")) { cur.to = to; return; }
    this.anims.delete("colors");
    if (REDUCED) { ms = Math.min(ms, 200); delay = flash = null; }
    if (!ms && !delay) { this.colorAnim = null; this.shown = to.slice(); this.colorVersion++; this.draw(); return; }
    const start = from || this.shown.slice(), t0 = performance.now(), st = (this.colorAnim = { to, reveal });
    this.animate("colors", (now) => {
      let live = false;
      const target = st.to, shown = this.shown;
      for (let i = 0; i < this.n; i++) {
        const t = clamp01((now - t0 - (delay ? delay[i] : 0)) / ms), a = start[i], b = target[i];
        if (t >= 1) { shown[i] = b; continue; }
        live = true;
        if (t <= 0) { shown[i] = a; continue; }
        const e = ease2(t);
        let c = a === b ? b : [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
        const f = flash ? flash[i] : 0;
        if (f) { const w = f * Math.sin(Math.PI * t); c = [c[0] + (255 - c[0]) * w, c[1] + (255 - c[1]) * w, c[2] + (255 - c[2]) * w]; }
        shown[i] = c;
      }
      this.colorVersion++;
      return live;
    });
  }

  /** The first colours: the land rises from the sea in a wave from the centre of the mainland, lines fading in. */
  reveal(colors, ms = 1500) {
    if (REDUCED) return this.setColors(colors, 0);
    const [x0, y0, x1, y1] = this.bounds, cx = x0 + (x1 - x0) * 0.58, cy = y0 + (y1 - y0) * 0.42;
    const d = this.data.munis.map((m) => Math.hypot(m.l[0] - cx, m.l[1] - cy)), max = Math.max(...d);
    const delay = d.map((x) => (x / max) * ms + Math.random() * 140);
    this.intro = performance.now();
    this.setColors(colors, 520, { from: new Array(this.n).fill(seaRgb()), delay, reveal: true });
  }

  /** Rings spreading from municipalities ([{i, c: [r, g, b]}]), one after another; screen only. */
  ripple(list) {
    if (REDUCED || !list.length) return;
    const now = performance.now();
    list.forEach((r, k) => {
      const m = this.data.munis[r.i];
      this.ripples.push({ x: m.l[0], y: m.l[1], c: r.c, t0: now + 250 + k * 110, big: !!r.big });
    });
    this.animate("ripples", (t) => (this.ripples = this.ripples.filter((r) => t - r.t0 < 1900)).length > 0);
  }

  /** The 2023 | 2026 curtain: `colors` (2023) to the left of the handle; null to remove it. `sweep` slides it in. */
  setCompare(colors, sweep = true) {
    if (!colors) { this.compare = null; this.anims.delete("curtain"); this.canvas.style.cursor = ""; this.draw(); return; }
    const keep = this.compare?.x;
    this.compare = { colors: colors.map((c) => c || THEME.empty), x: keep ?? 0.5 };
    if (keep == null && sweep && !REDUCED) {
      const t0 = performance.now(), c = this.compare;
      this.animate("curtain", (now) => { const t = clamp01((now - t0) / 1300); c.x = 0.97 - 0.47 * ease3(t); return t < 1; });
    } else this.draw();
  }

  /** Circles sized by `values` (votes per municipality; area ∝ value) in `colors`; null to remove them. */
  setBubbles(values, colors) {
    if (!values) { this.bubbles = null; this.draw(); return; }
    const grow = !this.bubbles && !REDUCED;
    this.bubbles = this.bubbleLayer(values, colors, grow ? performance.now() : 0);
    if (grow) this.animate("bubbles", (now) => now - (this.bubbles?.t0 ?? 0) < 900); else this.draw();
  }
  /** The street view of a municipality: its census sections drawn over it ({i, p: its province, unit, rings: [encoded
   *  rings of each section]}), or null to remove them. Colours: setSectionColors. Screen only (not in the images). */
  setSections(layer) {
    if (!layer) { if (this.sec) { this.sec = null; this.maxZoom = 60; this.requestDraw(); } return; }
    this.maxZoom = 6000; // close enough to read the streets' names (~2 px per metre)
    const shift = layer.p === "35" || layer.p === "38";
    const paths = layer.rings.map((r) => pathOf(r, layer.unit, true, new Path2D(), shift));
    const all = new Path2D();
    paths.forEach((p) => all.addPath(p));
    const boxes = layer.rings.map((rs) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const r of rs) {
        const a = decode(r, layer.unit);
        for (let k = 0; k < a.length; k += 2) {
          const x = a[k] + (shift ? CANARY[0] : 0), y = a[k + 1] + (shift ? CANARY[1] : 0);
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      return [x0, y0, x1, y1];
    });
    const b = boxes.reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    this.sec = { i: layer.i, paths, all, boxes, bounds: b, colors: paths.map(() => THEME.empty), hover: -1, sel: -1, marked: new Set() };
    this.requestDraw();
  }
  /** The named streets of the street view ({p: province, unit, names, w: [[name, rank, encoded line]]}, from
   *  OpenStreetMap: tools/calles_osm.py): thin lines over the sections and, closer, their names along them. */
  setStreets(layer) {
    if (!this.sec) return;
    if (!layer) { this.sec.streets = null; this.requestDraw(); return; }
    const shift = layer.p === "35" || layer.p === "38", [dx, dy] = shift ? CANARY : [0, 0];
    const byRank = [0, 1, 2, 3].map(() => new Path2D());
    const ways = layer.w.map(([n, r, enc]) => {
      const a = decode(enc, layer.unit);
      for (let k = 0; k < a.length; k += 2) { a[k] += dx; a[k + 1] += dy; }
      const p = byRank[Math.min(3, r)];
      p.moveTo(a[0], a[1]);
      let len = 0, x0 = a[0], y0 = a[1], x1 = a[0], y1 = a[1];
      // the name goes on the longest nearly straight run (pieces within 20° of its first one), centred, along it
      let best = 0, bs = 0, be = 2, rs = 0, dir = null;
      for (let k = 2; k < a.length; k += 2) {
        p.lineTo(a[k], a[k + 1]);
        len += Math.hypot(a[k] - a[k - 2], a[k + 1] - a[k - 1]);
        const d = Math.atan2(a[k + 1] - a[k - 1], a[k] - a[k - 2]);
        let turn = dir == null ? 0 : Math.abs(d - dir);
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        if (dir == null || turn > 0.35) { rs = k - 2; dir = d; }
        const run = Math.hypot(a[k] - a[rs], a[k + 1] - a[rs + 1]);
        if (run > best) { best = run; bs = rs; be = k; }
        x0 = Math.min(x0, a[k]); x1 = Math.max(x1, a[k]); y0 = Math.min(y0, a[k + 1]); y1 = Math.max(y1, a[k + 1]);
      }
      const ang = Math.atan2(a[be + 1] - a[bs + 1], a[be] - a[bs]);
      return { n: layer.names[n], r, len, seg: best, cx: (a[bs] + a[be]) / 2, cy: (a[bs + 1] + a[be + 1]) / 2,
               ang: ang > Math.PI / 2 ? ang - Math.PI : ang < -Math.PI / 2 ? ang + Math.PI : ang, b: [x0, y0, x1, y1] };
    });
    // the main roads first, then the longest pieces: they get their names before the small streets
    ways.sort((a, b) => a.r - b.r || b.seg - a.seg);
    this.sec.streets = { byRank, ways, widths: new Map() };
    this.requestDraw();
  }
  paintStreets(ctx, px, s) {
    const st = this.sec.streets, zoom = s / this.fitScale;
    if (!st || zoom < 25) return;
    const light = document.body.classList.contains("light"), a = clamp01((zoom - 25) / 40);
    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = light ? `rgba(20,30,45,${0.3 * a})` : `rgba(235,240,248,${0.3 * a})`;
    const f = Math.min(4, Math.max(1, s / 300)); // wider streets closer in, as on a street map
    [2.4, 1.7, 1.1, 0.8].forEach((w, r) => { ctx.lineWidth = w * f * px; ctx.stroke(st.byRank[r]); });
    ctx.restore();
  }
  paintStreetNames(ctx, w, h, { s, ox, oy }, ui) {
    // s: px per km. Main roads from 150, streets from 350, pedestrian ones from 700 (a 100 m street: 70 px)
    const st = this.sec?.streets;
    if (!st || s < 150) return;
    const maxRank = s >= 700 ? 3 : s >= 350 ? 2 : 1, light = document.body.classList.contains("light");
    ctx.save();
    ctx.font = `600 ${10.5 * ui}px ${FONT}`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineWidth = 3 * ui; ctx.lineJoin = "round";
    ctx.strokeStyle = light ? "rgba(255,255,255,0.9)" : "rgba(6,10,16,0.85)";
    ctx.fillStyle = light ? "#223042" : "#e6ecf3";
    const boxes = [], seen = new Map();
    let placed = 0;
    for (const wy of st.ways) {
      if (wy.r > maxRank) continue;
      const X = wy.cx * s + ox, Y = wy.cy * s + oy;
      if (X < -40 || Y < -20 || X > w + 40 || Y > h + 20) continue;
      let tw = st.widths.get(wy.n);
      if (tw == null) st.widths.set(wy.n, (tw = ctx.measureText(wy.n).width / ui));
      tw *= ui;
      if (wy.seg * s < tw + 14 * ui) continue;
      // the same street: one name every 220 px
      const near = seen.get(wy.n);
      if (near && near.some(([x, y]) => Math.hypot(x - X, y - Y) < 220 * ui)) continue;
      const c = Math.abs(Math.cos(wy.ang)), sn = Math.abs(Math.sin(wy.ang)), hw = (tw / 2) * c + 6 * ui * sn + 2, hh = (tw / 2) * sn + 6 * ui * c + 2;
      const b = [X - hw, Y - hh, X + hw, Y + hh];
      if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
      boxes.push(b);
      seen.set(wy.n, [...(near || []), [X, Y]]);
      ctx.save();
      ctx.translate(X, Y); ctx.rotate(wy.ang);
      ctx.strokeText(wy.n, 0, 0.5); ctx.fillText(wy.n, 0, 0.5);
      ctx.restore();
      if (++placed >= 220) break;
    }
    ctx.restore();
    this.streetBoxes = boxes;
  }
  /** The sections' colours ([r, g, b] or null each). */
  setSectionColors(colors) {
    if (!this.sec) return;
    this.sec.colors = colors.map((c) => c || THEME.empty);
    this.requestDraw();
  }
  /** The section under a point of the window (clientX, clientY), or -1. */
  hitSection(px, py) {
    if (!this.sec) return -1;
    const r = this.canvas.getBoundingClientRect(), { s, ox, oy } = this.view;
    const x = (px - r.left - ox) / s, y = (py - r.top - oy) / s, B = this.sec.bounds;
    if (x < B[0] || x > B[2] || y < B[1] || y > B[3]) return -1;
    for (let k = 0; k < this.sec.paths.length; k++) {
      const b = this.sec.boxes[k];
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (this.hitCtx.isPointInPath(this.sec.paths[k], x, y, "evenodd")) return k;
    }
    return -1;
  }
  /** Zoom so that a box fills `frac` of the free area, up to `max` times the fitted scale (sections are small). */
  zoomToBox(b, frac = 0.8, max = 3000, ms = 900) {
    const [x0, y0, x1, y1] = b, [cx, cy, pad] = this.freeCentre();
    const W = (this.w - pad.left - pad.right) * frac, H = (this.h - pad.top - pad.bottom) * frac;
    const s = Math.min(this.fitScale * max, W / Math.max(1e-3, x1 - x0), H / Math.max(1e-3, y1 - y0));
    this.animateView({ s, ox: cx - ((x0 + x1) / 2) * s, oy: cy - ((y0 + y1) / 2) * s }, ms);
  }
  paintSections(ctx, px) {
    const S = this.sec;
    ctx.fillStyle = rgbCss(THEME.empty); ctx.fill(this.paths[S.i]); // the municipality's coarse outline, under them
    for (let k = 0; k < S.paths.length; k++) { ctx.fillStyle = rgbCss(S.colors[k]); ctx.fill(S.paths[k], "evenodd"); }
    ctx.strokeStyle = "rgba(6,10,16,0.55)"; ctx.lineWidth = 0.7 * px;
    for (const p of S.paths) ctx.stroke(p);
    this.paintStreets(ctx, px, 1 / px);
    if (S.marked.size) {
      ctx.strokeStyle = "#ffb000"; ctx.lineWidth = 2.4 * px;
      for (const k of S.marked) ctx.stroke(S.paths[k]);
    }
    if (S.hover >= 0 && S.hover !== S.sel) {
      ctx.fillStyle = "rgba(255,255,255,0.13)"; ctx.fill(S.paths[S.hover], "evenodd");
      ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1.4 * px; ctx.stroke(S.paths[S.hover]);
    }
    if (S.sel >= 0) {
      ctx.save();
      ctx.shadowColor = "rgba(255,255,255,0.85)"; ctx.shadowBlur = 10;
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.6 * px; ctx.stroke(S.paths[S.sel]);
      ctx.restore();
    }
  }
  /** Arrows from each municipality ({dx, dy, c, order, w}: see `arrows`; `w`, votes: the small ones only zoomed in), drawn over the colours; null to remove them. */
  setArrows(layer) {
    if (!layer) { if (this.arrows) { this.arrows = null; this.draw(); } return; }
    const grow = !this.arrows && !REDUCED;
    this.arrows = { ...layer, t0: grow ? performance.now() : 0 };
    if (grow) this.animate("arrows", (now) => now - (this.arrows?.t0 ?? 0) < 900); else this.draw();
  }
  bubbleLayer(values, colors, t0 = 0) {
    const k = 30 / Math.sqrt(2.2e6); // Madrid's 2.2 million votes: 30 px at the fitted zoom
    const r = Float32Array.from(values, (v) => (v > 0 ? Math.sqrt(v) * k : 0));
    const order = [...r.keys()].filter((i) => r[i] > 0.3).sort((a, b) => r[b] - r[a]);
    return { r, c: colors, order, t0 };
  }

  // ----------------------------------------------------------------------------------------------- painting

  /** Draw a w×h map into ctx (whose transform maps CSS px), at a view. `fx`: the on-screen effects (reveal, ripples,
   *  pulse); `sel` and `hover` default to the map's; `band`: [top, bottom] of the free area (the curtain's labels). */
  paint(ctx, w, h, view, { labels = true, watermark = this.watermark, focus = true, ui = this.ui, fx = false,
                           sel = this._sel, hover = this.hover, band = null } = {}) {
    const { s, ox, oy } = view, T = THEME, now = performance.now();
    // the reveal: lines, shadow and labels fade in with the wave
    let intro = 1;
    if (fx && this.intro != null) { intro = clamp01((now - this.intro - 250) / 1500); if (intro >= 1) this.intro = null; }
    // on the screen the background (sea, grid, neighbours, glow, shadow) comes from a cache of this view
    if (fx && intro >= 1 && this.backdrop(view)) ctx.drawImage(this.bg.cv, 0, 0, w, h);
    else this.paintBackdrop(ctx, w, h, view, intro, fx && this.moving());
    ctx.save();
    ctx.transform(s, 0, 0, s, ox, oy);
    const px = 1 / s;
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    // land with no votes of its own, then the municipalities
    ctx.fillStyle = rgbCss(T.empty); ctx.fill(this.shared);
    this.fillMunis(ctx, this.shown, fx && !this.anims.has("colors"));
    if (this.compare) { // the curtain: 2023 on the left of the handle
      const X = this.compare.x * w;
      ctx.save();
      ctx.beginPath(); ctx.rect(-ox / s, -oy / s, X / s, h / s); ctx.clip();
      this.fillMunis(ctx, this.compare.colors, fx);
      ctx.restore();
    }
    if (fx && this.sec) this.paintSections(ctx, px);
    this.paintOver(ctx, w, h, view, { labels, watermark, focus, ui, fx, sel, hover, band, intro, now, px });
  }

  /** Is the view moving (a drag, the wheel, an animated zoom)? Then the background is drawn without its costly glow. */
  moving() { return this.anims.has("view") || performance.now() - (this.movedAt || 0) < 160; }
  /** The cached background of a view, made if it is not (null while the view moves: the cheap one is drawn). */
  backdrop(view) {
    const key = `${view.s.toFixed(5)}|${view.ox.toFixed(2)}|${view.oy.toFixed(2)}|${this.w}|${this.h}|${this.dpr}|${THEME.sea0}`;
    if (this.bg?.key === key) return this.bg;
    if (this.moving()) { clearTimeout(this.bgTimer); this.bgTimer = setTimeout(() => this.requestDraw(), 180); return null; }
    const cv = this.bg?.cv || document.createElement("canvas");
    cv.width = Math.round(this.w * this.dpr); cv.height = Math.round(this.h * this.dpr);
    const c = cv.getContext("2d");
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paintBackdrop(c, this.w, this.h, view, 1, false);
    this.bg = { key, cv };
    return this.bg;
  }
  paintBackdrop(ctx, w, h, view, intro, cheap) {
    const { s, ox, oy } = view, T = THEME;
    const g = ctx.createRadialGradient(w * 0.55, h * 0.42, 0, w * 0.55, h * 0.42, Math.max(w, h) * 0.75);
    g.addColorStop(0, T.sea1); g.addColorStop(1, T.sea0);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.transform(s, 0, 0, s, ox, oy);
    const px = 1 / s;
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    // a faint 100-km grid on the sea, like a chart
    const gx0 = Math.floor(-ox / s / 100) * 100, gx1 = (w - ox) / s, gy0 = Math.floor(-oy / s / 100) * 100, gy1 = (h - oy) / s;
    if ((gx1 - gx0) / 100 < 200) {
      ctx.beginPath();
      for (let x = gx0; x <= gx1; x += 100) { ctx.moveTo(x, gy0); ctx.lineTo(x, gy1); }
      for (let y = gy0; y <= gy1; y += 100) { ctx.moveTo(gx0, y); ctx.lineTo(gx1, y); }
      ctx.strokeStyle = T.grid; ctx.lineWidth = px; ctx.stroke();
    }
    for (const nb of this.neighbours) {
      ctx.fillStyle = T.neighbour; ctx.fill(nb.path);
      ctx.strokeStyle = T.neighbourLine; ctx.lineWidth = 0.9 * px; ctx.stroke(nb.path);
    }
    // the Canary inset, over the sea
    const [ix0, iy0, ix1, iy1] = this.inset;
    ctx.fillStyle = T.inset; ctx.fillRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
    ctx.strokeStyle = T.insetLine; ctx.lineWidth = 1 * px; ctx.strokeRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
    // a glow in the water along the coast, and the land's shadow (the land covers their inner half)
    if (!cheap) {
      for (const [lw, a] of [[18, 0.035], [9, 0.06], [4, 0.1]]) {
        ctx.strokeStyle = rgbCss(T.glow, a * intro); ctx.lineWidth = lw * px; ctx.stroke(this.lines.coast);
      }
      ctx.save();
      ctx.globalAlpha = intro;
      ctx.translate(1.6 * px, 2.6 * px);
      ctx.fillStyle = T.shadow; ctx.fill(this.land);
      ctx.restore();
    }
    ctx.restore();
  }

  /** Lines, circles, the hovered and selected municipality, rings and names: over the coloured municipalities. */
  paintOver(ctx, w, h, view, { labels, watermark, focus, ui, fx, sel, hover, band, intro, now, px }) {
    const { s, ox, oy } = view, T = THEME, [ix0, iy0] = this.inset;
    if (focus && hover >= 0 && hover !== sel) { ctx.fillStyle = "rgba(255,255,255,0.13)"; ctx.fill(this.paths[hover]); }
    ctx.globalAlpha = intro;
    ctx.strokeStyle = T.muniLine; ctx.lineWidth = Math.min(0.5, 0.06 * s) * px + 0.25 * px; ctx.stroke(this.allMunis);
    ctx.strokeStyle = T.prov; ctx.lineWidth = 0.8 * px; ctx.stroke(this.lines.prov);
    ctx.strokeStyle = T.comm; ctx.lineWidth = 1.25 * px; ctx.stroke(this.lines.comm);
    ctx.strokeStyle = T.coast; ctx.lineWidth = 1.0 * px; ctx.stroke(this.lines.coast);
    ctx.globalAlpha = 1;
    if (this.bubbles) this.paintBubbles(ctx, s, px, fx ? clamp01((now - this.bubbles.t0) / 900) : 1);
    // images (no fx): the arrows of the fitted view, whatever the image's scale
    if (this.arrows) this.paintArrows(ctx, fx ? s : this.fitScale, px, fx ? clamp01((now - this.arrows.t0) / 900) : 1);
    if (focus) {
      if (hover >= 0 && hover !== sel) {
        ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1.4 * px; ctx.stroke(this.paths[hover]);
      }
      if (sel >= 0) {
        const p = this.paths[sel];
        ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fill(p);
        if (fx && this.selT0 != null) { // two rings spreading from its outline
          for (const k of [0, 0.3]) {
            const q = (now - this.selT0) / 1700 / 0.7 - k / 0.7;
            if (q <= 0 || q >= 1) continue;
            ctx.strokeStyle = `rgba(255,255,255,${(0.55 * (1 - q)).toFixed(3)})`; ctx.lineWidth = (2.6 + 22 * easeOut(q)) * px; ctx.stroke(p);
          }
        }
        ctx.save();
        ctx.shadowColor = "rgba(255,255,255,0.85)"; ctx.shadowBlur = 12;
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.6 * px; ctx.stroke(p);
        ctx.restore();
      }
    }
    ctx.restore();
    // in screen space: the rings of what turned, names, the curtain's handle
    if (fx && this.ripples.length) this.paintRipples(ctx, view, now, ui);
    ctx.save();
    ctx.globalAlpha = intro;
    ctx.textBaseline = "middle";
    ctx.font = `600 ${13 * ui}px ${FONT}`;
    ctx.letterSpacing = `${5 * ui}px`;
    ctx.fillStyle = T.neighbourText; ctx.textAlign = "center";
    for (const nb of this.neighbours) if (nb.l) ctx.fillText(nb.n.toUpperCase(), nb.l[0] * s + ox, nb.l[1] * s + oy);
    ctx.font = `600 ${10 * ui}px ${FONT}`; ctx.letterSpacing = `${2 * ui}px`;
    ctx.textAlign = "left";
    ctx.fillText("ISLAS CANARIAS", ix0 * s + ox + 8 * ui, iy0 * s + oy + 12 * ui);
    ctx.letterSpacing = "0px";
    if (fx && this.sec) this.paintStreetNames(ctx, w, h, view, ui); // the street view's street names
    if (labels) this.paintLabels(ctx, w, h, view, ui);
    ctx.globalAlpha = 1;
    if (this.compare) this.paintHandle(ctx, w, h, ui, band || (fx && this.padding ? (({ top, bottom }) => [top, h - bottom])(this.padding()) : [0, h]));
    if (watermark) {
      const [x0, y0, x1, y1] = this.bounds;
      ctx.translate(((x0 + x1) / 2) * s + ox, ((y0 + y1) / 2) * s + oy);
      ctx.rotate(-0.3);
      ctx.font = `800 ${Math.round((x1 - x0) * s * 0.1)}px ${FONT}`;
      ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillText(watermark, 0, 0);
    }
    ctx.restore();
  }

  /** The municipalities in their colours. `grouped` (a still map on the screen): one fill per colour instead of
   *  8,132, with the colours rounded to 4 units per channel (invisible); the groups are kept until the colours change. */
  fillMunis(ctx, colors, grouped = false) {
    if (grouped) {
      const v = colors === this.shown ? this.colorVersion : 0;
      let g = this.groupCache.get(colors);
      if (!g || g.v !== v) this.groupCache.set(colors, (g = { v, list: this.groupColours(colors) }));
      for (const [style, path] of g.list) { ctx.fillStyle = style; ctx.fill(path); }
      return;
    }
    for (let i = 0; i < this.n; i++) {
      ctx.fillStyle = rgbCss(colors[i]);
      ctx.fill(this.paths[i]);
    }
  }
  groupColours(colors) {
    const m = new Map();
    for (let i = 0; i < this.n; i++) {
      const c = colors[i], key = ((c[0] >> 2) << 12) | ((c[1] >> 2) << 6) | (c[2] >> 2);
      let p = m.get(key);
      if (!p) m.set(key, (p = new Path2D()));
      p.addPath(this.paths[i]);
    }
    return [...m].map(([k, p]) => [`rgb(${((k >> 12) & 63) * 4 + 2},${((k >> 6) & 63) * 4 + 2},${(k & 63) * 4 + 2})`, p]);
  }

  paintBubbles(ctx, s, px, grow) {
    const { r, c, order } = this.bubbles, k = Math.sqrt(Math.max(0.5, s / this.fitScale)) * easeOut(grow), munis = this.data.munis;
    ctx.lineWidth = 0.7 * px; ctx.strokeStyle = "rgba(6,10,16,0.7)";
    for (const i of order) {
      const R = r[i] * k;
      if (R < 0.35 || !c[i]) continue;
      ctx.beginPath(); ctx.arc(munis[i].l[0], munis[i].l[1], R * px, 0, Math.PI * 2);
      ctx.fillStyle = rgbCss(c[i], 0.86); ctx.fill();
      if (R > 2) ctx.stroke();
    }
  }

  /** Arrows (the swing between two parties): a shaft and an open head, longer the bigger the swing; they grow in. */
  paintArrows(ctx, s, px, grow) {
    const { dx, dy, c, order, w } = this.arrows, zoom = s / this.fitScale, munis = this.data.munis;
    const k = Math.sqrt(Math.max(0.5, zoom)) * easeOut(grow), minVotes = w ? 2500 / (zoom * zoom) : 0; // all of them from ×5
    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const i of order) {
      const X = dx[i] * k, Y = dy[i] * k, L = Math.hypot(X, Y);
      if (L < 1.5 || !c[i] || (w && w[i] < minVotes)) continue;
      const x0 = munis[i].l[0], y0 = munis[i].l[1], x1 = x0 + X * px, y1 = y0 + Y * px;
      const ux = X / L, uy = Y / L, h = Math.min(6, 1.5 + 0.3 * L) * px, hw = h * 0.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      ctx.moveTo(x1 - ux * h - uy * hw, y1 - uy * h + ux * hw); ctx.lineTo(x1, y1); ctx.lineTo(x1 - ux * h + uy * hw, y1 - uy * h - ux * hw);
      ctx.strokeStyle = rgbCss(c[i], 0.92); ctx.lineWidth = Math.min(2, 0.7 + L / 22) * px;
      ctx.stroke();
    }
    ctx.restore();
  }

  paintRipples(ctx, { s, ox, oy }, now, ui) {
    ctx.save();
    for (const r of this.ripples) {
      const t = (now - r.t0) / 1900;
      if (t <= 0 || t >= 1) continue;
      const X = r.x * s + ox, Y = r.y * s + oy, e = easeOut(t), R = (3 + (r.big ? 46 : 30) * e) * ui;
      ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2);
      ctx.strokeStyle = rgbCss(r.c, 0.9 * (1 - t)); ctx.lineWidth = (r.big ? 3 : 2) * ui * (1 - t * 0.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(X, Y, R * 0.55, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${(0.5 * (1 - t)).toFixed(3)})`; ctx.lineWidth = ui; ctx.stroke();
      if (t < 0.25) { ctx.beginPath(); ctx.arc(X, Y, 3.5 * ui, 0, Math.PI * 2); ctx.fillStyle = `rgba(255,255,255,${(1 - t / 0.25).toFixed(3)})`; ctx.fill(); }
    }
    ctx.restore();
  }

  /** The curtain's handle: a line, a knob and «2023» | «2026» on each side. */
  paintHandle(ctx, w, h, ui, [top, bottom]) {
    const X = Math.round(this.compare.x * w) + 0.5, cy = (top + bottom) / 2;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 8;
    ctx.fillStyle = "#eef2f7"; ctx.fillRect(X - 1, top, 2 * ui, bottom - top);
    ctx.beginPath(); ctx.arc(X, cy, 17 * ui, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0b1420"; ctx.font = `800 ${12 * ui}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("◀ ▶", X, cy + 0.5);
    ctx.font = `800 ${13 * ui}px ${FONT}`; ctx.letterSpacing = `${1 * ui}px`;
    for (const [text, side] of [["2023", -1], ["2026", 1]]) {
      const tw = ctx.measureText(text).width + 18 * ui, bx = side < 0 ? X - 12 * ui - tw : X + 12 * ui, by = top + 12 * ui;
      ctx.fillStyle = side < 0 ? "rgba(10,18,29,0.88)" : "#eef2f7";
      ctx.beginPath(); ctx.roundRect(bx, by, tw, 24 * ui, 12 * ui); ctx.fill();
      ctx.fillStyle = side < 0 ? "#eef2f7" : "#0b1420"; ctx.fillText(text, bx + tw / 2, by + 12.5 * ui);
    }
    ctx.restore();
  }

  paintLabels(ctx, w, h, { s, ox, oy }, ui = 1) {
    const zoom = s / this.fitScale;
    const minPop = 1.5e6 / Math.pow(Math.max(1, zoom), 3); // ×1: >1,5 M; ×3: >55.000; ×7: >4.400
    const boxes = [];
    const free = (b) => boxes.every((o) => b[0] > o[2] || b[2] < o[0] || b[1] > o[3] || b[3] < o[1]);
    let placed = 0;
    for (const l of this.labels) {
      if (!l.cap && l.pop < minPop) continue;
      const X = l.x * s + ox, Y = l.y * s + oy;
      if (X < -50 || Y < -20 || X > w + 50 || Y > h + 20) continue;
      const big = l.cap || l.pop > 250000;
      ctx.font = `${big ? 600 : 500} ${(big ? 12 : 11) * ui}px ${FONT}`;
      const tw = ctx.measureText(l.n).width;
      const b = [X - 3 * ui, Y - 8 * ui, X + 7 * ui + tw, Y + 8 * ui];
      if (!free(b)) continue;
      boxes.push(b);
      ctx.beginPath(); ctx.arc(X, Y, (big ? 2.6 : 2) * ui, 0, Math.PI * 2);
      ctx.fillStyle = THEME.dot; ctx.strokeStyle = THEME.halo; ctx.lineWidth = 1.5 * ui; ctx.fill(); ctx.stroke();
      ctx.lineWidth = 3.2 * ui; ctx.strokeStyle = THEME.halo; ctx.strokeText(l.n, X + 6 * ui, Y);
      ctx.fillStyle = big ? THEME.label : THEME.labelMinor; ctx.fillText(l.n, X + 6 * ui, Y);
      if (++placed > 260) break;
    }
    // province names between the cities, at middle zooms (where the capitals alone no longer say where one is)
    const a = clamp01((zoom - 1.7) / 0.6) * clamp01((11 - zoom) / 3);
    if (a <= 0) return;
    ctx.save();
    ctx.font = `700 ${10.5 * ui}px ${FONT}`; ctx.letterSpacing = `${3 * ui}px`; ctx.textAlign = "center";
    for (const p of this.provLabels) {
      const X = p.x * s + ox, Y = p.y * s + oy;
      if (X < 0 || Y < 0 || X > w || Y > h) continue;
      const tw = ctx.measureText(p.n).width, b = [X - tw / 2 - 4, Y - 8 * ui, X + tw / 2 + 4, Y + 8 * ui];
      if (!free(b)) continue;
      boxes.push(b);
      ctx.lineWidth = 3 * ui; ctx.strokeStyle = `rgba(6,10,16,${0.55 * a})`; ctx.strokeText(p.n, X, Y);
      ctx.fillStyle = rgbCss(THEME.provText, 0.55 * a); ctx.fillText(p.n, X, Y);
    }
    ctx.restore();
  }

  draw() {
    const ctx = this.ctx;
    // a finger moving the map: the last full picture, moved and scaled (a single copy, smooth on any phone); the full
    // map again as soon as the finger pauses or lifts. Not while colours fade in (the picture would be stale).
    if (this.gesture && this.snap && !this.anims.has("colors")) {
      const { s, ox, oy } = this.view, v0 = this.snap.view, k = s / v0.s, d = this.dpr, cv = this.snap.cv;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = THEME.sea0; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.drawImage(cv, (ox - v0.ox * k) * d, (oy - v0.oy * k) * d, cv.width * k, cv.height * k);
      return;
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paint(ctx, this.w, this.h, this.view, { fx: true });
    if (this.gesture) this.takeSnap();
  }
  takeSnap() {
    const cv = this.snap?.cv || document.createElement("canvas");
    if (cv.width !== this.canvas.width || cv.height !== this.canvas.height) { cv.width = this.canvas.width; cv.height = this.canvas.height; }
    const c = cv.getContext("2d");
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.canvas, 0, 0);
    this.snap = { cv, view: this.view };
  }
  /** A touch gesture starts (pan or pinch): from now on, moves are drawn from a snapshot. */
  beginGesture() {
    if (this.gesture) return;
    this.anims.delete("view");
    this.gesture = true;
    this.takeSnap();
  }
  /** After each move: a pause of the finger brings the full map (and a fresh snapshot). */
  gestureMoved() {
    clearTimeout(this.gestureTimer);
    this.gestureTimer = setTimeout(() => {
      if (!this.gesture) return;
      this.gesture = false; this.draw(); this.gesture = true; this.takeSnap();
    }, 150);
  }
  endGesture() {
    clearTimeout(this.gestureTimer);
    if (!this.gesture) return;
    this.gesture = false;
    this.requestDraw();
  }

  /** The municipality under a point of the window (clientX, clientY), or -1. */
  hit(px, py) {
    const r = this.canvas.getBoundingClientRect();
    px -= r.left; py -= r.top;
    const { s, ox, oy } = this.view, x = (px - ox) / s, y = (py - oy) / s;
    const cand = this.index.get(Math.floor(x / this.cell) * 100000 + Math.floor(y / this.cell)) || [];
    for (const i of cand) {
      const b = this.data.munis[i].b;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (this.hitCtx.isPointInPath(this.paths[i], x, y)) return i;
    }
    return -1;
  }

  /** Is a window point (clientX) on the curtain's handle? */
  onHandle(clientX, tol = 20) {
    if (!this.compare) return false;
    const r = this.canvas.getBoundingClientRect();
    return Math.abs(clientX - r.left - this.compare.x * this.w) < tol;
  }

  listen() {
    const cv = this.canvas;
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      const k = Math.exp(-e.deltaY * 0.0016), r = cv.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top, v = this.view;
      const s = Math.max(this.fitScale * 0.7, Math.min(this.fitScale * this.maxZoom, v.s * k)), kk = s / v.s;
      this.anims.delete("view");
      this.movedAt = performance.now();
      this.view = { s, ox: mx - (mx - v.ox) * kk, oy: my - (my - v.oy) * kk };
      this.requestDraw();
      this.onview?.();
    }, { passive: false });
    // pointers: one drags (or moves the curtain), two pinch-zoom (phones). A tap is a press that barely moves: a
    // finger wobbles more than a mouse, so touch gets more room. Two quick taps on a phone zoom in there.
    let drag = null, pinch = null, lastTap = null, lastType = "mouse";
    const pts = new Map(); // pointerId → {x, y}
    const startDrag = (x, y, curtain = false) => (drag = { x, y, v: this.view, moved: false, curtain, t: performance.now() });
    const startPinch = () => {
      const [a, b] = [...pts.values()], r = cv.getBoundingClientRect();
      pinch = { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, v: this.view };
      drag = null;
    };
    const zoomAt = (mx, my, s, base) => this.scaledView(mx, my, s, base);
    const touchy = (e) => e.pointerType !== "mouse"; // fingers and pens move the map from a snapshot (draw)
    cv.addEventListener("pointerdown", (e) => {
      lastType = e.pointerType;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      cv.setPointerCapture(e.pointerId);
      this.anims.delete("curtain");
      if (pts.size === 2 && !drag?.curtain) { this.anims.delete("view"); if (touchy(e)) this.beginGesture(); startPinch(); return; }
      if (pts.size > 2) return;
      // the curtain's handle is easier to catch with a finger
      startDrag(e.clientX, e.clientY, this.onHandle(e.clientX, e.pointerType === "touch" ? 32 : 20));
    });
    cv.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) { if (this.compare) cv.style.cursor = this.onHandle(e.clientX) ? "ew-resize" : ""; return; }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()], r = cv.getBoundingClientRect();
        const d = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
        // zoom about the first midpoint, then follow the midpoint (two fingers also pan)
        const z = zoomAt(pinch.mx, pinch.my, pinch.v.s * (d / pinch.d), pinch.v);
        this.anims.delete("view"); this.movedAt = performance.now();
        this.view = { s: z.s, ox: z.ox + (mx - pinch.mx), oy: z.oy + (my - pinch.my) };
        if (this.gesture) this.gestureMoved();
        this.requestDraw();
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, slop = e.pointerType === "touch" ? 10 : 4;
      if (!drag.moved && Math.hypot(dx, dy) > slop) drag.moved = true;
      if (drag.curtain) {
        const r = cv.getBoundingClientRect();
        this.compare.x = clamp01((e.clientX - r.left) / this.w) * 0.96 + 0.02;
        this.requestDraw();
      } else if (drag.moved) {
        this.anims.delete("view"); this.movedAt = performance.now();
        if (touchy(e)) { this.beginGesture(); this.gestureMoved(); }
        this.view = { ...drag.v, ox: drag.v.ox + dx, oy: drag.v.oy + dy }; this.requestDraw();
      }
    });
    const end = (e, cancel) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (!pts.size) this.endGesture();
      if (pinch) {
        if (pts.size < 2) {
          pinch = null;
          this.onview?.();
          // the finger left on the glass keeps panning, from where it is (never a tap)
          if (pts.size === 1) { const [p] = [...pts.values()]; startDrag(p.x, p.y); drag.moved = true; }
        }
        return;
      }
      const was = drag;
      drag = null;
      if (!was || was.curtain || cancel) { if (was && !was.curtain && was.moved) this.onview?.(); return; }
      if (was.moved) { this.onview?.(); return; }
      const now = e.timeStamp; // when the finger lifted, not when a busy page got round to it
      if (e.pointerType === "touch" && lastTap && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
        // double tap: zoom in ×2.5 there
        lastTap = null;
        const r = cv.getBoundingClientRect();
        this.animateView(zoomAt(e.clientX - r.left, e.clientY - r.top, this.view.s * 2.5, this.view), 350);
        return;
      }
      lastTap = { t: now, x: e.clientX, y: e.clientY };
      cv.dispatchEvent(new CustomEvent("pick", { detail: { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" } }));
    };
    cv.addEventListener("pointerup", (e) => end(e, false));
    cv.addEventListener("pointercancel", (e) => end(e, true));
    // double click (a mouse): back to all of Spain; on a phone double tap zooms in (above)
    cv.addEventListener("dblclick", (e) => { if (lastType !== "touch" && !this.onHandle(e.clientX)) this.reset(); });
  }

  reset() {
    const cur = this.view;
    this.fit();
    const target = this.view;
    this.view = cur;
    this.animateView(target);
  }
}
