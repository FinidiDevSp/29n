// The pages outside the map (tools/sitio.py copies it to web/sitio.js). Everything is in the HTML and shown without
// JS; this only collapses long grids and tables, filters by party, searches by name and adds the motion («Viva»).
(() => {
  // as sitio.fold(): without accents, lower case, L’Hospitalet = L'Hospitalet
  const fold = (s) => s.replace(/\u2019/g, "'").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const el = (tag, cls) => { const e = document.createElement(tag); e.className = cls; if (tag === "button") e.type = "button"; return e; };
  const num = (n) => n.toLocaleString("es-ES");

  // expand and collapse («Viva»): the box's height changes smoothly (once per click at `t`, the event's time); when
  // it shrinks, the old content stays (old) until it has shrunk, then apply() again (it may have changed meanwhile: a
  // filter) and fin()
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const resize = (box, apply, old, fin, t) => {
    const h0 = box.getBoundingClientRect().height;
    box.getAnimations().forEach((a) => a.cancel());
    apply();
    const h1 = box.getBoundingClientRect().height;
    box.style.overflow = "";
    if (still() || Math.abs(h1 - h0) < 2) return fin && fin();
    if (old) old();
    box.style.overflow = "hidden";
    // over by 480 ms after the click: what is below moves only right after it (no layout shift counts); it holds the
    // last height (fill) until the content is put right, in the same frame (no flash of the old content)
    const a = box.animate([{ height: h0 + "px" }, { height: h1 + "px" }], { easing: "cubic-bezier(.16,1,.3,1)", fill: "forwards",
      duration: Math.max(0, Math.min(450, 280 + Math.abs(h1 - h0) * 0.22, 480 - (performance.now() - t))) });
    a.finished.then(() => { if (old) apply(); a.cancel(); box.style.overflow = ""; if (fin) fin(); }, () => {});
  };
  // what is new comes in staggered (and is never left as «not seen yet» by the reveal on scroll)
  const appear = (items) => items.forEach((e, k) => {
    e.classList.remove("fx-r", "fx-bar");
    if (!still()) e.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
      { duration: 420, delay: Math.min(k, 14) * 28, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" });
  });
  // after collapsing, back to the box if it was left above, as far as its button stays on screen
  const back = (box, b) => {
    const top = box.getBoundingClientRect().top, d = Math.max(top - 90, b.getBoundingClientRect().bottom - innerHeight + 24);
    if (top < 70) scrollBy({ top: d, behavior: still() ? "auto" : "smooth" });
  };
  const label = (b, open, text) => { b.textContent = open ? "Ver menos" : text; b.setAttribute("aria-expanded", String(open)); };

  // grids of tiles: data-collapse="16" shows the first 16 and «Ver los N …»; [data-filter] by data-p; the search on data-q
  document.querySelectorAll(".tilebox").forEach((box) => {
    const grid = box.querySelector(".tiles");
    if (!grid) return;
    const tiles = [...grid.children], n = +grid.dataset.collapse || Infinity, noun = grid.dataset.noun || "";
    const tools = box.querySelector(".tools"), q = box.querySelector(".tools input"), none = box.querySelector(".none");
    const filters = [...box.querySelectorAll("[data-filter]")];
    const more = el("button", "more"), live = el("p", "vh");
    live.setAttribute("aria-live", "polite");
    grid.after(more);
    box.append(live);
    let party = "", open = false, hit = tiles;
    const draw = (say) => {
      const s = q ? fold(q.value) : "";
      hit = tiles.filter((t) => (!party || t.dataset.p === party) && (!s || (t.dataset.q || fold(t.textContent)).includes(s)));
      tiles.forEach((t) => { t.hidden = true; });
      hit.forEach((t, i) => { t.hidden = !open && i >= n; });
      more.hidden = hit.length <= n;
      label(more, open, `Ver los ${num(hit.length)} ${noun}`.trim());
      if (none) none.hidden = hit.length > 0;
      if (say) live.textContent = hit.length ? `${num(hit.length)} ${hit.length === 1 ? "resultado" : "resultados"}` : "Ningún resultado";
    };
    more.onclick = (e) => {
      if (open) return resize(grid, () => { open = false; draw(); }, () => hit.forEach((t) => { t.hidden = false; }), () => back(box, more), e.timeStamp);
      const first = hit[n];
      resize(grid, () => { open = true; draw(); }, 0, 0, e.timeStamp);
      appear(hit.slice(n));
      first?.focus({ preventScroll: true });
    };
    // a filter or a search while the height animates: it ends at once, then the grid is drawn again
    const redraw = () => { grid.getAnimations().forEach((a) => a.finish()); draw(true); };
    filters.forEach((b) => b.addEventListener("click", () => {
      party = b.dataset.filter;
      filters.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      redraw();
    }));
    if (q) q.addEventListener("input", redraw);
    if (tools) tools.hidden = false;
    draw();
  });

  // collapsed tables: <table data-more="4" data-more-label="Ver las 9 candidaturas"> (in a .tbl, or wrapped in a div)
  document.querySelectorAll("table[data-more]").forEach((t) => {
    const rows = t.tBodies[0] ? [...t.tBodies[0].rows] : [], n = +t.dataset.more, extra = rows.slice(n);
    if (!extra.length) return;
    let box = t.closest(".tbl"), open = false;
    if (!box) { box = document.createElement("div"); t.before(box); box.append(t); }
    const b = el("button", "more sub"), text = t.dataset.moreLabel || `Ver las ${rows.length}`;
    const show = (v) => () => extra.forEach((r) => { r.hidden = !v; });
    show(false)();
    label(b, open, text);
    b.onclick = (e) => {
      open = !open;
      label(b, open, text);
      if (!open) return resize(box, show(false), show(true), () => back(box, b), e.timeStamp);
      resize(box, show(true), 0, 0, e.timeStamp);
      appear(extra);
      extra[0].tabIndex = -1;
      extra[0].focus({ preventScroll: true });
    };
    box.after(b);
  });

  // the phone's menu (a <details>, works without JS): closes on a click outside or Escape
  const menu = document.querySelector("details.menu");
  if (menu) {
    document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.open = false; });
  }

  // «Viva» (the CSS is in estilo.css): the header on scroll; what is below the screen at load (and only that, so
  // nothing visible blinks) is marked as not seen yet and appears as it comes in, the bars draw themselves and the
  // band's figures count up to their value. With «reduce motion», nothing.
  const hdr = document.querySelector("header.site");
  if (hdr) { const s = () => hdr.classList.toggle("fx-scrolled", scrollY > 8); addEventListener("scroll", s, { passive: true }); s(); }

  // the side column (sitio.cols()): the section being read marked in its index (the last h2 above a third of the
  // screen; the last one at the end of the page); it steps aside while something wider than the text (an article's
  // map across the page, not a table) is in the upper part of the screen
  const side = document.querySelector(".side");
  if (side) {
    const links = [...side.querySelectorAll(".side-toc a")], heads = links.map((a) => document.getElementById(a.hash.slice(1)));
    let f = 0; // once per frame
    const at = () => f || (f = requestAnimationFrame(() => {
      let k = -1;
      f = 0;
      heads.forEach((h, i) => { if (h && h.getBoundingClientRect().top < innerHeight / 3) k = i; });
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) k = links.length - 1;
      links.forEach((a, i) => (i === k ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    }));
    addEventListener("scroll", at, { passive: true });
    at();
    const text = side.previousElementSibling, wide = new Set();
    if (window.IntersectionObserver) {
      const o = new IntersectionObserver((es) => {
        es.forEach(({ target: e, isIntersecting: v }) => (v && e.offsetWidth > text.offsetWidth + 20 ? wide.add(e) : wide.delete(e)));
        side.classList.toggle("away", wide.size > 0);
      }, { rootMargin: "-70px 0px -30% 0px" });
      text.querySelectorAll(".prose > *").forEach((e) => o.observe(e));
    }
  }
  if (still() || !window.IntersectionObserver) return;
  const H = innerHeight, below = (e) => e.getBoundingClientRect().top > H, counts = new Map();
  // seen: it comes in (staggered by --d); the marks go when it has finished, or after 1.2 s + --d if transitionend
  // never comes (a filter hid it), so the cards keep their own hover transitions
  const show = (e, n) => {
    io.unobserve(e);
    const r = counts.get(e);
    if (r) { counts.delete(e); return r(); }
    const d = Math.min(n, 12) * 45, done = () => { e.classList.remove("fx-r", "fx-bar"); e.style.removeProperty("--d"); };
    e.style.setProperty("--d", d + "ms");
    e.classList.add("in");
    e.addEventListener("transitionend", (t) => { if (t.target === e && /opacity|clip-path/.test(t.propertyName)) done(); });
    setTimeout(done, 1200 + d);
  };
  const io = new IntersectionObserver((es) => {
    const k = new Map(); // what comes in together, staggered among its siblings
    es.forEach(({ target: e, isIntersecting }) => {
      if (!isIntersecting) return;
      const n = k.get(e.parentNode) || 0;
      k.set(e.parentNode, n + 1);
      show(e, n);
    });
  }, { rootMargin: "1000000px 0px -8% 0px" }); // above the screen counts as seen: what a jump skipped is not left hidden
  // the end of the page: what is too close to it to cross the observer's line (the footer) comes in too
  const end = () => {
    if (scrollY + innerHeight < document.documentElement.scrollHeight - 2) return;
    document.querySelectorAll(".fx-r:not(.in), .fx-bar:not(.in)").forEach((e, n) => show(e, n));
    counts.forEach((run, b) => { counts.delete(b); run(); });
  };
  addEventListener("scroll", end, { passive: true });
  addEventListener("resize", end, { passive: true });
  addEventListener("load", end);
  // what takes the focus (Tab) is seen: the CSS shows it at once, this keeps it so
  addEventListener("focusin", (f) => document.querySelectorAll(".fx-r:not(.in)").forEach((e) => e.contains(f.target) && show(e, 0)));
  const mark = (sel, cls) => document.querySelectorAll(sel).forEach((e) => { if (below(e)) { e.classList.add(cls); io.observe(e); } });
  mark("main > :not(.cols), .cols-text > :not(.prose), .prose > *, .tiles > .tile, .rep, .band .stat, footer.site .fgrid > *, footer.site .fbottom", "fx-r");
  mark(".stack, .bar, .e27 .mapa img", "fx-bar");

  // a figure counts only if it is a plain number («8.132», «83,1 %»): not «101.º», names or anything else
  const dots = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  document.querySelectorAll(".band .stat b").forEach((b) => {
    const t = b.textContent, m = !b.children.length && t.trim().match(/^(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d+))?(\s*%)?$/);
    if (!m) return;
    const d = m[2] ? m[2].length : 0, to = +(m[1].replace(/\./g, "") + "." + (m[2] || 0));
    const fmt = (v) => { const [i, f] = v.toFixed(d).split("."); return dots(i) + (d ? "," + f : "") + (m[3] || ""); };
    const run = () => {
      const t0 = performance.now(), step = (now) => {
        const p = Math.min(1, Math.max(0, now - t0) / 1100);
        b.textContent = p < 1 ? fmt(to * (1 - (1 - p) ** 4)) : t;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step); // the first frame writes the first value (without frames, the real one stays)
    };
    if (below(b)) { counts.set(b, run); io.observe(b); } else run();
  });
  end();
})();
