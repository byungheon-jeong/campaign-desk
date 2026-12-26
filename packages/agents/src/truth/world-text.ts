/**
 * Turns the hidden truth into short lines for the referee and the reveal role.
 * Truth side of the barrier: nothing on the player's side may import this file.
 */
import type { Roll, World } from "@desk/contracts";
import { SIDE_WORD, compositionText, strategicText, theatreText } from "../player/view-text.js";

function section(title: string, lines: string[]): string {
  return `## ${title}\n${lines.length ? lines.join("\n") : "(none)"}`;
}

const FATIGUE = ["fresh", "tired", "worn", "spent"];

export function worldText(world: World): string {
  const placeName = new Map(world.places.map((p) => [p.id, p.name]));
  const personName = new Map(world.people.map((p) => [p.id, p.name]));
  const place = (id: string) => `${placeName.get(id) ?? "?"} [${id}]`;

  const head = [
    `Campaign: ${world.campaignName}`,
    `Now: ${world.now}. Sunrise ${world.sunrise}, sunset ${world.sunset}.`,
    `The player's character is ${personName.get(world.player.personId) ?? "the person"} [${world.player.personId}], at ${place(world.player.placeId)}${world.player.unitId ? `, with unit [${world.player.unitId}]` : ", with no unit"}.`,
  ];

  const places = world.places.map((p) => {
    const bank = p.bank && p.bank !== "none" ? `, ${p.bank} bank` : "";
    const hidden = p.knownToPlayer === false ? " NOT KNOWN TO THE CHARACTER." : "";
    return `- [${p.id}] ${p.name} (${p.kind}${bank}; sketch ${Math.round(p.x)},${Math.round(p.y)})${p.note ? `: ${p.note}` : ""}${hidden}`;
  });

  const routes = world.routes.map((r) => {
    const c = r.crossing;
    const crossing = c
      ? `; river crossing: foot ${c.foot ? "yes" : "no"}, horse ${c.horse ? "yes" : "no"}, guns ${c.guns ? "yes" : "no"}${c.note ? ` (${c.note})` : ""}`
      : "";
    const k = r.knownCrossing;
    const believed = k
      ? ` THE CHARACTER STILL BELIEVES this crossing is: foot ${k.foot ? "yes" : "no"}, horse ${k.horse ? "yes" : "no"}, guns ${k.guns ? "yes" : "no"}. He has not observed the change.`
      : "";
    const hidden = r.knownToPlayer === false ? " NOT KNOWN TO THE CHARACTER." : "";
    return `- [${r.id}] ${place(r.from)} to ${place(r.to)}: ${r.miles} miles, ${r.kind.replace("_", " ")}${crossing}.${believed}${hidden}`;
  });

  const units = world.units.map((u) => {
    const men = u.composition.reduce((n, c) => n + c.men, 0);
    const lines = [
      `- [${u.id}] ${u.name} (${SIDE_WORD[u.side]}${u.playerCommand ? ", UNDER THE CHARACTER'S COMMAND" : ""}${u.commanderId ? `; commander ${personName.get(u.commanderId) ?? "?"} [${u.commanderId}]` : ""}): ${compositionText(u.composition)}; ${men} men in all. At ${place(u.placeId)}${u.positionNote ? `, ${u.positionNote}` : ""}. ${u.posture}, ${FATIGUE[u.fatigue ?? 0] ?? u.fatigue}, ammunition ${Math.round(u.ammoPct ?? 100)}%, food ${u.foodDays ?? 3} days.`,
    ];
    if (u.intent) lines.push(`  Intends: ${u.intent}`);
    if (u.believes?.length) lines.push(`  Believes: ${u.believes.join(" | ")}`);
    return lines.join("\n");
  });

  const people = world.people.map((p) => {
    const hidden = p.knownToPlayer === false ? " NOT KNOWN TO THE CHARACTER." : "";
    return `- [${p.id}] ${p.name}, ${p.role} (${SIDE_WORD[p.side]}). At ${place(p.placeId)}${p.unitId ? `, with [${p.unitId}]` : ""}. ${p.status ?? "well"}.${p.note ? ` ${p.note}` : ""}${p.hiddenNote ? ` HIDDEN: ${p.hiddenNote}` : ""}${hidden}`;
  });

  const facts = world.facts.map((f) => {
    const state = f.status === "unset" ? "UNSET, must be fixed before it can affect a result" : f.learnedAt ? `fixed; the character learned it ${f.learnedAt}` : "fixed; hidden from the character";
    return `- [${f.id}] (${state}) ${f.statement}`;
  });

  const beliefs = world.beliefs
    .filter((b) => !b.supersededBy)
    .map((b) => {
      const about = b.subject.id ? `${b.subject.kind}:${b.subject.id}` : b.subject.kind;
      const where = b.placeId ? ` Place: ${place(b.placeId)}.` : "";
      const strength = b.strength ? ` Strength: about ${b.strength.best} (${b.strength.low} to ${b.strength.high}).` : "";
      return `- [${about}] ${b.statement}${where}${strength} (${b.confidence}; ${b.basis}; source: ${b.source}; observed ${b.observedAt}${b.state === "lost" ? "; he has lost track" : ""})`;
    });

  const letters = world.letters.map(
    (l) => `- [${l.id}] ${l.from} to ${l.to}, written ${l.writtenAt}, due ${l.dueAt}, ${l.status.replace("_", " ")}${l.arrivedAt ? ` (arrived ${l.arrivedAt})` : ""}: ${l.summary}`,
  );

  const intent = [`From ${world.intent.from}, given ${world.intent.givenAt}: ${world.intent.headline}`, ...world.intent.points.map((p) => `- ${p}`)];

  return [
    "# The true state of the campaign",
    head.join("\n"),
    section("The campaign's own brief (known to the player: the setting, who the character is, the story so far)", [world.background.trim()]),
    section("The campaign's own brief, hidden part (never shown to the player)", world.hiddenBackground?.trim() ? [world.hiddenBackground.trim()] : []),
    section("Places (sketch positions are 0 to 100, north at the top, not to scale)", places),
    section("Routes", routes),
    section("Units, where they truly are", units),
    section("People", people),
    section("Hidden facts", facts),
    section("His commander's intent for the character", intent),
    section("The character's standing orders", (world.standingOrders ?? []).map((s) => `- ${s}`)),
    section("What the character currently believes (this is all he knows of the above)", beliefs),
    section("Letters", letters),
    section(
      "The operational sheet (SHOWN TO THE PLAYER: the campaign as a whole, as his side understands it; changed only by update_theatre_force and set_theatre_place)",
      world.theatre ? [theatreText(world.theatre, { ids: true })] : ["This campaign has no operational sheet. Do not use update_theatre_force or set_theatre_place."],
    ),
    section(
      "The strategic sheet (SHOWN TO THE PLAYER: the war and its politics, and how this timeline differs from real history; changed only by update_strategic and note_divergence)",
      world.strategic ? [strategicText(world.strategic, { ids: true })] : ["This campaign has no strategic sheet. Do not use update_strategic or note_divergence."],
    ),
  ].join("\n\n");
}

export function rollsText(rolls: Roll[]): string {
  return rolls
    .map((r) => (r.skipped ? `${r.name}: not run` : `${r.name} (${r.visibility}): needed ${r.odds}, rolled ${r.roll}, ${r.pass ? "passed" : "failed"}`))
    .join("; ");
}
