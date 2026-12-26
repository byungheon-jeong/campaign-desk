# Build brief, stage 1b: research and long memory

Read `docs/BUILD.md` first; its house rules and working rules still apply. Then read the
"memory and research" section of `packages/contracts/src/index.ts`, the new methods on `Store`
and `GameMaster`, the notes on new engine and db exports, and the new HTTP routes. The contract
has already been changed; the type-check currently fails in every package until each builder
catches up in their own directories. Do not edit the contracts.

## Why
Two gaps in the first version:
1. **Research.** No model in the app could look anything up. Real history came only from what the
   model already knew, unsourced.
2. **Long memory.** The referee saw only the last three turns' reasoning and the present world.
   A campaign runs for years of game time.

## How it works
- **One shelf of memory entries**, each for one audience: `player`, `hidden`, `outside`.
  Code decides which entries a role is handed; a role never searches the shelf itself
  (the researcher's story search is the one exception, and it is given a function that returns
  player-audience story entries only).
- **Every resolved turn files two entries, written by code, with no model call**: one for the
  player's record (the order as read back, what he saw of it, how it stopped) and one hidden
  (the referee's reasoning, every roll including sealed ones, the events).
- **Chapters.** When unfolded turn entries of an audience pile up, the oldest batch is folded into
  one chapter by the chronicler role, which sees only those entries. Folded entries stay
  searchable.
- **A pack per call**: all chapters, the last few turns in full, and older entries found by the
  names in play (full-text search). Player-side roles get player entries only. The referee gets
  all three audiences. The out-of-character answerer may also get outside notes that are not spoilers.
- **Research** produces sourced notes for the `outside` audience. Two triggers: the player asks
  ("Look it up"), or the referee lists up to three `researchRequests` in its plan, which the app
  looks up after the turn, in the background, for later turns. A note that tells what really
  happened after the campaign's present date is a **spoiler**: the referee may use it, the player
  sees only a warning and a safe version until he chooses to open it.
- **The app is not about one campaign.** Nothing in prompts or code may name Charles, 1811,
  Wellington or the Peninsula. All of that comes from the campaign's own content
  (`world.background`, `world.hiddenBackground`, the view, the shelf). The existing campaign is the
  first example loaded.
