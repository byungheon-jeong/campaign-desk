import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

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
});
