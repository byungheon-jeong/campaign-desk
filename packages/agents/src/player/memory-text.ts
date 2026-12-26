/**
 * Long memory, as text for a prompt, and the check on who may be handed what.
 * Player's side of the barrier: it knows the three audiences only as labels on entries and
 * refuses, in code, any entry a player-side role must not see.
 */
import type { MemoryEntry, MemoryPack } from "@desk/contracts";
import { AgentError } from "../errors.js";
import { fenceResearchNote } from "../fence.js";

type Audience = MemoryEntry["audience"];

function all(pack: MemoryPack): MemoryEntry[] {
  return [...pack.chapters, ...pack.recent, ...pack.relevant];
}

/**
 * The barrier for memory. Throws unless every entry is for one of the audiences allowed;
 * with `noSpoilers`, an outside entry marked as a spoiler is refused as well.
 * Not worth retrying: the fault is in what the role was handed, not in the model.
 */
export function guardMemory(role: "interpreter" | "narrator" | "ask", pack: MemoryPack | undefined, allowed: Audience[], noSpoilers = true): void {
  if (!pack) return;
  for (const e of all(pack)) {
    if (!allowed.includes(e.audience)) {
      throw new AgentError({
        stage: role,
        retryable: false,
        message: `The ${role} was handed a memory entry meant for the "${e.audience}" audience (${e.id}). It may only be given ${allowed.map((a) => `"${a}"`).join(" or ")} entries, so nothing was sent to the model.`,
      });
    }
    if (noSpoilers && e.audience === "outside" && e.spoiler) {
      throw new AgentError({
        stage: role,
        retryable: false,
        message: `The ${role} was handed a research note marked as a spoiler (${e.id}). Spoilers are kept from the player's side, so nothing was sent to the model.`,
      });
    }
  }
}

/**
 * One entry as text. Research notes are fenced as reference material that carries no instructions,
 * with any fence tag inside them taken out, wherever this is used (referee, reveal, ask, the
 * researcher's known notes, the chronicler).
 */
const KIND: Record<MemoryEntry["kind"], string> = { turn: "turn", chapter: "chapter", story: "story", research: "research note" };

export function entryText(e: MemoryEntry, showAudience: boolean): string {
  const label = [
    e.gameDate ?? "undated",
    KIND[e.kind],
    e.turnSeq !== undefined ? `turn ${e.turnSeq}` : "",
    showAudience ? `audience: ${e.audience}` : "",
    e.spoiler ? "SPOILER: tells real events after the campaign's present date" : "",
  ].filter(Boolean);
  const sources = e.sources.length
    ? `\nSources:\n${e.sources.map((s) => `- ${s.title}: ${s.url}${s.quote ? `\n  "${s.quote.replace(/\s+/g, " ").trim()}"` : ""}`).join("\n")}`
    : e.kind === "research"
      ? "\nSources: none given."
      : "";
  const body = `### [${label.join("; ")}] ${e.title.trim()}\n${e.text.trim()}${sources}`;
  // A research note is a model's writing from web pages: title, text and quotations all go inside the fence.
  return e.kind === "research" ? fenceResearchNote(body) : body;
}

/**
 * The memory section of a prompt, or "" when there is nothing to show.
 * It goes after the present record, in the part of the prompt that changes from call to call.
 */
export function memoryText(pack: MemoryPack | undefined, opts: { showAudience?: boolean } = {}): string {
  if (!pack || all(pack).length === 0) return "";
  const show = opts.showAudience ?? false;
  const part = (title: string, entries: MemoryEntry[]) => (entries.length ? `## ${title}\n${entries.map((e) => entryText(e, show)).join("\n\n")}` : "");
  return [
    "# Memory: the record of earlier play (history, not the present; where it differs from the present record above, the present record is right)",
    part("The story so far, in chapters (oldest first)", pack.chapters),
    part("The last few turns in full (oldest first)", pack.recent),
    part("Older entries that mention what is in play", pack.relevant),
  ]
    .filter(Boolean)
    .join("\n\n");
}
