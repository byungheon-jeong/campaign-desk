import type { StoryEntry } from "./entry";

/**
 * Out of character: how the story is kept, design rulings, comparisons with real history, open questions.
 * `spoiler: true` marks notes that tell real history of this war after the campaign's present date
 * (27 March 1811).
 *
 * An outside note that is not a spoiler can be handed to the out-of-character answerer, so it must
 * hold nothing that only a hidden entry supports: no result of a roll the player's character has
 * not seen the outcome of, nothing from the household play of mid-March 1811 onwards, and not
 * Harriet's secret. Those belong in the hidden entries. The tests guard the phrases.
 */
export const outside: StoryEntry[] = [
  {
    slug: "outside-how-to-read",
    audience: "outside",
    title: "How the story is kept: settled, played, proposed, and estimates",
    tags: ["rules", "story", "estimates"],
    text: `
The story documents use four marks. Real history: linked where a source was opened, "unconfirmed" where it rests on general knowledge. Settled: decided or accepted by the player. Settled in outline, or played: a simulated result the player built on; the event stands, but its numbers and small details are estimates. Proposed: suggested detail he has not confirmed point by point.

All clock times, troop numbers and losses in the story's own version are estimates, including those inside settled events. Unlinked history from June 1805 onwards rests mostly on general knowledge and has not been checked against sources.

Order of authority where sources disagree: the live play (the replay from 5 March 1811, and the household thread) first, then the file of differences revised on 25 December 2026 with seven realism fixes, then the three story documents.

The Maratha war ends as it did in real history, but more cheaply and more completely for the British. From 1806 the story changes far more.

Versions replaced and not to be used: the French, not a mob, seizing the Spanish government at Jerez; 4,000 captured at Vimeiro; Moore's own veterans returning by April 1809; Lacombe taking about 1,900 men and leaving Coimbra almost unguarded; the militia doing the feigned retreat at the Mondego, with 471 Allied and about 1,800 French losses; Alburquerque resigning; Wellington's first letter of 21 October 1810; a French flag of truce before the Mondego; the first throw of the night raid of 25 February.`,
  },
  {
    slug: "outside-design-rulings",
    audience: "outside",
    title: "Design rulings for the story",
    tags: ["rules", "ney", "charles", "john", "disguise", "rivals"],
    text: `
Rulings by the player or accepted by him:

- Ney must not be killed, to protect the wider history. He must stay alive and free: beaten or embarrassed, never killed or crippled. The player also prefers Charles to leave Ney alone.
- Charles is a power fantasy, not a Mary Sue. He can be exceptional, but people envy him, resent him and sometimes beat him. Rivals must be named and sometimes win.
- No disguise: "He bluffs, but he stays in uniform and never passes as a spy." Three played scenes come close and are kept: the poncho over his uniform on the Paraná, gauchos robbing a convoy as bandits would, and answering a sentry as a French staff officer in 1811.
- Story text uses period language for his grasp of operations, not modern staff terms. His models are Forrest for speed, bluff, scouting and pursuit, and Davout for discipline, preparation and supply.
- John's mind is meant literally as a calculating machine with a large memory. Nobody in the story has the word "autistic"; they call him "singular".
- "Bark", not "quinine", which was not isolated until 1820.
- There is no rule against John asking for Charles's advancement in the army ("No Such rule").
- The player sees only what Charles would have while a scene is being played. When he asks an analysis question, answer it without moving the story on, and ask before continuing.
- The game master's own leaning when Charles is cornered was to light fires and show guns; the player ruled that out as insane for a brigade between two corps. Hiding is the brigade's default.`,
  },
  {
    slug: "outside-replay-ruling",
    audience: "outside",
    title: "Why the spring of 1811 was replayed from 5 March",
    gameDate: "1811-03-05T00:00",
    tags: ["rules", "replay", "mounted portuguese", "beresford", "baccelar", "brigade", "sabugal"],
    text: `
The spring of 1811 was first played with Charles reduced to about 50 riders: Beresford had taken his Portuguese troops after Baccelar's complaints, the riflemen were lost track of, and by April he had 230 riders. The player stopped it on 25 December 2026: "I don't understand why he had such a small force with him immediately after the great victory." The game master agreed that it was a hole in the story, and that taking the mounted Portuguese had been his own device for giving Charles a setback.

Ruling: replay from 5 March 1811 with the whole brigade. Nothing first played after that date has happened: the first Sabugal, the oxen, Fuentes, the charge and the losses of May are all discarded, and so are the statements in the story documents that Beresford took the Portuguese troops and that Trant was to rebuild them as a quiet rebuke.

What stands instead: the army does not break up what has just worked. The mounted Portuguese stay with Charles, under Beresford on paper. The cost of Lamego stays in a form that makes sense: Baccelar's grievance, Trant bound to go north if the Douro is threatened, and no help from Baccelar.

On the name: about 1,300 men under one brigadier is a fair size for a brigade; a mixed force on its own was usually called a corps. So orders say "the Detached Corps" and everyone else says "Manners's Brigade" (from general knowledge).

The household thread was corrected to match: Harriet has no Portuguese troops to win back.`,
  },
  {
    slug: "outside-maratha-war-vs-history",
    audience: "outside",
    title: "How the Maratha war of 1803 differs from real history",
    gameDate: "1803-09-21T00:00",
    tags: ["real history", "assaye", "argaum", "gawilghur", "maxwell", "manu bapu", "wellesley"],
    text: `
Recorded, against the story's version:

- Assaye: 23 September, Wellesley alone, by surprise, after learning at noon that the whole enemy army was close by. In the story: 24 September, planned, with Stevenson.
- British loss at Assaye: 1,584. In the story: about 1,200.
- Maxwell: killed. In the story he lives.
- Enemy regular infantry: many battalions destroyed, others march off. In the story: destroyed or captured.
- Pursuit: two days later (Stevenson set out on 26 September). In the story: the same day.
- Argaum, 29 November: two sepoy battalions fell back in disorder and Wellesley re-formed them himself; 361 lost. In the story the sepoys hold and fewer are lost.
- Manu Bapu: dies defending Gawilghur (unconfirmed). In the story: captured at Argaum, later released.
- Gawilghur: stormed 15 December. In the story: surrenders around 6 to 8 December.
- Peace: Berar 17 December, Scindia 30 December. In the story: one to two weeks earlier.

The wider picture barely moves. Holkar is still unbeaten, and Wellesley still has his victories and his reasons to go home. The Argaum dispatch really praises the horse of "Solabut Khan" and Bistnapah Pundit; that he is the Salabat Khan of Ellichpur is very likely but not stated by any source read. Enemy numbers at Argaum are unconfirmed.

In the war with Holkar (1804 to 1805) the story has Wallace march about a month earlier than he really did, and Chandore and Galna fall weeks early. It comes too late to save Monson.`,
  },
  {
    slug: "outside-1806-1811-vs-history",
    audience: "outside",
    title: "How 1806 to early March 1811 differs from real history",
    gameDate: "1806-01-01T00:00",
    tags: ["real history", "river plate", "montevideo", "buenos aires", "cintra", "corunna", "talavera", "walcheren", "bussaco", "alburquerque", "badajoz", "soult"],
    text: `
Britain gains a province on the River Plate, and Wellington reaches the same campaign in Portugal by an easier road. Real history first, then the story:

- Montevideo: stormed in February 1807. Surrenders in June 1806.
- Buenos Aires: taken and lost in 1806, and an attack fails in 1807. British from March 1807, for good.
- Portugal, 1808: a scandal over the Convention of Cintra, and an inquiry. An angry month, but no inquiry.
- Junot's army: about 25,000 men shipped home. Nearly 15,000 shipped home, and about 5,000 kept as prisoners.
- Retreat to Corunna: about 5,000 men lost. About 2,100.
- Wellington's title: for Talavera. For Oporto; there is no Talavera.
- Walcheren: fever ruins the army. A three-week raid.
- Alburquerque: resigns in March 1810 and goes to London. Stays, as the strongman of Cádiz.
- Bussaco: 27 September 1810. 16 October 1810.
- Masséna's retreat: early March 1811. Mid-February 1811.
- Soult, early 1811: takes Badajoz in March. Arrives later and weaker, and is still besieging it on 5 March; in play Badajoz fell on 14 March.
- Janssens at the Cape signs about a week earlier than in history. Popham's real raid with the 71st is replaced by John's planned expedition.
- Harriet Cavendish really married Lord Granville Leveson-Gower in 1809.

Spain still becomes an ally in 1808. That the 1809 treaty leaves the colony "for later discussion" is proposed.`,
  },
  {
    slug: "outside-real-march-1811",
    audience: "outside",
    spoiler: true,
    title: "Real history beside the play of March 1811 (spoiler)",
    gameDate: "1811-03-06T00:00",
    tags: ["real history", "massena", "ney", "junot", "reynier", "coria", "sabugal", "wellington", "spoiler"],
    text: `
Comparisons the game master gave during the replay, from Oman's history. They tell how the real retreat went, so they are kept from the player's ordinary view.

- The march south. In real history Masséna gave the same order, to turn south through the mountains towards Coria and Plasencia, and Ney was dismissed for refusing. In the story the dice had Ney obey.
- The hills starved the real army, and Masséna gave up the march within about a week. In the story he also loses a convoy at Alfaiates, and gives up about a week earlier.
- The order of march for getting home in the story (Reynier holding Sabugal, Junot passing behind him, Ney as rearguard) is close to the order Masséna really gave when he abandoned the same march.
- Wellington really had the same blind spot that March: no reports reached him about Junot, and Junot's whole corps slipped past.
- The first, discarded line of play went on to a Sabugal, to Fuentes and to fighting in May, following the real calendar. None of that has happened in the story, and what really happened at Sabugal and after is not to be told to the player unprompted.

The real commander-in-chief arrangement holds in the story too: Wellington commanded the Portuguese army as well, so Beresford answered to him.`,
  },
  {
    slug: "outside-proposed-honours",
    audience: "outside",
    spoiler: true,
    title: "Proposed, not confirmed: Charles's honours and command by mid-1811 (spoiler)",
    gameDate: "1811-05-01T00:00",
    tags: ["charles", "rank", "honours", "craufurd", "tower and sword", "knight of the bath", "spoiler"],
    text: `
Proposed by the game master in the discarded line of play, and never confirmed by the player. It is not part of the story. The question "when does Charles become a general?" is still open, and in March 1811 he is a colonel acting as brigadier.

The proposal: Portuguese major-general (1810, for the Detached Corps); Army Gold Medals for Roliça and Vimeiro, Corunna and Bussaco; the Portuguese Order of the Tower and Sword, for Oporto or Coimbra; the thanks of Parliament by name and Knight of the Bath (spring 1811, for Coimbra and the Mondego: John asked them to wait in 1808); British major-general on 4 June 1811, or early 1812 at the latest; and a command of about 2,060 with Trant's militia on call. Left out on purpose: a peerage, a regiment of his own, or rank above Craufurd.

Earlier proposals for 1808: a gold medal for San Isidro (it would have to be specially struck), a sword from Lloyd's, the Freedom of the City of London, and a silver cup from the 20th with the names of their dead. Thanks of the Commons was put at about 40% and the Bath at about 25%.

Real history used in the argument: the British army made generals by seniority, not merit; Robert Craufurd led the Light Division as a brigadier and became a major-general only on 4 June 1811; the 12th Light Dragoons reached the army by 1 July 1811; Charles Stewart did not get the Bath until 1813.`,
  },
  {
    slug: "outside-what-comes-next",
    audience: "outside",
    title: "Open questions: what comes next",
    tags: ["open questions", "massena", "ney", "badajoz", "baccelar", "pombal", "alburquerque", "liniers", "paget"],
    text: `
The list written when the story stood at 5 March 1811, with what play has answered since.

1. Where does Masséna stop: Ciudad Rodrigo, Guarda or somewhere foolish? Answered in part: he turned south for Coria, starved, and by 22 March was heading home by Sabugal and Alfaiates.
2. Do the burned villages get fed? Yes, so far: Trant is feeding them well.
3. Whom does Wellington send south to relieve Badajoz, and does Charles's force lose men to it? Changed: Badajoz fell on 14 March and Beresford must besiege it. Still open for Charles's force.
4. Does Ney quarrel with Masséna and lose his command, as in real history? Not so far as Charles knows: Ney went south with him, and on 22 March was still his rearguard near Guarda.
5. Can Charles win back the Portuguese troops, or make peace with Baccelar? Overtaken: he keeps the mounted Portuguese. Peace with Baccelar is open.
6. What did the court martial for Pombal decide, and did Masséna answer the letter? Open.
7. When does Charles become a general? Open.
8. How long can Alburquerque hold Cádiz against the merchants and the Cortes? Open.
9. What becomes of Liniers, and who runs the River Plate network now? Open.
10. Does Paget's break with Lady Charlotte last? Open.
11. Is Charles back in India by 1817 and 1818, when the Peshwa falls? Open.

New from play: how much food Almeida holds (tried twice, failed); whether Junot's corps can fight; whether the mounted corps is made permanent.`,
  },
  {
    slug: "outside-gaps-1805-1811",
    audience: "outside",
    title: "Gaps and details that do not agree, 1805 to 1811",
    tags: ["open questions", "gaps", "coimbra", "vimeiro", "sanchez", "taylor", "mondego", "silveira"],
    text: `
Scenes that are missing: the surrender of Coimbra on 14 January 1811, and something at a convent door there on the 11th that is never explained; the first account of Vimeiro, which later scenes lean on; the first discussion of Charles's descent from a king of Castile.

Details that do not agree and have not been ruled on:
- Six Indian riders land at Oporto in 1808, but only four left India.
- Córdoba is called British by 1809, but no scene shows it changing hands.
- Coimbra's sick are mostly south of the river in January, and in the city in February.
- Sánchez has 200 lancers in 1809 and 500 in 1810.
- The horse numbers for Salvador and the Cape do not add up.
- Whether Charles keeps his sabre cut from San Isidro, since that battle was corrected.
- Lieutenant Colonel Taylor leads the 20th in Portugal, though Charles is its lieutenant colonel.
- The Mondego losses have not been split by day to match the new totals (the old figures were about 900 French on the 26th and 471 Allied).
- Coimbra's food: army stores and hidden maize have to fit with only two weeks' food left at New Year.

Suggested lines, proposed: Masséna has roughly 45,400 when he decides to retreat, not 46,000; the French left Lamego and Baccelar let Trant go back; Silveira rallied with fewer men; about 2,000 of Trant's militia went home before Bussaco to guard their villages.

To check: Sir Robert Wilson really led the 20th to the Cape, so the story needs a line on how he lost the post. Lumley's part at the Cape is unclear in the sources; in the story he arrives after the battle.`,
  },
  {
    slug: "outside-marriage-open-points",
    audience: "outside",
    title: "Open points about the marriage in the later story",
    tags: ["open questions", "harriet", "lisbon", "lady maria fane", "john"],
    text: `
The story after June 1808 was written before Charles had a wife. The points raised, with what the household play has since answered:

- Does he see Harriet between June 1808 and March 1811? The documents say no visit home is recorded and that he had not seen her for nearly three years. The household play overrules this: she came to Lisbon in July 1809 and he had five days with her. Whether they have met since is not told.
- When is he told the secret she promised him in June 1808? Not yet: it waits until he comes home for it.
- Do they have a child? Not decided. It was offered as a thread for autumn 1809 and not taken up.
- Where are her letters? He promised to write every week. None are written out for Corunna, Ocaña or Coimbra. A letter from him about the Pombal killings, in December 1810, was offered as a scene and not played.
- What does she do when he is wounded? Answered: she got it out of John and came to Lisbon.
- Does she keep the network after 1808? Yes, with John's credit, first from Belvoir and then from Lisbon.
- When does she learn about Caroline's dowry? In real history the Duke gave his illegitimate daughter nearly £30,000 in 1809. Suggested: in 1809. Not played.
- Do Lady Maria and Lord Duncannon marry? Suggested: yes, in 1808.

Suggested changes to the England scenes, not yet worked in: Lady Morpeth as her confidante; more steel in her; faith and early rising; a sharper Duke of Devonshire; odder, homelier jokes; and her knowing that her sister's dowry was £30,000 against her own £10,000.`,
  },
  {
    slug: "outside-india-open-decisions",
    audience: "outside",
    title: "Decisions still open from the India years, and history to check",
    tags: ["open questions", "india", "madras official", "parsi broker", "wallace", "john", "paterson", "19th light dragoons"],
    text: `
Left over from the India years; none blocks play. Suggested answers in brackets.

- Who is the Madras official, and what does he win? (A capable, honest man who asks why an officer may do what Company officials cannot. Give him one real victory.)
- Who is the Parsi chief manager? (Needs a name, a family and a character.)
- Do Charles's own firms take army contracts at Poona? (No.)
- Which of his finds disappoints him? (One able man whose loyalty fails.)
- Once managers run his interests in 1804, does John really let go? (He gives up the profits, never quite the information.)
- Which brother is likelier to ask the Company for a favour? (Not settled.)
- Does he push Wallace for the early march in 1804? (He lays the stores and lets Wallace come to it.)
- How much family capital reaches India before 1804, and whose is it?

History to check or decide:
- Major Paterson is not on the 19th's officer list for 1802; the empty second majority that year is a better opening for Charles than Paterson selling out in December 1803.
- Fix one date for Charles's entry into the army (around 1797, or a purchase rule allowing late 1802), and whether he keeps the real man's birth date.
- Price of a majority: about £1,500 on top of his captaincy is in the right range.
- How far the Company insured its own cargo at Lloyd's is not known from any source read.
- Chances guessed for the brothers' allies over the Company: Board of Control 70%, Court of Directors 50%, the Wellesleys 90%.

Five older files on the player's own computer are superseded where they differ (Haidar escaping, majority in 1803, 1801 in the Wynaad).`,
  },
  {
    slug: "outside-real-manners-family",
    audience: "outside",
    title: "The real people behind Charles, John and Lord Robert",
    tags: ["real history", "charles", "john", "lord robert manners", "duke of rutland", "bramber"],
    text: `
Charles is an altered version of the real Lord Charles Manners, second son of the 4th Duke of Rutland, born 24 October 1780, who became a general and was an MP from 1802. The story's Charles sits for a rotten borough, not for Cambridgeshire, the real man's county seat.

The real 4th Duke died on 24 October 1787. In the story he lives until 1799. The real John Henry Manners was born in 1778 and became the 5th Duke as a child; the story's John is a different man in the same place, and his dates at Oxford and in office are proposed. He married Elizabeth, Lord Morpeth's sister, on 22 April 1799.

The real Captain Lord Robert Manners lost a leg at the Battle of the Saintes and died of tetanus on 23 April 1782. Everything about the Admiral after 1782 is invented, and his promotion dates are estimates by seniority. Charles also had a real younger brother of the same name, born in 1781, who became an army officer: keep the two Roberts apart.

Real places and customs used: women were barred from the Commons galleries in 1778 and listened round the ventilator shaft in the roof; the Rutlands controlled a seat at Bramber, which had 20 voters in 1816. In 1804 the real President of the Board of Trade was another man; in the story John has the post (proposed).`,
  },
  {
    slug: "outside-real-harriet",
    audience: "outside",
    title: "The real Harriet Cavendish, and how the story's Harriet compares",
    tags: ["real history", "harriet", "lady morpeth", "granville", "devonshire", "paris"],
    text: `
The real Lady Harriet Cavendish, born 1785, married Lord Granville Leveson-Gower in 1809. The game master checked reviews of her published letters and some extracts from 1807, not the full collections.

What the record supports in the story's Harriet: wit as her natural speech; jokes about her looks (she would never be "rode or bathed into a beauty"); "cannot bear any kind of constraint", said of her by Princess Lieven in 1824, a friend and not a rival, meaning that she would not perform the constant self-control expected of a great lady; stress that shows in her body; complete devotion once she is sure.

What the first scenes got wrong: she was tougher, more devout and much closer to her sister. She wrote to Lady Morpeth (Georgiana, "Little G", born 1783, wife of the heir to Castle Howard) almost daily from 1801. She was up at six reading Bossuet in August 1807. Her father could cross-examine her at dinner. Her father offered £30,000 with Lady Morpeth in 1801.

Her later life, outside this war: her husband was sent to The Hague in February 1824 and to the Paris embassy in November 1824. She hated Paris at first, treated it as a craft, and became one of the most successful British hostesses there for most of the years to 1841. Her gift was making places where politics could happen.

The Big Five and Jungian reading given in play are the game master's own and are not story facts.`,
  },
  {
    slug: "outside-real-lisbon",
    audience: "outside",
    spoiler: true,
    title: "Real history behind the Lisbon household story (spoiler)",
    gameDate: "1809-07-01T00:00",
    tags: ["real history", "lisbon", "harriet", "regency", "sousa", "stuart", "ratton", "barcarena", "beresford", "badajoz", "spoiler"],
    text: `
Real, as checked by the game master: British officers lodged in the Buenos Ayres district of Lisbon. Officers who lingered there were nicknamed "Belemites". Some officers' wives did come out, privately and at their own risk; Wellington had a "strong objection" to ladies at the front. The court sailed for Brazil in 1807. The Sousa brothers had one man in the Regency, one in the ministry in Rio and one as minister in London. Charles Stuart, the British minister, sat in the Regency and did not marry until 1816. In September 1810 the Regency deported about fifty suspected French sympathisers, among them Jácome Ratton, whose exile was changed from the Azores to England. About 50,000 refugees came into the city by one account; the Regency, the council and private citizens ran soup kitchens, one at Arroios. Some estimates say 40,000 people died behind the lines. There was a real powder mill at Barcarena, where an explosion in 1805 killed many. Wellington forbade living by requisition and quarrelled with Principal Sousa. The Order of the Tower and Sword was revived in 1808.

Later than the campaign's present date: Parliament voted £100,000 for relief in April 1811, after the emergency. In the spring of 1811 Beresford really lost over a week on the Guadiana, with five bridge boats instead of twenty, the 200,000 rations at Estremoz already eaten, and one division's shoes marched to pieces.

Invented: everything Harriet and John do, the nineteen officers, Stuart's silence, the Marquesa's part in 1810 (she is recorded in Lisbon only in 1812). The game master suggested that Harriet's work roughly halves the deaths; that is proposed.`,
  },
  {
    slug: "outside-household-estimates",
    audience: "outside",
    title: "Game master's estimates for the household story, and its standing",
    gameDate: "1811-03-01T00:00",
    tags: ["harriet", "lisbon", "estimates", "beresford", "baccelar", "tower and sword", "mounted portuguese"],
    text: `
The household story is a separate thread about Harriet. It has reached early April 1811 and assumed that Charles gets clear of the Côa; everything in it after 27 March is provisional until the campaign catches up.

Her consolidation in Lisbon was simulated once with John behind her: she passed 14 of 16 tests where 10 was typical. The two failures were Charles Stuart treating her as a partner, and the September arrests missing her circle. The refugee labour scheme was set by the player and not rolled.

Her standing in late October 1810, as judged: supplies, transport and Wellington very strong; merchants, nobles, Church, Regency and hospitals strong; the poor good; the British legation and the safety of the people around her weak.

Revised estimates for summer 1811, the game master's own and not settled: formal thanks from the Regency 90%; the mounted corps made permanent, paid and equipped 80%; the Tower and Sword approved in Rio 75%, and Rio is slow, so not much before July; Baccelar's charge losing its force in Lisbon 75%, in the north 45%.

Traps named: the corps must not look like the Manners family's private army; Lamego still counts against Charles; Beresford's pride if Lisbon says "Manners's horse" too loudly.

Threads offered and not taken up: a leak at her Thursday table; Cádiz in 1810; a child; a missed Friday; fever in January 1811; Wellington and Sousa each asking her help against the other.`,
  },
];
