# How to update B.U.D's world

B.U.D has three parts. Each one updates differently, and none of them needs a restart.

| Part | Folder | What happens when it updates |
|---|---|---|
| The room (3D world, buttons, TV) | `world/` | The browser page reloads. His brain keeps running. |
| Brain code (neurons, learning, reflexes, body chemistry) | `brain/` | The new code is swapped in while his neurons and synapses stay in graphics memory. About a second's pause. |
| Core (the small program holding his brain) | `core/`, packages | Rare. His brain is backed up, a new core takes over and reloads it. A short break. |

His brain is always backed up before any update is installed.

## Making an update (with the bot)

1. Ask the bot for the change, for example "add a rocking chair to the room".
2. The bot tests it, then publishes a new version (a tag like `v0.3.0`) to the
   `BrentLoaf/B.U.Ds-World` repository.
3. GitHub builds the Windows app, starts a tiny test brain on a Windows machine, and
   publishes the release only if that works.
4. Within about 10 minutes, "Update ready" shows up in B.U.D's room. Click **Install**.

## Making an update yourself

1. Change the files (see the table above). Run `npm install` once, then:
   - `npm run core` starts his core on your computer (port 7777).
   - `npm run dev` serves the room with live reload on port 5173.
2. Change the version in `version.json`, then commit and push a matching tag:
   ```
   git commit -am "Rocking chair"
   git tag v0.3.0
   git push origin main v0.3.0
   ```
3. Watch the build in the repository's **Actions** tab. When it's green, the update is
   offered in the room.

## Rules that keep his mind safe

- Never change the meaning of data in his brain file without a migration. If the brain
  code changes how neurons or synapses are stored, `brain/engine.mjs` must export
  `migrate(store, carry)` to convert the old layout.
- Never add a second backup file. There is exactly one: `%LOCALAPPDATA%\BUD\brain.bud`.
- Keep `core/` small and rarely changed. New features belong in `world/` or `brain/`.

## Private repository

While the repository is private, the app needs a read-only key to see updates:
create a fine-grained GitHub token with **Contents: Read** on `B.U.Ds-World` only, and
save it as `%LOCALAPPDATA%\BUD\github-token.txt`. If the repository is public, this
isn't needed.
