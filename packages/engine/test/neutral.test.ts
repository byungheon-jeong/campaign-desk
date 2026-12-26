import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validatePlan } from "../src/index.ts";
import { check, makeWorld, plan, type EffectInput } from "./fixture.ts";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

/** Words that belong to one campaign. None may appear anywhere in the source: not in messages, code or comments. */
const CAMPAIGN_WORDS = /Charles|Wellington|Wellesley|1811|Peninsula|French|British|Portug|Napoleon/;

describe("the app is not about one campaign", () => {
  it("no source file names a campaign's people, places, dates or armies", () => {
    const all = files(src);
    expect(all.length).toBeGreaterThan(0);
    for (const file of all) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => expect(line, `${relative(src, file)}:${i + 1}`).not.toMatch(CAMPAIGN_WORDS));
    }
  });

  it("the validator's messages name the campaign's own character, or nobody", () => {
    const sealed = (e: EffectInput) => plan({ checks: [check({ id: "s", visibility: "sealed", passLine: undefined, failLine: undefined, onFail: [e] })] });
    const plans = [
      sealed({ type: "move_player", toPlaceId: "ford" }),
      sealed({ type: "set_unit", unitId: "bde", fatigue: 2 }),
      sealed({ type: "send_letter", from: "chief", to: "hero", summary: "Orders.", body: "Come in.", etaHours: 1 }),
      plan({ always: [{ type: "send_letter", from: "chief", to: "hero", summary: "They will burn the mill.", body: "The ford floods at night.", etaHours: 1 }] }),
    ];
    const named = makeWorld();
    named.people.find((p) => p.id === named.player.personId)!.name = "Aurelia Varro";
    const nameless = makeWorld();
    nameless.people = nameless.people.filter((p) => p.id !== nameless.player.personId);
    const said = (w: typeof named) => plans.flatMap((p) => validatePlan(w, p)).join("\n");

    const a = said(named);
    expect(a).toContain("sealed check must not carry anything Aurelia Varro would see");
    expect(a).toContain("Aurelia Varro knows where he himself goes");
    expect(a).toContain("is under Aurelia Varro's eye");
    expect(a).toContain("the letter is addressed to Aurelia Varro");
    expect(a).toContain("the summary of a letter to Aurelia Varro gives away something hidden");
    expect(a).not.toMatch(CAMPAIGN_WORDS);

    const b = said(nameless);
    expect(b).toContain("sealed check must not carry anything the player's character would see");
    expect(b).not.toMatch(CAMPAIGN_WORDS);
  });
});
