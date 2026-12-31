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
