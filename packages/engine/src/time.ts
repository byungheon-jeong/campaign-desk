import type { GameTime } from "@desk/contracts";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

type Parts = { y: number; mo: number; d: number; h: number; mi: number };

function parts(t: GameTime): Parts {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(t);
  if (!m) throw new Error(`Bad game time: ${t}`);
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), h: Number(m[4]), mi: Number(m[5]) };
}

/** Minutes since the Unix epoch, treating game time as if it were UTC. Pure arithmetic; no clock is read. */
export function toMinutes(t: GameTime): number {
  const p = parts(t);
  return Math.round(Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) / 60000);
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function fromMinutes(minutes: number): GameTime {
  const d = new Date(minutes * 60000);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function addMinutes(t: GameTime, minutes: number): GameTime {
  return fromMinutes(toMinutes(t) + Math.round(minutes));
}

export function hoursBetween(earlier: GameTime, later: GameTime): number {
  return (toMinutes(later) - toMinutes(earlier)) / 60;
}

/** "Wednesday 27 March 1811, 3 pm" */
export function formatGameTime(t: GameTime): string {
  const p = parts(t);
  const weekday = WEEKDAYS[new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()]!;
  let clock: string;
  if (p.mi === 0 && p.h === 12) clock = "12 noon";
  else if (p.mi === 0 && p.h === 0) clock = "12 midnight";
  else {
    const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
    clock = `${h12}${p.mi === 0 ? "" : `.${pad(p.mi)}`} ${p.h < 12 ? "am" : "pm"}`;
  }
  return `${weekday} ${p.d} ${MONTHS[p.mo - 1]} ${p.y}, ${clock}`;
}

function clockMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":");
  return Number(h) * 60 + Number(m);
}

export function minuteOfDay(t: GameTime): number {
  const p = parts(t);
  return p.h * 60 + p.mi;
}

export function isNight(minuteOfDayValue: number, sunrise: string, sunset: string): boolean {
  return minuteOfDayValue < clockMinutes(sunrise) || minuteOfDayValue >= clockMinutes(sunset);
}

/** Splits the span [from, from+elapsed) into minutes of daylight and minutes of dark. */
export function dayNightMinutes(from: GameTime, elapsedMinutes: number, sunrise: string, sunset: string): { day: number; night: number } {
  let day = 0;
  let night = 0;
  let mod = minuteOfDay(from);
  for (let i = 0; i < elapsedMinutes; i++) {
    if (isNight(mod, sunrise, sunset)) night++;
    else day++;
    mod = (mod + 1) % 1440;
  }
  return { day, night };
}

export function hoursOfDaylightLeft(now: GameTime, sunrise: string, sunset: string): number {
  const mod = minuteOfDay(now);
  if (isNight(mod, sunrise, sunset)) return 0;
  return Math.round(((clockMinutes(sunset) - mod) / 60) * 100) / 100;
}

/** "45 minutes", "3 hours", "1 day 2 hours 30 minutes" */
export function elapsedText(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const out: string[] = [];
  if (d) out.push(`${d} day${d === 1 ? "" : "s"}`);
  if (h) out.push(`${h} hour${h === 1 ? "" : "s"}`);
  if (m || out.length === 0) out.push(`${m} minute${m === 1 ? "" : "s"}`);
  return out.join(" ");
}
