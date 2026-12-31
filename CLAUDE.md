# archamp: notes for Claude

A small Electron player around the `webamp` package, built to be the player OMedia Controls reaches
for first. `NOTES.md` is the development notes (setup, how each part works, decisions, per-desktop
notes, tests, gotchas, what's next); `OMEDIA-PLAN.md` is the finished OMedia integration plan.

**This file ships in the public tree** (a release copies the development tree): keep it free of
personal details.

## Rules

- **The backlog is GitHub project 25** (`lancefaul/archamp-dev` issues): work found, planned or done is an issue there; put `Closes #N` in
  the commit.
- **Parked since 1.1.x.** Touch archamp only when asked. The next work, whenever it comes, is other
  operating systems: the plan is decided and in `NOTES.md`, "Next up". Don't re-derive it.
- **The installed app is this repo's build.** The launcher runs `dist/archamp-x86_64.AppImage` from
  this checkout, so `npm run dist` replaces the app in use. Build when a release or a test needs it,
  and say so.
- **Never run `npm test` while archamp is running**, and never `app.relaunch()`: both are about the
  single-instance lock (`NOTES.md`, "Gotchas worth not relearning", has how to quit it safely and
  check it's gone). The conformance suite can fail one test from a timing race; one run proves little.
- **Commit straight to `main`** in this private repo (`origin`, archamp-dev). The public repo gets
  one squashed commit per release and never this history: the `release` skill.
- **Build everything in-house**: no code from similar projects (webamp-desktop and the like).
  Winamp's name and lightning bolt belong to their owners; archamp's own icons are the analyser bars
  in `build/`.
- Alpha features (the GNOME tray-host check, the KDE colour scheme) stay labelled alpha until they
  have run on their target desktops.

## Review

Before merging or shipping: the user-level `pre-merge-review` skill — `/code-review` on the
diff in a fresh context, `/security-review` when it touches the updater, restart or anything that runs commands, findings as Important / Nit / Pre-existing with file and line, every
finding answered, at most three rounds.

**Always needs the owner's eyes:** `updater.js`, `restart.js`, `releases.js`, `mpris.js`, `desktop.js` (writes a launcher), `hyprland.js` (asks Hyprland for rules), a public release.

**How to undo:** `git revert` on `main`; the installed app is `dist/`'s AppImage, so rebuild after reverting. A public release is undone only by a newer one.

## Skills learn

A lesson lands in `NOTES.md` (or the `release` skill) in the same commit: an approach that took more
than one attempt, a decision, a gotcha. Never general advice, and never anything personal.

## Audits

**Audits:** untangle not yet (counted from 2026-11-07); state-machine-audit not yet (counted from 2026-11-07). Update with the area and date after each run (`untangle-codebase`, `state-machine-audit`); the monthly `audit-due` check reads this line.
