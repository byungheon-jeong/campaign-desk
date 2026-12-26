import type { z } from "zod";
import type { Strategic } from "@desk/contracts";
import { EUROPE_BOUNDS, EUROPE_COAST, EUROPE_LANDS } from "./geo.generated";
import { rawDivergences } from "./divergences";

/**
 * The strategic picture at 15:00 on 27 March 1811, in this timeline: the war at large, the politics
 * place by place, and the standing list of differences from real history.
 *
 * It holds what Charles's circle could know by letters received by that day, and nothing from hidden
 * entries. Lisbon is as Harriet's letters left it in February: no letter from her has reached him this
 * month. Where the story has never touched a subject (the British Regency, Russia, the Baltic), the
 * text follows real history up to March 1811 and NOTES.md, section 12, lists it as carried over.
 */
type StrategicInput = z.input<typeof Strategic>;

const NOW = "1811-03-27T15:00";

const fronts: StrategicInput["fronts"] = [
  {
    id: "portuguese-frontier", name: "The Portuguese frontier", tide: "allied",
    situation:
      "Masséna came into Portugal in 1810 with the largest army France has sent there, was checked at Bussaco, stopped at the Lines, and starved all winter. He marched in February, was held three days at the Mondego, turned south for Coria on about 8 March, and was turned back by hunger about the 22nd. His corps are now on the Côa, trying to get home by Sabugal and Alfaiates. Wellington has 14,000 men up and 38,000 by the 28th, and wants the French out cheaply. Almeida and Ciudad Rodrigo stay French.",
  },
  {
    id: "estremadura", name: "Estremadura and Badajoz", tide: "french",
    situation:
      "Soult could not come to Masséna's help in the winter. He reached Badajoz late and weak, and still took it on 14 March. That gives the French both gates of the Spanish frontier, Ciudad Rodrigo in the north and Badajoz in the south. Beresford has been sent to take Badajoz back, and Wellington means to turn south as soon as Masséna is gone. Elvas holds on the Portuguese side.",
  },
  {
    id: "andalusia", name: "Andalusia and Cádiz", tide: "even",
    situation:
      "The French have held Seville and most of Andalusia since early 1810, and have besieged Cádiz ever since. They cannot take it: Alburquerque's 12,000 got in hours ahead of them, and the Navy feeds the city. A Spanish army that survived Ocaña, some 30,000 men by estimate, is still in the hills. Between the siege and the hills, Soult has few men to spare.",
  },
  {
    id: "rest-of-spain", name: "The rest of Spain, and the guerrillas", tide: "even",
    situation:
      "King Joseph reigns in Madrid, and France holds most of the cities with around 300,000 men. Bessières commands in the north, on the great road to France. The French also hold Aragon; the story has not followed the war in the east. Galicia is free. Everywhere the roads belong to the guerrillas: Don Julián Sánchez near Ciudad Rodrigo and the bands of the Sierra de Gata took Masséna's bread at Alfaiates. A French courier needs an escort, and seven of them were stopped on the Côa in two days.",
  },
  {
    id: "river-plate", name: "The River Plate", tide: "quiet",
    situation:
      "British since 1807, and meant to stay so: Montevideo surrendered in June 1806 and Buenos Aires in March 1807. It is ruled as Charles's docket proposed, with the Church, the civil law and the town councils kept and the trade opened. The plan was 15,000 men at first, falling to 10,000 and then 6,000 with local troops. Artigas is in British pay and Paraguay is neutral by agreement. Spain is now an ally whose colony Britain keeps, and that quarrel is only put off.",
  },
  {
    id: "wider-war", name: "The wider war: Russia, the blockade and the sea", tide: "even",
    situation:
      "Napoleon is master of the Continent and at peace on it. Austria, beaten in 1809, gave him a wife; Prussia is cut in half; Russia has been his ally on paper since 1807. His weapon against Britain is the blockade of her trade, and it is fraying: the Tsar opened his ports to neutral ships in December 1810, and the River Plate buys British goods. Britain holds the sea everywhere. The game master's own reckoning, given in play, is that Napoleon is unlikely to come to Spain himself.",
  },
];

const politics: StrategicInput["politics"] = [
  {
    id: "london", place: "London", title: "The ministry, the Regency and John",
    text:
      "Pitt's followers have governed since early 1807, Castlereagh among them, and Lord Wellesley is Foreign Secretary; he protected Charles over Ocaña. John, Duke of Rutland, has the ministry's ear. He planned the River Plate, saved Wellesley from the angry month of 1808, and wore the Walcheren expedition down to a raid. He asks openly for Charles's advancement, and because he both insures ships and knows when convoys sail, it can look like corruption even when it is honest. The opposition is Harriet's own family and friends at Devonshire House, and many Whigs think this war hopeless. The story has not touched the throne: as in real history, the King fell ill in the autumn of 1810, and the Prince of Wales has been Regent since February and has kept his father's ministers. A general's rank for Charles has been held back since Ocaña.",
  },
  {
    id: "paris", place: "Paris", title: "The Emperor",
    text:
      "Napoleon has not been in Spain since January 1809. He runs the war from Paris by orders that are weeks old when they arrive, through marshals who do not obey one another: Masséna, Soult, Bessières and King Joseph each answer to him and not to each other. He married the Austrian Emperor's daughter in 1810 and expects an heir this spring. Masséna's failure before Lisbon is the worst news he has had from the Peninsula, and here it is worse than in real history: Junot's army was partly taken in 1808, Soult's corps was wrecked at Oporto, and the retreat began sooner.",
  },
  {
    id: "lisbon", place: "Lisbon", title: "The Regency council, Beresford and Harriet",
    text:
      "A Regency council governs for the Prince, who is in Brazil. Principal Sousa is its strongest voice and Forjaz its war minister; the British minister, Charles Stuart, sits in it. Marshal Beresford commands the Portuguese army under Wellington. He is an old friend of Charles from Montevideo, holds the mounted Portuguese on paper, and wants them known as his. Baccelar, who commands the northern militia, has written against Charles over Lamego and the 110 militiamen dead at the Mondego ford. By Harriet's letters up to February: about 12,000 refugees were earning wages on the army's works, paid in tickets her house changes for silver every Friday on John's credit; the powder works at Barcarena were turning out cartridges; Wellington trusts her sums, Sousa likes her, and Stuart has come round. Her weak point is that when the French leave, 12,000 people lose their work. No letter from her has reached Charles this month.",
  },
  {
    id: "cadiz", place: "Cádiz", title: "The Cortes and the Englishman's duke",
    text:
      "The old government fell in January 1810, when a mob at Jerez seized its leaders, and a Regency took over. The Cortes, Spain's new parliament, has met since September 1810. The Duke of Alburquerque is the strongman of the city: his 12,000 men hold it, and they are paid and clothed through John and the Navy. He shares power with the merchants, who call him the Englishman's duke, and the Cortes wants him under control. How long he can hold out against both is not known. He is Charles's friend and cannot be seen to do him favours. Buenos Aires and Ocaña have made Charles unpopular with the politicians here (proposed in the story, not settled).",
  },
  {
    id: "river-plate", place: "Buenos Aires and Montevideo", title: "A British province",
    text:
      "Britain rules the River Plate for good and has not handed it back to its Spanish ally; what the two governments will finally agree is put off. Charles built the network there in 1806 and 1807: gauchos, smugglers, ranchers and priests. Who runs it now, and what has become of Liniers, his honourable opponent, has not been told. Álzaga, who led the war party in Buenos Aires, was sent to London as a prisoner.",
  },
];

const power = (id: string, name: string, lon: number, lat: number, stance: StrategicInput["powers"][number]["stance"], note: string) => ({ id, name, lon, lat, stance, note });

const powers: StrategicInput["powers"] = [
  power("france", "France and its empire", 2.352, 48.857, "french_empire", "Master of the Continent from the Pyrenees to the Vistula. Holland and the German North Sea coast were annexed in 1810 to shut out British goods."),
  power("britain", "Britain", -0.128, 51.507, "at_war_with_france", "At war since 1803. Holds the sea, pays the allies, and keeps one army in the field, in Portugal. In this timeline it also holds the River Plate."),
  power("portugal", "Portugal", -9.139, 38.722, "at_war_with_france", "Governed by a Regency for the Prince in Brazil. Its army is led by Beresford under Wellington. The French are all but out of the country."),
  power("spain-cadiz", "Spain: the Regency and Cortes", -6.292, 36.527, "at_war_with_france", "The patriot government, shut up in Cádiz with Alburquerque's army and the fleet. Its armies are beaten but not gone, and the country is in arms."),
  power("spain-joseph", "Spain: King Joseph", -3.703, 40.417, "occupied", "Napoleon's brother reigns in Madrid. France holds most of the cities with around 300,000 men, and little of the country between them."),
  power("russia", "Russia", 30.315, 59.939, "french_ally", "An ally of France since 1807, on paper. In December 1810 the Tsar opened his ports to neutral ships and taxed French goods. At war with the Turks."),
  power("austria", "Austria", 16.373, 48.208, "french_ally", "Beaten in 1809. The Emperor's daughter married Napoleon in 1810."),
  power("prussia", "Prussia", 13.405, 52.52, "neutral", "Beaten in 1806 and 1807 and cut in half. French garrisons sit in its fortresses. Neutral because it has no choice."),
  power("rhine", "Confederation of the Rhine", 8.682, 50.111, "french_ally", "The German states under Napoleon's protection. They send him soldiers, some of them to Spain."),
  power("warsaw", "Duchy of Warsaw", 21.012, 52.23, "french_ally", "Napoleon's Polish state, on Russia's border."),
  power("denmark", "Denmark and Norway", 12.568, 55.676, "french_ally", "At war with Britain since 1807."),
  power("sweden", "Sweden", 18.069, 59.329, "french_ally", "Pushed by France into declaring war on Britain in November 1810. No shot has been fired. A French marshal, Bernadotte, is Crown Prince."),
  power("ottoman", "Ottoman Empire", 28.979, 41.008, "neutral", "At war with Russia since 1806, and with nobody else."),
  power("sicily", "Sicily", 13.361, 38.116, "at_war_with_france", "The Bourbon court, kept there by a British garrison and the fleet. Naples, across the strait, belongs to Napoleon's marshal Murat."),
];

const summary = `**Masséna is leaving Portugal.** He marched from before Lisbon in February, was held three days at the Mondego, turned south into empty hills, and was starved back out of them. His corps are now trying to get home by Sabugal and Alfaiates, with Wellington's 38,000 closing on the Côa. Only Almeida will be left to the French in Portugal.

**The south has gone the other way.** Soult took Badajoz on 14 March. Beresford has been sent to take it back, and Wellington wants to follow.

**Elsewhere the war stands still.** France holds Madrid, Seville and most of the cities with around 300,000 men, and cannot spare them: Cádiz holds out under Alburquerque, a Spanish army survives in the south, and the guerrillas own the roads. Napoleon is in Paris, at peace with the rest of the Continent. Britain holds the sea, the River Plate and the purse.`;

export const rawStrategic: StrategicInput = {
  asOf: NOW,
  headline: "Masséna is being starved out of Portugal; Badajoz is lost; the war is about to turn south.",
  summary,
  fronts,
  politics,
  powers,
  europe: { bounds: EUROPE_BOUNDS, coast: EUROPE_COAST, lands: EUROPE_LANDS, credit: "Borders as they stood in 1811: Cliopatria, Seshat Global History Databank (CC BY 4.0), simplified. Sicily from Natural Earth." },
  divergences: rawDivergences,
  watch: [
    "Whether Reynier is still at Sabugal on the 28th, and whether Junot's men can still fight.",
    "Where Masséna stops once he is over the frontier, and how much food Almeida holds.",
    "Badajoz: how soon Beresford can sit down before it, and what Soult does next.",
    "Cádiz: how long Alburquerque can hold against the merchants and the Cortes.",
    "Lisbon: whose corps the mounted Portuguese turn out to be, and what becomes of 12,000 refugees' wages when the French are gone.",
    "The Tsar and Napoleon: whether the alliance of 1807 lasts the year.",
  ],
};
