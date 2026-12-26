import type { z } from "zod";
import type { Theatre } from "@desk/contracts";
import { THEATRE_BOUNDS, THEATRE_BORDERS, THEATRE_COAST, THEATRE_RIVERS } from "./geo.generated";
import { INSET_BOUNDS, INSET_COLS, INSET_HEIGHTS, INSET_ROWS, RELIEF_COLS, RELIEF_CREDIT, RELIEF_HEIGHTS, RELIEF_ROWS } from "./relief.generated";

/**
 * The operational picture: the Peninsula as an informed Allied officer would understand it at 15:00 on
 * 27 March 1811, in this timeline. Geography is real (see scripts/build-theatre.ts). Everything else is
 * from the story and from live play, and holds nothing from hidden entries, facts or unit intents.
 * NOTES.md, section 12, lists what was decided and which figures are real-history estimates.
 */
type TheatreInput = z.input<typeof Theatre>;
type Pt = [number, number];

const NOW = "1811-03-27T15:00";

/* ───────────── places: [longitude, latitude] are the real ones ───────────── */

type PlaceInput = TheatreInput["places"][number];
const place = (id: string, name: string, lon: number, lat: number, kind: PlaceInput["kind"], held: PlaceInput["held"], note: string): PlaceInput => ({ id, name, lon, lat, kind, held, note });

const places: PlaceInput[] = [
  // Portugal
  place("lisbon", "Lisbon", -9.139, 38.722, "capital", "allied", "Seat of the Regency and base of the army. Lady Harriet's house is here."),
  place("torres-vedras", "Torres Vedras", -9.259, 39.091, "fortress", "allied", "The Lines in front of Lisbon, where Masséna stopped in the autumn of 1810."),
  place("santarem", "Santarém", -8.683, 39.236, "town", "allied", "On the Tagus road. Free again since Masséna marched in February."),
  place("abrantes", "Abrantes", -8.198, 39.463, "fortress", "allied", "Fortress on the Tagus, where the roads to Beira and to the Alentejo part."),
  place("leiria", "Leiria", -8.807, 39.744, "town", "allied", "On the Lisbon road. Wellington wrote from here in October 1810."),
  place("coimbra", "Coimbra", -8.429, 40.205, "city", "allied", "Surrendered to Charles on terms on 14 January. Trant keeps it as the brigade's base and feeds the burned villages from it."),
  place("oporto", "Oporto", -8.611, 41.15, "port", "allied", "Second city of Portugal. Baccelar's militia guard it."),
  place("lamego", "Lamego", -7.808, 41.097, "town", "allied", "Looted by the French in January while Charles kept Trant at Coimbra. It is still held against him."),
  place("trancoso", "Trancoso", -7.349, 40.779, "town", "allied", "Silveira's post. The brigade rested here in mid-March."),
  place("celorico", "Celorico", -7.392, 40.636, "town", "allied", "On the Mondego road. Wellington's army came through it in mid-March."),
  place("guarda", "Guarda", -7.267, 40.537, "town", "contested", "Hill town on the road home. The French passed through it going south and coming back; Wellington was close to it on the 22nd."),
  place("sabugal", "Sabugal", -7.09, 40.351, "town", "french", "Town and bridge on the Côa. Reynier halted here on the 22nd."),
  place("alfaiates", "Alfaiates", -6.912, 40.39, "town", "contested", "Where the roads to Spain meet. Charles and Sánchez shut the road here from 18 to 22 March."),
  place("almeida", "Almeida", -6.906, 40.726, "fortress", "french", "The last French fortress in Portugal. How much food it holds is not known."),
  place("castelo-branco", "Castelo Branco", -7.491, 39.823, "town", "allied", "On the road from the Côa to the Tagus and the south."),
  place("portalegre", "Portalegre", -7.431, 39.297, "town", "allied", "On the road from Abrantes to Elvas."),
  place("elvas", "Elvas", -7.163, 38.881, "fortress", "allied", "The Portuguese fortress facing Badajoz."),
  place("campo-maior", "Campo Maior", -7.071, 39.014, "fortress", "contested", "Small Portuguese fortress north of Badajoz. Nothing has been heard of it on the Côa since Badajoz fell."),
  // Spain
  place("ciudad-rodrigo", "Ciudad Rodrigo", -6.533, 40.599, "fortress", "french", "The French base on the frontier. Bread for Masséna's army has come from here."),
  place("perales", "Pass of Perales", -6.69, 40.25, "pass", "contested", "The mountain road over the Sierra de Gata from Ciudad Rodrigo to Coria. The Gata bands blocked it on 18 March."),
  place("coria", "Coria", -6.537, 39.984, "town", "contested", "Masséna marched for it in March. Reynier's foragers stripped the villages round it, and two burned. He has since turned back."),
  place("plasencia", "Plasencia", -6.09, 40.031, "town", "contested", "The country Masséna hoped to feed on, beside Soult. He never reached it."),
  place("salamanca", "Salamanca", -5.664, 40.965, "city", "french", "The French rear, behind Ciudad Rodrigo."),
  place("valladolid", "Valladolid", -4.728, 41.652, "city", "french", "On the great road to France. Bessières commands in the north of Spain."),
  place("burgos", "Burgos", -3.7, 42.341, "city", "french", "On the great road to France."),
  place("bayonne", "Bayonne", -1.475, 43.493, "city", "french", "Where the great road enters France. Every French reinforcement and order comes this way."),
  place("madrid", "Madrid", -3.703, 40.417, "capital", "french", "King Joseph Bonaparte's capital."),
  place("talavera", "Talavera", -4.83, 39.96, "town", "french", "On the Tagus road to Madrid. No battle was fought here: the army stayed out of Spain in 1809."),
  place("ocana", "Ocaña", -3.5, 39.96, "town", "french", "Where the Spanish lost on 19 November 1809."),
  place("badajoz", "Badajoz", -6.97, 38.879, "fortress", "french", "Fell to Soult on 14 March. Beresford must besiege it, and Wellington wants to turn south to help."),
  place("merida", "Mérida", -6.344, 38.916, "town", "french", "On the Guadiana, on the road from Badajoz to Madrid."),
  place("seville", "Seville", -5.984, 37.389, "city", "french", "Soult's capital in Andalusia."),
  place("cordoba", "Córdoba", -4.779, 37.888, "city", "french", "On the Andalusia road."),
  place("cadiz", "Cádiz", -6.292, 36.527, "port", "allied", "Seat of the Spanish Regency and the Cortes, held by Alburquerque and the fleet. Under siege since February 1810."),
  place("gibraltar", "Gibraltar", -5.354, 36.14, "fortress", "allied", "British."),
  place("corunna", "Corunna", -8.396, 43.371, "port", "allied", "Where Moore died on 12 January 1809. Galicia has been free of the French since that year."),
  place("zaragoza", "Zaragoza", -0.877, 41.649, "city", "french", "The French hold Aragon."),
  place("valencia", "Valencia", -0.376, 39.47, "city", "allied", "Still in Spanish hands."),
];

const at = (id: string): Pt => {
  const p = places.find((x) => x.id === id);
  if (!p) throw new Error(`no place ${id}`);
  return [p.lon, p.lat];
};

/* ───────────── the great roads, as simple lines between places ───────────── */

const road = (name: string, ...through: (string | Pt)[]) => ({ name, points: through.map((t) => (typeof t === "string" ? at(t) : t)) });

const roads: TheatreInput["roads"] = [
  road("Lisbon to Oporto", "lisbon", "torres-vedras", "leiria", "coimbra", "oporto"),
  road("The Tagus road", "lisbon", "santarem", "abrantes", "castelo-branco", "guarda"),
  road("The Mondego road", "coimbra", "celorico", "almeida", "ciudad-rodrigo"),
  road("Celorico to Trancoso and Lamego", "celorico", "trancoso", "lamego"),
  road("The road home by Sabugal", "celorico", "guarda", "sabugal", "alfaiates", "ciudad-rodrigo"),
  road("The great road to France", "ciudad-rodrigo", "salamanca", "valladolid", "burgos", [-2.67, 42.85], "bayonne"),
  road("The mountain road to Coria", "ciudad-rodrigo", "perales", "coria", "plasencia"),
  road("Abrantes to Elvas", "abrantes", "portalegre", "elvas"),
  road("The Estremadura road", "lisbon", [-8.21, 38.65], [-7.59, 38.84], "elvas", "badajoz", "merida", [-5.88, 39.46], [-5.68, 39.81], "talavera", "madrid"),
  road("Badajoz to Seville and Cádiz", "badajoz", [-6.27, 38.09], "seville", [-6.14, 36.69], "cadiz"),
  road("The Andalusia road", "madrid", "ocana", [-3.78, 38.09], "cordoba", "seville"),
  road("Madrid to Burgos", "madrid", [-3.69, 41.67], "burgos"),
  road("Moore's road to Corunna", "valladolid", [-5.68, 42.0], [-6.06, 42.46], [-7.56, 43.01], "corunna"),
  road("Madrid to Zaragoza", "madrid", [-2.64, 41.07], "zaragoza"),
  road("Madrid to Valencia", "ocana", [-2.13, 39.4], "valencia"),
];

/* ───────────── labels ───────────── */

type LabelInput = NonNullable<TheatreInput["labels"]>[number];
const label = (text: string, lon: number, lat: number, kind: LabelInput["kind"]): LabelInput => ({ text, lon, lat, kind });

const labels: LabelInput[] = [
  label("Portugal", -8.35, 39.75, "country"),
  label("Spain", -3.0, 40.95, "country"),
  label("France", -0.5, 43.75, "country"),
  label("Atlantic Ocean", -9.45, 37.4, "sea"),
  label("Bay of Biscay", -4.5, 43.8, "sea"),
  label("Mediterranean Sea", -1.3, 36.4, "sea"),
  label("Serra da Estrela", -7.62, 40.33, "range"),
  label("Sierra de Gata", -6.45, 40.3, "range"),
  label("Sierra de Gredos", -5.15, 40.27, "range"),
  label("Sierra de Guadarrama", -3.95, 40.88, "range"),
  label("Montes de Toledo", -4.5, 39.5, "range"),
  label("Sierra Morena", -4.9, 38.33, "range"),
  label("Sierra Nevada", -3.3, 37.07, "range"),
  label("Cantabrian Mountains", -5.3, 43.03, "range"),
  label("Pyrenees", -0.75, 42.85, "range"),
  label("Beira", -7.95, 40.5, "region"),
  label("Alentejo", -7.9, 38.3, "region"),
  label("Galicia", -7.9, 42.8, "region"),
  label("León", -5.75, 41.75, "region"),
  label("Old Castile", -3.9, 41.9, "region"),
  label("Estremadura", -6.0, 39.3, "region"),
  label("La Mancha", -3.2, 39.15, "region"),
  label("Andalusia", -4.9, 37.45, "region"),
  label("Aragon", -0.8, 41.25, "region"),
];

/* ───────────── forces, as known or reckoned on the Allied side on 27 March ───────────── */

// On the real ground the Côa comes down from the east and turns north at Sabugal, so "the east bank south
// of Sabugal" is the country inside that bend. The brigade and Junot are placed there. See NOTES.md, section 12.
const SABUGAL = at("sabugal");
const HOME: Pt[] = [at("alfaiates"), at("ciudad-rodrigo")]; // the French road home

const forces: TheatreInput["forces"] = [
  // ── the Côa: these bear on the decision, so the view takes their certainty from Charles's own beliefs ──
  {
    id: "wellington", echelon: "army", branch: "infantry", name: "Wellington's army", side: "allied", commander: "Viscount Wellington",
    strengthText: "about 14,000 up; 38,000 by the 28th", lon: -7.19, lat: 40.345, stance: "advancing", heading: [SABUGAL, at("alfaiates")],
    note: "West of the Côa, closing up. He means to strike Reynier at Sabugal on the 28th if Reynier stays and there is a ford for infantry. He wants the French out of Portugal cheaply, so that he can turn south to Badajoz.",
    tacticalUnitIds: ["wellington-advance", "wellington-main"], certainty: "certain",
  },
  {
    scale: "theatre", id: "massena-army", echelon: "army", branch: "infantry", name: "Masséna's Army of Portugal", side: "french", commander: "Marshal Masséna",
    strengthText: "about 34,000 in three corps", lon: SABUGAL[0], lat: SABUGAL[1], stance: "retreating", heading: HOME,
    note: "Reynier, Junot and Ney with the cavalry, guns and train, strung out about Sabugal on the way back to Spain. It marched south for Coria in March, starved, and turned back. Its road home is by Alfaiates to Ciudad Rodrigo. The frontier sheet shows each corps.",
    certainty: "probable",
  },
  {
    scale: "inset", id: "manners-brigade", echelon: "brigade", branch: "mixed", name: "Manners's Brigade", side: "allied", commander: "Lord Charles Manners",
    strengthText: "1,120 and four guns", lon: -7.066, lat: 40.326, stance: "holding",
    note: "Hidden in an oak wood on the east bank, three miles south of Sabugal, between two French corps with a high river behind it. The only Allied force on that bank.",
    certainty: "certain",
  },
  {
    scale: "inset", id: "sanchez", echelon: "irregulars", branch: "cavalry", name: "Sánchez's lancers", side: "allied", commander: "Don Julián Sánchez",
    strengthText: "about 480", lon: -6.965, lat: 40.365, stance: "raiding",
    note: "On the hill tracks between Junot and Alfaiates. He stopped seven couriers on the 25th and 26th and has let them ride since.",
    tacticalUnitIds: ["sanchez-lancers"], certainty: "probable",
  },
  {
    scale: "inset", id: "reynier", echelon: "corps", branch: "infantry", name: "Reynier's corps", side: "french", commander: "General Reynier",
    strengthText: "about 9,500", lon: SABUGAL[0], lat: SABUGAL[1], stance: "holding", heading: HOME,
    note: "Halted at Sabugal since the 22nd, holding the bridge over the Côa. It led the march south and the march back. Its way home is by Alfaiates.",
    tacticalUnitIds: ["reynier"], certainty: "certain",
  },
  {
    scale: "inset", id: "junot", echelon: "corps", branch: "infantry", name: "Junot's corps", side: "french", commander: "General Junot",
    strengthText: "about 7,000", lon: -7.008, lat: 40.336, stance: "retreating", heading: HOME,
    note: "Five miles south-east of Sabugal, already beyond Reynier. Lost in the rain on the 23rd and found by its fires on the night of the 25th. What state its men are in is not known.",
    tacticalUnitIds: ["junot"], certainty: "probable",
  },
  {
    scale: "inset", id: "ney", echelon: "corps", branch: "infantry", name: "Ney's corps", side: "french", commander: "Marshal Ney",
    strengthText: "about 13,000", lon: -7.21, lat: 40.47, stance: "retreating", heading: [SABUGAL],
    note: "The rearguard, a day's march north-west of Sabugal by the last word. It has to come through Sabugal to get home.",
    tacticalUnitIds: ["ney"], certainty: "probable",
  },
  {
    id: "drouet", echelon: "corps", branch: "infantry", name: "Drouet's corps", side: "french", commander: "General Drouet",
    strengthText: "about 12,700", lon: -6.85, lat: 40.69, stance: "holding",
    note: "Near Almeida, covering the fortress and the road to Ciudad Rodrigo. It sent no strong force south during the raid on Alfaiates. The word is several days old.",
    tacticalUnitIds: ["drouet"], certainty: "probable",
  },
  {
    scale: "inset", id: "massena-train", echelon: "division", branch: "mixed", name: "Masséna's cavalry, guns and train", side: "french", commander: "Marshal Masséna",
    strengthText: "about 4,600 when last counted", lon: -7.155, lat: 40.415, stance: "retreating", heading: [SABUGAL],
    note: "Last counted on 11 March, strung along the column. Nobody on the Allied side has placed it since, or the Marshal himself: it is drawn on the road only because it must be somewhere on it.",
    certainty: "guess",
  },
  {
    scale: "inset", id: "gata-bands", echelon: "irregulars", branch: "infantry", name: "The bands of the Sierra de Gata", side: "allied",
    strengthText: "about 200", lon: -6.62, lat: 40.262, stance: "raiding",
    note: "Three band leaders who joined Sánchez for the raid of 18 March and blocked the mountain road towards Coria.",
    certainty: "probable",
  },
  // ── the fortresses ──
  {
    scale: "inset", id: "almeida-garrison", echelon: "garrison", branch: "infantry", name: "French garrison of Almeida", side: "french",
    strengthText: "about 1,300", lon: -6.906, lat: 40.726, stance: "garrison",
    note: "Shut in once Masséna is over the frontier. Charles has twice failed to learn how much food it holds.",
    certainty: "probable",
  },
  {
    scale: "inset", id: "rodrigo-garrison", echelon: "garrison", branch: "infantry", name: "French garrison of Ciudad Rodrigo", side: "french",
    strengthText: "strength not known", lon: -6.533, lat: 40.599, stance: "garrison",
    note: "Masséna's base and bakery. The convoy taken at Alfaiates on the 19th came from here.",
    certainty: "probable",
  },
  {
    id: "badajoz-garrison", echelon: "garrison", branch: "infantry", name: "French garrison of Badajoz", side: "french",
    strengthText: "strength not known", lon: -6.97, lat: 38.879, stance: "garrison",
    note: "In the place since it fell on 14 March. Until Badajoz is retaken the southern road into Portugal is open to the French.",
    certainty: "probable",
  },
  // ── Portugal behind the army ──
  {
    id: "trant", echelon: "division", branch: "infantry", name: "Trant's militia", side: "allied", commander: "Colonel Nicholas Trant",
    strengthText: "about 1,000 in arms; 2,000 gone home to sow", lon: -8.429, lat: 40.205, stance: "holding",
    note: "Holds Coimbra as the brigade's base and runs the food for the burned villages. He must go north at once if the Douro is threatened.",
    certainty: "certain",
  },
  {
    id: "silveira", echelon: "division", branch: "infantry", name: "Silveira's division", side: "allied", commander: "General Silveira",
    strengthText: "fewer than before Lamego; number not given", lon: -7.349, lat: 40.779, stance: "holding",
    note: "Broken in January, rallied, and holding Trancoso. He gave Charles guides and oats in March, and no men.",
    certainty: "probable",
  },
  {
    id: "baccelar", echelon: "division", branch: "infantry", name: "Militia of the north", side: "allied", commander: "General Manuel Baccelar",
    strengthText: "number not given", lon: -8.2, lat: 41.14, stance: "garrison",
    note: "Guards Oporto and Lamego north of the Douro. Baccelar will not lend Charles a man or a mule.",
    certainty: "probable",
  },
  // ── the south ──
  {
    id: "beresford", echelon: "corps", branch: "infantry", name: "Beresford's corps", side: "allied", commander: "Marshal Beresford",
    strengthText: "about 18,000", lon: -7.431, lat: 39.297, stance: "advancing", heading: [at("elvas"), at("badajoz")],
    note: "Sent south to take Badajoz back. Where it stands today is not known on the Côa; it is drawn on its road. Wellington means to follow as soon as Masséna is out of Portugal.",
    certainty: "probable",
  },
  {
    id: "soult", echelon: "army", branch: "infantry", name: "Soult's field force", side: "french", commander: "Marshal Soult",
    strengthText: "strength not known; fewer than he wanted", lon: -6.78, lat: 38.76, stance: "holding",
    note: "He reached Badajoz late and weak, because the Spanish army of the south and a stronger Cádiz hold down so many of his men, and took it on 14 March. Whether he stays on the Guadiana or goes back to Seville is not known here.",
    certainty: "probable",
  },
  {
    id: "alburquerque", echelon: "corps", branch: "infantry", name: "Alburquerque at Cádiz", side: "allied", commander: "The Duke of Alburquerque",
    strengthText: "about 12,000 Spanish, with the fleet", lon: -6.292, lat: 36.527, stance: "besieged",
    note: "Reached Cádiz hours ahead of the French on 4 February 1810 and has held it since, paid and clothed through John and the Navy. The merchants call him the Englishman's duke.",
    certainty: "certain",
  },
  {
    id: "victor", echelon: "corps", branch: "infantry", name: "Victor's siege lines", side: "french", commander: "Marshal Victor",
    strengthText: "about 20,000", lon: -6.1, lat: 36.6, stance: "besieging",
    note: "The French lines before Cádiz. They cannot take the city while the fleet feeds it, and every man in them is a man Soult cannot use elsewhere.",
    certainty: "probable",
  },
  {
    id: "spanish-south", echelon: "army", branch: "infantry", name: "Spanish army of the south", side: "allied",
    strengthText: "some 30,000 in all", lon: -2.3, lat: 37.95, stance: "holding",
    note: "The army that came off better from Ocaña than it might have, now in the hills of the south and east. It keeps Soult's men spread out. Where its parts stand is not known here; the figure is an estimate.",
    certainty: "probable",
  },
  // ── the rest of Spain ──
  {
    id: "bessieres", echelon: "army", branch: "infantry", name: "Bessières, Army of the North", side: "french", commander: "Marshal Bessières",
    strengthText: "strength not known here", lon: -4.728, lat: 41.652, stance: "holding",
    note: "Holds Old Castile and the great road to France. What help he will give Masséna is not known.",
    certainty: "probable",
  },
  {
    id: "joseph", echelon: "army", branch: "infantry", name: "King Joseph, Army of the Centre", side: "french", commander: "King Joseph Bonaparte",
    strengthText: "strength not known here", lon: -3.703, lat: 40.417, stance: "holding",
    note: "Holds Madrid and the middle of Spain. France still holds Madrid, Seville and most of the cities, with around 300,000 men in the whole country.",
    certainty: "probable",
  },
];

export const rawTheatre: TheatreInput = {
  title: "The Peninsula, 27 March 1811",
  asOf: NOW,
  caveat:
    "As an informed Allied officer would understand it this afternoon. Only the forces on the Côa are watched; the rest is days or weeks old, and a force drawn on a road may be anywhere along it. Strengths are estimates.",
  bounds: THEATRE_BOUNDS,
  coast: THEATRE_COAST,
  borders: THEATRE_BORDERS,
  rivers: THEATRE_RIVERS,
  relief: { cols: RELIEF_COLS, rows: RELIEF_ROWS, heights: RELIEF_HEIGHTS, credit: RELIEF_CREDIT },
  labels,
  places,
  roads,
  forces,
  focus: { lon: -7.07, lat: 40.335, label: "The Côa above Sabugal: the ground of the tactical sheet" },
  inset: { title: "The frontier: Guarda to Ciudad Rodrigo", bounds: INSET_BOUNDS, relief: { cols: INSET_COLS, rows: INSET_ROWS, heights: INSET_HEIGHTS } },
};
