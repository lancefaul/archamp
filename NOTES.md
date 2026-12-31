# archamp development notes

What's been built, why it works the way it does, and what to watch for when
picking the project up on another machine or OS. Current as of 2026-09-13.

## Setting up on a new machine

```bash
git clone https://github.com/lancefaul/archamp
cd archamp
npm install
node node_modules/electron/install.js   # see below
npm start
```

**Electron 44 has no install script**: `npm install` never downloads its binary,
and the `allowScripts` entry in `package.json` changes nothing for it (it only keeps
the list current). Run `node node_modules/electron/install.js` after installing (as
above), in every checkout that runs it.

Versions: Electron 44.13.4 (bundles Node 24.24), webamp 2.3.1, dbus-native 0.15.2
(needs Node 22.12 or newer, which Electron's bundled Node covers). MPRIS needs a
D-Bus session bus; without one archamp still runs, just without media keys.

**Your settings and caches live in `~/.config/archamp/`**, not in the repo:

- Local Storage: the saved size (`archamp.scale`) and museum skin (`archamp.skin`)
- `museum/`: downloaded skins and screenshots from the Skin Museum
- `mpris-art/`: album art handed to media widgets (cleared at every launch)

Copy that folder to carry them over. The playlist isn't saved anywhere yet.

## What's built

### The player window

- A frameless, transparent window that's always exactly the size of the Winamp
  windows. It grows while a context menu is open so the menu isn't cut off.
- Dragged by any title bar. Wayland doesn't let an app position its own window,
  so the title bars are native drag regions (`-webkit-app-region: drag`) and the
  compositor does the moving.
- Main, equalizer and playlist move as one unit. webamp's own in-page window
  dragging and its resize handling are switched off, so it can't rearrange the
  windows inside ours.
- Closing the equalizer or playlist doesn't leave a window-sized gap: webamp
  itself only removes a closed window from the layout and leaves the others at
  their old absolute position, so `moveWindowsToOrigin` restacks whichever
  windows are open, in a fixed order (main, equalizer, playlist), with no
  space between them.
- Menus close when you click away: when the window loses focus, or when you
  press a title bar (title bars stop being drag regions while a menu is open).
- The title bar's options button (the small icon at its left) pins its menu to
  the player's full width, growing upward from the title bar instead of
  wherever webamp would otherwise drop it — Wayland won't let archamp move its
  own window to make room above the title bar's current screen position, so
  in practice this means: the window grows as it always does (from its
  current top-left corner, downward), and the player shifts down to make room
  for the menu at the window's actual top. The title bar visibly shifts down
  on screen while that menu is open. It also acts like an expanded section
  rather than a popover: unlike webamp's other menus, it doesn't close on an
  outside click, only by pressing the options button again. Still webamp's
  plain HTML/CSS menu look. Only this one button's menu gets this treatment
  so far; a right-click elsewhere, and the equalizer's Presets menu, still
  open (and close on outside click) as webamp normally does.
- The options menu's look is custom, not skin-derived: classic Winamp skins
  have no assets for a menu at all (real Winamp never skinned this one
  either). Tried and dropped: reusing skins' "generic window" border
  (GEN.BMP) — webamp extracts it (`state.display.skinImages.GEN_*`) for
  third-party plugin windows but never draws it itself, and it does produce a
  genuinely per-skin-styled panel, but matching its exact fixed-size sprite
  geometry made every skin's menu look different in ways that didn't hold
  together as one system. Went with a fixed, square, dark, JetBrains Mono
  look instead — same structure regardless of skin, echoing Omarchy's own
  system menus — pulling only one accent color from the skin's GenEx colors
  (`display.skinGenExColors`, for checkmarks) for a little per-skin identity.
- Code: `renderer.js` (`keepWindowFitted`, `moveWindowsToOrigin`,
  `blockInPageDragging`, `closeMenusOnClickAway`, `layoutOptionsMenu`,
  `installOptionsMenuTrigger`, `installOptionsMenuStylesheet`,
  `skinAccentColor`), `index.html` (the drag-region CSS), `main.js`
  (`fit-window`).

### Scaling

- The player is sized in whole screen pixels per skin pixel, so skins stay
  sharp. The default is Winamp's double size rounded to whole pixels:
  round(2 × display scale), which is 3 at 145%.
- Ctrl+= / Ctrl+- step the size, Ctrl+0 goes back to the default, and
  Ctrl+scroll works too. It stops at the largest size that fits on screen. The
  size is saved per machine.
- Winamp's own double-size "D" button still works as it always did, on top of
  this.
- Code: the scale section of `renderer.js`; `main.js` answers `work-area`.

### Skin Museum browser

- Alt+S (Winamp's own shortcut) or Skins → Browse Skin Museum… opens a window
  with a search box and a grid that loads more as you scroll. Clicking a skin
  applies it, and the last museum skin comes back at launch.
- Uses the museum's GraphQL API (`api.webamp.org`). Skins and screenshots are
  downloaded once, at most six at a time (like the museum's own site), into the
  cache folder, and served to both windows as `museum://` URLs. NSFW skins are
  always hidden.
- The browser window is sandboxed: no Node, context isolation, a strict content
  security policy.
- Code: `museum.js`, `skin-browser.html`, `skin-browser.js`,
  `skin-browser-preload.js`; `createSkinTracker` in `renderer.js`.

### Updates

- Every colour one of archamp's own windows uses has to be listed in that
  page's `applyTheme`, not just declared in its `:root`. A token that is
  declared but not themed silently keeps its hardcoded fallback — which is how
  the about box ended up with a blue hover on a green theme. Tokens built with
  `calc()` off `--rem` follow on their own.
- The Winamp menu's ARCHAMP section has Check for updates... and About...
  About opens a window of its own — the mark, the name, the tagline, the
  version, and Powered by Webamp at the foot — rather than a drawer in the
  player.
  The check runs in the row: a spinner where the checkmark goes, then the
  answer, then back to resting after five seconds.
- A newer archamp opens a window with the release notes, the exact command
  that will replace the AppImage, a Copy button, and Update/Cancel. The
  command downloads beside the current file and moves over it, so a failed
  download cannot leave a broken archamp behind.
- It reads `https://api.github.com/repos/lancefaul/archamp/releases` — the
  list, not `/releases/latest`, which leaves out prereleases, and every
  archamp so far is one. **This needs the repository to be public**; a private
  one answers 404 to an anonymous check.
- Version comparison is full semver precedence (`releases.js`), because alpha
  builds need it: alpha.9 is older than alpha.10, not newer as a string
  comparison would have it, and 0.2.0 beats every 0.2.0-alpha.
- Tested without a release: `test/releases.test.mjs` covers the reading, and a
  local server standing in for GitHub covers the window and the replace.

### Media keys and MPRIS

- archamp publishes its own MPRIS player, `org.mpris.MediaPlayer2.archamp`, so
  media keys, KDE's media controls and bar widgets (Omarchy's included) can see
  and control it: title, artist, album, length and album art; play, pause,
  stop, next and previous; exact seeking, volume, repeat and shuffle.
- Chromium's built-in MPRIS is turned off
  (`--disable-features=HardwareMediaKeyHandling` in `main.js`). It stopped
  publishing the song title after a Stop and could only seek in 10-second
  jumps.
- Next and Previous are only advertised when there's a track to go to. Next with
  nowhere to go (the last track, repeat off) stops playback; before, webamp only
  looked stopped while the song kept playing.
- The window title follows the track, as Winamp's did: "Artist - Title - archamp".
- The playlist is published too (`org.mpris.MediaPlayer2.TrackList`), and it is
  editable: `Tracks` lists it in play order, `GetTracksMetadata` gives each
  entry's title, artist, album, length, track and disc number, year and art,
  `GoTo` jumps to one (playing it if something is playing, readying it if
  stopped, as a double-click does), `AddTrack` inserts a file, folder or M3U
  after a given track, and `RemoveTrack` takes one out. `CanEditTracks` is
  true. `TrackAdded`, `TrackRemoved` and `TrackMetadataChanged` report single
  changes; `TrackListReplaced` only wholesale ones (open, clear, sort).
  archamp adds `org.archamp.TrackList.MoveTrack` for reordering, which MPRIS
  itself has no call for.
- `OpenUri` takes a `file://` URI of a track, a folder (its audio files, in
  name order) or an M3U playlist, and replaces the playlist with it and plays.
  OMedia Controls' library uses this to hand archamp what to play.
- The window can be hidden: archamp keeps playing with no window at all, and
  the audio, the media keys, MPRIS and OMedia Controls all carry on. It is
  `org.archamp.Window` on the same bus name — `Hidden` for this session,
  `KeepHidden` for the remembered setting — plus "Keep hidden" in archamp's
  own menu. `Raise` always brings the window back without changing the
  setting. "Show in tray" beside it puts archamp's icon in the system tray,
  whose menu holds one entry, Show archamp. On Omarchy an unpinned icon sits
  in the bar's tray drawer behind the chevron; right-click there and Pin puts
  it in the bar for good, which is kept in `~/.config/omarchy/shell.json`
  under the `omarchy.tray` entry. Electron gives archamp a stable tray id
  (`archamp_status_icon_1`), so the pin survives a new build. The chevron
  itself stays whatever you pin — Omarchy draws it whenever there is any tray
  item at all, because it is also the way to the Pin/Hide popup.
  To get a hidden window back without the plugin, just start archamp
  again from your launcher — Wayland has no minimizing and Omarchy no taskbar,
  so a second launch with nothing to play shows the window. Giving a hidden
  archamp files to play does not: that is the plugin or a file manager, and
  the window stays out of the way. `--hidden` and `--show` force either for
  one launch.
- A restarted archamp comes back paused where it left off, with the playlist
  it was playing still named. Launching it with a file that holds nothing to
  play (`archamp notes.txt`) restores the session rather than coming up empty.
- Saved playlists are published too (`org.mpris.MediaPlayer2.Playlists`):
  `GetPlaylists` lists the M3U files in the playlist folder, `ActivatePlaylist`
  loads one, and `ActivePlaylist` names the one playing — which is what puts
  the playlist's name on OMedia Controls' PLAYLIST heading. Which playlist the
  queue is gets worked out by comparing the queue against what each file
  lists, so a playlist renamed or edited while it plays is still recognised,
  and a queue added to or trimmed stops being a saved playlist by itself.
- The playlist folder is the plugin's: archamp reads (and never writes)
  `~/.local/state/omedia-controls/preferences.json` and follows
  `playlistFolder`, else `Playlists` inside `musicFolder`, else the desktop's
  music folder. Save list writes there and Load list opens there, so a list
  made in either archamp or the plugin shows up in both.
- The equalizer comes back as it was left: the bands, and whether it was
  switched on. The bands are kept either way, so switching it back on restores
  the setting rather than a flat one.
- The equalizer is on the bus too (`org.archamp.Equalizer`): ten bands and a
  preamp in decibels, on/off, the preset list with whichever is in effect, and
  apply/reset/load/save. dB rather than webamp's 0..100 sliders — its span is
  exactly -12 to +12, so archamp converts and a panel never has to know.
- Album art is written under a name made from its own bytes, so one cover is
  one file however many tracks carry it — and for that reason it is never
  written twice. Every track on an album asks for the same path while a panel
  is showing it, and `fs.writeFile` truncates before it writes: a reader
  landing in that window gets the top of the picture and grey underneath until
  the write finishes. It is written only when it is not already there, through
  a temp name and a rename.
- `Raise` brings the window back: it restores it if minimized, shows it, then
  asks for focus. On Wayland an app cannot simply take focus — it needs an
  activation token, which Electron requests inside `show()`/`focus()`.
  Hyprland honours it, and will switch to the window's workspace to do so.
- Code: `mpris.js` (main process, via dbus-native); `createMprisBridge` and
  `stopWhenNothingToSkipTo` in `renderer.js`.

### Sound that survives the outputs going away

- archamp keeps its sound on a real output by itself: when every output
  disappears and one comes back, when it starts with no output at all, and
  when PipeWire restarts. Within a second or two of an output being there,
  the music carries on at the same track and position.
- What breaks is not the `<audio>` element but webamp's AudioContext, which
  the element plays into, and below it Chromium's audio service process.
  Measured on PipeWire 1.6.8 with Electron 44 (Chromium 152), recording the
  stream itself with `parec --monitor-stream` rather than trusting its state:
  - **Started with no output**, the context is given a fake output, a timer
    that plays into nothing. It says "running", the time moves, there is no
    stream in PipeWire at all, and nothing replaces it when a speaker appears.
  - **PipeWire restarting** fires `error` on the context and suspends it. And
    the audio service keeps one connection of its own to the server, for
    listing devices and finding the default, which never reconnects:
    `enumerateDevices()` comes back empty with speakers on, `setSinkId`
    answers "device not found", and every output it opens from then on is
    the fake one — the time moves, in silence.
  - **An output vanishing** can do either, depending on the gap: sometimes
    the stream is just held until a sink appears (and plays on fine),
    sometimes the context errors and suspends.
- `navigator.mediaDevices`' `devicechange` never fires for any of this: on
  Linux Chromium takes it from udev, and a sink appearing is not a udev event.
- So `audio-output.js` looks at the list of outputs once a second
  (`enumerateDevices`, about a millisecond), and listens for the context's
  `error`. When an output appears that wasn't there, or after an error, it
  moves the context between the sink ids `""` and `"default"` — both the
  server's default, so PipeWire still decides where the stream goes — which
  makes Chromium open a new output for the same graph, then resumes it. The
  equalizer, the visualizer, the speed and MPRIS are untouched by it; it is
  the same context and the same nodes.
- After an error with no outputs listed, the service may be the one that has
  lost the server, so the main process ends it (`audio:restart-service`, by
  its pid from `app.getAppMetrics()`) and Chromium starts a fresh one the next
  time the page asks. A service started while the server is still down is no
  better, so it is tried again after 2s, 4s, 8s, then every 10s, until outputs
  are listed again. Without any output at all after an error, that keeps
  going every 10s.
- A device appearing reopens the output even when nothing was wrong (a
  headset switched on, say), which is one short break in the sound.
- Code: `audio-output.js`, `keepSoundOnAnOutput` and `findInWebampMedia` in
  `renderer.js`, `audio:restart-service` in `main.js`;
  `test/audio-output.test.mjs`. It leans on webamp's private AudioContext,
  found the way the audio element is.

### Embedded copies (`--instance=<name>`, 1.2.0)

Another app can run its own archamp, hidden, and draw the player itself. It depends on
`@lancefaul/archamp` (GitHub Packages; `NODE_AUTH_TOKEN=$(gh auth token) npm publish`) and starts it with
`--instance=<name>`. `instance.js` reads it (lowercase letters and digits, from a letter; anything else
stops archamp rather than run it as your own) and, for that copy:

- its settings folder is `~/.config/archamp-<name>`, which also gives it its own single-instance lock
  (Electron keys the lock on that folder), so it runs beside the archamp you run yourself;
- its MPRIS name is `org.mpris.MediaPlayer2.archamp.<name>`, the suffix form the spec allows, and it
  calls itself by the embedding app (`--embedder=<desktop entry>`, default the instance name), with
  `CanRaise` false and no `org.archamp.Window` (OMedia Controls offers "keep hidden" to whoever answers
  it first, and would have offered it for a copy with no window);
- it never shows a window, and has no tray icon, launcher prompt or Hyprland rules;
  `--remove-desktop-integration` does nothing for it.

Checked 2026-10-31 beside a running archamp: both on the bus, the embedded one played, paused and
sought over MPRIS at volume 0, quit over MPRIS, and the other kept its state. With the scoped package
name, `productName` keeps the settings folder `archamp` and `build.executableName` keeps the binary
`archamp` (electron-builder names it after `name` otherwise). 1.2.0 was published to the package
registry before any public release of it: the next public release is 1.2.0 from the `v1.2.0` tag, or later.

## Decisions you made

- Build everything in-house; don't borrow code from similar projects such as
  durasj/webamp-desktop.
- The AppImage has no version in its filename. Updating is replacing that one
  file in place, so a versioned name goes stale the first time it happens —
  1.0.0 on disk, 1.0.2 inside. Keeping the version would mean renaming the
  file on every update, which moves the path the desktop entry, the launcher
  and the restart all point at. A stable name costs nothing: the asset matcher
  looks for `.AppImage`, and About is what knows the version.
- Deferred: the player window's security settings (`nodeIntegration` on,
  `contextIsolation` off, `webSecurity` off) and a test suite.
- Scaling in crisp whole-pixel steps; keep the classic D button.
- Skin Museum browsed online with a local cache rather than a full ~25 GB copy.
  NSFW skins always hidden, with no toggle.
- archamp's own MPRIS player instead of Chromium's.
- Commit straight to `main`.

## When you switch OS or desktop

### Any Wayland compositor

- Moving the window depends on the compositor honouring drag regions (an
  xdg-toplevel move). KWin does; Hyprland should.
- archamp's Wayland app ID is `archamp` (KWin reports it as the window class and
  desktop file). `package.json` sets `desktopName: "archamp.desktop"` (2026-12-18), which Electron
  turns into that same app ID (it drops `.desktop`); electron-builder warns on every build without it.
  `linux.syncDesktopName` is left out: it only renames the `.desktop` file, already `archamp.desktop`
  from `executableName`. Changing `desktopName` changes the class Hyprland's rule (`hyprland.js`),
  the launcher's `StartupWMClass` (`desktop.js`) and the build's desktop entry all expect.
- A saved size counts screen pixels, so on a display with a different scale it
  keeps its physical size. Ctrl+0 returns to that display's default.

### KDE Plasma (the current EndeavourOS setup)

- Display scale 1.45 on the 4K monitor, so the default size is 3: the main window
  is 825 screen pixels wide.
- Stock KDE: KDE's own media service sends the media keys to archamp over MPRIS.
  Nothing to configure.
- With the Omarchy shell replacing plasmashell (`~/omarchy-kde`, outside this
  repo): KDE's kded6 keeps answering media and volume keys even with plasmashell
  stopped, so the omarchy-kde key listener (`~/omarchy-kde/kde-keys`) takes those
  keys away from KDE. Without that, every press counted twice: play/pause
  cancelled itself, Next skipped two tracks, volume moved 2%. Changed on
  2026-09-13; the previous version is at
  `~/omarchy-kde/baseline-2026-09-13/kde-keys.before-media-takeover`.

### webamp's unfinished buttons

- **File inf** and **Rem misc** are `alert("Not supported in Webamp")` in
  webamp itself, and an alert in Electron blocks the whole window until it is
  dismissed. File inf is archamp's own drawer now, reading the file with
  music-metadata (the same dependency the MPRIS tags use), and Rem misc
  sweeps the tracks whose files are gone and says how many it took out.
  Neither reaches webamp's alert: the press is caught in the capture phase
  before it does.

### Omarchy / Hyprland

- Confirmed working. Hyprland tiles new windows, but archamp sizes its own
  window, so it needs a window rule that floats class `archamp` (`hyprctl
  clients` shows the class):

  ```lua
  o.window("archamp", { float = true })
  ```

  **archamp issues this itself at startup** (`hyprland.js`, 1.1.0) rather than
  asking anyone to paste it into a config. Hyprland takes a rule at runtime
  over `hyprctl`, so this writes nothing, lasts until Hyprland reloads its
  config, and needs nothing from the user. Two forms, because the two config
  parsers refuse each other's command — `eval` for a Lua config, `keyword
  windowrule` (and the older `windowrulev2`) for a classic hyprland.conf.
  Measured before it was written: a probe window mapped before the rule tiled,
  an identical one mapped after floated. The full account is in
  OMEDIA-PLAN.md.

  **`no_anim` is not part of it.** It was tried and dropped. Hyprland opens a
  window with `windowsIn popin 87%` over 410ms, and archamp's window is fully
  drawn the moment it appears (it is held back until then), so the animation
  scales and fades a finished player — filmed at 40ms intervals, three frames
  of a translucent player growing. Suppressing it made archamp the one window
  on the desktop that does not animate, which is a louder difference than the
  three frames. It opens like everything else.

  **Don't pin a `size` on this rule.** An earlier version of this rule was
  `{ float = true, size = { 420, 700 } }`, which clipped the equalizer and
  playlist: archamp resizes itself dynamically (see Scaling, above), and on
  a monitor at fractional scale (this one's at 1.333×, giving scale level 3)
  the real content is 522×660 — wider than the hardcoded 420, so Hyprland
  clamped it and cut off the right edge. A `size` rule only sets the
  *initial* floating size in Hyprland, so it looks fine for a frame and then
  clips as soon as archamp's own `setContentSize()` call is applied; letting
  the rule omit `size` entirely lets that call win outright.
- **"Pause others" in the plugin will pause archamp, and it looks like a
  broken Play button.** The plugin's audio focus (Settings → Pause others,
  off by default, on here) pauses every other player whenever one *starts*.
  So with a browser or Discord making noise in bursts — a call, a video, a
  notification — archamp is paused within a second of every Play, and
  pressing play in the popup appears to do nothing at all. Reproduced exactly
  with mpv: archamp Playing, start `mpv --no-video file.mp3`, archamp is
  Paused 0.7s later and stays paused after mpv exits. Nothing to fix in
  archamp; `Play` over MPRIS resumes it every time on its own.
- Omarchy binds the media keys to `omarchy-shell media …`, which drives the
  active MPRIS player, so archamp should work as is. If a press ever acts twice,
  look for a second handler, as happened on KDE.

### X11

- Not tried. Drag regions work on X11 too, and nothing in the code is
  Wayland-only.

## Tests

```bash
npm test
npm run test:headless   # the same suite on an invisible X display and a bus of its own (needs xorg-server-xvfb)
```

`npm test` opens archamp's window again and again, and the Raise test switches you to an empty
workspace and back, so nothing else can be done while it runs. `test:headless` runs it under
`xvfb-run` with Wayland and Hyprland unset: no window appears, and the tests that ask Hyprland
about the window (Raise, hiding it, the ways back from hidden) report themselves skipped, as they do
to anywhere without Hyprland. It also gets a session bus of its own (`dbus-run-session`, #17), so nothing
on the desktop can pause its player and it can't pause yours; no tray is hosted there, so the tray test
skips itself too. That bus starts no services (`test/session-bus.conf`) and is inside `xvfb-run`: a plain
`dbus-run-session` started second portals, gvfs and a keyring on the real display, in the desktop's own
runtime folder (2026-12-31).
Run plain `npm test` when the window or tray tests matter and the desk can be left.
Use the script, not a hand-typed `xvfb-run`: with `ELECTRON_OZONE_PLATFORM_HINT=wayland` (and
`OZONE_PLATFORM`) still set, Electron insists on Wayland, finds none and exits 1, so every MPRIS test
fails at launch (2026-12-18). Child output a test compares is written with `process.stdout.write(String(…))`,
not `console.log`: a terminal with `FORCE_COLOR` set colours a logged `false`.

`test/mpris-conformance.mjs` checks what archamp promises over MPRIS by
driving a real archamp: it generates three tagged tracks with ffmpeg, starts
the app on a throwaway profile (`--user-data-dir`), muted (`--mute-audio`) and with its volume
at zero, and asks for everything over `busctl`. It needs a desktop session, so it is
not a CI suite. Set `ARCHAMP_TEST_LOG=/tmp/app.log` to keep the app's own
output from a run. The mute matters: the volume is only zeroed once the app answers on the bus,
and the fixtures are sine tones. Checks marked `todo` are promises the OMedia Controls plan
has not reached yet (see OMEDIA-PLAN.md).

## Handy commands

```bash
# Inspect or drive the live page over the Chrome DevTools Protocol
npm start -- --remote-debugging-port=9222      # then see http://127.0.0.1:9222/json

# MPRIS, from the outside
busctl --user get-property org.mpris.MediaPlayer2.archamp /org/mpris/MediaPlayer2 org.mpris.MediaPlayer2.Player Metadata
busctl --user call org.mpris.MediaPlayer2.archamp /org/mpris/MediaPlayer2 org.mpris.MediaPlayer2.Player PlayPause
busctl --user monitor org.mpris.MediaPlayer2.archamp   # who is sending what
```

Main-process code such as `mpris.js` can be tested in a small Electron script
with no window. If that script also serves D-Bus itself, run `busctl`
asynchronously from it, or it deadlocks waiting on itself.

## Gotchas worth not relearning

- **Chromium has no ALAC decoder**, and `.m4a` is only a container: AAC in it plays, Apple Lossless
  fails with MEDIA_ERR_SRC_NOT_SUPPORTED (`canPlayType('audio/mp4; codecs="alac"')` is `""`; FLAC,
  also in MP4, is fine). `alac.js` decodes ALAC to a cached FLAC when the player asks for it
  (2026-11-07, for Trove's recordings).
- **Handling `file://` (protocol.handle) takes over every file load**, and Electron's pass-through
  (`net.fetch(request, { bypassCustomProtocolHandlers: true })`) ignores Range and sends no length:
  Chromium's player then failed on anything bigger than a few hundred kB (a 3.5 MB WAV). So
  `alac.js` serves all audio itself with byte ranges, and only non-audio passes through. Test a
  `file://` change with a full-length song, not a short tone. A media element always sends Range; a
  `fetch()` (webamp's tag read) doesn't, which is how the two are told apart.
- **A hidden test instance stays silent** (`--hidden` on a fresh `--instance`): even a WAV captured
  as zeros on a null sink, while MPRIS said Playing and the position moved. Position proves nothing;
  check sound with WebAudio in a page (an AnalyserNode on the element) instead.
- **Never `app.relaunch()` to restart archamp.** It starts the new copy while the old one is going
  down; the single-instance lock is still held, so the new copy hands over its argv and exits,
  leaving nothing running. `restart.js` waits outside the process instead: a detached shell watches
  the pid go, then execs `$APPIMAGE`. Inside an AppImage `process.execPath` is on a mount that dies
  with the process, so the target is always `$APPIMAGE`.
- **Never run `npm test` while archamp is running**: the running copy's single-instance lock
  swallows the test instance. Quit it over MPRIS (`Quit`; the session comes back on relaunch, same
  track, paused), then check `busctl --user list | grep -c archamp` prints 0 before starting.
  The same goes for another checkout's test run (a worktree's suite): two suites at once share the
  session bus and the tray, and one run comes back with relaunches exiting 0 and a tray icon nobody
  asked for (2026-12-18, 8 failures, against 1 when run alone).
  That is plain `npm test`: `test:headless` runs have a bus and a display each, and three side by side
  (started 3 s apart) were all green (2026-12-31).
  Keep the few seconds between starts: two `xvfb-run -a` started together can take the same display, and the
  one that finishes first closes it under the other (39 failures from the sixth test on, 2026-12-31).
  At load average 115 the restart test came back Stopped once (#21). That was the app: it gave the track 5 s to
  load, then dropped the saved place and saved 0 over it. Fixed 2026-12-31 (`resumeWhenLoaded`); `ARCHAMP_FFMPEG`
  pointed at a script that sleeps, with an ALAC file, makes any track slow to load without loading the machine.
  Found beside it: webamp's close button stops the player before closing, so closing with it forgot the place of
  any track. MPRIS `Quit` doesn't do that, which is why no test had seen it; that one clicks the button over CDP.
- **`test/mpris-conformance.mjs` can fail a single, different test on a clean run** (a saved EQ
  file read while still 0 bytes: wait for the bytes, not the name). These are
  timing races against a live player, not regressions; the waits in that file are what to tighten.
  Don't trust one red run, and don't trust one green one either.
  Wait for the value, not for a value: `becomes` (a property), `bandsBecome` (all ten bands) and
  `titlesBecome` (the whole list, tags read) do. A plain
  `waitFor(() => get(…))` takes the first truthy answer, and the old one is truthy too: until 2026-12-31 (#14)
  the speed test failed one run in three on an unchanged 1, and the equalizer tests read the bands when only
  the first had landed. A test that fails within about 250 ms is usually this.
  A player that pauses by itself mid-test is probably OMedia Controls: with "Pause others" on, anything that starts
  playing on the desktop pauses the test's archamp ("the end of the playlist stops on the last track" timed out
  that way, 2026-12-31). Only plain `npm test` is within its reach: `test:headless` has its own bus.
  "Raise pulls the window back to the front" failed every run on 2026-12-10 (Hyprland, an embedded
  `--instance` copy running beside it) on Electron 44.12.1 and 44.12.2 alike: Hyprland never handed focus
  back. It did the same on 2026-12-16 on 44.13.0 and 44.13.1 alike (red in most runs on both, green in some),
  and on 2026-12-17 on 44.13.1 and 44.13.2 (red in most runs on both). That day one or two other MPRIS tests
  failed in most runs on both versions alike, on an idle machine too (load average 1 to 2, three
  `test/mpris-conformance.mjs` runs each): "a restart comes back where it left off, paused" (its Pause, sent the
  moment Playing is reported, is still Playing 15 s later; 2 of 3 runs on 44.13.1, 3 of 3 on 44.13.2), "archamp's
  own MoveTrack reorders the list", playback speed. On 2026-12-18 (load average 4 to 21) 44.13.2 and 44.13.3
  showed the same set: Raise, "restart…paused" and playback speed in most runs, with MoveTrack and playlist-walking
  tests joining at the highest load. One 44.13.3 run collapsed mid-way ("archamp exited with 0" on relaunch, then
  20 tests failing in 1 ms each) while an embedded copy from another app quit; a cascade like that is the
  environment, so rerun before reading anything into it. A mixed comparison misleads: four loaded runs of 44.13.1
  against eight of 44.13.2 looked like a regression until both ran idle. Compare like with like. A red Raise test is checked against the previous Electron before blaming the raise.
  "a restart comes back where it left off, paused" was a real bug, not a race in the test (fixed 2026-12-31, #14):
  webamp's `play()` says Playing once the audio element's promise settles, even when a pause called the start off,
  so a Pause just after a track change was lost 4 times in 20 on an idle machine. `play-guard.js` keeps such a
  promise from settling. That false Playing hid a second bug: Next while the first track was starting left the
  player silent. MPRIS Position is worked out from the status, so it moves even then; to tell whether a player really
  plays, wait past the track's end and see whether it moved on. A test that is red in most runs on every version is worth reproducing alone first.
- **Security bumps** (2026-12-04): `tar` 7.x has no fixed release (only 8.x) and `minimatch` 10.x none (only 11.x);
  electron-builder 26.18, `@electron/rebuild` 4.2 and node-gyp 13 all still ask for `tar ^7` and `minimatch ^10`.
  Since 2026-12-21 they are forced with overrides instead of waiting for a parent (the `overrides` entry below). Raise `electron` and `cross-spawn` with `npm install`/`npm update
  --ignore-scripts`, then `node node_modules/electron/install.js`; the AppImage needs `npm run dist` to ship it.
- `busctl --user -- …`: the `--` is required, or a negative number is read as an option.
- **AppImage builds are not byte-reproducible.** To tell whether a build carries a commit, compare
  the asar's contents, not the file's size or hash.
- **A GitHub release is not readable the instant `gh release create` returns**: the releases API
  can list only the previous tag for a few seconds. Wait and read again before deciding the updater
  is broken.
- **`/proc/<pid>/environ` reads empty for archamp** (Chromium overwrites that memory to set its
  process title): observe the environment from inside the process.
- **Chromium recomputes `-webkit-app-region` drag regions only when the elements carrying them
  change**, so the first drag after a window is shown did nothing until `refreshDragRegions` started
  nudging a class after every show.
- **The `overrides` under `app-builder-lib` force security fixes electron-builder doesn't allow
  yet** (2026-12-21: tar 8, minimatch 11, plist 5; even electron-builder 26.18.0 still asks for tar 7,
  minimatch 10 and plist exactly 3.1.0). Key each one by its old major (`"minimatch@10"`), not by
  bare name: a bare `minimatch` would also replace the minimatch 3 and 5 that glob 7 and filelist
  need. The new majors are ESM; app-builder-lib's `require` loads them through Node's require(esm).
  Proof that nothing shipped changed: `npm run dist`, then compare the extracted `app.asar` and the
  sha256 of every file in `dist/linux-unpacked` with the installed build's. Only the packaged
  `package.json` differed. Drop an entry only once nothing under app-builder-lib asks for the old
  major: node-gyp (under `@electron/rebuild`) also asks for tar 7, so check `npm ls <pkg>` after
  removing it, not just electron-builder's own ranges.
  Each floor is the first release OSV reports clean (tar 8.2.2, minimatch 11.0.25), not the major's
  first release: tar 8.0.0 and minimatch 11.0.1 had advisories of their own, and the first pins were
  flagged again the same day. When raising a floor, npm keeps a nested entry left below it
  (`app-builder-lib/node_modules/minimatch` stayed 11.0.1 through `npm update`): delete that entry
  from the lockfile and run `npm install --package-lock-only --ignore-scripts` again.
  Pinning minimatch to one version left two nested copies (2026-12-30): delete the top-level
  `minimatch` and `brace-expansion` entries first, and it stays one shared copy.
  Shield can list a package forced here as "waiting on upstream" (it did for minimatch): the parent's
  range doesn't matter for these, so ask OSV for the fixed version and raise the floor.
  Ask OSV about that version too: tar 8.2.1 fixed one advisory and had another, clean only in 8.2.2.

## Known limitations

- The equalizer and playlist can't be pulled away from the main window.
- Double-clicking a title bar no longer toggles shade mode, and right-clicking a
  title bar opens the compositor's window menu rather than Winamp's (right-click
  anywhere else still gives Winamp's).
- Double size (D) at a large scale can run off the screen.
- The museum cache has no size limit.
- KDE's media widget shows no app icon until there's a `.desktop` launcher;
  archamp offers to write one on first run (see desktop.js).
- webamp opens the playlist's "Add file" with a bare `<input type="file">` and
  no `accept`, so its dialog offered every file on disk — the `.lrc` beside
  every track included. The input is never in the document, so there is
  nothing to select it with; archamp catches it on the way to being clicked,
  which is the one thing every such input does, and gives it the audio list.
  A directory picker is left alone.
- Several features lean on webamp internals, so check these when upgrading it.
  Store actions archamp dispatches: `BUFFER_TRACK`, `LOAD_DEFAULT_SKIN`,
  `PLAY_TRACK`, `REMOVE_TRACKS`, `SET_BAND_VALUE`, `SET_EQ_ON`, `SET_EQ_OFF`,
  `SET_EQ_AUTO`, `SET_TRACK_ORDER`, `STOP` and `UPDATE_WINDOW_POSITIONS`.
  Actions it watches for: `IS_STOPPED`, `LOADED`, `SEEK_TO_PERCENT_COMPLETE`,
  `SET_SKIN_DATA` and `UPDATE_TIME_ELAPSED`. The shape of
  `store.getState().equalizer`, `.playlist`, `.tracks` and `.media`. The
  private `__customMiddlewares` option, the audio element reached through
  `webamp.media`, which playback speed and repeat-one both set properties on,
  and the AudioContext beside it, whose output `audio-output.js` reopens.
- `main.js` uses the deprecated `console-message` arguments, so Electron prints a
  warning at startup.

## Next up

### Other operating systems (decided 2026-09-19, not started)

This is the next piece of work, whenever it starts; nothing else is planned.

- **From the audit:** 5,853 lines, of which about 1,700 (29%) are Linux system integration:
  `mpris.js` (1,140), `desktop.js` (248), `theme.js` (176, already degrades gracefully),
  `updater.js` + `restart.js` (130), plus the tray and `transparent: true` in `main.js`. Exactly one
  `process.platform` branch, and no native modules (`dbus-native` is plain JavaScript).
- **Decisions:** full system integration on macOS and Windows (SMTC on Windows,
  MPNowPlayingInfoCenter on macOS, accepting native modules for them); Linux breadth first (other
  desktops and compositors); macOS ships unsigned (no paid developer account; users right-click →
  Open).
- **Structure:** a `platform/` layer behind `integrate()`, `nowPlaying()`, `mediaKeys()`,
  `update()` and `restart()`, with today's Linux code becoming `platform/linux.js`.
- 1.1.0's GNOME tray-host check and KDE colour scheme are alpha, never run on their target
  desktops: test them there before calling them support.

Both of the old entries here — loading a music library folder at startup and a
proper `.desktop` launcher — shipped in 1.0. What is left is the options menu.

### Options menu follow-ups (2026-09-13 session)

The options menu (see The player window, above) works but isn't done:

1. Menu items are too large — font size especially. `installOptionsMenuStylesheet`
   in `renderer.js` currently uses 12px; needs a pass at sizing everything down.
2. Too many menu items, with a lot of overlap against controls already on the
   main window (e.g. Play/Pause/Shuffle/Repeat are both menu entries and
   physical buttons) — trim the menu down; figure out why webamp's default
   menu duplicates so much of the player's own UI before deciding what to cut.
3. Colors don't meet WCAG 2.2 contrast — and since one color (the checkmark
   accent) comes from the loaded skin's `skinGenExColors`, this needs checking
   automatically per skin, not just once: a contrast-ratio evaluator that runs
   against the accent color (and falls back to a safe default when a skin's
   accent fails) rather than a one-time manual check.
4. Find out what icon set/style Omarchy itself uses (its own menus, per the
   reference screenshot from this session) and use a matching checkmark icon
   instead of the current Unicode ✓ glyph.
5. Flatten the submenu structure. Right now opening a submenu (Play, Skins,
   Options, Playback) changes the menu's total height, which — because the
   whole player shifts to make room for this menu (see layoutOptionsMenu) —
   moves the entire window around on screen. Fewer nesting levels (point 2
   should help directly) means less of that movement.

## History

| Commit | What |
| --- | --- |
| `314b5e2` | Sync `package-lock.json` with `package.json` |
| `5b11838` | Fit the window to the player and move it by its title bars (plus scaling and menu click-away) |
| `41db573` | Add a Skin Museum browser |
| `66ffabe` | Update README for the window, scaling and skin browser work |
| `9335d98` | Stop playback when Next/Previous has no track to go to |
| `4103c43` | Publish playback over MPRIS from archamp itself |
