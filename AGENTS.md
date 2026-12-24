# loblox contributor instructions

This repository is the reusable loblox 3D party-game physics engine. Read `README.md` before changing the engine.

- Keep the physics core in `core/` independent from the demo scene in `lab/`.
- Reuse `core/simulation.mjs` and `core/world.ts` from games. Treat `lab/` as a development fixture.
- Keep `view/puppet.mjs` model-replaceable. Project-specific character appearance belongs in the game project.
- Run `npm test` after physics changes. Run `npm run browser` for UI, touch, viewport, or scene changes. Use `NO_SHOTS=1` when screenshots are unnecessary.
- Keep generated dependencies and test screenshots out of commits.
- Preserve fixed-step determinism and the documented state buffer layout unless the README is updated with a versioned migration.
