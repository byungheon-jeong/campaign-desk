/**
 * Long memory, the engine's part: the two entries filed for every resolved turn, the names used to
 * find older entries, and the one-paragraph setting. All written by code; no model, no clock.
 */
import { MemoryEntry } from "@desk/contracts";
import type { GameTime, PlayerView, Resolution, Roll, Situation, Turn, World } from "@desk/contracts";
import { leakCheck, stringsIn } from "./leak.ts";
import { WIDER_PREFIX } from "./effects.ts";
import { formatGameTime } from "./time.ts";
import { buildPlayerView } from "./view.ts";

export const MAX_MEMORY_TERMS = 24;
const MAX_TAGS = 40;
const TITLE_ORDER_CHARS = 90;
const EVENT_CHARS = 220;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when `name` stands in `textLower` as whole words. Both are lower case. */
function mentions(textLower: string, name: string): boolean {
  if (name === "") return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${esc(name)}(?![\\p{L}\\p{N}])`, "u").test(textLower);
}

type Named = { name: string; person: boolean };

/** Every name the view carries: people, places, his own units, and units he has reports of. */
function namesInView(view: PlayerView): Named[] {
  const out: Named[] = [];
  for (const p of view.people) out.push({ name: p.name, person: true });
  for (const p of view.places) out.push({ name: p.name, person: false });
  for (const u of view.ownForce) out.push({ name: u.name, person: false });
  // A marker's label is the unit's name, or the belief's sentence when no unit is named: skip sentences.
  for (const m of view.markers) if (m.label.length <= 40 && !/[.!?]$/.test(m.label.trim())) out.push({ name: m.label, person: false });
  return out;
}

/** Lower-case names from the view that occur in the text. A person also counts when only the surname is used. */
function namesMentioned(view: PlayerView, text: string): string[] {
  const t = text.toLowerCase();
  const found: string[] = [];
  for (const n of namesInView(view)) {
    const name = n.name.trim().toLowerCase();
    if (name === "" || found.includes(name)) continue;
    const last = name.split(/\s+/).at(-1) ?? "";
    if (mentions(t, name) || (n.person && last.length >= 3 && last !== name && mentions(t, last))) found.push(name);
  }
  return found;
}

/**
 * Names of the people, places and units in play, lower case, for finding older entries:
 * the character's place and his own units, then every name in the view that occurs in the
 * situation or the order. No duplicates; at most 24.
 */
export function memoryTerms(view: PlayerView, situation: Situation, orderText?: string): string[] {
  const out: string[] = [];
  const add = (s: string | undefined) => {
    const v = (s ?? "").trim().toLowerCase();
    if (v !== "" && !out.includes(v)) out.push(v);
  };
  if (view.places.some((p) => p.id === view.character.placeId)) add(view.character.placeName);
  for (const u of view.ownForce) add(u.name);
  const text = [...stringsIn(situation), orderText ?? ""].join("\n");
  for (const n of namesMentioned(view, text)) add(n);
  return out.slice(0, MAX_MEMORY_TERMS);
}

/** One player-safe paragraph: what the campaign is, who the character is, the date. Uses no hidden field. */
export function settingLine(world: World): string {
  const me = world.people.find((p) => p.id === world.player.personId);
  const first = (world.background ?? "").split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).find((p) => p !== "") ?? "";
  const who = me ? `The player's character is ${me.name}${me.role.trim() ? `, ${me.role.trim()}` : ""}.` : "";
  return [`${world.campaignName}.`, who, `The date is ${formatGameTime(world.now)}.`, first].filter((s) => s !== "").join(" ");
}

/** "27 March 1700, 3 pm to 4 pm", or with the second date when the span crosses midnight. */
function spanText(from: GameTime, to: GameTime): string {
  const strip = (t: GameTime) => formatGameTime(t).replace(/^\S+ /, "");
  const a = strip(from);
  const b = strip(to);
  if (from === to) return a;
  const [ad, bd] = [a.split(", ")[0], b.split(", ")[0]];
  return ad === bd ? `${a} to ${b.split(", ").slice(1).join(", ")}` : `${a} to ${b}`;
}

function shorten(s: string, max: number): string {
  const one = s.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

const rollLine = (r: Roll): string => {
  const factors = r.factors.length ? ` (${r.factors.map((f) => `${f.label} ${f.mod >= 0 ? "+" : ""}${f.mod}`).join("; ")})` : "";
  if (r.skipped) return `- [${r.visibility}] ${r.name}: odds ${r.odds}%${factors}; not thrown (its condition was not met)`;
  return `- [${r.visibility}] ${r.name}: odds ${r.odds}%${factors}; rolled ${r.roll}; ${r.pass ? "passed" : "failed"}${r.line ? `. ${r.line}` : ""}`;
};

/**
 * The two shelf entries for a resolved turn, built by code with no model.
 *
 *  - `player`: the order as read back, the open rolls with their lines, what the character saw
 *    (the digest), why play stopped, and the next headline if given. Built only from the order,
 *    the digest and the player's view, so it holds nothing from a sealed roll. Any line that
 *    would trip `leakCheck` against the world after the turn is left out, so the entry always passes.
 *  - `hidden`: the referee's reasoning, the facts fixed, every roll (sealed ones too) with odds
 *    and result, and a compact list of events.
 *
 * `turn` must carry its confirmed order and its plan. `before` is the world the turn started from.
 * Ids are `<turn id>:player` and `<turn id>:hidden`, so filing the same turn twice is harmless.
 *
 * `createdAt`: the engine has no clock. Pass the wall-clock ISO time to stamp the entries with it.
 * Left out, it is derived from the game time the turn ended at ("1700-03-27T16:00" becomes
 * "1700-03-27T16:00:00.000Z"), which is deterministic but is not a real time of writing.
 */
export function chronicleEntries(turn: Turn, before: World, after: Resolution, nextHeadline?: string, createdAt?: string): { player: MemoryEntry; hidden: MemoryEntry } {
  if (!turn.order) throw new Error(`Turn ${turn.seq} has no confirmed order: nothing to chronicle.`);
  if (!turn.plan) throw new Error(`Turn ${turn.seq} has no plan: nothing to chronicle.`);
  const { order, plan } = turn;
  const { digest, world } = after;
  const stamp = createdAt ?? `${digest.to}:00.000Z`;
  const span = spanText(digest.from, digest.to);
  const safe = (s: string) => leakCheck(world, s).length === 0;

  /* ── the player's record ── */
  const restated = order.readBack.restated.trim() || order.rawText.trim();
  const orderForTitle = safe(restated) && restated !== "" ? shorten(restated, TITLE_ORDER_CHARS) : "orders given";
  const p: string[] = [];
  const say = (line: string) => {
    if (line.trim() !== "" && safe(line)) p.push(line);
  };
  say(`Order: ${restated}`);
  if (order.readBack.characterLocation.trim()) say(`He himself: ${order.readBack.characterLocation.trim()}`);
  say(`Time taken: ${digest.elapsedText}.`);
  if (digest.rolls.open.length) {
    p.push("Chances taken:");
    for (const r of digest.rolls.open) say(`- ${r.name}: odds ${r.odds}%, rolled ${r.roll}, ${r.pass ? "passed" : "failed"}${r.line ? `. ${r.line}` : ""}`);
  }
  const wider = digest.lines.filter((l) => l.startsWith(WIDER_PREFIX));
  const near = digest.lines.filter((l) => !l.startsWith(WIDER_PREFIX));
  if (near.length) {
    p.push("What he saw and heard:");
    for (const l of near) say(`- ${l}`);
  }
  if (wider.length) {
    p.push("News of the wider war (the operational and strategic sheets changed):");
    for (const l of wider) say(`- ${l.slice(WIDER_PREFIX.length).replace(/^./, (c) => c.toUpperCase())}`);
  }
  say(`Why play stopped: ${digest.stopsBecause}`);
  if (nextHeadline !== undefined && nextHeadline.trim() !== "") say(`Next: ${nextHeadline.trim()}`);
  const playerText = p.join("\n");

  const viewBefore = buildPlayerView(before);
  const viewAfter = buildPlayerView(world);
  const playerTags: string[] = [];
  for (const t of [...memoryTerms(viewBefore, turn.situation, `${order.rawText}\n${restated}`), ...namesMentioned(viewAfter, playerText)]) {
    if (!playerTags.includes(t) && safe(t)) playerTags.push(t);
  }

  const player = MemoryEntry.parse({
    id: `${turn.id}:player`,
    kind: "turn",
    audience: "player",
    gameDate: turn.startedAt,
    title: `${span}: ${orderForTitle}`,
    text: playerText,
    tags: playerTags.slice(0, MAX_TAGS),
    sources: [],
    spoiler: false,
    turnSeq: turn.seq,
    createdAt: stamp,
  });

  /* ── the referee's record ── */
  const h: string[] = [];
  h.push(`Order: ${restated}`);
  h.push(`Reasoning: ${plan.reasoning}`);
  const fixed = [...plan.fixFacts.map((f) => f.statement), ...after.events.filter((e) => e.type === "fact_added" || e.type === "fact_fixed").map((e) => String((e.payload as { statement?: unknown })?.statement ?? ""))];
  const fixedLines = [...new Set(fixed.filter((s) => s.trim() !== ""))];
  if (fixedLines.length) h.push("Facts fixed:", ...fixedLines.map((s) => `- ${s}`));
  if (after.rolls.length) h.push("Rolls:", ...after.rolls.map(rollLine));
  const eventLines = after.events
    .filter((e) => e.type !== "roll" && e.type !== "roll_skipped")
    .map((e) => {
      const body = e.payload === undefined || e.payload === null ? "" : JSON.stringify(e.payload);
      return `- ${e.type}${body ? ` ${body.length > EVENT_CHARS ? `${body.slice(0, EVENT_CHARS)}…` : body}` : ""}`;
    });
  if (eventLines.length) h.push("Events:", ...eventLines);
  h.push(`Stopped because: ${plan.stopsBecause}`);

  // Whatever the effects touched: any unit, person or place whose id appears in an event.
  const touched = new Set(stringsIn(after.events.map((e) => e.payload)));
  const hiddenTags: string[] = [];
  for (const w of [before, world]) {
    for (const x of [...w.units, ...w.people, ...w.places]) {
      const name = x.name.trim().toLowerCase();
      if (touched.has(x.id) && name !== "" && !hiddenTags.includes(name)) hiddenTags.push(name);
    }
  }

  const hidden = MemoryEntry.parse({
    id: `${turn.id}:hidden`,
    kind: "turn",
    audience: "hidden",
    gameDate: turn.startedAt,
    title: `${span}: referee's record of turn ${turn.seq}`,
    text: h.join("\n"),
    tags: hiddenTags.slice(0, MAX_TAGS),
    sources: [],
    spoiler: false,
    turnSeq: turn.seq,
    createdAt: stamp,
  });

  return { player, hidden };
}
