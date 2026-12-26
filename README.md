# Campaign desk

A standalone, single-player campaign app. You command one character; the app is the game
master's memory, referee and rulebook; the AI model behind it is a part you can swap.

- **The app owns** positions, numbers, the clock, letters and the dice.
- **The model proposes** enemy intentions, odds, scenes and choices. Code checks every proposal
  before anything changes.
- **Hidden truth stays hidden.** The roles that write to you are only ever given what your
  character knows. Rolls he could not observe are sealed.

Stage 1 covers one crisis: the French patrol at 3 pm on 27 March 1811.

## Run it

Needs Node 22 or newer.

```sh
npm install
npm start          # builds the screen, then serves it at http://127.0.0.1:4311
```

The campaign is one file: `~/Library/Application Support/campaign-desk/campaign.sqlite` on a Mac
(`~/.local/share/campaign-desk` elsewhere; set `DESK_DATA` to move it). It is backed up after
every turn into the `backups` folder beside it.

With no API key the desk opens on a **placeholder game master**, so you can see the whole turn
work. To play properly, open **Settings**, paste a key for Anthropic or OpenRouter (or give the
address of any OpenAI-compatible server, including a local one), and choose a model for each role.
Keys go into the macOS Keychain, never into the campaign file.

## A turn

1. **Situation.** Date, sketch map, commander's intent, what he knows, suspects and doesn't know,
   and about five options.
2. **Ask.** Any question, as often as you like. It costs no game time. Answers are marked
   "Charles knows" or "Outside the story"; the hidden truth is shown only if you ask for it twice.
3. **Give orders.** "A and C", "B first, then E", or your own words. The order is read back in one
   line, with at most one warning from a subordinate.
4. **Commit.** Only now are odds fixed and dice thrown. Dice are saved before the report is
   written, so a failure or a restart never throws them again.
5. **Report**, and the next situation.

## The three sheets

- **Tactical**: the ground in front of the character, with fog of war. Each mark is clear (under his eye or freshly seen), very likely (reported and still fresh), or unknown (stale, lost or guessed). Ground no one of his is watching is veiled.
- **Operational**: the whole theatre on real geography, drawn openly, with march arrows and an enlarged window on the crowded part. Only forces tied to the tactical sheet take their doubt from what the character knows.
- **Strategic**: the war and its politics, and a running list of where this timeline has left real history.

The referee moves all three through effects, so they stay in step with play. Coast, rivers and frontiers are made with Natural Earth (public domain). Relief is from the Copernicus DEM GLO-90 (credit shown under the map). The Europe map uses the real borders of 1811 from the Cliopatria dataset (Seshat Global History Databank, CC BY 4.0). `packages/content/scripts/build-theatre.ts` rebuilds both.

## Memory and research

- **Long memory.** Every turn files two records, written by code: the player's (his order, what he
  saw, how it ended) and the referee's (its reasoning, every roll, sealed ones included). Older
  turns are folded into chapters. Each role is handed, per call, the chapters, the last few turns
  and older entries that mention what is in play. Player-side roles only ever get the player's
  record; the referee gets everything.
- **The story so far** is loaded onto the same shelf when a campaign is created (77 entries for the
  first campaign). The **Chronicle** drawer shows and searches the player's side of it.
- **Look it up** (beside Ask) sends a researcher to real sources: Wikipedia, Project Gutenberg, any
  page those lead to, and, on Claude, web search. It files a note with its sources in the **Notes**
  drawer. A note that tells what really happened after the campaign's present date is kept shut
  until you open it. Looking things up never moves the clock.
- **The referee can ask for research too**: up to three questions a turn about things it had to
  guess. They are looked up after the turn and kept for the referee alone.
- **Terrain** on the sketch map is part of the campaign's content (`map.terrain`): high ground,
  ridges, woods, valleys, marsh. Most of it is drawn for the sketch, not surveyed.

Wikimedia asks automated clients to say who they are: set `PROJECT_URL` in
`packages/agents/src/research/tools.ts` to a page of your own before heavy use.

## Layout

```
packages/contracts   the shared types; the split between World (truth) and PlayerView
packages/engine      pure rules: the view, validation, dice, effects, leak check
packages/db          the campaign file: snapshots, append-only events, turns, usage
packages/agents      the swappable game master: interpreter, referee, narrator, ask, reveal
packages/content     the opening position (see NOTES.md there for decisions made)
apps/server          local HTTP server and the turn pipeline
apps/web             the desk screen
```

`npm test` runs everything. `npm run dev` plus `npm run dev -w @desk/web` gives live reload.

## Not yet tested

No real model has been run against this: the build environment had no API key. The request
shapes were checked against the SDK and current documentation, and the whole turn runs on the
placeholder, but the first real turn is the real test of the prompts.

The researcher's tools were tested against recorded replies only. Wikipedia and Gutendex could not
be reached from the build environment; fetching a Gutenberg book was checked live.

## Not in stage 1

Harriet's desk and letters on one calendar, replay from an earlier turn, corrections to facts,
full agents such as Claude Code as the game master, surveyed terrain. The engine, store and
prompts name no campaign; some labels on the screen still say "Charles".
`packages/content/src` contains the hidden side of the opening position: reading it spoils it.
