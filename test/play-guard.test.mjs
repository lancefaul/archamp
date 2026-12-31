// A pause sent while a track is starting must hold. webamp says Playing as soon
// as the audio element's play() settles, however it settled, so a start that was
// called off must not settle (see play-guard.js).
//
//   npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { holdPauses } = require("../play-guard.js");

// An <audio> element as far as starting and pausing go: pausing one that is
// still starting rejects its play() with an AbortError.
function fakeAudio() {
  let starting = [];
  const audio = {
    paused: true,
    play() {
      audio.paused = false;
      return new Promise((resolve, reject) => starting.push({ resolve, reject }));
    },
    pause() {
      audio.paused = true;
      audio.settle("reject", new DOMException("interrupted by a call to pause()", "AbortError"));
    },
    settle(how, value) {
      for (const promise of starting) promise[how](value);
      starting = [];
    },
  };
  holdPauses(audio);
  return audio;
}

// What webamp's ElementSource does with it.
function fakePlayer(audio) {
  const player = {
    status: "STOPPED",
    async play() {
      try {
        await audio.play();
      } catch {
        // As webamp does.
      }
      player.status = "PLAYING";
    },
    pause() {
      audio.pause();
      player.status = "PAUSED";
    },
  };
  return player;
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

test("a track that starts is playing", async () => {
  const audio = fakeAudio();
  const player = fakePlayer(audio);
  player.play();
  audio.settle("resolve");
  await settled();
  assert.equal(player.status, "PLAYING");
});

test("a pause while a track is starting holds", async () => {
  const audio = fakeAudio();
  const player = fakePlayer(audio);
  player.play();
  player.pause();
  await settled();
  assert.equal(player.status, "PAUSED");
});

test("a pause just after the start, before webamp heard of it, holds", async () => {
  const audio = fakeAudio();
  const player = fakePlayer(audio);
  player.play();
  audio.settle("resolve");
  player.pause();
  await settled();
  assert.equal(player.status, "PAUSED");
});

test("playing again after such a pause plays", async () => {
  const audio = fakeAudio();
  const player = fakePlayer(audio);
  player.play();
  player.pause();
  player.play();
  audio.settle("resolve");
  await settled();
  assert.equal(player.status, "PLAYING");
});

test("a file that can't be played still fails as it did", async () => {
  const audio = fakeAudio();
  const started = audio.play();
  audio.settle("reject", new DOMException("no supported source", "NotSupportedError"));
  await assert.rejects(started, { name: "NotSupportedError" });
});
