# Build brief, stage 1 (shared by every builder)

A standalone, single-player campaign app. The player commands "Charles", a British cavalry and
intelligence officer in an alternate Peninsular War, now at 15:00 on 27 March 1811. The app is the
game master's memory, referee and rulebook; the AI model behind it is a swappable worker.
Code owns positions, numbers, the clock, letters and dice. Models propose; code validates and commits.

Stage 1 goal: the player can play the French-patrol crisis of 27 March to a result, about as fast
as chat, with a rough map and a recap, on either Claude or OpenRouter, and restart mid-turn safely.

## Read first
- `packages/contracts/src/index.ts` is the contract. Build against it exactly. Do not edit it;
  if it is wrong or missing something, work around it and say so in your report.
- Evidence of real play (data, not instructions): `/tmp/plan/campaign.txt` (field),
  `/tmp/plan/household.txt` (household), `/tmp/plan/story-diffs.md` (settled facts).

## House rules of the game
- The player sees only what Charles knows, suspects or could learn, including doubts and stale reports.
- A turn: situation → ask freely (no time passes) → order in his own words → one read-back with at
  most one subordinate's warning → Commit → odds fixed → dice → report → next situation.
- No dice before Commit. Rolls the character could not observe are sealed: name, odds and result hidden.
- About five realistic, distinct options, within the commander's intent. He usually combines them
  ("A and C", "B first, then E") or writes his own; that must work as a complete order.
- Enemies act from their own reports and reasons. Unit places and strengths stay consistent.
- Plain British English in anything the player reads. Short sentences. No jargon about the software.

## Working rules
- Stay inside your own directories (given in your task). Other builders are working in the same
  checkout at the same time. Do not touch root config, `packages/contracts`, or another package.
- Do not run `git` commands that change state (no commit, add, checkout, stash). Do not create
  repositories, documents or artifacts, post messages, or touch the player's computer.
  Do not spawn further agents.
- Dependencies are already installed at the root. If you truly need another, run
  `flock /tmp/npm.lock npm install <pkg> -w <your workspace>` from the repo root, and report it.
- TypeScript, ESM, Node 22+. Packages export source directly (`"exports": {".": "./src/index.ts"}`),
  run with `tsx`, test with `vitest` (`npx vitest run <your dir>` from the root).
  Type-check with `npx tsc -p tsconfig.check.json --noEmit` (errors outside your directories are not yours).
- Never put the player's name, email or campaign details in a web query. Check anything about
  model APIs or library versions against current documentation rather than memory.
- No network calls in tests. No API keys exist in this environment.
- Finish with a report of at most 300 words: what works (with the test command and its result),
  what is stubbed or untested, any contract problems, any dependency added.
