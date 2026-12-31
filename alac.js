// Apple Lossless (ALAC) playback. An .m4a holds either AAC or ALAC; Chromium plays AAC but has no ALAC
// decoder, so an ALAC track failed to load (MEDIA_ERR_SRC_NOT_SUPPORTED). archamp answers file:// itself:
// when the player asks for an ALAC track, it's decoded once with ffmpeg to FLAC (lossless, which Chromium
// plays) in a cache and served in its place. The track's URL stays the file's own, so the playlist, its
// tags and MPRIS never see the cache. Without ffmpeg an ALAC track fails as before.
//
// Answering file:// means answering every audio file too: Electron's pass-through (net.fetch with
// bypassCustomProtocolHandlers) ignores Range and sends no length, and Chromium's player then failed on
// anything but a small file (a 3.5 MB WAV, 2026-11-07). So audio is served here, with byte ranges; only
// other files (the page, its scripts, skins) pass through.
//
// Only the player's requests are decoded: a media element always asks with a Range header, while
// webamp's tag read is a plain fetch(), which gets the .m4a itself (its tags and cover, and no decode
// for every track of a playlist just opened).
//
// States: docs/state-machines.md, "ALAC decoding".
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const { Readable } = require("stream");
const { fileURLToPath } = require("url");
const { MEDIA_TYPES } = require("./audio-types");

// The cache's size: about 40 albums' tracks at 6 minutes each. The least recently played go first.
const KEEP_BYTES = 1.5e9;
const MP4 = /\.(m4a|m4b|mp4)$/i;
const FFMPEG = process.env.ARCHAMP_FFMPEG || "ffmpeg"; // the override is for tests
// A decode that takes longer is stopped (about 40 h of audio at the rate here) and the track fails.
const DECODE_LIMIT_MS = 10 * 60 * 1000;
// A failed decode is tried again after this (ffmpeg installed meanwhile, the disk no longer full).
const RETRY_MS = 60 * 1000;
// A played FLAC is marked recently played at most this often, not on every range request.
const TOUCH_MS = 60 * 1000;

const decoding = new Map(); // cache key -> Promise<FLAC path>, while ffmpeg runs; gone once it settles
const known = new Map(); // cache key -> "not alac", or { failed: time }: not asked on every request
const touched = new Map(); // cache key -> when its FLAC was last marked recently played
let pruning = Promise.resolve(); // one prune at a time

async function isAlac(file) {
  const { parseFile } = await import("music-metadata");
  const { format } = await parseFile(file, { duration: false, skipCovers: true });
  return /alac/i.test(format.codec ?? "");
}

function decode(file, out) {
  return new Promise((resolve, reject) => {
    const tmp = `${out}.part`;
    // ffmpeg runs outside Chromium's sandbox: read only as MP4 (`-f mov`), never another demuxer it might
    // guess from the content, and only local files (no playlist pulling in a URL or another file).
    const ffmpeg = spawn(FFMPEG, ["-v", "error", "-nostdin", "-y", "-protocol_whitelist", "file,pipe", "-f", "mov", "-i", file,
      "-map", "0:a:0", "-c:a", "flac", "-f", "flac", tmp], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    const limit = setTimeout(() => ffmpeg.kill("SIGKILL"), DECODE_LIMIT_MS);
    ffmpeg.stderr.on("data", (chunk) => (err += chunk));
    ffmpeg.on("error", (error) => {
      clearTimeout(limit);
      reject(error); // no ffmpeg
    });
    ffmpeg.on("close", (code, signal) => {
      clearTimeout(limit);
      (async () => {
        if (signal) throw new Error(`stopped after ${DECODE_LIMIT_MS / 60000} minutes`);
        if (code !== 0) throw new Error(`ffmpeg ${code}: ${err.trim().slice(0, 300)}`);
        await fs.rename(tmp, out); // whole, or not there: a half-decoded file is never served
        return out;
      })().then(resolve, async (error) => {
        await fs.rm(tmp, { force: true }).catch(() => {});
        reject(error);
      });
    });
  });
}

// The cache back under KEEP_BYTES, least recently played first; never `keep`, the one about to play,
// nor one played since the list was read. Half-made files left by a crash go after an hour.
function prune(dir, keep) {
  pruning = pruning.then(async () => {
    const started = Date.now();
    const names = await fs.readdir(dir);
    const stats = await Promise.allSettled(names.map(async (n) => ({ p: path.join(dir, n), ...(await fs.stat(path.join(dir, n))) })));
    const all = stats.filter((s) => s.status === "fulfilled").map((s) => s.value);
    for (const f of all.filter((f) => f.p.endsWith(".part") && started - f.mtimeMs > 3600e3)) await fs.rm(f.p, { force: true });
    const files = all.filter((f) => f.p.endsWith(".flac")).sort((a, b) => b.mtimeMs - a.mtimeMs);
    let total = 0;
    for (const f of files) {
      total += f.size;
      if (total <= KEEP_BYTES || f.p === keep) continue;
      const now = await fs.stat(f.p).catch(() => null);
      if (now && now.mtimeMs === f.mtimeMs) await fs.rm(f.p, { force: true }); // untouched since listed
    }
  }).catch((error) => console.error(`[alac] pruning: ${error.message}`));
  return pruning;
}

// The FLAC to play for an ALAC file in `dir` (decoding it the first time), or null for anything else.
// Keyed on the file's path, size and time, so a retagged or replaced file is decoded again. Each call
// looks on disk, so a FLAC the prune took is decoded again rather than served as missing.
// shortcut: the first play waits for the whole decode (about 0.3 s for 6 minutes here); stream from
// ffmpeg instead if long ALAC audiobooks ever wait too long.
async function playable(file, dir) {
  const stat = await fs.stat(file);
  const key = crypto.createHash("sha1").update(`${file}\0${stat.size}\0${stat.mtimeMs}`).digest("hex");
  const was = known.get(key);
  if (was === "not alac" || (was && Date.now() - was.failed < RETRY_MS)) return null;
  const out = path.join(dir, `${key}.flac`);
  if (!decoding.has(key)) {
    // Registered before the first await: a second request arriving meanwhile shares this job, never
    // starts its own ffmpeg on the same .part file (test: two requests at once).
    const job = (async () => {
      try {
        if (Date.now() - (touched.get(key) ?? 0) < TOUCH_MS) await fs.access(out);
        else {
          await fs.utimes(out, new Date(), new Date()); // there, and now the most recently played
          touched.set(key, Date.now());
        }
        return out;
      } catch {}
      if (!(await isAlac(file))) {
        known.set(key, "not alac");
        return null;
      }
      await fs.mkdir(dir, { recursive: true });
      const started = Date.now();
      await decode(file, out);
      console.log(`[alac] decoded ${path.basename(file)} in ${Date.now() - started} ms`);
      await prune(dir, out);
      return out;
    })();
    job.then(() => decoding.delete(key), (error) => {
      decoding.delete(key);
      known.set(key, { failed: Date.now() }); // not tried again on every seek; a changed file has a new key
      console.error(`[alac] ${path.basename(file)}: ${error.message}`);
    });
    decoding.set(key, job);
  }
  return decoding.get(key).catch(() => null); // failed: Chromium gets the file itself, as before
}

// A file, whole or the byte range asked for: what Chromium's player needs to load and seek.
async function serve(file, type, rangeHeader) {
  const { size } = await fs.stat(file);
  let start = 0, end = size - 1, status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader || "");
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    }
    status = 206;
  }
  const headers = { "content-type": type, "content-length": String(end - start + 1), "accept-ranges": "bytes" };
  if (status === 206) headers["content-range"] = `bytes ${start}-${end}/${size}`;
  // Opened before answering, so an unreadable file is a 500 here, not a body that breaks off.
  const body = size ? Readable.toWeb((await fs.open(file)).createReadStream({ start, end })) : null;
  return new Response(body, { status, headers });
}

// What a file:// request gets: `dir` is the decode cache, `passThrough` the default loader.
async function answer(request, dir, passThrough) {
  let file;
  try {
    file = fileURLToPath(request.url);
  } catch {
    return passThrough();
  }
  const type = MEDIA_TYPES[path.extname(file).toLowerCase()];
  if (!type) return passThrough();
  const range = request.headers.get("range");
  try {
    const flac = range && MP4.test(file) ? await playable(file, dir) : null;
    return await (flac ? serve(flac, "audio/flac", range) : serve(file, type, range));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`[alac] ${path.basename(file)}: ${error.message}`);
    return new Response(null, { status: error.code === "ENOENT" ? 404 : 500 });
  }
}

function installAlac() {
  const { app, net, protocol } = require("electron");
  const dir = path.join(app.getPath("userData"), "decoded");
  protocol.handle("file", (request) => answer(request, dir, () => net.fetch(request, { bypassCustomProtocolHandlers: true })));
}

module.exports = { installAlac, answer, playable, serve, KEEP_BYTES };
