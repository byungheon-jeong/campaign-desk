import { World, RefereePlan, Check } from "@desk/contracts";
import type { ConfirmedOrder } from "@desk/contracts";
import type { z } from "zod";

export type PlanInput = z.input<typeof RefereePlan>;
export type CheckInput = z.input<typeof Check>;
export type EffectInput = PlanInput["always"][number];

/** A small made-up position. Nothing here comes from the real campaign content. */
export function makeWorld(): World {
  return World.parse({
    campaignId: "test",
    campaignName: "Test campaign",
    version: 0,
    now: "1811-03-27T15:00",
    sunset: "18:30",
    sunrise: "06:00",
    player: { personId: "hero", placeId: "wood", unitId: "bde" },
    map: { title: "Test valley", caveat: "Sketch, not to scale", rivers: [{ id: "r", name: "River", points: [[50, 0], [50, 100]] }], labels: [] },
    places: [
      { id: "wood", name: "Oak Wood", x: 40, y: 50, kind: "wood", bank: "west" },
      { id: "ford", name: "Low Ford", x: 50, y: 50, kind: "ford", bank: "none" },
      { id: "town", name: "Eastby", x: 70, y: 50, kind: "town", bank: "east" },
      { id: "hill", name: "Bare Hill", x: 30, y: 30, kind: "ridge", bank: "west" },
      { id: "far", name: "Farham", x: 90, y: 90, kind: "town", bank: "east" },
      { id: "bridge", name: "Stone Bridge", x: 50, y: 80, kind: "bridge", bank: "none" },
      { id: "secret", name: "Zanzibar Mill", x: 60, y: 20, kind: "village", bank: "east", knownToPlayer: false },
      { id: "moor", name: "High Moor", x: 20, y: 60, kind: "area", bank: "west" },
    ],
    routes: [
      { id: "wood-ford", from: "wood", to: "ford", miles: 2, kind: "track" },
      { id: "ford-town", from: "ford", to: "town", miles: 4, kind: "road", crossing: { foot: true, horse: true, guns: false } },
      { id: "wood-hill", from: "wood", to: "hill", miles: 5, kind: "track" },
      { id: "wood-bridge", from: "wood", to: "bridge", miles: 6, kind: "road" },
      { id: "bridge-town", from: "bridge", to: "town", miles: 7, kind: "road", crossing: { foot: true, horse: true, guns: true } },
      { id: "town-far", from: "town", to: "far", miles: 12, kind: "road" },
      { id: "town-secret", from: "town", to: "secret", miles: 3, kind: "track", knownToPlayer: false },
    ],
    units: [
      { id: "bde", name: "Light Brigade", side: "allied", commanderId: "hero", playerCommand: true, placeId: "wood", posture: "hidden",
        composition: [{ arm: "rifles", men: 430 }, { arm: "horse", men: 590 }, { arm: "gunners", men: 60, guns: 4 }] },
      { id: "picket", name: "Hill Picket", side: "allied", commanderId: "sub", playerCommand: true, placeId: "hill", posture: "watching",
        composition: [{ arm: "horse", men: 40 }] },
      { id: "army", name: "Main Army", side: "allied", placeId: "far", posture: "marching", composition: [{ arm: "infantry", men: 30000, guns: 40 }] },
      { id: "enemy1", name: "Enemy Corps", side: "french", commanderId: "foe", placeId: "town", posture: "camped", intent: "QUOKKA-INTENT march on the ford at dawn",
        believes: ["WOMBAT-BELIEF the wood is empty"], composition: [{ arm: "infantry", men: 9000, guns: 12 }, { arm: "horse", men: 800 }] },
      { id: "enemy2", name: "Enemy Patrol", side: "french", placeId: "secret", posture: "marching", intent: "sweep the west bank", composition: [{ arm: "horse", men: 120 }] },
    ],
    people: [
      { id: "hero", name: "Charles Test", role: "Brigadier", side: "allied", placeId: "wood", unitId: "bde" },
      { id: "sub", name: "Captain Able", role: "Picket commander", side: "allied", placeId: "hill", unitId: "picket", hiddenNote: "NARWHAL-NOTE wants a transfer" },
      { id: "aide", name: "Lieutenant Baker", role: "Aide", side: "allied", placeId: "wood", unitId: "bde" },
      { id: "chief", name: "Lord Chief", role: "Army commander", side: "allied", placeId: "far" },
      { id: "foe", name: "Marshal Foe", role: "Enemy commander", side: "french", placeId: "town", hiddenNote: "AXOLOTL-NOTE fears a trap" },
      { id: "ghost", name: "Major Dedman", role: "Late major", side: "allied", placeId: "wood", status: "dead" },
      { id: "spy", name: "Okapi Agent", role: "Spy", side: "french", placeId: "wood", knownToPlayer: false },
    ],
    facts: [
      { id: "f1", statement: "The enemy patrol has orders to burn the mill.", status: "fixed", leakMarkers: ["PANGOLIN", "burn the mill"] },
      { id: "f2", statement: "The ford floods at night.", status: "unset", leakMarkers: ["floods at night"] },
      { id: "f3", statement: "The chief knows about the convoy.", status: "fixed", leakMarkers: ["convoy"], learnedAt: "1811-03-26T10:00" },
    ],
    beliefs: [
      { id: "b1", holder: "hero", subject: { kind: "unit", id: "enemy1" }, statement: "A French corps is camped at Eastby.", placeId: "town",
        strength: { low: 7000, best: 9500, high: 12000 }, confidence: "probable", basis: "told", source: "scouts on the hill",
        observedAt: "1811-03-27T12:00", learnedAt: "1811-03-27T13:00", staleAfterHours: 6 },
      { id: "b0", holder: "hero", subject: { kind: "unit", id: "enemy1" }, statement: "A French corps is on the far road.", placeId: "far",
        confidence: "rumour", basis: "told", source: "a peasant", observedAt: "1811-03-26T08:00", learnedAt: "1811-03-26T09:00", supersededBy: "b1" },
      { id: "b2", holder: "foe", subject: { kind: "unit", id: "bde" }, statement: "IGUANA-BELIEF the British are far to the west.", placeId: "moor",
        confidence: "guess", basis: "inferred", source: "staff", observedAt: "1811-03-27T10:00", learnedAt: "1811-03-27T10:00" },
      { id: "b3", holder: "hero", subject: { kind: "route", id: "ford-town" }, statement: "The ford takes horse and foot. Guns are doubtful.",
        confidence: "probable", basis: "saw", source: "own eyes", observedAt: "1811-03-27T09:00", learnedAt: "1811-03-27T09:00", staleAfterHours: 48 },
    ],
    letters: [
      { id: "l1", from: "chief", to: "hero", writtenAt: "1811-03-27T08:00", dueAt: "1811-03-27T17:00", status: "in_transit", summary: "Orders for the morning.", body: "Hold the wood until relieved." },
      { id: "l2", from: "chief", to: "hero", writtenAt: "1811-03-26T08:00", dueAt: "1811-03-26T20:00", arrivedAt: "1811-03-26T20:00", status: "arrived", summary: "Find a ford.", body: "Find me a ford that takes guns." },
      { id: "l3", from: "foe", to: "chief", writtenAt: "1811-03-27T08:00", dueAt: "1811-03-27T09:00", arrivedAt: "1811-03-27T09:00", status: "arrived", summary: "TAPIR-LETTER", body: "A private matter." },
    ],
    intent: { from: "Lord Chief", givenAt: "1811-03-26T20:00", headline: "Find a crossing and stay unseen.", points: ["Do not bring on a general action."] },
    standingOrders: ["No fires by night."],
    background: "Charles Test commands a light brigade on the west bank.",
    hiddenBackground: "ECHIDNA-BACKGROUND the enemy is short of food.",
  });
}

export const HIDDEN_WORDS = ["PANGOLIN", "burn the mill", "floods at night", "QUOKKA", "WOMBAT", "NARWHAL", "AXOLOTL", "IGUANA", "TAPIR", "ECHIDNA", "Okapi", "Zanzibar", "sweep the west bank"];

export const order: ConfirmedOrder = {
  revision: 1,
  rawText: "Stay hidden and watch the ford.",
  readBack: { restated: "Stay hidden and watch the ford.", tasks: [], characterLocation: "Oak Wood", assumptions: [] },
  confirmedAt: "1811-03-27T15:00",
};

export function plan(over: Partial<PlanInput> = {}): RefereePlan {
  return RefereePlan.parse({ reasoning: "test", elapsedMinutes: 120, fixFacts: [], always: [], checks: [], stopsBecause: "The picket reports movement.", ...over });
}

export function check(over: Partial<CheckInput> & { id: string }): CheckInput {
  return { name: `Check ${over.id}`, visibility: "open", base: 55, factors: [], onPass: [], onFail: [], passLine: "It goes well.", failLine: "It goes badly.", ...over };
}
