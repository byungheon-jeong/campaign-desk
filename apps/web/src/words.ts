/** Small helpers that turn numbers and timestamps into plain British English. */
import type { Component, Confidence, Crossing, MapMarker } from "@desk/contracts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "1811-03-27T15:00" → "27 March, 3 pm" */
export function gameTimeWords(t: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(t);
  if (!m) return t;
  const day = Number(m[3]);
  const month = MONTHS[Number(m[2]) - 1] ?? "";
  const h = Number(m[4]);
  const min = m[5] ?? "00";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const clock = h === 0 && min === "00" ? "midnight" : h === 12 && min === "00" ? "noon" : `${h12}${min === "00" ? "" : "." + min} ${h < 12 ? "am" : "pm"}`;
  return `${day} ${month}, ${clock}`;
}

export function ageWords(hours: number): string {
  if (hours < 0.25) return "just now";
  if (hours < 0.75) return "half an hour ago";
  if (hours < 1.5) return "an hour ago";
  if (hours < 36) return `${Math.round(hours)} hours ago`;
  const days = Math.round(hours / 24);
  return days <= 1 ? "a day ago" : `${days} days ago`;
}

/** Short form for map labels: "6 h", "2 d". */
export function ageShort(hours: number): string {
  if (hours < 0.75) return "now";
  if (hours < 36) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} d`;
}

export function daylightWords(hours: number): string {
  if (hours <= 0) return "Dark";
  if (hours < 0.4) return "Light almost gone";
  const whole = Math.floor(hours);
  const frac = hours - whole;
  const half = frac >= 0.25 && frac < 0.75;
  const n = frac >= 0.75 ? whole + 1 : whole;
  const num = n === 0 ? "½" : half ? `${n}½` : `${n}`;
  const plural = n === 1 && !half ? "hour" : n === 0 ? "hour" : "hours";
  return `About ${num} ${plural} of daylight left`;
}

export function sourcedWords(args: { ageHours: number; source: string; confidence: Confidence; seen?: boolean }): string {
  const age = ageWords(args.ageHours);
  const own = /^own eyes/i.test(args.source.trim());
  if (own) return `seen with his own eyes ${age}, ${args.confidence}`;
  return `${args.seen ? "seen" : "reported"} ${age} by ${args.source}, ${args.confidence}`;
}

export function markerWords(m: MapMarker): string {
  if (m.kind === "own") return "under his own eye";
  if (m.kind === "lost") return `lost track of; last ${sourcedWords({ ...m })}`;
  return sourcedWords({ ...m, seen: m.kind === "seen" });
}

export const MARKER_KIND_WORDS: Record<MapMarker["kind"], string> = {
  own: "With him",
  own_detached: "His, out of sight",
  seen: "In sight",
  reported: "Reported",
  stale: "Old report",
  lost: "Lost track of",
};

export type Tier = "clear" | "likely" | "unknown";
/** The marker's tier; an older server that sends none is read from the kind of marker. */
export function tierOf(m: MapMarker): Tier {
  const t = (m as { tier?: Tier }).tier;
  if (t === "clear" || t === "likely" || t === "unknown") return t;
  return m.kind === "own" || m.kind === "seen" ? "clear" : m.kind === "stale" || m.kind === "lost" ? "unknown" : "likely";
}
export const TIER_WORDS: Record<Tier, string> = { clear: "Clear", likely: "Very likely", unknown: "Unknown" };
export const TIER_MEANS: Record<Tier, string> = {
  clear: "seen, or certain and fresh",
  likely: "good word, or ageing",
  unknown: "a guess, a rumour, old or lost",
};
/** "Very likely: reported 3 hours ago by scouts on the ridge, probable." */
export function tierSentence(m: MapMarker): string {
  const t = tierOf(m);
  const tail = t === "clear" ? "" : t === "likely" ? " He would act on it, but has not seen it himself just now." : m.kind === "lost" ? " It could be anywhere by now." : " Treat it as a guess.";
  return `${TIER_WORDS[t]}: ${markerWords(m)}.${tail}`;
}

export function compositionWords(c: Component[]): string {
  const parts = c.filter((x) => x.men > 0).map((x) => `${x.men.toLocaleString("en-GB")} ${x.arm}`);
  return parts.length ? parts.join(", ") : "none";
}

export function crossingWords(c: Crossing): string {
  const yes: string[] = [];
  const no: string[] = [];
  (c.foot ? yes : no).push("men on foot");
  (c.horse ? yes : no).push("horses");
  (c.guns ? yes : no).push("guns");
  const a = yes.length ? `Passable for ${list(yes)}` : "Not passable";
  const b = no.length && yes.length ? `; not for ${list(no)}` : "";
  return `${a}${b}.${c.note ? " " + c.note : ""}`;
}

function list(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

export const FATIGUE_WORDS = ["fresh", "tired", "worn", "spent"];

export function foodWords(days: number): string {
  if (days <= 0) return "none";
  if (days < 1) return "under a day";
  const d = Math.round(days * 2) / 2;
  return `${d} ${d === 1 ? "day" : "days"}`;
}

export function ammoWords(pct: number): string {
  if (pct >= 95) return "full";
  if (pct <= 0) return "none";
  return `${Math.round(pct)}%`;
}

export function money(n: number): string {
  return `$${n.toFixed(2)}`;
}
