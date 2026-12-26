/**
 * A stand-in game master that calls no model. Deterministic, instant and free, so the app
 * can run and be tested with no key. Everything it writes is labelled as placeholder.
 */
import { ReadBack, RefereePlan, Situation, type AgentResult, type GameMaster, type ModelRef, type Option, type OrderTask } from "@desk/contracts";

export const FAKE_MODEL: ModelRef = { provider: "fake", model: "placeholder" };
const TAG = "Placeholder";
const NO_MODEL = "No model is connected. Add an API key in Settings to play properly.";

function result<T>(value: T): AgentResult<T> {
  return { value, usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, costUsd: 0 }, model: FAKE_MODEL, ms: 0 };
}

const FILLER = /\b(options?|plans?|and|then|first|next|after|that|with|plus|also|both|do|take|go|i|we|he|choose|pick|choice|please|yes|ok)\b/gi;

/** "A and C" or "B first, then E": the option keys named, in order, when the text is nothing but keys. */
export function optionKeysIn(text: string, options: Option[]): string[] {
  const keys = new Set<string>(options.map((o) => o.key));
  const found = [...text.matchAll(/\b([A-F])\b/g)].map((m) => m[1]!).filter((k) => keys.has(k));
  if (!found.length) return [];
  const rest = text.replace(/\b[A-F]\b/g, "").replace(FILLER, "").replace(/[^A-Za-z0-9]/g, "");
  return rest.length === 0 ? [...new Set(found)] : [];
}

export function createFakeGameMaster(): GameMaster {
  return {
    async interpret({ view, situation, orderText }) {
      const text = orderText.trim().replace(/\s+/g, " ");
      const who = view.ownForce[0]?.name ?? view.character.name;
      const keys = optionKeysIn(text, situation.options);
      const chosen = keys.map((k) => situation.options.find((o) => o.key === k)!);
      const tasks: OrderTask[] = chosen.length
        ? chosen.map((o, i) => ({ who, what: `${o.title}: ${o.plan}`, ...(chosen.length > 1 ? { when: i === 0 ? "first" : "next" } : {}) }))
        : [{ who, what: text || "No order was given." }];
      const restated = chosen.length ? chosen.map((o) => `${o.key} (${o.title})`).join(", then ") : text || "no order given";
      return result(
        ReadBack.parse({
          restated: `${TAG} read-back. Your order as written: ${restated}.`,
          tasks,
          characterLocation: `${view.character.name} stays at ${view.character.placeName} (${TAG.toLowerCase()}: assumed).`,
          assumptions: [`${TAG}: the order was copied, not understood. ${NO_MODEL}`],
        }),
      );
    },

    async referee({ world }) {
      const here = world.player.placeId;
      const other = world.units.find((u) => !u.playerCommand && u.side !== "allied" && u.side !== "neutral") ?? world.units.find((u) => !u.playerCommand);
      const seen = { confidence: "certain", basis: "saw", source: "own eyes", observedHoursAgo: 0, staleAfterHours: 12 } as const;
      return result(
        RefereePlan.parse({
          reasoning: `${TAG} plan. No model adjudicated this order; nothing moves and only placeholder observations are added.`,
          elapsedMinutes: 60,
          fixFacts: [],
          // Restates what the strategic sheet already says to watch: a real effect that changes nothing.
          always: world.strategic ? [{ type: "update_strategic", watch: [...(world.strategic.watch ?? [])] }] : [],
          checks: [
            {
              id: "fake1",
              name: `${TAG} test: the order is carried out smartly`,
              visibility: "open",
              base: 70,
              factors: [{ label: `${TAG} factor: clear orders`, mod: 5 }],
              onPass: [{ type: "observe", subject: { kind: "place", id: here }, statement: `${TAG} report: the order was carried out without trouble.`, placeId: here, ...seen }],
              onFail: [{ type: "observe", subject: { kind: "place", id: here }, statement: `${TAG} report: the order was carried out, but slowly.`, placeId: here, ...seen }],
              passLine: `${TAG}: it goes smoothly.`,
              failLine: `${TAG}: it goes slowly.`,
            },
            {
              id: "fake2",
              name: `${TAG} hidden test`,
              visibility: "sealed",
              base: 55,
              factors: [],
              // Restates the unit's present posture: a real effect on a real id that changes nothing.
              onPass: other ? [{ type: "set_unit", unitId: other.id, posture: other.posture }] : [],
              onFail: [],
            },
            {
              id: "fake3",
              name: `${TAG} test: a fresh report comes in`,
              visibility: "open",
              base: 40,
              factors: [],
              onPass: [{ type: "observe", subject: { kind: "matter" }, statement: `${TAG} report: the scouts have nothing new to add.`, confidence: "probable", basis: "told", source: "scouts", observedHoursAgo: 0.5, staleAfterHours: 6 }],
              onFail: [],
              passLine: `${TAG}: a rider comes in.`,
              failLine: `${TAG}: no word comes.`,
              onlyIf: { checkId: "fake1", result: "pass" },
            },
          ],
          stopsBecause: `${TAG}: an hour has passed. ${NO_MODEL}`,
        }),
      );
    },

    async narrate({ view, order, digest }, onSceneDelta) {
      const c = view.character;
      const force = view.ownForce.slice(0, 3).map((u) => `${u.name}: ${u.totalMen} men${u.guns ? ` and ${u.guns} guns` : ""} at ${u.placeName}.`);
      const beliefs = view.beliefs.slice(0, 3).map((b) => `${b.statement} (${b.confidence}, from ${b.source})`);
      const elsewhere = view.places.find((p) => p.id !== c.placeId)?.name ?? "the next village";
      const paragraphs = [
        `*${TAG} scene. ${NO_MODEL}*`,
        `It is ${view.nowText}. ${c.name} is at ${c.placeName}. His last order was: "${order.rawText.trim().replace(/\s+/g, " ")}"`,
        digest.lines.length ? digest.lines.map((l) => `- ${l}`).join("\n") : "Nothing new was seen or reported.",
        digest.stopsBecause,
      ];
      let scene = "";
      for (const p of paragraphs) {
        scene = scene ? `${scene}\n\n${p}` : p;
        onSceneDelta?.(scene);
      }
      return result(
        Situation.parse({
          headline: `${TAG} situation: ${digest.elapsedText} later, ${c.name} is at ${c.placeName}.`,
          recap: `${TAG} recap. ${c.name} is at ${c.placeName} on ${view.nowText}. His commander's intent: ${view.intent.headline}`,
          scene,
          knows: force.length ? force : [`${c.name} is at ${c.placeName}.`],
          suspects: beliefs.length ? beliefs : [`${TAG}: nothing is suspected.`],
          unknown: [`${TAG}: what the enemy means to do.`],
          options: [
            { key: "A", title: "Hold and watch", plan: `${TAG}: stay at ${c.placeName} and keep the scouts out.`, gain: "Nothing is risked.", risk: "Nothing is gained, and time passes." },
            { key: "B", title: "Send out scouts", plan: `${TAG}: send a small party to look further afield.`, gain: "Fresher reports.", risk: "The party may be seen." },
            { key: "C", title: `Move towards ${elsewhere}`, plan: `${TAG}: march the force towards ${elsewhere}.`, gain: "A change of ground.", risk: "Movement can be seen." },
            { key: "D", title: `Report to ${view.intent.from}`, plan: `${TAG}: write to ${view.intent.from} with what is known.`, gain: "His commander is kept informed.", risk: "A rider is away for some hours." },
            { key: "E", title: "Rest the men", plan: `${TAG}: stand the men down and feed them.`, gain: "Fresher men tomorrow.", risk: "Slower to react if surprised." },
          ],
        }),
      );
    },

    async ask({ view, question }) {
      const q = question.trim().replace(/\s+/g, " ");
      return result({
        mode: "charles" as const,
        answer: `${TAG} answer. ${NO_MODEL} Your question was: "${q}". ${view.character.name} is at ${view.character.placeName}, and it is ${view.nowText}.`,
        suggestOutside: false,
      });
    },

    async research({ question }) {
      const q = question.trim().replace(/\s+/g, " ");
      return result({
        title: `${TAG} note: ${q.slice(0, 60) || "no question"}`,
        answer: `${TAG} research. Nothing was looked up. ${NO_MODEL} Your question was: "${q}".`,
        sources: [{ title: `${TAG} source (an example, not a real reference)`, url: "https://example.org/placeholder-source" }],
        tags: [],
        spoiler: false,
      });
    },

    async summarise({ audience, entries }) {
      const dates = entries.map((e) => e.gameDate).filter((d): d is string => !!d).sort();
      const span = dates.length ? ` (${dates[0]} to ${dates[dates.length - 1]})` : "";
      const words = entries.map((e) => e.title.trim()).join("; ").split(/\s+/).slice(0, 200).join(" ");
      return result({
        title: `${TAG} chapter: ${entries.length} ${entries.length === 1 ? "entry" : "entries"}${span}`,
        text: `${TAG} chapter for the ${audience} record. ${NO_MODEL} It lists the titles of the entries it replaces and nothing more: ${words || "none"}.`,
        tags: [...new Set(entries.flatMap((e) => e.tags.map((t) => t.toLowerCase())))].slice(0, 12),
      });
    },

    async reveal({ world, question }) {
      const q = question.trim().replace(/\s+/g, " ");
      return result({
        answer: `${TAG} answer. ${NO_MODEL} Your question was: "${q}". The hidden record holds ${world.units.length} units and ${world.facts.length} facts, none of which is shown here.`,
      });
    },
  };
}
