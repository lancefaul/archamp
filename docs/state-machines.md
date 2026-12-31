# State machines

Every piece of archamp that holds state across time, its states, and the interleavings that are
tested. A change that adds or changes state updates this file in the same commit.

## ALAC decoding (`alac.js`)

Per track, keyed on its path, size and modification time (a retagged or replaced file is a new key):

```
  (nothing) ──player asks (Range)──► decoding ──ffmpeg done, renamed into place──► cached FLAC
      ▲                                │                                            │
      │                                └── not ALAC ──► known "not alac"            │
      │                                └── ffmpeg/rename failed ──► known "failed"  │
      └──────────────────────── pruned (over KEEP_BYTES, least recently played) ◄───┘
```

- **decoding** is in `decoding` from before its first `await`, so a second request meanwhile shares the
  job and never starts its own ffmpeg on the same `.part` file. It leaves the map once it settles.
- **cached** is only ever what's on disk: every request looks, so a FLAC the prune took is decoded
  again, never served as missing. Played FLACs are touched, so pruning takes the least recently played.
- **known**: "not alac" lasts the session; "failed" (ffmpeg missing or failing, the 10-minute limit,
  the disk) lasts a minute, then a request tries again. Meanwhile the track is served as the file
  itself (Chromium reports the error), not decoded again on every seek.
- **prune** runs one at a time (a promise chain), never removes the FLAC about to be served, and
  skips any FLAC played after it read the folder (re-stat before removing). `.part` files a crash
  left go after an hour.
- A tag read (no Range) never decodes: it gets the `.m4a` itself.

Tested (`test/alac.test.mjs`): two requests at once share one decode; a pruned FLAC is decoded again;
a failing decode is tried once and leaves no `.part`; a tag read decodes nothing; AAC is never decoded.

## Starting and pausing a track (`play-guard.js`)

webamp keeps the status; archamp guards the audio element's `play()` under it.

```
Paused / Stopped ──Play, or a track picked──► Starting ──element started──► Playing
      ▲                                          │
      └───────────── Pause or Stop ──────────────┘   (the start is called off)
```

- **Starting is not visible:** webamp already says Playing, or still says what it said before.
- **Invariant:** a start that was called off never reports Playing. `holdPauses` leaves its promise
  unsettled, so webamp doesn't go on to say so. Another track loaded meanwhile reports its own start.
- **Invariant:** a Pause over MPRIS during Starting is never dropped: `playing()` in `renderer.js` asks the
  element as well as webamp's status, which is still Paused or Stopped then.
  PlayPause goes by the status shown, so on a slow start a press means play.
- **Invariant:** skipping during Starting starts the next track (`playWhenSkippingAStart`); webamp alone
  would only ready it, its status still being Stopped.
- **Drivers:** the buttons, MPRIS clients, a second launch with files, a track ending.
- Tested in `test/play-guard.test.mjs` (each order of start and pause) and in
  `test/mpris-conformance.mjs`, "a pause right after a track change holds",
  "a pause right after skipping from paused holds" and "skipping while the first track starts plays the next".

## Taking up a restored session (`resumeWhenLoaded`, `mindTheLoading` in `renderer.js`)

```
launch ──saved place──► Loading (`loading` set) ──track loaded──► Resumable, reported Paused ──Play──► Playing
                          │                                          └──Stop, or a track picked──► left behind
                          └──Stop, or a track picked──► place dropped
```

- **Loading** reports Stopped at 0 and lasts as long as the track takes. Startup waits 5 s for it at most,
  then goes on; the place is still taken up when the track arrives. Play meanwhile starts at the place too.
- **Invariant:** a session saved during Loading keeps the old place (`loading.at`), never the player's 0, so
  quitting before the track arrived loses nothing. Nor does the only (or last) track being unreadable this
  time: webamp stops then too, and `loading.failed` marks that one stop as nobody's choice. The next one is.
- **Invariant:** what is chosen during Loading stands. A stop or a track picked (the same one too) drops the
  place; a jump moves it (possible only in the moment the length is known and the track isn't there yet: untested).
- **Invariant:** the seek waits for the audio element's `loadedmetadata`, not for webamp's length, which another
  request may have found first: a seek before the element has the track lands at 0.
- **Closing with the player's own button** sends a Stop first, so the session is saved before it
  (`onWillClose`) and not again after.
- Tested in `test/mpris-conformance.mjs`: "a restart comes back where it left off, paused", "a restart finds its
  place again when the track is slow to load", "a stop while the track is slow to load stands", "a track that
  can't be read this time keeps its place", "a stop after a track couldn't be read stands" and "closing it with its own button keeps the place".
