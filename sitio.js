// The pages outside the map (tools/sitio.py copies it to web/sitio.js). Everything is in the HTML and shown without
// JS; this only collapses long grids and tables, filters by party and searches by name.
(() => {
  // as sitio.fold(): without accents, lower case, L’Hospitalet = L'Hospitalet
  const fold = (s) => s.replace(/\u2019/g, "'").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const el = (tag, cls) => { const e = document.createElement(tag); e.className = cls; if (tag === "button") e.type = "button"; return e; };
  const num = (n) => n.toLocaleString("es-ES");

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
      more.hidden = open || hit.length <= n;
      more.textContent = `Ver los ${num(hit.length)} ${noun}`.trim();
      if (none) none.hidden = hit.length > 0;
      if (say) live.textContent = hit.length ? `${num(hit.length)} ${hit.length === 1 ? "resultado" : "resultados"}` : "Ningún resultado";
    };
    more.onclick = () => { const first = hit[n]; open = true; draw(); first?.focus(); };
    filters.forEach((b) => b.addEventListener("click", () => {
      party = b.dataset.filter;
      filters.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      draw(true);
    }));
    if (q) q.addEventListener("input", () => draw(true));
    if (tools) tools.hidden = false;
    draw();
  });

  // collapsed tables: <table data-more="4" data-more-label="Ver las 9 candidaturas">
  document.querySelectorAll("table[data-more]").forEach((t) => {
    const rows = t.tBodies[0] ? [...t.tBodies[0].rows] : [], n = +t.dataset.more;
    if (rows.length <= n) return;
    rows.slice(n).forEach((r) => { r.hidden = true; });
    const b = el("button", "more sub");
    b.textContent = t.dataset.moreLabel || `Ver las ${rows.length}`;
    b.onclick = () => {
      rows.forEach((r) => { r.hidden = false; });
      rows[n].tabIndex = -1;
      rows[n].focus();
      b.remove();
    };
    (t.closest(".tbl") || t).after(b);
  });

  // the phone's menu (a <details>, works without JS): closes on a click outside or Escape
  const menu = document.querySelector("details.menu");
  if (menu) {
    document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.open = false; });
  }
})();
