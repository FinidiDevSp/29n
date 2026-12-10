// «Descubre»: everything the map can show, as a gallery of cards with a real thumbnail of the map and a question.
// Before it, 14 buttons of the same weight and 12 maps inside a drop-down: people never found most of them.
//
// A card does what its old button does (the buttons stay in the page, hidden, with their behaviour: before the first
// votes, the toasts that say when a view turns on). Thumbnails: brand/descubre/<id>.jpg (tools/miniaturas.py); without
// one the card shows a plain tile. The latest «Análisis» articles come from analisis/index.json (tools/blog.py).

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** kind: view (a data-mode button), extra (an option of «Más mapas»), panel (a button that opens a side panel), link. */
export const SECTIONS = [
  { title: "Lo esencial", cards: [
    { id: "change", kind: "view", q: "¿Dónde ha cambiado el ganador?", sub: "Cambios frente a 2023" },
    { id: "compare", kind: "view", q: "2023 frente a 2026, con una cortina", sub: "Arrástrala sobre el mapa" },
    { id: "bubbles", kind: "view", q: "¿Y si cada pueblo pesara lo que vota?", sub: "Un círculo por municipio" },
    { id: "turnout", kind: "view", q: "¿Dónde se votó más?", sub: "Participación" },
    { id: "senate", kind: "view", q: "¿Quién gana el Senado en tu provincia?", sub: "Senadores por provincia e isla" },
  ] },
  { title: "Rankings y herramientas", cards: [
    { id: "rank", kind: "panel", q: "Los que cambian, los más reñidos, los más fieles", sub: "Lo más llamativo" },
    { id: "pact", kind: "panel", q: "¿Quién suma 176?", sub: "Calculadora de pactos" },
    // only with the final results (main.js passes hide: ["mesa"] before them)
    { id: "mesa", kind: "panel", q: "¿Quién entra en la Mesa del Congreso?", sub: "Calculadora de la Mesa (23 de diciembre)" },
    { id: "size", kind: "panel", q: "¿Votan distinto el campo y la ciudad?", sub: "El voto por tamaño del municipio" },
    { id: "age", kind: "panel", q: "¿Votan distinto los pueblos jóvenes y los envejecidos?", sub: "Edad y voto (datos del INE)" },
    { id: "drawer", kind: "panel", q: "Escaños, diputados y senadores", sub: "Hemiciclo y electos por provincia" },
    { id: "thread", kind: "panel", q: "Imágenes listas para redes", sub: "Hilo de 4 a 6 imágenes con texto" },
  ] },
  { title: "Más mapas", cards: [
    { id: "mirror", kind: "extra", q: "¿Qué pueblo vota igual que España?", sub: "Pueblo espejo" },
    { id: "margin", kind: "extra", q: "¿Dónde se ganó por los pelos?", sub: "Margen de victoria" },
    { id: "second", kind: "extra", q: "¿Quién quedó segundo?", sub: "Segundo partido" },
    { id: "abst", kind: "extra", q: "¿Ganó la abstención?", sub: "Abstención contra ganador" },
    { id: "seat", kind: "extra", q: "¿Cuántos votos faltaron para un escaño?", sub: "Último escaño por provincia" },
    { id: "frag", kind: "extra", q: "¿Dónde está más repartido el voto?", sub: "Fragmentación" },
    { id: "blank", kind: "extra", q: "¿Dónde hubo más blanco y nulo?", sub: "Blanco y nulo" },
    { id: "strong", kind: "extra", q: "¿Cuáles son los feudos de cada partido?", sub: "Feudos" },
    { id: "sorpasso", kind: "extra", q: "¿Dónde un partido adelanta a otro?", sub: "Sorpasso entre dos" },
    { id: "swing", kind: "extra", q: "¿Dónde sube o baja un partido?", sub: "Frente a 2023" },
    { id: "giro", kind: "extra", q: "¿Hacia dónde gira el voto?", sub: "Flechas de giro" },
    { id: "turnchg", kind: "extra", q: "¿Dónde se votó más que en 2023?", sub: "Participación frente a 2023" },
  ] },
  { title: "Para ver y leer", cards: [
    // its thumbnail: the map of the territories that vote at 480×360, made with the page by tools/elecciones2027.py
    { id: "elecciones-2027", kind: "link", href: "elecciones-2027/", img: "elecciones-2027/miniatura.jpg",
      q: "¿Cuándo son las próximas elecciones?", sub: "23 de mayo de 2027: qué se vota y dónde" },
    { id: "la-noche", kind: "link", href: "la-noche/", q: "La noche electoral en vídeo", sub: "El escrutinio, municipio a municipio" },
    { id: "resultados", kind: "link", href: "resultados/", q: "La página de tu municipio", sub: "Resultados, 2023 y padrón" },
    { id: "como-funciona", kind: "link", href: "como-funciona/", q: "¿De dónde salen los datos?", sub: "Cómo funciona" },
  ] },
];
export const COUNT = SECTIONS.reduce((n, s) => n + s.cards.filter((c) => c.kind !== "link").length, 0);
/** The name of a view on the Descubre button while it is on (the views and maps that only Descubre opens). */
export function labelOf(mode) {
  const id = typeof mode === "string" ? mode.split(":")[0] : null;
  for (const s of SECTIONS) for (const c of s.cards) if (c.id === id && (c.kind === "view" || c.kind === "extra")) return c.sub;
  return null;
}

let posts = null; // the latest articles of «Análisis» (null: not asked yet; []: none)
let newsletter = false; // the weekly newsletter is open (tools/boletin.py, boletin.json «activo»)
async function latestPosts() {
  if (posts) return posts;
  try {
    const r = await fetch("analisis/index.json", { cache: "no-cache" }), d = r.ok ? await r.json() : null;
    posts = d ? d.posts.slice(0, 3) : [];
    newsletter = !!d?.boletin;
  } catch { posts = []; }
  return posts;
}

const card = (c, extra = "") => {
  const tag = c.href ? `a href="${esc(c.href)}"` : `button type="button" data-kind="${c.kind}" data-id="${c.id}"`;
  const img = c.img || `brand/descubre/${c.id}.jpg`;
  return `<${tag} class="dc ${c.kind}${extra}">
    <span class="dc-img"><img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()"></span>
    <span class="dc-t"><b>${esc(c.q)}</b><span>${esc(c.sub)}</span></span></${c.href ? "a" : "button"}>`;
};

/** Fill the panel. go(card) does what the card says. */
export async function renderDiscover(root, { go, current, hide = [] }) {
  const on = (id) => (typeof current === "string" && current.split(":")[0] === id ? " on" : "");
  const body = (list) => SECTIONS.map((s) => `<section class="dc-sec"><h4>${s.title}</h4><div class="dc-grid">${
    s.cards.filter((c) => !hide.includes(c.id)).map((c) => card(c, on(c.id))).join("")}${s.title === "Para ver y leer" ? list : ""}</div></section>`).join("");
  root.innerHTML = body("");
  const list = await latestPosts();
  const nl = newsletter ? card({ href: "boletin/", id: "boletin", q: "Recibe el boletín cada semana", sub: "Los análisis y un dato del mapa, en tu correo" }, " post") : "";
  if (list.length || nl) {
    root.innerHTML = `<section class="dc-sec"><h4>Análisis</h4><div class="dc-grid">${list.map((p) => card({ href: `analisis/${p.slug}/`, img: p.thumb,
      q: p.title, sub: p.date_text }, " post")).join("")}${nl}</div></section>` + body("");
  }
  root.querySelectorAll("button.dc").forEach((b) => (b.onclick = () => go(b.dataset.kind, b.dataset.id)));
}
