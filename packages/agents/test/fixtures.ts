/** Hand-built fixtures. Deliberately independent of the engine and content packages. */
import { MemoryEntry, PlayerView, Situation, World, type ConfirmedOrder, type PlayerDigest } from "@desk/contracts";

export const HIDDEN_A = { intent: "ZEBRA-INTENT march on the wood at dusk", believes: "QUAGGA-BELIEF only guerrillas are in the wood", fact: "OKAPI-FACT the upper ford is mined", person: "TAPIR-NOTE secretly corresponds with the French", background: "NARWHAL-BACKGROUND Ney has orders to turn south" };
export const HIDDEN_B = { intent: "walrus-intent stay in camp", believes: "ibex-belief a whole division is in the wood", fact: "lemur-fact the upper ford is clear", person: "heron-note loyal to a fault", background: "marmot-background Ney has no orders" };

export function makeWorld(hidden: typeof HIDDEN_A): World {
  return World.parse({
    campaignId: "t", campaignName: "Test campaign", now: "1811-03-27T15:00", sunset: "18:30", sunrise: "06:10",
    player: { personId: "charles", placeId: "oakwood", unitId: "brigade" },
    map: { title: "Sketch", caveat: "Sketch, not to scale", rivers: [] },
    places: [
      { id: "oakwood", name: "The oak wood", x: 60, y: 50, kind: "wood", bank: "east" },
      { id: "sabugal", name: "Sabugal", x: 55, y: 30, kind: "town", bank: "east" },
      { id: "upperford", name: "The upper ford", x: 50, y: 60, kind: "ford" },
      { id: "secretcamp", name: "A hidden camp", x: 80, y: 40, kind: "camp", knownToPlayer: false },
    ],
    routes: [
      { id: "r1", from: "oakwood", to: "upperford", miles: 2, kind: "track", crossing: { foot: true, horse: true, guns: false } },
      { id: "r2", from: "oakwood", to: "sabugal", miles: 3, kind: "road" },
    ],
    units: [
      { id: "brigade", name: "Taylor's brigade", side: "allied", playerCommand: true, commanderId: "taylor", composition: [{ arm: "rifles", men: 430 }, { arm: "horse", men: 640 }, { arm: "gunners", men: 40, guns: 4 }], placeId: "oakwood", posture: "hidden" },
      { id: "reynier", name: "Reynier's corps", side: "french", composition: [{ arm: "infantry", men: 9500 }], placeId: "sabugal", posture: "camped", intent: hidden.intent, believes: [hidden.believes] },
    ],
    people: [
      { id: "charles", name: "Charles", role: "Brigade commander", side: "allied", placeId: "oakwood", unitId: "brigade" },
      { id: "taylor", name: "Taylor", role: "Second in command", side: "allied", placeId: "oakwood", unitId: "brigade", note: "Steady.", hiddenNote: hidden.person },
    ],
    facts: [{ id: "f1", statement: hidden.fact, status: "fixed", leakMarkers: ["mined"] }, { id: "f2", statement: "Whether the patrol's officer is rash", status: "unset" }],
    beliefs: [{ id: "b1", holder: "charles", subject: { kind: "unit", id: "reynier" }, statement: "Reynier is at Sabugal with about 9,500.", placeId: "sabugal", strength: { low: 8500, best: 9500, high: 10500 }, confidence: "probable", basis: "saw", source: "scouts on the ridge", observedAt: "1811-03-27T12:00", learnedAt: "1811-03-27T13:00" }],
    letters: [],
    intent: { from: "Wellington", givenAt: "1811-03-26T20:00", headline: "The French out of Portugal, soon and cheaply.", points: ["A ford infantry can use.", "A brigade that has not been found."] },
    standingOrders: ["No fires by night."],
    background: "Charles commands a small mixed brigade on the east bank of the Côa.",
    hiddenBackground: hidden.background,
  });
}

/** What Charles knows. Written out by hand: the same for both worlds above, as it must be. */
export const view: PlayerView = PlayerView.parse({
  campaignName: "Test campaign", now: "1811-03-27T15:00", nowText: "Wednesday 27 March 1811, 3 pm", hoursOfDaylightLeft: 3.5,
  character: { name: "Charles", placeId: "oakwood", placeName: "The oak wood", with: "Taylor's brigade" },
  intent: { from: "Wellington", givenAt: "1811-03-26T20:00", headline: "The French out of Portugal, soon and cheaply.", points: ["A ford infantry can use.", "A brigade that has not been found."] },
  standingOrders: ["No fires by night."],
  ownForce: [{ id: "brigade", name: "Taylor's brigade", commander: "Taylor", composition: [{ arm: "rifles", men: 430 }, { arm: "horse", men: 640 }, { arm: "gunners", men: 40, guns: 4 }], totalMen: 1110, guns: 4, placeId: "oakwood", placeName: "The oak wood", posture: "hidden", fatigue: 1, ammoPct: 100, foodDays: 2, underEye: true, asOf: "1811-03-27T15:00" }],
  beliefs: [{ id: "b1", subject: { kind: "unit", id: "reynier" }, statement: "Reynier is at Sabugal with about 9,500.", placeId: "sabugal", placeName: "Sabugal", strength: { low: 8500, best: 9500, high: 10500 }, confidence: "probable", basis: "saw", source: "scouts on the ridge", observedAt: "1811-03-27T12:00", learnedAt: "1811-03-27T13:00", ageHours: 3, stale: false }],
  people: [{ id: "taylor", name: "Taylor", role: "Second in command", side: "allied", where: "With the brigade in the oak wood", status: "well", note: "Steady." }],
  letters: [{ id: "l1", from: "Wellington", to: "Charles", writtenAt: "1811-03-26T21:00", dueAt: "1811-03-27T02:00", arrivedAt: "1811-03-27T02:00", status: "arrived", summary: "Attack on the 28th if Reynier stays.", body: "I shall have the army up on the 28th.\nFind me a ford." }],
  map: { title: "Sketch", caveat: "Sketch, not to scale", rivers: [] },
  places: [
    { id: "oakwood", name: "The oak wood", x: 60, y: 50, kind: "wood", bank: "east" },
    { id: "sabugal", name: "Sabugal", x: 55, y: 30, kind: "town", bank: "east" },
    { id: "upperford", name: "The upper ford", x: 50, y: 60, kind: "ford" },
  ],
  routes: [
    { id: "r1", from: "oakwood", to: "upperford", miles: 2, kind: "track", crossing: { foot: true, horse: true, guns: false } },
    { id: "r2", from: "oakwood", to: "sabugal", miles: 3, kind: "road" },
  ],
  markers: [],
  background: "Charles commands a small mixed brigade on the east bank of the Côa.",
});

export const situation: Situation = Situation.parse({
  headline: "A French patrol has found the wood.",
  recap: "The brigade is hidden east of the river. A patrol of about 80 dragoons has stopped 400 yards off.",
  scene: "> **Taylor:** \"They've seen horses. I don't think they've seen how many.\"",
  knows: ["The patrol is about 80 strong."], suspects: ["Reynier could have infantry here in two hours."], unknown: ["Whether the patrol has sent a rider back."],
  options: [
    { key: "A", title: "Everyone crosses now", plan: "The whole brigade crosses at the upper ford.", gain: "Safe by five.", risk: "The guns are lost." },
    { key: "B", title: "Surround the patrol", plan: "The horse rides round the patrol and takes it whole.", gain: "Buys the night.", risk: "One escaped rider brings Reynier." },
    { key: "C", title: "Have Sánchez show himself", plan: "Sánchez rides off south in plain view.", gain: "They may think it is only guerrillas.", risk: "He needs an hour." },
    { key: "D", title: "Break out south", plan: "The brigade marches south with the guns.", gain: "Keeps everything together.", risk: "Out of reach tomorrow." },
    { key: "E", title: "Riflemen cross first", plan: "The riflemen cross and hold the ford while the horse covers them.", gain: "The slowest men get out first.", risk: "The brigade is split for an hour." },
  ],
  recommendation: { key: "E", speaker: "Taylor", why: "It saves the ford for tomorrow." },
});

export const order: ConfirmedOrder = {
  revision: 1, rawText: "B first, then E", confirmedAt: "1811-03-27T15:05",
  readBack: { restated: "Take the patrol whole, then pass the riflemen over the ford.", tasks: [{ who: "The horse", what: "Surround the patrol" }], characterLocation: "With the horse", assumptions: [] },
};

export const digest: PlayerDigest = {
  from: "1811-03-27T15:05", to: "1811-03-27T16:05", elapsedText: "one hour",
  rolls: { open: [{ checkId: "c1", name: "The patrol is taken whole", odds: 55, factors: [], roll: 41, pass: true, line: "Not a man gets away." }], sealedCount: 2 },
  lines: ["The patrol surrendered: 78 prisoners.", "The riflemen are across the upper ford."],
  stopsBecause: "The guns are still on the east bank and it will be dark in two hours.",
};

export const goodReadBack = { restated: "Take the patrol, then cross.", tasks: [{ who: "The horse", what: "Surround the patrol" }], characterLocation: "With the horse", assumptions: ["Taylor leads the riflemen."] };

/** A memory entry with the dull fields filled in. */
export const entry = (over: Partial<MemoryEntry> & Pick<MemoryEntry, "id" | "audience">): MemoryEntry =>
  MemoryEntry.parse({ kind: "turn", gameDate: "1700-05-02T09:00", title: `Title of ${over.id}`, text: `Text of ${over.id}.`, createdAt: "2026-12-26T00:00:00Z", ...over });

