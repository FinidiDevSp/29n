// Brand «Qué vota mi pueblo» on the canvases (exported images, timelapse, social card): the symbol and the brand font
// (Figtree, self-hosted in brand/, built by tools/brand.py). Palette: navy #08111C, off-white #EEF2F7, slate #93A3B8,
// amber #FFD23F; never a party colour.

export const BRAND_NAME = "Qué vota mi pueblo";
export const BRAND_FONT = '"Figtree","Inter","Segoe UI",system-ui,sans-serif';

const asset = (name) => new URL(`../brand/${name}`, import.meta.url).href;
const image = (name) => { const img = new Image(); img.src = asset(name); return img; };
/** The symbol for dark backgrounds (white outline) and the horizontal logo for dark backgrounds. */
export const SYMBOL = image("symbol-negative.svg");
export const LOGO = image("logo-negative.svg");

// the font, also for the pages without style.css (web/dev/): a canvas only uses fonts that are already loaded
const fonts = [800, 600].map((w) => {
  const f = new FontFace("Figtree", `url("${asset(`figtree-${w}.woff2`)}") format("woff2")`, { weight: String(w) });
  document.fonts.add(f);
  return f.load().catch(() => {});
});
// Inter (the interface's font; style.css loads it too), one variable file for weights 400-800
const inter = new FontFace("Inter", `url("${asset("inter.woff2")}") format("woff2")`, { weight: "400 800" });
document.fonts.add(inter);
fonts.push(inter.load().catch(() => {}));
/** Resolves when the images and the font can be drawn on a canvas (the exports are synchronous: await it once). */
export const brandReady = Promise.all([...[SYMBOL, LOGO].map((img) => img.decode().catch(() => {})), ...fonts]);

const drawable = (img) => img.complete && img.naturalWidth > 0;

/** The signature of an image: the symbol and the text (the public address), right-aligned at (right, baseline).
 *  `size` is the font size; returns the width it takes. */
export function paintSignature(ctx, text, right, baseline, size = 20, color = "#eef2f7") {
  ctx.save();
  ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color; ctx.font = `800 ${size}px ${BRAND_FONT}`;
  ctx.fillText(text, right, baseline);
  let w = ctx.measureText(text).width;
  if (drawable(SYMBOL)) {
    const h = size * 1.6, sw = h * (SYMBOL.naturalWidth / SYMBOL.naturalHeight);
    ctx.drawImage(SYMBOL, right - w - size * 0.45 - sw, baseline - h * 0.8, sw, h);
    w += size * 0.45 + sw;
  }
  ctx.restore();
  return w;
}

/** The horizontal logo with its height h, its top-left corner at (x, y); returns its width. */
export function paintLogo(ctx, x, y, h) {
  if (!drawable(LOGO)) return 0;
  const w = h * (LOGO.naturalWidth / LOGO.naturalHeight);
  ctx.drawImage(LOGO, x, y, w, h);
  return w;
}
