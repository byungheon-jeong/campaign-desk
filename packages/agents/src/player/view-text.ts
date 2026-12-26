/**
 * Turns what the character knows into short lines for a prompt.
 * This file is on the player's side of the barrier: it may import the player's view and
 * nothing that carries hidden truth.
 */
import type { Component, Option, PlayerDigest, PlayerView, QAEntry, ReadBack, Situation } from "@desk/contracts";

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
