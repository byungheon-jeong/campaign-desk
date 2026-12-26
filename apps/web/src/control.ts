/** A soft picture of who holds the country, made from the places each side holds and where its forces stand. No React. */
import type { Theatre } from "@desk/contracts";

const SIDE_RGB = { light: { allied: [44, 79, 124], french: [162, 58, 46] }, dark: { allied: [134, 174, 222], french: [224, 138, 124] } } as const;
const PLACE_WEIGHT: Record<Theatre["places"][number]["kind"], number> = { capital: 1.6, fortress: 1.4, city: 1.3, port: 1.1, town: 0.8, pass: 0.4 };
const made = new Map<string, string>();

/**
 * A picture the size of `bounds`, to be stretched over the sheet: blue where the allies hold the country,
 * red where the French do, clear where the balance is even. Each held place and each force pulls on the
 * ground about it, falling off with the cube of the distance; forces count for less than fortresses.
 */
export function buildControl(theatre: Pick<Theatre, "places" | "forces" | "relief">, bounds: Theatre["bounds"], theme: "light" | "dark", peak = 0.24): string {
  if (typeof document === "undefined") return "";
  const k = Math.cos((((bounds.north + bounds.south) / 2) * Math.PI) / 180);
  const spanX = (bounds.east - bounds.west) * k, spanY = bounds.north - bounds.south;
  const cols = 280, rows = Math.max(2, Math.round((cols * spanY) / spanX));
  const pulls: { x: number; y: number; w: number }[] = [];
  for (const p of theatre.places) {
    if (p.held !== "allied" && p.held !== "french") continue;
    pulls.push({ x: p.lon * k, y: p.lat, w: PLACE_WEIGHT[p.kind] * (p.held === "allied" ? 1 : -1) });
  }
  for (const f of theatre.forces) {
    if (f.side !== "allied" && f.side !== "french") continue;
    const size = f.echelon === "army" ? 0.9 : f.echelon === "corps" ? 0.6 : f.echelon === "irregulars" || f.echelon === "detachment" ? 0.15 : 0.35;
    pulls.push({ x: f.lon * k, y: f.lat, w: size * (f.side === "allied" ? 1 : -1) });
  }
  if (!pulls.length) return "";
  const key = `${theatre.relief ? theatre.relief.heights.length : 0}|${theme}|${peak}|${cols}x${rows}|${bounds.west},${bounds.south},${bounds.east},${bounds.north}|${pulls.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.w}`).join(";")}`;
  const had = made.get(key);
  if (had !== undefined) return had;
  const canvas = document.createElement("canvas");
  canvas.width = cols; canvas.height = rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(cols, rows);
  // Distances are softened by a little under a tenth of the sheet so no place is a hard dot.
  const soft = Math.max(spanX, spanY) * 0.035, soft3 = soft * soft * soft;
  const rgb = SIDE_RGB[theme];
  for (let r = 0; r < rows; r++) {
    const y = bounds.north - (spanY * (r + 0.5)) / rows;
    for (let c = 0; c < cols; c++) {
      const x = bounds.west * k + (spanX * (c + 0.5)) / cols;
      let sum = 0, all = 0;
      for (const p of pulls) {
        const d = Math.hypot(p.x - x, p.y - y);
        const w = Math.abs(p.w) / (d * d * d + soft3);
        sum += w * Math.sign(p.w); all += w;
      }
      const v = all > 0 ? sum / all : 0; // -1 French .. +1 allied
      const strength = Math.min(1, Math.abs(v) * 1.35);
      const col = v >= 0 ? rgb.allied : rgb.french;
      const i = (r * cols + c) * 4;
      img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2];
      // Nothing is held at sea: where the heights say water, leave it clear.
      const rl = theatre.relief;
      const sea = !!rl && rl.heights.length >= rl.cols * rl.rows && (rl.heights[Math.min(rl.rows - 1, Math.floor(((r + 0.5) / rows) * rl.rows)) * rl.cols + Math.min(rl.cols - 1, Math.floor(((c + 0.5) / cols) * rl.cols))] ?? 0) <= 0;
      img.data[i + 3] = sea ? 0 : Math.round(255 * peak * strength * strength);
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL("image/png");
  made.set(key, url);
  if (made.size > 8) made.delete(made.keys().next().value!);
  return url;
}
