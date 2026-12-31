// What archamp plays, in one place: the file dialogs, the playlist's "Add file", the folder walk and
// MPRIS offer AUDIO_EXTENSIONS; alac.js serves every MEDIA_TYPES file itself, with byte ranges. Only an
// offer: a file chosen under "All files" is a deliberate choice, and Chromium plays more than the list
// (.m4b and .mp4 among them), so those are served too.
const OFFERED = {
  ".mp3": "audio/mpeg", ".flac": "audio/flac", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg",
  ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".aif": "audio/aiff", ".aiff": "audio/aiff",
};
const AUDIO_EXTENSIONS = Object.keys(OFFERED);
const MEDIA_TYPES = { ...OFFERED, ".m4b": "audio/mp4", ".mp4": "audio/mp4", ".webm": "audio/webm", ".weba": "audio/webm" };

module.exports = { AUDIO_EXTENSIONS, MEDIA_TYPES };
