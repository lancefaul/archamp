// An embedded archamp: another app runs its own copy, hidden, and draws the player itself. Started with
// `--instance=<name>` (lowercase letters and digits, from a letter), that copy keeps apart from the
// archamp you run yourself: its own settings folder (and with it its own single-instance lock), its
// own MPRIS name (org.mpris.MediaPlayer2.archamp.<name>), and no window, tray icon, launcher, window
// rules or window switches over MPRIS. MPRIS clients see the embedding app: `--embedder=<desktop entry
// basename>` (default: the instance name) names it.
const NAME = /^[a-z][a-z0-9]{0,31}$/;
const ENTRY = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const arg = (flag) => {
  const found = process.argv.find((argument) => argument.startsWith(`${flag}=`));
  return found == null ? null : found.slice(flag.length + 1);
};

const asked = arg("--instance");
const name = asked != null && NAME.test(asked) ? asked : null;
const embedderAsked = arg("--embedder");
// Only for an embedded copy: your own archamp is always archamp.
const embedder = name && embedderAsked != null && ENTRY.test(embedderAsked) ? embedderAsked : name;
// What MPRIS clients show: the entry's last part, capitalised ("player" → "Player").
const identity = embedder ? embedder.split(".").pop().replace(/^./, (c) => c.toUpperCase()) : "archamp";

module.exports = {
  name,
  embedded: name != null,
  /** --instance was given but isn't a valid name: main.js stops rather than run as your own archamp. */
  invalid: asked != null && name == null,
  embedder,
  identity,
  /** The MPRIS bus name: archamp's own, or the instance's beside it. */
  busName: name ? `org.mpris.MediaPlayer2.archamp.${name}` : "org.mpris.MediaPlayer2.archamp",
};
