// The map of real municipalities on a canvas (dark «election night» theme): sea, neighbouring countries, the 8,132
// municipalities coloured by the caller, province and community lines, coast, Canary Islands inset, city labels that
// appear with zoom without overlapping. Wheel zoom, drag pan, double click to reset; colours fade between snapshots.

export const THEME = {
  sea0: "#08111c", sea1: "#0f2133", neighbour: "#172230", neighbourLine: "#2a3a4c", neighbourText: "rgba(150,168,190,0.42)",
  empty: [38, 49, 64], muniLine: "rgba(6,10,16,0.42)", prov: "rgba(225,232,242,0.30)", comm: "rgba(235,240,248,0.62)",
  coast: "rgba(200,214,232,0.55)", inset: "#0c1a2a", insetLine: "#2b3d52", label: "#eef2f7", labelMinor: "#c9d3df",
  halo: "rgba(6,10,16,0.88)",
};

// Provincial capitals (INE codes): always labelled.
export const CAPITALS = new Set(("01059 02003 03014 04013 05019 06015 07040 08019 09059 10037 11012 12040 13034 14021 15030 " +
  "16078 17079 18087 19130 20069 21041 22125 23050 24089 25120 26089 27028 28079 29067 30030 31201 32054 33044 34120 " +
  "35016 36038 37274 38038 39075 40194 41091 42173 43148 44216 45168 46250 47186 48020 49275 50297 51001 52001").split(" "));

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
    this.lines = Object.fromEntries(Object.entries(data.lines).map(([k, v]) => [k, pathOf(v, u, false, new Path2D(), inCanaryBox)]));
    this.neighbours = data.neighbours.map((n) => ({ n: n.n, l: n.l, path: pathOf(n.g, u) }));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of data.munis) { x0 = Math.min(x0, m.b[0]); y0 = Math.min(y0, m.b[1]); x1 = Math.max(x1, m.b[2]); y1 = Math.max(y1, m.b[3]); }
    this.bounds = [x0, y0, x1, y1];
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
    this.shown = new Array(this.n).fill(THEME.empty);
    this.selected = -1;
    this.hover = -1;
    this.watermark = null;
    this.onview = null; // called when the user or an animation has moved the view
    this.padding = null; // () => {left, right, top, bottom}: room the caller's panels take over the map
    this.ui = 1; // size of the labels (bigger in the vertical layout for video)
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

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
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
  animateView(to, ms = 700) {
    const from = this.view, t0 = performance.now();
    const ls0 = Math.log(from.s), ls1 = Math.log(to.s);
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const s = Math.exp(ls0 + (ls1 - ls0) * e);
      // keep the world point at the centre moving linearly
      const c0x = (this.w / 2 - from.ox) / from.s, c0y = (this.h / 2 - from.oy) / from.s;
      const c1x = (this.w / 2 - to.ox) / to.s, c1y = (this.h / 2 - to.oy) / to.s;
      const cx = c0x + (c1x - c0x) * e, cy = c0y + (c1y - c0y) * e;
      this.view = { s, ox: this.w / 2 - cx * s, oy: this.h / 2 - cy * s };
      this.draw();
      if (t < 1) requestAnimationFrame(step);
      else this.onview?.();
    };
    requestAnimationFrame(step);
  }

  /** Zoom (relative to the fitted view) and the world point at the centre, to keep in a link. */
  get place() {
    const { s, ox, oy } = this.view;
    return { zoom: s / this.fitScale, cx: (this.w / 2 - ox) / s, cy: (this.h / 2 - oy) / s };
  }
  set place({ zoom, cx, cy }) {
    const s = this.fitScale * zoom;
    this.view = { s, ox: this.w / 2 - cx * s, oy: this.h / 2 - cy * s };
    this.draw();
  }

  /** New colours ([r, g, b] or null per municipality), faded in. */
  setColors(colors, ms = 700) {
    const from = this.shown.slice(), to = colors.map((c) => c || THEME.empty), t0 = performance.now();
    cancelAnimationFrame(this.anim);
    const step = (now) => {
      const t = ms ? Math.min(1, (now - t0) / ms) : 1, e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      for (let i = 0; i < this.n; i++) {
        const a = from[i], b = to[i];
        this.shown[i] = a === b || t === 1 ? b : [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
      }
      this.draw();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  /** Draw a w×h map into ctx (whose transform maps CSS px), at a view. */
  paint(ctx, w, h, view, { labels = true, watermark = this.watermark, focus = true, ui = this.ui } = {}) {
    const { s, ox, oy } = view, T = THEME;
    const g = ctx.createRadialGradient(w * 0.55, h * 0.42, 0, w * 0.55, h * 0.42, Math.max(w, h) * 0.75);
    g.addColorStop(0, T.sea1); g.addColorStop(1, T.sea0);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.transform(s, 0, 0, s, ox, oy);
    const px = 1 / s;
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    for (const nb of this.neighbours) {
      ctx.fillStyle = T.neighbour; ctx.fill(nb.path);
      ctx.strokeStyle = T.neighbourLine; ctx.lineWidth = 0.9 * px; ctx.stroke(nb.path);
    }
    // the Canary inset, over the sea
    const [ix0, iy0, ix1, iy1] = this.inset;
    ctx.fillStyle = T.inset; ctx.fillRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
    ctx.strokeStyle = T.insetLine; ctx.lineWidth = 1 * px; ctx.strokeRect(ix0, iy0, ix1 - ix0, iy1 - iy0);
    // land with no votes of its own, then the municipalities
    ctx.fillStyle = `rgb(${T.empty.join(",")})`; ctx.fill(this.shared);
    for (let i = 0; i < this.n; i++) {
      const c = this.shown[i];
      ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
      ctx.fill(this.paths[i]);
    }
    ctx.strokeStyle = T.muniLine; ctx.lineWidth = Math.min(0.5, 0.06 * s) * px + 0.25 * px; ctx.stroke(this.allMunis);
    ctx.strokeStyle = T.prov; ctx.lineWidth = 0.8 * px; ctx.stroke(this.lines.prov);
    ctx.strokeStyle = T.comm; ctx.lineWidth = 1.25 * px; ctx.stroke(this.lines.comm);
    ctx.strokeStyle = T.coast; ctx.lineWidth = 1.0 * px; ctx.stroke(this.lines.coast);
    if (focus) {
      if (this.hover >= 0 && this.hover !== this.selected) {
        ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1.4 * px; ctx.stroke(this.paths[this.hover]);
      }
      if (this.selected >= 0) {
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.6 * px; ctx.stroke(this.paths[this.selected]);
      }
    }
    ctx.restore();
    // labels in screen space
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.font = `600 ${13 * ui}px "Inter","Segoe UI",system-ui,sans-serif`;
    ctx.letterSpacing = `${5 * ui}px`;
    ctx.fillStyle = T.neighbourText; ctx.textAlign = "center";
    for (const nb of this.neighbours) if (nb.l) ctx.fillText(nb.n.toUpperCase(), nb.l[0] * s + ox, nb.l[1] * s + oy);
    ctx.font = `600 ${10 * ui}px "Inter","Segoe UI",system-ui,sans-serif`; ctx.letterSpacing = `${2 * ui}px`;
    ctx.textAlign = "left";
    ctx.fillText("ISLAS CANARIAS", ix0 * s + ox + 8 * ui, iy0 * s + oy + 12 * ui);
    ctx.letterSpacing = "0px";
    if (labels) this.paintLabels(ctx, w, h, view, ui);
    if (watermark) {
      const [x0, y0, x1, y1] = this.bounds;
      ctx.translate(((x0 + x1) / 2) * s + ox, ((y0 + y1) / 2) * s + oy);
      ctx.rotate(-0.3);
      ctx.font = `800 ${Math.round((x1 - x0) * s * 0.1)}px "Inter","Segoe UI",system-ui,sans-serif`;
      ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillText(watermark, 0, 0);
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
      ctx.font = `${big ? 600 : 500} ${(big ? 12 : 11) * ui}px "Inter","Segoe UI",system-ui,sans-serif`;
      const tw = ctx.measureText(l.n).width;
      const b = [X - 3 * ui, Y - 8 * ui, X + 7 * ui + tw, Y + 8 * ui];
      if (!free(b)) continue;
      boxes.push(b);
      ctx.beginPath(); ctx.arc(X, Y, (big ? 2.6 : 2) * ui, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff"; ctx.strokeStyle = THEME.halo; ctx.lineWidth = 1.5 * ui; ctx.fill(); ctx.stroke();
      ctx.lineWidth = 3.2 * ui; ctx.strokeStyle = THEME.halo; ctx.strokeText(l.n, X + 6 * ui, Y);
      ctx.fillStyle = big ? THEME.label : THEME.labelMinor; ctx.fillText(l.n, X + 6 * ui, Y);
      if (++placed > 260) break;
    }
  }

  draw() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paint(ctx, this.w, this.h, this.view);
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

  listen() {
    const cv = this.canvas;
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      const k = Math.exp(-e.deltaY * 0.0016), r = cv.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top, v = this.view;
      const s = Math.max(this.fitScale * 0.7, Math.min(this.fitScale * 60, v.s * k)), kk = s / v.s;
      this.view = { s, ox: mx - (mx - v.ox) * kk, oy: my - (my - v.oy) * kk };
      this.draw();
      this.onview?.();
    }, { passive: false });
    let drag = null;
    cv.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, v: this.view, moved: false }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (drag.moved) { this.view = { ...drag.v, ox: drag.v.ox + dx, oy: drag.v.oy + dy }; this.draw(); }
    });
    cv.addEventListener("pointerup", (e) => {
      const was = drag;
      drag = null;
      if (was && !was.moved) cv.dispatchEvent(new CustomEvent("pick", { detail: { x: e.clientX, y: e.clientY } }));
      else if (was) this.onview?.();
    });
    cv.addEventListener("dblclick", () => this.reset());
  }

  reset() {
    const cur = this.view;
    this.fit();
    const target = this.view;
    this.view = cur;
    this.animateView(target);
  }
}
