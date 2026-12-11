// What the Snippets card is, with no editor in it (SnippetsView reads this; the editor,
// SnippetCanvas, is Fabric and loads only in the browser). All positions are in the
// design's 660-wide space; the PNG is that scaled up to 1080.
export type Snip = { level: number; colour: number; font: string; ink: number; line1: string; line2: string; sector: string; facts: string[]; bullets: string[]; email: string; phone: string };
/** A change asked for in words. `body` is a text size in PNG pixels, or BIGGER / SMALLER. */
export type Patch = Partial<Snip> & { body?: number };
export const BIGGER = 9999;
export const SMALLER = -9999;

export const COLOURS = [
  { name: "mint", words: ["mint", "green"], hex: "#01fea3" },
  { name: "yellow", words: ["yellow", "lemon"], hex: "#e9ee57" },
  { name: "peach", words: ["peach", "cream", "beige"], hex: "#fed790" },
  { name: "cyan", words: ["cyan", "blue", "aqua", "turquoise", "teal"], hex: "#41f4e3" },
  { name: "orange", words: ["orange"], hex: "#ffaa5b" },
];
// The job's level sets the card's colour and its badge, as in the old system (owner,
// 14 Nov: keep that and the free colour, without a busier screen). `colour` is an index
// into COLOURS; the badge words are the old ones ("level - Executive" read as a typo).
export const LEVELS = [
  { pill: "Junior Level", short: "Junior", colour: 1 },
  { pill: "Executive Level", short: "Executive", colour: 0 },
  { pill: "Mid Level", short: "Mid", colour: 2 },
  { pill: "Senior Level", short: "Senior", colour: 3 },
  { pill: "C-Level", short: "C-Level", colour: 4 },
];
export const FONTS = ["Poppins", "Outfit", "Montserrat", "Jost", "Quicksand", "Figtree"];
export const INKS = ["#000000", "#165b42", "#ffffff"];
export const FACT_LABELS = ["Location", "Company", "Package", "Gender"];
/** The roles of the four detail pills, in FACT_LABELS' order. */
export const FACT_ROLES = ["location", "company", "salary", "gender"];

/** The foot of the card: the TA's own contact. */
export const contactLine = (email: string, phone: string) => `TA :   E : ${email}${phone ? `   |   M : ${phone}` : ""}`;
export const emailIn = (line: string) => /E\s*:\s*([^\s|]+@[^\s|]+)/.exec(line)?.[1] ?? "";
export const phoneIn = (line: string) => /M\s*:\s*(\+?\d[\d ()-]{5,}\d)/.exec(line)?.[1] ?? "";

// ---- The card's artwork: the ground, badge tab, sector band and requirements panel.
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function hexHsl(h: string) {
  const [r, g, b] = hexRgb(h).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hue * 60 + 360) % 360, s * 100, l * 100];
}
const hslRgb = (h: number, s: number, l: number) => {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l / 100 - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
  };
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
};
/** The colour's own hue, turned `shift` degrees and set to a darker lightness: the
 *  card's deep greens, which for mint are measured from the design. */
const deep = (hex: string, light: number, sat: number, shift: number) => {
  const [h, s] = hexHsl(hex);
  return hslRgb(h - shift, s * sat, light);
};
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(" ")})`;
const rgb = (c: number[]) => `rgb(${c.join(" ")})`;

/** Paints the 660 x 660 artwork in the given colour. The caller sets the scale. */
export function paintGround(ctx: CanvasRenderingContext2D, colour: number) {
  const hex = COLOURS[colour].hex;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, 660, 660, 28);
  ctx.clip();
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, 660, 660);

  // Level badge, top right: darker at the top, lighter at the foot.
  let g = ctx.createLinearGradient(0, 0, 0, 71);
  g.addColorStop(0, rgb(deep(hex, 23.7, 0.65, 14)));
  g.addColorStop(1, rgb(deep(hex, 43.7, 0.51, 18)));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(401, -30, 241, 101, 24);
  ctx.fill();

  // Sector band: deep at the left, easing out into the colour.
  // The stops are the design's measured easing (fast at first, flattening out).
  g = ctx.createLinearGradient(0, 0, 660, 0);
  const band = deep(hex, 21.6, 0.94, 5);
  const full = hexRgb(hex);
  [[0, 0], [0.0909, 0.176], [0.1818, 0.345], [0.303, 0.534], [0.4545, 0.723], [0.606, 0.865], [0.757, 0.959], [0.909, 1]].forEach(([at, t]) => g.addColorStop(at, mix(band, full, t)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 133, 660, 62);

  // The requirements panel: deep at the left, the colour at the right.
  g = ctx.createLinearGradient(0, 0, 660, 0);
  g.addColorStop(0, rgb(deep(hex, 16.9, 0.94, 7.4)));
  g.addColorStop(1, rgb(deep(hex, hexHsl(hex)[2] * 0.86, 1, 2)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 434, 660, 180);
  ctx.restore();
}
