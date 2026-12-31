// ALAC playback (alac.js): a real ffmpeg decodes generated ALAC files; a wrapper in front of it counts the
// decodes and fails for a file named "broken". Needs ffmpeg; skipped without it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const haveFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archamp-alac-test-"));
const cache = path.join(dir, "decoded");
const log = path.join(dir, "decodes.log");
let alac;

function make(name, codec, seconds = 3) {
  const file = path.join(dir, name);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-ac", "2", "-ar", "44100", "-c:a", codec, file]);
  return file;
}
const pcm = (file) => createHash("md5").update(execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "s16le", "-"], { maxBuffer: 1e9 })).digest("hex");
const decodes = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).length : 0);
const request = (file, range) => new Request(pathToFileURL(file).href, { headers: range ? { range } : {} });

before(() => {
  if (!haveFfmpeg) return;
  const wrapper = path.join(dir, "ffmpeg");
  fs.writeFileSync(wrapper, `#!/bin/sh\necho "$@" >> ${JSON.stringify(log)}\ncase "$*" in *broken*) exit 1;; esac\nexec ffmpeg "$@"\n`, { mode: 0o755 });
  process.env.ARCHAMP_FFMPEG = wrapper;
  alac = require("../alac.js");
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("an ALAC track is served as FLAC with exactly its samples, and decoded once", { skip: !haveFfmpeg }, async () => {
  const file = make("song.m4a", "alac");
  const res = await alac.answer(request(file, "bytes=0-"), cache, () => assert.fail("passed through"));
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-type"), "audio/flac");
  const out = path.join(dir, "served.flac");
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  assert.equal(pcm(out), pcm(file));
  const before = decodes();
  await (await alac.answer(request(file, "bytes=100-"), cache, () => {})).arrayBuffer(); // a seek
  assert.equal(decodes(), before, "decoded again");
});

test("a tag read (no Range) gets the .m4a itself, cover and all, with no decode", { skip: !haveFfmpeg }, async () => {
  const file = make("tagged.m4a", "alac");
  const before = decodes();
  const res = await alac.answer(request(file), cache, () => assert.fail("passed through"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "audio/mp4");
  assert.equal(Buffer.from(await res.arrayBuffer()).length, fs.statSync(file).size);
  assert.equal(decodes(), before);
});

test("AAC is never decoded: served as it is, with ranges", { skip: !haveFfmpeg }, async () => {
  const file = make("aac.m4a", "aac");
  const before = decodes();
  const res = await alac.answer(request(file, "bytes=10-19"), cache, () => assert.fail("passed through"));
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-range"), `bytes 10-19/${fs.statSync(file).size}`);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), fs.readFileSync(file).subarray(10, 20));
  assert.equal(decodes(), before);
});

test("a FLAC the prune took is decoded again, not served as missing", { skip: !haveFfmpeg }, async () => {
  const file = make("pruned.m4a", "alac");
  const flac = await alac.playable(file, cache);
  fs.rmSync(flac);
  const before = decodes();
  const again = await alac.playable(file, cache);
  assert.equal(again, flac);
  assert.ok(fs.existsSync(again));
  assert.equal(decodes(), before + 1);
});

test("a track ffmpeg can't decode falls back to the file, and isn't retried on every request", { skip: !haveFfmpeg }, async () => {
  const file = make("broken.m4a", "alac");
  const before = decodes();
  for (let i = 0; i < 3; i++) {
    const res = await alac.answer(request(file, "bytes=0-"), cache, () => assert.fail("passed through"));
    assert.equal(res.headers.get("content-type"), "audio/mp4"); // the file itself: Chromium says what's wrong
    await res.arrayBuffer();
  }
  assert.equal(decodes(), before + 1);
  assert.deepEqual(fs.readdirSync(cache).filter((n) => n.endsWith(".part")), []); // nothing half-made left
});

test("two requests at once share one decode", { skip: !haveFfmpeg }, async () => {
  const file = make("together.m4a", "alac");
  const before = decodes();
  const [a, b] = await Promise.all([alac.playable(file, cache), alac.playable(file, cache)]);
  assert.equal(a, b);
  assert.equal(decodes(), before + 1);
});

test("ranges: a suffix, past the end, and the rest of the page passes through", { skip: !haveFfmpeg }, async () => {
  const file = path.join(dir, "bytes.wav");
  fs.writeFileSync(file, Buffer.from([...Array(100).keys()]));
  let res = await alac.answer(request(file, "bytes=-10"), cache, () => assert.fail());
  assert.equal(res.headers.get("content-range"), "bytes 90-99/100");
  assert.equal((await res.arrayBuffer()).byteLength, 10);
  res = await alac.answer(request(file, "bytes=200-"), cache, () => assert.fail());
  assert.equal(res.status, 416);
  res = await alac.answer(request(path.join(dir, "missing.mp3"), "bytes=0-"), cache, () => assert.fail());
  assert.equal(res.status, 404);
  let passed = false;
  await alac.answer(request(path.join(dir, "index.html")), cache, () => { passed = true; return new Response(""); });
  assert.ok(passed, "a page or script goes to the default loader");
});
