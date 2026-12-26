import type { StoryEntry } from "./entry";

/**
 * The household story: Harriet in Lisbon. Up to February 1811 Charles knows it, from five days with her
 * in July 1809 and from her letters. Everything from mid-March 1811 is hidden from him and provisional.
 * What Harriet does is invented; numbers are the game master's estimates.
 */
export const household: StoryEntry[] = [
  {
    slug: "1809-harriet-comes-to-lisbon",
    audience: "player",
    title: "July 1809: Harriet comes to Lisbon, and counts his toes",
    gameDate: "1809-07-01T00:00",
    tags: ["harriet", "charles", "lisbon", "buenos ayres", "john", "lord robert manners", "dowager duchess", "wellington", "button"],
    text: `
Charles had told Harriet only that "the cold has been troublesome". Then she asked John, who cannot lie, and packed that night. She came out in July 1809 with four reasons: his wounds, for society; John's business in Lisbon, for the Admiral, who found her a passage; the Dowager's hospital money, for the army; and the network, which nobody was told. She took a house in Buenos Ayres, the hill district of Lisbon where British officers lodge. "Charles needed an army to get into his. I needed two references and a deposit."

Charles was on the frontier, mapping every road from the border to Lisbon. Wellington let him deliver the last sheet himself. They had not met for thirteen months. He arrived at six in the morning; she had been up an hour, arguing with a man about blankets. She said, "Boot." She knelt and counted. "Eight. I was promised ten." Then: "I don't mind about the toes. I mind that I was the last to know. You may be shot at, Charles. You may not be tactful."

He told her all of it: the snow, the bridge, and the Maratha scout who held it. She asked the scout's name and how it is spelled, and wrote it on a clean card. "He'll have had a mother. Someone must be paid." It is the first card in the Lisbon box.

He had five days. Then he rode back to the frontier.`,
  },
  {
    slug: "1809-1810-harriet-in-lisbon",
    audience: "player",
    title: "July 1809 to October 1810: what Harriet built in Lisbon",
    gameDate: "1809-07-15T00:00",
    tags: ["harriet", "lisbon", "john", "wellington", "stuart", "sousa", "marquesa of abrantes", "ratton", "hospitals", "belem", "merchants", "regency"],
    text: `
From her letters, Charles knows this much.

The hospitals: she is no nurse, and says so. She counts blankets, lemons and clean straw, and who has been selling them. The Belem breakfasts: officers lingering in Lisbon are asked to breakfast at seven, then taken round the wards to write letters for men who have lost their hands. Wellington: "I am told that your wife has returned me nineteen officers." The Thursday table: British officers, Portuguese families and merchants dine together. The box: mule contractors, grain merchants, captains and widows all have cards. Merchants know where an army is going before its generals do, because somebody has to buy the oats.

John backs her with credit, ships and a spending limit, and she decides. She pays every bill on the Friday she promised, and the merchants bring her their best prices and their news. She learned Portuguese from her laundress and the lemon seller. The Marquesa of Abrantes, whose husband is a prisoner in France, became her friend and ally. Wellington came round to her because her sums are right; Principal Sousa of the Regency because she lets him finish. The convents agreed to open.

Charles Stuart, the British minister, cooled towards her in the summer of 1810. In September the Regency arrested about fifty suspected French sympathisers, among them Jácome Ratton, who made her blankets. Stuart had heard it was coming and did not warn her.

By late October 1810 she had three months of grain stored, and carts and boats ready.`,
  },
  {
    slug: "1810-refugees-and-powder",
    audience: "player",
    title: "October 1810 to February 1811: wages for the refugees, and the powder works",
    gameDate: "1810-10-25T00:00",
    tags: ["harriet", "lisbon", "refugees", "wellington", "stuart", "sousa", "forjaz", "marquesa of abrantes", "barcarena", "arroios", "john", "powder"],
    text: `
When Masséna reached the lines in late October 1810, about 50,000 refugees came into Lisbon. Harriet stayed. She stopped calling it relief and called it the army's labour supply. All numbers are estimates.

She went to Stuart first, admitted she had been walking round him, and made it his plan. He got Ratton's exile changed from the Azores to England. Then, in one cold room with Wellington, Stuart, Forjaz the war minister and Principal Sousa: "I want you to hire it. An idle man eats exactly as much as a busy one. John has checked." Against fixing the price of bread: "Then we'll have the cheapest empty shops in Europe." Wellington: "You will have your labour. If one of them is idle, I shall write to you."

By December about 12,000 refugees were earning wages, at about £3,600 a week: roads, forts and drains 5,000; shirts, shoes, tents and blankets 2,500; carts and river boats 2,000; bakeries 1,000; hospitals and laundries 1,000; powder and cartridges 500. Workers are paid in tickets any baker will take, which her house changes for silver every Friday on John's credit. Nothing is seized and no price is fixed. Only those who cannot work are fed free: the council runs the kitchens, she matches it sack for sack, and the Marquesa stands at the front at Arroios.

The powder mill at Barcarena and sheds by the river make about 60,000 rounds a day, with saltpetre from Bengal through the family's India connections. Her rules: small sheds far apart, twenty people in each, soft shoes, copper tools, no children.

Weak points: everything depends on Friday; and when the French leave, 12,000 people lose their work.`,
  },

  /* ───────── hidden ───────── */
  {
    slug: "hidden-haddon-hall",
    audience: "hidden",
    title: "Hidden: Haddon Hall, Harriet's surprise",
    gameDate: "1808-05-01T00:00",
    tags: ["harriet", "haddon hall", "john", "elizabeth", "belvoir", "charles"],
    text: `
Unknown to Charles. Harriet told him in June 1808 only that she has a secret, nicer than his, to be told "when you come home for it". He had noticed old plaster on the hem of her gown and an owl feather, and has been careful not to think about them.

The secret is Haddon Hall, the old Manners house near Bakewell in Derbyshire, a few miles from Chatsworth. The family had hardly used it since moving to Belvoir. In the spring of 1808 John gave it to Harriet in writing: "Nobody can come in unless you say so." In real history it had belonged to the Manners since 1567 and was little used. It has no glass in the east wing, owls, and a kitchen last used under Queen Anne (John's gift and the owls are inventions). Elizabeth would not have her live there alone and is helping to restore it, roof first; Elizabeth has a key. John pays for the roof.

The plan was Belvoir as Harriet's base while Charles is abroad, London for the season, and Haddon for summers at first and then as their real home. It also settles a tender point quietly: until Elizabeth has a boy, Charles is John's heir, and a house of Harriet's own means nobody can say she is waiting for Elizabeth's.

Harriet has been in Lisbon since July 1809. How far the work at Haddon has gone since then has not been told. Charles has never seen it.`,
  },
  {
    slug: "hidden-1811-03-harriet-and-beresford",
    audience: "hidden",
    title: "Hidden and provisional, mid-March to early April 1811: Harriet supplies Beresford",
    gameDate: "1811-03-15T00:00",
    tags: ["harriet", "beresford", "badajoz", "estremoz", "lisbon", "wellington", "mounted portuguese", "forjaz"],
    text: `
Unknown to Charles: no letter from Harriet has reached him this month. PROVISIONAL: the household story ran from mid-March to early April 1811 and assumed that Charles gets clear of the Côa. Scenes after 27 March are not fixed, and none of this is dated day by day.

After the Mondego, Harriet was at the height of her influence in Lisbon. Her aim was to make Beresford a friend, and to tell one story: that the mounted corps is Portugal's own. "Let the Marshal have the parade. You have the men." The money for the corps must go through Forjaz, never from her purse or John's, or it looks like a private army.

She heard from a mule contractor what Beresford's army lacked for the siege of Badajoz: bridge boats, bread at the depot at Estremoz, and shoes. Within days she had river boats, wine casks and biscuit on the road, with 5,000 pairs of shoes, and went as far as Estremoz with them. Rolled: the boats arrived (needed 55, rolled 24); the bread refilled the depot (70, 53); the shoes did not reach the British in time (75, 79): made on Lisbon lasts, they fit only the Portuguese brigades. Beresford laughed until he had to sit down. "I lived in Montevideo with your husband. He used to bring me problems at breakfast. I see that it's now a family business."

Beresford did not become a firm ally, by three points (75, 78): a friend in private, careful in public. Wellington approved (75, 15): "The boats were useful." Her workshops did not cope with the doubled orders (60, 85).

Proposed, left to the campaign: her boats and bread get Beresford across the Guadiana about a week sooner than in real history.`,
  },
  {
    slug: "hidden-1811-03-the-peacock",
    audience: "hidden",
    title: "Hidden and provisional, late March to early April 1811: the peacock, the 110 and the sowing",
    gameDate: "1811-03-20T00:00",
    tags: ["harriet", "mounted portuguese", "beresford", "marquesa of abrantes", "forjaz", "sousa", "baccelar", "pombal", "coimbra", "trant", "militia", "lisbon"],
    text: `
Unknown to Charles. PROVISIONAL: part of the household story for mid-March to early April 1811, which assumed that Charles gets clear. The dates of these scenes were not given; some or all may fall after 27 March, and nothing here is fixed until the campaign reaches it.

The colours. The Marquesa and the ladies of Lisbon sewed a flag for the mounted Portuguese. It was unveiled in church before half of Lisbon: the arms of Portugal, a fine motto, and in the corner a peacock, the crest of the Manners family, added by the Marquesa's cousins as a surprise. The priest would not bless a Protestant family's badge (needed 85, rolled 98). Forjaz put the corps's papers back in his case: the corps was not made permanent (65, 76). Beresford did not present the colours (50, 71): "I am very much your friend, and Charles's. But I can't present my own soldiers with another man's bird." Everyone could suddenly see a private army. The corps serves with Charles as before, but its papers are not signed.

The 110 militiamen dead at the Mondego ford. Sousa promised pensions, but the treasury is empty (70, 92), and Harriet cannot pay them herself without making them Manners money. Their names were read in every church from Coimbra to the sea (85, 78). Seed arrived two days later, with a pair of oxen between four farms, just in time to sow (65, 64). Baccelar kept quiet (60, 60).

Not yet chosen: what Harriet does about it (let the riders pick their own badge; ask Beresford to name the corps; pay the widows from the prize of the Alfaiates convoy; remake the shoes; slow down).`,
  },
];
