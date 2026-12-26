/**
 * Turns what the character knows into short lines for a prompt.
 * This file is on the player's side of the barrier: it may import the player's view and
 * nothing that carries hidden truth.
 */
import type { Component, Option, PlayerDigest, PlayerView, QAEntry, ReadBack, Situation, Strategic, Theatre } from "@desk/contracts";

const ARM_WORD: Record<Component["arm"], string> = {
  rifles: "rifles", infantry: "infantry", horse: "horse", lancers: "lancers", gunners: "gunners", staff: "staff", mixed: "mixed",
};

export function compositionText(parts: Component[]): string {
  const men = parts.filter((c) => c.men > 0).map((c) => `${c.men} ${ARM_WORD[c.arm]}`);
  const guns = parts.reduce((n, c) => n + (c.guns ?? 0), 0);
  if (guns > 0) men.push(`${guns} gun${guns === 1 ? "" : "s"}`);
  return men.join(", ") || "no men";
}

function hours(h: number): string {
  if (h < 1) return `${Math.max(0, Math.round(h * 60))} min`;
  return `${Math.round(h * 10) / 10} h`;
}

const FATIGUE = ["fresh", "tired", "worn", "spent"];

/** The contract's fixed labels for the three sides, in words that fit any campaign. */
export const SIDE_WORD = { allied: "own side", french: "enemy", neutral: "neutral" } as const;

function section(title: string, lines: string[]): string {
  return lines.length ? `## ${title}\n${lines.join("\n")}` : `## ${title}\n(none)`;
}

/* ───────────── the wider pictures ─────────────
 * Both sheets are player-safe by construction, so the same text serves both sides of the barrier.
 * `ids` adds the ids the referee needs to change them; the player's roles have no use for ids.
 */

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const MILES_PER_DEGREE = 69;
const NEAR_MILES = 12;

/** Rough distance in miles and compass direction from one point to another, good enough for words. */
function bearing(fromLon: number, fromLat: number, toLon: number, toLat: number): { miles: number; dir: string } {
  const dx = (toLon - fromLon) * Math.cos((((fromLat + toLat) / 2) * Math.PI) / 180) * MILES_PER_DEGREE;
  const dy = (toLat - fromLat) * MILES_PER_DEGREE;
  const angle = (Math.atan2(dx, dy) * 180) / Math.PI;
  return { miles: Math.hypot(dx, dy), dir: COMPASS[((Math.round(angle / 45) % 8) + 8) % 8]! };
}

/** "near Greywall", or "about 35 miles south-west of Greywall": a point of the sheet by its nearest named place. */
function whereOnSheet(theatre: Theatre, lon: number, lat: number): string {
  let best: { name: string; miles: number; dir: string } | undefined;
  for (const p of theatre.places) {
    const b = bearing(p.lon, p.lat, lon, lat);
    if (!best || b.miles < best.miles) best = { name: p.name, ...b };
  }
  if (!best) return `at ${lon.toFixed(2)}, ${lat.toFixed(2)}`;
  if (best.miles <= NEAR_MILES) return `near ${best.name}`;
  return `about ${Math.max(5, Math.round(best.miles / 5) * 5)} miles ${best.dir} of ${best.name}`;
}

const HELD_WORD = { allied: "held by his own side", french: "held by the enemy", neutral: "neutral", contested: "contested" } as const;
const TIDE_WORD = { allied: "going his side's way", french: "going the enemy's way", even: "in the balance", quiet: "quiet" } as const;
const STANCE_WORD: Record<Theatre["forces"][number]["stance"], string> = {
  advancing: "advancing", retreating: "retreating", besieging: "besieging", besieged: "besieged", holding: "holding", garrison: "in garrison", forming: "forming", raiding: "raiding",
};

/** The operational sheet in a few lines: each force with its stance, its heading in words, how sure and how old. */
export function theatreText(theatre: Theatre, opts: { ids?: boolean } = {}): string {
  const id = (x: string) => (opts.ids ? `[${x}] ` : "");
  const forces = theatre.forces.map((f) => {
    const end = f.heading?.length ? f.heading[f.heading.length - 1]! : undefined;
    const heading = end ? `, heading ${bearing(f.lon, f.lat, end[0], end[1]).dir} towards ${whereOnSheet(theatre, end[0], end[1]).replace(/^near /, "")}` : "";
    const tied = f.tacticalUnitIds?.length ?? 0;
    const sure = `${f.certainty}${f.asOfText ? `; ${f.asOfText}` : ""}`;
    const forReferee = opts.ids
      ? ` Position ${f.lon}, ${f.lat}.${tied ? ` STANDS FOR tactical unit${tied === 1 ? "" : "s"} ${f.tacticalUnitIds.map((u) => `[${u}]`).join(", ")}: on the player's sheet its certainty, age and strength are taken from the character's own beliefs about ${tied === 1 ? "that unit" : "those units"}, not from this line.` : ""}`
      : "";
    return `- ${id(f.id)}${f.name} (${SIDE_WORD[f.side]}${f.commander ? `; ${f.commander}` : ""}): ${f.strengthText}; ${whereOnSheet(theatre, f.lon, f.lat)}; ${STANCE_WORD[f.stance]}${heading}. ${f.note.trim()} (${sure})${forReferee}`;
  });
  const places = theatre.places.map((p) => `- ${id(p.id)}${p.name} (${p.kind}): ${HELD_WORD[p.held]}${opts.ids ? `; ${p.lon}, ${p.lat}` : ""}${p.note ? `. ${p.note}` : ""}`);
  const b = theatre.bounds;
  return [
    `${theatre.title}, as understood at ${theatre.asOf}. ${theatre.caveat}`.trim(),
    `The tactical sketch lies ${whereOnSheet(theatre, theatre.focus.lon, theatre.focus.lat)} (${theatre.focus.label}).`,
    opts.ids ? `The sheet runs from longitude ${b.west} to ${b.east} and latitude ${b.south} to ${b.north}; positions are longitude, latitude in degrees.` : "",
    `Forces:\n${forces.join("\n") || "(none)"}`,
    `Places:\n${places.join("\n") || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** How many of the latest differences from real history are written out in full. */
export const DIVERGENCES_SHOWN = 3;

/** The strategic sheet in a few lines: headline, fronts, politics by title, and only the latest few differences from real history. */
export function strategicText(strategic: Strategic, opts: { ids?: boolean } = {}): string {
  const id = (x: string) => (opts.ids ? `[${x}] ` : "");
  const fronts = strategic.fronts.map((f) => `- ${id(f.id)}${f.name} (${TIDE_WORD[f.tide]}): ${f.situation}`);
  const politics = strategic.politics.map((p) => `- ${id(p.id)}${p.place}: ${p.title}`);
  const all = strategic.divergences;
  const latest = all.slice(-DIVERGENCES_SHOWN).map((d) => `- ${id(d.id)}${d.when}, ${d.topic}. Really: ${d.otl} Here: ${d.ittl}${d.consequence ? ` So: ${d.consequence}` : ""}`);
  const earlier = opts.ids && all.length > DIVERGENCES_SHOWN ? `\nEarlier ones, by id: ${all.slice(0, -DIVERGENCES_SHOWN).map((d) => `[${d.id}] ${d.topic} (${d.when})`).join("; ")}` : "";
  return [
    `As understood at ${strategic.asOf}: ${strategic.headline}`,
    `Fronts:\n${fronts.join("\n") || "(none)"}`,
    `Politics:\n${politics.join("\n") || "(none)"}`,
    strategic.watch?.length ? `To watch:\n${strategic.watch.map((x) => `- ${x}`).join("\n")}` : "",
    all.length
      ? `Differences from real history (out-of-character knowledge, kept for the player; the character does not think in these terms): ${all.length} on the list. The latest ${Math.min(DIVERGENCES_SHOWN, all.length)}:\n${latest.join("\n")}${earlier}`
      : "Differences from real history: none listed.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function viewText(view: PlayerView): string {
  const placeName = new Map(view.places.map((p) => [p.id, p.name]));
  const name = (id: string) => placeName.get(id) ?? id;

  const who = view.character.name;
  const head = [
    `Campaign: ${view.campaignName}`,
    `Now: ${view.nowText} (${view.now}). Daylight left: ${hours(view.hoursOfDaylightLeft)}.`,
    `${view.character.name} is at ${view.character.placeName} [${view.character.placeId}]${view.character.with ? `, with ${view.character.with}` : ""}.`,
  ];

  const intent = [
    `From ${view.intent.from}, given ${view.intent.givenAt}: ${view.intent.headline}`,
    ...view.intent.points.map((p) => `- ${p}`),
  ];

  const own = view.ownForce.map((u) => {
    const seen = u.underEye ? "under his eye" : `not in sight; last report ${u.asOf}`;
    return `- [${u.id}] ${u.name}${u.commander ? ` (${u.commander})` : ""}: ${compositionText(u.composition)}; ${u.totalMen} men in all. At ${u.placeName} [${u.placeId}]${u.positionNote ? `, ${u.positionNote}` : ""}. ${u.posture}, ${FATIGUE[u.fatigue] ?? `fatigue ${u.fatigue}`}, ammunition ${Math.round(u.ammoPct)}%, food ${u.foodDays} days; ${seen}.`;
  });

  const beliefs = view.beliefs.map((b) => {
    const about = b.subject.id ? `${b.subject.kind}:${b.subject.id}` : b.subject.kind;
    const where = b.placeId ? ` Place: ${b.placeName ?? name(b.placeId)} [${b.placeId}].` : "";
    const strength = b.strength ? ` Strength: about ${b.strength.best} (${b.strength.low} to ${b.strength.high}).` : "";
    const flags = [b.state === "lost" ? "HE HAS LOST TRACK OF THIS" : "", b.stale ? "STALE" : ""].filter(Boolean).join(", ");
    return `- [${about}] ${b.statement}${where}${strength} (${b.confidence}; ${b.basis}; source: ${b.source}; ${hours(b.ageHours)} old${flags ? `; ${flags}` : ""})`;
  });

  const people = view.people.map((p) => `- ${p.name}, ${p.role} (${SIDE_WORD[p.side]}). ${p.where}. ${p.status}.${p.note ? ` ${p.note}` : ""}`);

  const letters = view.letters.map(
    (l) => `- From ${l.from} to ${l.to}, written ${l.writtenAt}${l.arrivedAt ? `, arrived ${l.arrivedAt}` : ""}: ${l.summary}\n  "${l.body.replace(/\s*\n\s*/g, " ")}"`,
  );

  const places = view.places.map((p) => {
    const bank = p.bank && p.bank !== "none" ? `, ${p.bank} bank` : "";
    return `- [${p.id}] ${p.name} (${p.kind}${bank}; sketch ${Math.round(p.x)},${Math.round(p.y)})${p.note ? `: ${p.note}` : ""}`;
  });

  const routes = view.routes.map((r) => {
    const c = r.crossing;
    const crossing = c
      ? `; crosses the river: foot ${c.foot ? "yes" : "no"}, horse ${c.horse ? "yes" : "no"}, guns ${c.guns ? "yes" : "no"}${c.note ? ` (${c.note})` : ""}`
      : "";
    return `- [${r.id}] ${name(r.from)} to ${name(r.to)}: ${r.miles} miles, ${r.kind.replace("_", " ")}${crossing}`;
  });

  return [
    `# What ${who} knows (${who} is the player's character)`,
    head.join("\n"),
    section("The campaign's own brief (written for this campaign: the setting, who the character is, the story so far)", [view.background.trim()]),
    section("His commander's intent", intent),
    section("Standing orders", view.standingOrders.map((s) => `- ${s}`)),
    section("His own force (exact where under his eye, otherwise as last reported)", own),
    section("What he believes about everything else (each with how sure, how he knows, and how old)", beliefs),
    section("People he knows", people),
    section("Letters he has received", letters),
    section("Places he knows (sketch positions are 0 to 100, north at the top, not to scale)", places),
    section("Routes he knows", routes),
    ...(view.theatre ? [section("The operational picture: the campaign as a whole, as an informed officer of his side understands it (open knowledge, except that a force he is himself in touch with is only as sure and as fresh as his own reports of it)", [theatreText(view.theatre)])] : []),
    ...(view.strategic ? [section("The strategic picture: the war at large and its politics, as a well-informed person of his side would put it", [strategicText(view.strategic)])] : []),
  ].join("\n\n");
}

export function optionLine(o: Option): string {
  return `${o.key}. ${o.title}: ${o.plan} Gain: ${o.gain} Risk: ${o.risk}`;
}

export function situationText(s: Situation): string {
  const list = (title: string, items: string[]) => (items.length ? `${title}:\n${items.map((i) => `- ${i}`).join("\n")}` : `${title}: (nothing listed)`);
  return [
    "# The situation as it was put to the player",
    `Headline: ${s.headline}`,
    `Recap: ${s.recap}`,
    `Scene:\n${s.scene.trim()}`,
    list("He knows", s.knows),
    list("He suspects", s.suspects),
    list("He does not know", s.unknown),
    `Options offered:\n${s.options.map(optionLine).join("\n")}`,
    s.recommendation ? `Recommendation: ${s.recommendation.speaker} would take ${s.recommendation.key}. ${s.recommendation.why}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function readBackText(r: ReadBack): string {
  const tasks = r.tasks.map((t) => {
    const extra = [t.where ? `at ${t.where}` : "", t.when ? `when: ${t.when}` : "", t.condition ? `if: ${t.condition}` : ""].filter(Boolean).join("; ");
    return `- ${t.who}: ${t.what}${extra ? ` (${extra})` : ""}`;
  });
  return [
    `Order as read back: ${r.restated}`,
    `Tasks:\n${tasks.join("\n") || "- (none)"}`,
    `The character himself: ${r.characterLocation}`,
    r.assumptions.length ? `Assumptions:\n${r.assumptions.map((a) => `- ${a}`).join("\n")}` : "",
    r.question ? `Question asked: ${r.question}` : "",
    r.warning ? `Warning given by ${r.warning.speaker}: ${r.warning.text}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function digestText(d: PlayerDigest): string {
  const open = d.rolls.open.map((r) => `- ${r.name}: needed ${r.odds} or less, rolled ${r.roll}: ${r.pass ? "passed" : "failed"}.${r.line ? ` ${r.line}` : ""}`);
  return [
    "# What happened, as far as the character could see",
    `From ${d.from} to ${d.to} (${d.elapsedText}).`,
    `Dice he could see:\n${open.join("\n") || "- (none)"}`,
    d.rolls.sealedCount > 0
      ? `${d.rolls.sealedCount} further test${d.rolls.sealedCount === 1 ? " was" : "s were"} decided out of his sight. Nothing about ${d.rolls.sealedCount === 1 ? "it" : "them"} is known to him or to you.`
      : "",
    `What he saw, heard and was told:\n${d.lines.map((l) => `- ${l}`).join("\n") || "- (nothing new)"}`,
    `Why play stops here: ${d.stopsBecause}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function historyText(history: QAEntry[], keep = 6): string {
  const recent = history.filter((h) => h.mode !== "reveal").slice(-keep);
  if (!recent.length) return "";
  return `Earlier questions this turn:\n${recent.map((h) => `Q: ${h.question}\nA (${h.mode === "outside" ? "out of character" : h.mode === "research" ? "out of character, looked up in real sources" : "in character"}): ${h.answer}`).join("\n")}`;
}
