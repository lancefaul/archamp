---
name: release
description: Release a new archamp version — bump, tag the private repo, publish one squashed commit to the public repo with the AppImage as a GitHub release, and confirm the in-app updater sees it. Use when Lance says "release", "ship 1.2.0", "publish archamp", or asks why the updater doesn't offer a version. Every step that publishes needs his yes.
---

# Release

Two repos. `origin` (`lancefaul/archamp-dev`, private) has the real history.
The public `lancefaul/archamp` has one squashed `archamp X.Y.Z` commit per
release and nothing else — never push the private history there.

## Steps

1. **Tests, with archamp not running** (`NOTES.md`, "Gotchas"): `npm run test:headless`,
   never plain `npm test`: that pulls windows to the front and switches workspace on the
   screen in use (stopped mid-release for it, 2026-12-31). Say that the window and tray
   tests were skipped.
   A single conformance failure is a known timing race; rerun before
   believing it, and say so.
2. **Bump** `version` in `package.json`; commit to `main` (`X.Y.Z: <what
   changed, in a phrase>`); **tag the private repo**:
   `git tag -a vX.Y.Z -m "archamp X.Y.Z" && git push origin main vX.Y.Z`.
   (1.1.1 shipped without this tag; it was added on 2026-10-25 at `be247e5`,
   whose tree matches the public release exactly.)
3. **Build**: `npm run dist` → `dist/archamp-x86_64.AppImage`. This is also the
   app the launcher runs, so the installed copy changes now.
4. **The public commit**, from the tag's tree only:

   ```bash
   t=$(mktemp -d) && mkdir "$t/tree"
   git archive vX.Y.Z | tar -x -C "$t/tree"
   git clone https://github.com/lancefaul/archamp.git "$t/pub" && cd "$t/pub"
   git rm -rq . && cp -a "$t/tree/." . && git add -A
   git commit -m "archamp X.Y.Z" && git tag -a vX.Y.Z -m "archamp X.Y.Z"
   git push origin main vX.Y.Z      # needs Lance's yes
   ```

   Check first: `git rev-parse HEAD^{tree}` in the public clone equals
   `git rev-parse vX.Y.Z^{tree}` in the private repo.
5. **The GitHub release** on the public repo, with the AppImage (the file
   name has no version on purpose: updating replaces that one file):
   `gh release create vX.Y.Z -R lancefaul/archamp dist/archamp-x86_64.AppImage --title "archamp X.Y.Z" --notes-file <notes>`.
   Alpha features are called alpha in the notes.
6. **Check the updater sees it**: wait a few seconds (the releases API lags
   right after `gh release create`), read `gh release list -R lancefaul/archamp`
   again, then let an older install offer the update. To tell whether a build
   carries a commit, compare the asar's contents, never the AppImage's hash.

## GitHub Packages, for the apps that embed archamp

Separate from the public release, and only when asked. The package is private; an embedding app pins
an exact version, so publishing changes nothing until that app is bumped.

1. From the tag's tree, not the checkout (another session may have moved it):
   `P=$(mktemp -d); git archive vX.Y.Z | tar -x -C $P; cd $P`, then with
   `NODE_AUTH_TOKEN=$(gh auth token)` set: `npm publish --dry-run --ignore-scripts` (a new `.js` file
   must be in the list), then without `--dry-run`. A version can't be published twice.
2. In the app: raise the pin, `npm install --package-lock-only --ignore-scripts` (only archamp should
   move), and start it as the app does (`--instance=<name>`) under `xvfb-run` and `test/session-bus.conf`
   before merging. That app's own install steps make it live.
