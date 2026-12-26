import { describe, expect, it } from "vitest";
import { buildPlayerView } from "../src/index.ts";
import { makeWorld } from "./fixture.ts";

describe("buildPlayerView and relief", () => {
  it("passes the height grid and each known route's line through to the view", () => {
    const w = makeWorld();
    const heights = Array.from({ length: 64 }, (_, i) => 700 + i);
    w.map.elevation = { cols: 8, rows: 8, heights, caveat: "Drawn for the test.", spots: [{ name: "Bare Hill", x: 30, y: 30, metres: 745 }] };
    w.map.terrain = [{ id: "t-brook", kind: "stream", points: [[30, 40], [50, 50]], relief: 1, invented: true, note: "A brook." }];
    w.routes.find((r) => r.id === "wood-ford")!.path = [[43, 51.5], [47, 49]];
    w.routes.find((r) => r.id === "town-secret")!.path = [[66, 40], [63, 28]];

    const v = buildPlayerView(w);
    expect(v.map.elevation).toEqual(w.map.elevation);
    expect(v.map.terrain).toEqual(w.map.terrain);
    expect(v.routes.find((r) => r.id === "wood-ford")!.path).toEqual([[43, 51.5], [47, 49]]);
    expect(v.routes.find((r) => r.id === "wood-bridge")!.path).toBeUndefined();
    // A route he does not know of is left out, line and all.
    expect(v.routes.some((r) => r.id === "town-secret")).toBe(false);
    expect(JSON.stringify(v)).not.toContain("[66,40]");
  });
});
