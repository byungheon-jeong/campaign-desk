/**
 * Built-in mock of the server, used when the URL has ?mock=1.
 * Everything here is sample data for developing and showing the screen. It is not the
 * campaign's real position: the server and @desk/content own that.
 *
 * Scripted behaviour:
 *  - Give orders → a read-back with a warning from Taylor.
 *  - Commit → stages, dice, digest, a streamed scene, then a new situation at 5 pm.
 *  - An order containing the word "fail" stops with an error that Retry clears.
 *  - A question containing "really", "truth" or "actually" suggests stepping outside.
 */
import type {
  ModelRef, PlayerDigest, PlayerView, ProviderId, PublicRolls, QAEntry, ServerEvent, Settings, SettingsPublic, Situation,
  StateResponse, TurnPublic,
} from "@desk/contracts";
import type { Api } from "./api.ts";

const T0 = "1811-03-27T15:00";
const T1 = "1811-03-27T17:00";

const view0: PlayerView = {
  campaignName: "The Peninsula, 1811",
  now: T0,
  nowText: "Wednesday 27 March 1811, 3 pm",
  hoursOfDaylightLeft: 3.5,
  character: { name: "Charles", placeId: "wood", placeName: "the oak wood, east bank of the Côa", with: "Taylor's brigade" },
  intent: {
    from: "Lord Wellington",
    givenAt: "1811-03-26T20:00",
    headline: "The French out of Portugal, soon and cheaply.",
    points: [
      "Badajoz has fallen. He must be free to go south and help Beresford.",
      "If Reynier is still at Sabugal on the 28th, one blow with the whole army, over a proven ford.",
      "No early attack with half an army, and no great battle.",
      "From Charles: a good ford, warning of any move, and a brigade that has not been found.",
    ],
  },
  standingOrders: ["No fires. No movement by day.", "Sánchez lets French couriers pass."],
  ownForce: [
    {
      id: "brigade", name: "Taylor's brigade", commander: "Colonel Taylor",
      composition: [{ arm: "rifles", men: 430, guns: 0 }, { arm: "horse", men: 640, guns: 0 }, { arm: "gunners", men: 48, guns: 4 }],
      totalMen: 1118, guns: 4, placeId: "wood", placeName: "The oak wood", positionNote: "In the trees, saddled", posture: "hidden",
      fatigue: 1, ammoPct: 90, foodDays: 2, underEye: true, asOf: T0,
    },
    {
      id: "ormsby", name: "Ormsby's ford party", commander: "Captain Ormsby",
      composition: [{ arm: "rifles", men: 12, guns: 0 }],
      totalMen: 12, guns: 0, placeId: "ford", placeName: "Upper ford", posture: "watching",
      fatigue: 2, ammoPct: 100, foodDays: 1, underEye: false, asOf: "1811-03-27T13:00",
    },
    {
      id: "sanchez", name: "Sánchez's lancers", commander: "Don Julián Sánchez",
      composition: [{ arm: "lancers", men: 200, guns: 0 }],
      totalMen: 200, guns: 0, placeId: "sanchez-camp", placeName: "Sánchez's camp", positionNote: "About an hour's ride south", posture: "camped",
      fatigue: 0, ammoPct: 100, foodDays: 3, underEye: false, asOf: "1811-03-27T09:00",
    },
  ],
  beliefs: [
    { id: "b1", subject: { kind: "unit", id: "patrol" }, statement: "About 80 French dragoons have stopped 400 yards from the wood. They have seen horses, but perhaps not how many.", placeId: "wood", placeName: "The oak wood", strength: { low: 60, best: 80, high: 100 }, confidence: "certain", basis: "saw", source: "own eyes", observedAt: T0, learnedAt: T0, staleAfterHours: 1, state: "current", ageHours: 0, stale: false },
    { id: "b2", subject: { kind: "unit", id: "reynier" }, statement: "Reynier's corps is still at Sabugal, three miles north.", placeId: "sabugal", placeName: "Sabugal", strength: { low: 8000, best: 9500, high: 11000 }, confidence: "probable", basis: "told", source: "scouts on the ridge", observedAt: "1811-03-27T12:00", learnedAt: "1811-03-27T13:00", staleAfterHours: 6, state: "current", ageHours: 3, stale: false },
    { id: "b3", subject: { kind: "route", id: "r-ford" }, statement: "The upper ford is waist-deep on firm gravel. Men and horses can cross. Guns cannot.", placeId: "ford", placeName: "Upper ford", confidence: "certain", basis: "told", source: "Captain Ormsby, who waded it four times", observedAt: "1811-03-27T03:00", learnedAt: "1811-03-27T06:00", staleAfterHours: 72, state: "current", ageHours: 12, stale: false },
    { id: "b4", subject: { kind: "matter" }, statement: "Wellington will have his whole army up on the 28th and means to attack if Reynier stays.", confidence: "certain", basis: "told", source: "Lord Wellington, in person", observedAt: "1811-03-26T20:00", learnedAt: "1811-03-26T20:00", staleAfterHours: 48, state: "current", ageHours: 19, stale: false },
    { id: "b5", subject: { kind: "unit", id: "junot" }, statement: "Junot's corps came out of the hills east of the wood and has not moved since.", placeId: "east-road", placeName: "The east road", strength: { low: 6000, best: 8000, high: 10000 }, confidence: "guess", basis: "told", source: "a scout who watched their fires", observedAt: "1811-03-26T21:00", learnedAt: "1811-03-27T01:00", staleAfterHours: 12, state: "current", ageHours: 18, stale: true },
    { id: "b6", subject: { kind: "matter" }, statement: "The couriers got through, yet neither Junot nor Ney has moved. He does not know why.", confidence: "probable", basis: "inferred", source: "Sánchez's riders", observedAt: "1811-03-27T09:00", learnedAt: "1811-03-27T09:00", staleAfterHours: 12, state: "current", ageHours: 6, stale: false },
    { id: "b7", subject: { kind: "unit", id: "ney" }, statement: "He has lost track of Ney's corps. It was last heard of near Alfaiates.", placeId: "alfaiates", placeName: "Alfaiates", confidence: "rumour", basis: "told", source: "a muleteer", observedAt: "1811-03-25T12:00", learnedAt: "1811-03-25T18:00", staleAfterHours: 12, state: "lost", ageHours: 51, stale: true },
  ],
  people: [
    { id: "taylor", name: "Colonel Taylor", role: "Commands the brigade under Charles", side: "allied", where: "The oak wood", status: "well", note: "Steady. Says what he thinks." },
    { id: "ormsby", name: "Captain Ormsby", role: "Rifles; found the upper ford", side: "allied", where: "Upper ford", status: "well", note: "Invented for the campaign." },
    { id: "sanchez", name: "Don Julián Sánchez", role: "Leader of the Spanish lancers", side: "allied", where: "About an hour south", status: "well" },
    { id: "wellington", name: "Lord Wellington", role: "Commander of the army", side: "allied", where: "A barn west of the river", status: "well" },
    { id: "reynier", name: "General Reynier", role: "Commands the French corps at Sabugal", side: "french", where: "Sabugal, as far as Charles knows", status: "well" },
  ],
  letters: [
    { id: "l1", from: "Captain Ormsby", to: "Charles", writtenAt: "1811-03-27T04:00", dueAt: "1811-03-27T06:00", arrivedAt: "1811-03-27T06:00", status: "arrived", summary: "The upper ford will take infantry and horses, not guns.", body: "Sir, I have been over four times with the shepherd. Waist-deep, firm gravel, thirty yards across. The far bank is steep for ten feet and soft above. Men and horses will do it. I would not try a gun. The French pickets downstream heard nothing. I remain at the ford with a dozen men. Ormsby." },
    { id: "l2", from: "Don Julián Sánchez", to: "Charles", writtenAt: "1811-03-27T08:00", dueAt: "1811-03-27T09:00", arrivedAt: "1811-03-27T09:00", status: "arrived", summary: "Couriers were let through, as ordered. Nothing has stirred.", body: "We let two riders pass in the night, as you asked. They went towards the east road. Since then nothing moves there. My men are an hour from you. Send, and we come." },
  ],
  map: {
    title: "The Côa above Sabugal",
    caveat: "Sketch, not to scale",
    rivers: [{ id: "coa", name: "River Côa", points: [[60, 97], [56, 85], [51, 73], [53, 61], [48, 49], [50, 37], [45, 25], [41, 9]] }],
    labels: [{ text: "Hills, towards Spain", x: 88, y: 80 }, { text: "To Guarda", x: 14, y: 8 }],
  },
  places: [
    { id: "sabugal", name: "Sabugal", x: 52, y: 35, kind: "town", bank: "east", invented: false, knownToPlayer: true },
    { id: "wood", name: "The oak wood", x: 61, y: 54, kind: "wood", bank: "east", invented: true, knownToPlayer: true },
    { id: "ford", name: "Upper ford", x: 51.5, y: 71, kind: "ford", bank: "none", invented: true, knownToPlayer: true },
    { id: "barn", name: "Wellington's barn", x: 29, y: 50, kind: "hq", bank: "west", invented: true, knownToPlayer: true },
    { id: "alfaiates", name: "Alfaiates", x: 86, y: 32, kind: "village", bank: "east", invented: false, knownToPlayer: true },
    { id: "east-road", name: "The east road", x: 86, y: 66, kind: "area", bank: "east", invented: true, knownToPlayer: true },
    { id: "sanchez-camp", name: "Sánchez's camp", x: 72, y: 86, kind: "camp", bank: "east", invented: true, knownToPlayer: true },
    { id: "guarda-road", name: "Guarda road", x: 20, y: 16, kind: "area", bank: "west", invented: false, knownToPlayer: true },
  ],
  routes: [
    { id: "r-bridge", from: "barn", to: "sabugal", miles: 5, kind: "road", crossing: { foot: true, horse: true, guns: true, note: "The bridge at Sabugal. The French hold it." }, knownToPlayer: true },
    { id: "r-alf", from: "sabugal", to: "alfaiates", miles: 8, kind: "road", knownToPlayer: true },
    { id: "r-wood", from: "sabugal", to: "wood", miles: 3, kind: "track", knownToPlayer: true },
    { id: "r-wf", from: "wood", to: "ford", miles: 2, kind: "track", knownToPlayer: true },
    { id: "r-ford", from: "ford", to: "barn", miles: 4, kind: "track", crossing: { foot: true, horse: true, guns: false, note: "Waist-deep on firm gravel." }, knownToPlayer: true },
    { id: "r-east", from: "wood", to: "east-road", miles: 4, kind: "track", knownToPlayer: true },
    { id: "r-ae", from: "alfaiates", to: "east-road", miles: 6, kind: "road", knownToPlayer: true },
    { id: "r-south", from: "wood", to: "sanchez-camp", miles: 6, kind: "cross_country", knownToPlayer: true },
    { id: "r-guarda", from: "guarda-road", to: "barn", miles: 9, kind: "road", knownToPlayer: true },
  ],
  markers: [
    { id: "m-brigade", label: "Taylor's brigade", side: "allied", kind: "own", placeId: "wood", x: 61, y: 54, strengthText: "430 rifles, 640 horse, 4 guns", ageHours: 0, source: "own eyes", confidence: "certain", driftRadius: 0 },
    { id: "m-ormsby", label: "Ormsby", side: "allied", kind: "own_detached", placeId: "ford", x: 51.5, y: 71, strengthText: "12 riflemen", ageHours: 2, source: "a runner from the ford", confidence: "certain", driftRadius: 0 },
    { id: "m-sanchez", label: "Sánchez", side: "allied", kind: "own_detached", placeId: "sanchez-camp", x: 72, y: 86, strengthText: "about 200 lancers", ageHours: 6, source: "his own letter", confidence: "probable", driftRadius: 0 },
    { id: "m-wellington", label: "Wellington", side: "allied", kind: "reported", placeId: "barn", x: 29, y: 50, strengthText: "the leading divisions; the rest come up tomorrow", ageHours: 19, source: "Lord Wellington, in person", confidence: "probable", driftRadius: 0 },
    { id: "m-patrol", label: "Dragoon patrol", side: "french", kind: "seen", placeId: "wood", x: 61, y: 54, strengthText: "about 80 dragoons", ageHours: 0, source: "own eyes", confidence: "certain", driftRadius: 0 },
    { id: "m-reynier", label: "Reynier", side: "french", kind: "reported", placeId: "sabugal", x: 52, y: 35, strengthText: "about 9,500", ageHours: 3, source: "scouts on the ridge", confidence: "probable", driftRadius: 0 },
    { id: "m-junot", label: "Junot", side: "french", kind: "stale", placeId: "east-road", x: 86, y: 66, strengthText: "perhaps 8,000", ageHours: 18, source: "a scout who watched their fires", confidence: "guess", driftRadius: 11 },
    { id: "m-ney", label: "Ney", side: "french", kind: "lost", placeId: "alfaiates", x: 86, y: 32, ageHours: 51, source: "a muleteer", confidence: "rumour", driftRadius: 0 },
  ],
  background: "Charles is a British cavalry and intelligence officer. He held Masséna at the Mondego, shut the road at Alfaiates with Sánchez, and now has a brigade hidden on the enemy's side of the Côa.",
};

const situation0: Situation = {
  headline: "A French patrol has found the wood.",
  recap: "The brigade has been hidden on the east bank of the Côa since the 22nd, between Reynier at Sabugal and Junot on the east road. Wellington wants a ford and a brigade that has not been found. Last night Ormsby found a ford for men and horses, but not for guns. This afternoon about 80 dragoons followed hoofprints into the trees.",
  scene: "The dragoons have stopped four hundred yards off, where the track enters the oaks. Their officer stands in his stirrups. He is looking at the ground, not at the trees.\n\n> **Taylor:** \"They've seen horses. I don't think they've seen how many.\"\n\nThe brigade is in the saddle and silent. *Nobody has fired.* If the patrol rides back to Sabugal, Charles thinks Reynier could have infantry here in under two hours.",
  knows: [
    "The patrol is about 80 dragoons, stopped and unsure.",
    "Reynier was still at Sabugal at noon, three miles north.",
    "The upper ford, two miles south, takes men and horses but not guns.",
    "Darkness is about three and a half hours away.",
    "He has 430 riflemen, 640 horsemen and four guns.",
  ],
  suspects: [
    "Somebody saw his party cross the river yesterday evening.",
    "The patrol has not yet sent a rider back.",
    "Junot is still on the east road, though the report is 18 hours old.",
  ],
  unknown: [
    "Whether more French are behind the patrol.",
    "Why neither Junot nor Ney has moved, though the couriers got through.",
    "Where Ney is.",
  ],
  options: [
    { key: "A", title: "Everyone crosses now", plan: "The whole brigade goes to the upper ford at once and crosses to the west bank.", gain: "The brigade is safe by five.", risk: "The guns are lost, nobody is left watching, and the French may find the ford." },
    { key: "B", title: "Surround the patrol", plan: "Horsemen close round the patrol from both flanks and take it whole, without firing.", gain: "It could buy the whole night.", risk: "One shot or one escaped rider brings Reynier." },
    { key: "C", title: "Have Sánchez show himself", plan: "Send for Sánchez to appear with his lancers and ride off south.", gain: "They may think they have only found guerrillas.", risk: "He needs an hour to get here." },
    { key: "D", title: "Break out south", plan: "The brigade leaves by the south, into the hills, with the guns.", gain: "He keeps everything together.", risk: "He is out of reach when Wellington attacks." },
    { key: "E", title: "Riflemen cross and hold the ford", plan: "The riflemen cross now and hold the far bank. The horsemen cover them, ready to follow.", gain: "The slowest men get out first, and Wellington keeps his ford.", risk: "The guns must be hidden, and the brigade is split for an hour." },
  ],
  recommendation: { key: "E", speaker: "Colonel Taylor", why: "It gets the men who cannot outrun cavalry across first, and it saves the ford for tomorrow." },
};

const rolls1: PublicRolls = {
  open: [
    { checkId: "c1", name: "The riflemen reach the ford unseen", odds: 70, factors: [{ label: "Good cover along the bank", mod: 10 }, { label: "Daylight", mod: -10 }], roll: 41, pass: true, line: "The riflemen file down the gully and are not seen." },
    { checkId: "c2", name: "The guns are hidden well", odds: 55, factors: [{ label: "Little time", mod: -10 }, { label: "Thick undergrowth", mod: 10 }], roll: 73, pass: false, line: "Two guns are under brushwood. Two still stand by the track." },
    { checkId: "c3", name: "The horsemen keep the patrol at a distance", odds: 75, factors: [{ label: "Eight to one", mod: 5 }], roll: 22, pass: true, line: "A troop shows itself at the wood's edge. The dragoons fall back a little and stop again." },
  ],
  sealedCount: 2,
};

const digest1: PlayerDigest = {
  from: T0, to: T1, elapsedText: "Two hours",
  rolls: rolls1,
  lines: [
    "The riflemen are across and hold the west bank at the upper ford.",
    "Two guns are hidden. Two are not.",
    "The patrol drew off north at about half past four. Charles could not see how far.",
    "A runner from Ormsby: the ford is quiet.",
  ],
  stopsBecause: "The patrol has gone and the light is going. He must decide about the guns and the horsemen.",
};

const scene1 =
  "By five the last of the riflemen are dripping on the west bank, and Ormsby has them lining the gravel.\n\nThe dragoons stood for an hour. Then their officer turned them and they went back up the track at a walk, **towards Sabugal.**\n\n> **Taylor:** \"He'll make his report within the hour. Two of the guns are still in the open, and I can't get them over that ford.\"\n\nThe sun is low over the far bank. *Nothing has come down the track yet.*";

const situation1: Situation = {
  headline: "The riflemen are across. The patrol has gone north.",
  recap: "A French patrol found the wood at three. Charles sent the riflemen over the upper ford and held the horsemen back to cover them. The patrol watched for an hour and then rode off towards Sabugal. Two of the four guns are still not hidden.",
  scene: scene1,
  knows: [
    "430 riflemen hold the west bank at the upper ford.",
    "640 horsemen and the guns are still in the wood.",
    "The patrol left at half past four, going north.",
    "About an hour and a half of daylight is left.",
  ],
  suspects: ["The patrol will report horses in the wood, and perhaps a troop of cavalry.", "Reynier could have infantry here soon after dark."],
  unknown: ["What the patrol saw.", "Whether Reynier will come tonight, or wait for morning.", "Where Junot and Ney are now."],
  options: [
    { key: "A", title: "Horsemen cross at dusk; spike the guns", plan: "Spike and bury the guns, then take the horsemen over the ford as the light goes.", gain: "The whole brigade is on Wellington's side by dark.", risk: "The guns are gone for good, and nobody watches the east bank." },
    { key: "B", title: "Hide the guns properly and stay", plan: "Use the last light to hide all four guns. The horsemen stay in the wood tonight.", gain: "He keeps the guns and his eyes on Reynier.", risk: "If infantry come in the night, the horsemen must run for the ford in the dark." },
    { key: "C", title: "Send the guns south with Sánchez", plan: "Sánchez escorts the guns into the hills. The horsemen cover them, then cross.", gain: "The guns are saved without the ford.", risk: "It takes Sánchez an hour to arrive, and the guns are slow." },
    { key: "D", title: "Leave a watch, cross the rest", plan: "Fifty picked horsemen stay to watch the track. The rest cross at dusk.", gain: "Wellington still has warning of any move.", risk: "Fifty men alone on the wrong bank." },
  ],
  recommendation: { key: "D", speaker: "Colonel Taylor", why: "Lord Wellington asked for warning above all, and fifty men can hide where six hundred cannot." },
};

function view1(): PlayerView {
  const v: PlayerView = structuredClone(view0);
  v.now = T1;
  v.nowText = "Wednesday 27 March 1811, 5 pm";
  v.hoursOfDaylightLeft = 1.5;
  const brigade = v.ownForce[0]!;
  brigade.name = "Taylor's horsemen and guns";
  brigade.composition = [{ arm: "horse", men: 640, guns: 0 }, { arm: "gunners", men: 48, guns: 4 }];
  brigade.totalMen = 688;
  brigade.positionNote = "Two guns hidden, two in the open";
  brigade.asOf = T1;
  v.ownForce.splice(1, 1, {
    id: "rifles", name: "The riflemen", commander: "Captain Ormsby", composition: [{ arm: "rifles", men: 442, guns: 0 }], totalMen: 442, guns: 0,
    placeId: "ford", placeName: "Upper ford", positionNote: "West bank", posture: "deployed", fatigue: 2, ammoPct: 100, foodDays: 1.5, underEye: false, asOf: "1811-03-27T16:30",
  });
  v.markers = v.markers.map((m) => {
    if (m.id === "m-brigade") return { ...m, label: "Taylor's horse and guns", strengthText: "640 horse, 4 guns" };
    if (m.id === "m-ormsby") return { ...m, label: "Riflemen", strengthText: "442 riflemen", ageHours: 0.5 };
    if (m.id === "m-patrol") return { ...m, kind: "reported" as const, placeId: "sabugal", x: 57, y: 43, ageHours: 0.5, source: "the picket on the track", confidence: "probable" as const };
    return { ...m, ageHours: m.ageHours + 2, driftRadius: m.kind === "stale" ? m.driftRadius + 2 : m.driftRadius };
  });
  v.beliefs = v.beliefs.map((b) => ({ ...b, ageHours: b.ageHours + 2, stale: b.stale || b.ageHours + 2 > b.staleAfterHours }));
  v.beliefs.unshift({
    id: "b8", subject: { kind: "unit", id: "patrol" }, statement: "The patrol left the wood at half past four and rode north, towards Sabugal.", placeId: "sabugal", placeName: "Sabugal",
    strength: { low: 60, best: 80, high: 100 }, confidence: "probable", basis: "told", source: "the picket on the track", observedAt: "1811-03-27T16:30", learnedAt: "1811-03-27T16:40", staleAfterHours: 2, state: "current", ageHours: 0.5, stale: false,
  });
  return v;
}

const settings0: SettingsPublic = {
  roles: {
    interpreter: { provider: "fake", model: "fake" },
    referee: { provider: "fake", model: "fake" },
    narrator: { provider: "fake", model: "fake" },
    ask: { provider: "fake", model: "fake" },
    reveal: { provider: "fake", model: "fake" },
  },
  customBaseUrl: "",
  budget: { perTurnUsd: 0.5, perMonthUsd: 20 },
  hasKey: { anthropic: false, openrouter: false, custom: false, fake: true },
  spentThisMonthUsd: 3.42,
};

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createMockApi(opts: { speed?: number } = {}): Api {
  const speed = opts.speed ?? 1;
  let view = structuredClone(view0);
  let turn: TurnPublic = { id: "turn-12", seq: 12, state: "situation", startedAt: T0, situation: situation0, qa: [] };
  let settings = structuredClone(settings0);
  let publicRolls: PublicRolls | undefined;
  let busy = false;
  let failedOnce = false;
  let qaCount = 0;
  const finished: TurnPublic[] = [
    {
      id: "turn-11", seq: 11, state: "narrated", startedAt: "1811-03-26T20:00",
      situation: { ...situation0, headline: "Evening of the 26th, with Wellington in the barn.", options: situation0.options.slice(0, 3) },
      order: {
        revision: 2, rawText: "Charles stays with the brigade, ready to break out. A captain takes the ford.", confirmedAt: "1811-03-26T20:30",
        readBack: { restated: "Charles rejoins the brigade and keeps it hidden and ready to break out. Captain Ormsby finds a ford with the shepherd. Sánchez lets couriers pass.", tasks: [], characterLocation: "With the brigade in the oak wood", assumptions: [] },
      },
      digest: {
        from: "1811-03-26T20:30", to: T0, elapsedText: "A night and most of a day",
        rolls: {
          open: [
            { checkId: "p1", name: "Ormsby finds a ford for infantry", odds: 70, factors: [], roll: 47, pass: true, line: "Waist-deep on firm gravel, two miles south." },
            { checkId: "p2", name: "The ford will take guns", odds: 40, factors: [{ label: "Steep, soft far bank", mod: -15 }], roll: 61, pass: false, line: "Not guns." },
            { checkId: "p3", name: "The brigade stays hidden", odds: 75, factors: [], roll: 86, pass: false, line: "Dragoons follow hoofprints into the trees." },
          ],
          sealedCount: 3,
        },
        lines: ["Ormsby found the upper ford.", "Couriers were let through.", "A French patrol found the wood at about three."],
        stopsBecause: "A patrol has found the wood.",
      },
      qa: [],
    },
  ];
  const listeners = new Set<(e: ServerEvent) => void>();
  const emit = (e: ServerEvent) => listeners.forEach((l) => l(structuredClone(e)));
  const state = (): StateResponse => structuredClone({ view, turn, publicRolls, settings, busy });

  async function resolve(fromStage: "start" | "narrate") {
    busy = true;
    try {
      if (fromStage === "start") {
        emit({ type: "stage", label: "Working out what could happen" });
        await wait(900 * speed);
        turn = { ...turn, state: "planned" };
        emit({ type: "stage", label: "Fixing the odds" });
        await wait(700 * speed);
        emit({ type: "stage", label: "Throwing the dice" });
        await wait(600 * speed);
        publicRolls = rolls1;
        turn = { ...turn, state: "rolled", digest: digest1 };
        emit({ type: "rolls", rolls: rolls1, digest: digest1 });
        await wait(1200 * speed);
        if (/\bfail\b/i.test(turn.order?.rawText ?? "") && !failedOnce) {
          failedOnce = true;
          busy = false;
          turn = { ...turn, error: { stage: "narrate", message: "The writer did not answer in time. The dice are safe and will not be thrown again.", retryable: true } };
          emit({ type: "error", stage: "narrate", message: turn.error!.message, retryable: true });
          return;
        }
      }
      emit({ type: "stage", label: "Writing what Charles sees" });
      await wait(500 * speed);
      for (const piece of scene1.match(/\S+\s*/g) ?? []) {
        emit({ type: "scene_delta", text: piece });
        await wait(35 * speed);
      }
      await wait(500 * speed);
      finished.push({ ...turn, state: "narrated", error: undefined });
      view = view1();
      turn = { id: "turn-13", seq: 13, state: "situation", startedAt: T1, situation: situation1, qa: [] };
      publicRolls = undefined;
      busy = false;
      emit({ type: "state", state: state() });
    } finally {
      busy = false;
    }
  }

  return {
    state: async () => state(),
    async ask(question, mode) {
      await wait(500 * speed);
      qaCount += 1;
      const base = { id: `qa-${qaCount}`, at: new Date().toISOString(), question };
      let entry: QAEntry;
      if (mode === "reveal") {
        entry = { ...base, mode: "reveal", answer: "Sample hidden truth (mock only): the patrol's officer has counted about forty horses and takes them for guerrillas. He has not yet sent a rider back.", suggestOutside: false };
      } else if (/\b(really|truth|actually)\b/i.test(question)) {
        entry = { ...base, mode: "charles", answer: "Charles cannot know that from where he stands. He can see the patrol and nothing behind it.", suggestOutside: true };
      } else if (/\b(rule|dice|odds|how does|game)\b/i.test(question)) {
        entry = { ...base, mode: "outside", answer: "Nothing is rolled until you commit an order. The odds are fixed first, with their reasons, and then the dice are thrown once. Rolls that Charles could not observe stay sealed.", suggestOutside: false };
      } else {
        entry = { ...base, mode: "charles", answer: "Taylor reckons the ford is forty minutes away for men on foot, by the gully along the bank, and that the riflemen could be over within the hour. The guns cannot follow them.", suggestOutside: false };
      }
      turn = { ...turn, qa: [...turn.qa, entry] };
      return { entry: structuredClone(entry) };
    },
    async draft(text) {
      await wait(700 * speed);
      const revision = (turn.draft?.revision ?? 0) + 1;
      const keys = [...new Set((text.toUpperCase().match(/\b[A-F]\b/g) ?? []))];
      const chosen = turn.situation.options.filter((o) => keys.includes(o.key));
      const restated = chosen.length ? chosen.map((o) => o.plan).join(" Then: ") : text.trim();
      turn = {
        ...turn, state: "drafted",
        draft: {
          rawText: text, revision,
          readBack: {
            restated,
            tasks: [
              { who: "Captain Ormsby and the riflemen", what: "Cross at the upper ford and hold the west bank", where: "Upper ford", when: "At once" },
              { who: "Colonel Taylor and the horsemen", what: "Cover the crossing and keep the patrol at a distance without firing", where: "The oak wood", condition: "Follow across if infantry appear" },
              { who: "The gunners", what: "Hide the four guns in the undergrowth", where: "The oak wood" },
            ],
            characterLocation: "With Taylor and the horsemen at the edge of the wood",
            assumptions: ["Nobody fires unless fired upon.", "Sánchez is not sent for."],
            question: revision === 1 ? "If the patrol comes on, do the horsemen charge it or fall back to the ford?" : undefined,
            warning: { speaker: "Colonel Taylor", text: "For an hour we'll be in two halves with a river between us, sir. If Reynier's infantry come in that hour, the guns are gone." },
          },
        },
      };
      return state();
    },
    async cancel() {
      await wait(150 * speed);
      turn = { ...turn, state: "situation", draft: undefined };
      return state();
    },
    async commit(revision) {
      if (!turn.draft || turn.draft.revision !== revision) throw new Error("That read-back is out of date. Give the order again.");
      turn = { ...turn, state: "committed", order: { revision, rawText: turn.draft.rawText, readBack: turn.draft.readBack, confirmedAt: view.now } };
      busy = true;
      void resolve("start");
    },
    async retry() {
      turn = { ...turn, error: undefined };
      busy = true;
      void resolve("narrate");
    },
    journal: async () => ({ turns: structuredClone(finished) }),
    settings: async () => structuredClone(settings),
    async saveSettings(s: Settings) {
      await wait(200 * speed);
      settings = { ...settings, ...structuredClone(s) };
      return structuredClone(settings);
    },
    async setKey(provider: ProviderId, key: string) {
      await wait(200 * speed);
      settings = { ...settings, hasKey: { ...settings.hasKey, [provider]: key.trim().length > 0 } };
      return structuredClone(settings);
    },
    async test(ref: ModelRef) {
      await wait(600 * speed);
      if (ref.provider === "fake") return { ok: true, detail: "The built-in stand-in answered." };
      if (!settings.hasKey[ref.provider]) return { ok: false, detail: "No key is stored for this provider." };
      return { ok: true, detail: `Mock: ${ref.model || "the model"} would be asked here.` };
    },
    subscribe(onEvent) {
      listeners.add(onEvent);
      return () => void listeners.delete(onEvent);
    },
  };
}
