import type { GameTime, World } from "@desk/contracts";
import { addMinutes, dayNightMinutes } from "./time.ts";
import { snapshotOf, type Snapshot } from "./returns.ts";
import { lastKnown } from "./view.ts";
import type { Ctx } from "./effects.ts";

export function makeCtx(world: World, elapsedMinutes: number): Ctx {
  const from: GameTime = world.now;
  const to = addMinutes(from, elapsedMinutes);
  const { day, night } = dayNightMinutes(from, elapsedMinutes, world.sunrise, world.sunset);
  const known = new Map<string, Snapshot>();
  for (const u of world.units) {
    if (u.playerCommand !== true) continue;
    known.set(u.id, u.placeId === world.player.placeId ? snapshotOf(u, from) : lastKnown(world, u));
  }
  return {
    from,
    to,
    dayMinutes: day,
    nightMinutes: night,
    origin: new Map(world.units.map((u) => [u.id, u.placeId])),
    playerOrigin: world.player.placeId,
    moved: new Map(),
    known,
    events: [],
    lines: [],
    counter: { n: 0 },
  };
}
