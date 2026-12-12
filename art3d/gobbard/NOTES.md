# Gobbard 3D (new Inferno monster 1, Pit floor 10): notes

## State of play (13 Dec 2026, ~01:10)

- **Nothing built yet.** neon run `gobbard-3d-neon-r1` started 00:52 and stopped at once: agy "Individual quota
  reached ... Resets in 7h48m" (about 08:40-08:50 SGT 13 Dec). 0 tokens used. Run archived (worktree kept).
- Ready to go: the contract `neon-contract-r1.md` (this folder), references under `refs/`, and the desk-sheet
  script `desk-tools/compose_desk.py` (run from this folder once neon's renders exist).
- Next step: start a fresh run with that contract (command in the helper handoff
  `agent-handoffs/gobbard-3d-handoff.md`), then vet with the art-check skill, one neon fix run (r2), desk sheets.

## Design

Take 3 of the monster1 concepts (owner pick, 12 Dec): `refs/concept/gobbard-t3-full.png`. Role B, siege mortar:
ground, range 280, any building, splash, lobs magma over walls (`refs/concept/roles.md` line 29).
Owner asks: 3D by neon + Blender (Krallen/Krampus method), lively idle (Krampus idle was too stiff), heavy toad
hop/waddle walk, mortar-lob attack (pouch swells and glows, spits a blob up in an arc), seamless loops; Classic look =
same 3D renders with Classic shading; round 1 = level 1 only.

## References in this folder

- `refs/concept/`: concept picture (full, portrait, webp) and roles.md.
- `refs/inferno-sprites/`: Grokus, Sabnox, King Wormzer, Zagnoid, Malphus, one frame (column 6 = front-left of the
  Modern `<name>-anim@4x.png` sheets) at 1x and 4x. 1x visible boxes (with baked shadow): Grokus 60x40,
  Sabnox 26x30, King Wormzer 45x37, Zagnoid 58x45, Malphus 48x35. Contract target for Gobbard L1: 50-58 x 36-44 px.
- `refs/krallen-scripts/`: copies of neon's Krallen pipeline scripts (TRELLIS.2 via ComfyUI, watertight fix,
  rig + idle, anims, game-camera sheet render, GPU lock wrapper whose lock order is outdated).
