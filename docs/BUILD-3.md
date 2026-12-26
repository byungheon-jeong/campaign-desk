# Build brief, stage 1c: fog of war and the wider pictures

Read `docs/BUILD.md` and `docs/BUILD-2.md` first; their rules still apply. Then read, in
`packages/contracts/src/index.ts`: "the wider pictures" (Theatre, TheatreForce, Strategic,
Divergence), `World.theatre` and `World.strategic`, `PlayerView.sight`, `.theatre`, `.strategic`,
`MapMarker.tier`, and the four new effects at the end of `Effect`. The contract is already
changed; do not edit it.

## What the player asked for
1. **Fog of war on the tactical map.** It should show at a glance which ideas are clear, which
   are very likely, and which are unknown: what he has eyes on, what he has only been told,
   and ground nobody is watching.
2. **A larger operational map**: the campaign as a whole and the direction of the armies.
   Drawn openly. Fog only where it bears directly on his present decisions, "otherwise it will
   just be a little too confusing". It follows history as it stands in this timeline.
3. **A strategic view**: the war at large, particularly the politics, and a standing list of how
   this timeline (ITTL) differs from real history (OTL), "so that we could always keep track".

## How it works
- **Three sheets**: Tactical (the existing sketch), Operational (`view.theatre`), Strategic
  (`view.strategic`).
- **Tiers.** Every tactical marker has a tier: clear, likely, unknown. `view.sight` lists the
  patches of ground he has eyes on or fresh word of; the rest is unwatched and drawn under fog.
- **The wider pictures are player-safe by construction.** They hold what an informed officer of
  his side would know by now. A theatre force that stands for units on the tactical sheet
  (`tacticalUnitIds`) takes its certainty and age from his own beliefs about those units, so the
  operational sheet can never show more than the tactical one. Nothing hidden goes into either.
- **They change through effects** proposed by the referee and checked by code:
  `update_theatre_force`, `set_theatre_place`, `update_strategic`, `note_divergence`.
  All are visible to the player, so they are leak-checked and refused inside sealed checks.
- **Real geography** on the operational and strategic sheets: longitude and latitude, real
  coastlines, rivers and relief. The tactical sheet stays a schematic.
- **Real history only up to the campaign's present date.** The divergence list says what really
  happened and what happened here, never what really happens next.
