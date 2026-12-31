// Keeping a pause that arrives while a track is still starting.
//
// webamp's play() waits for the audio element's, ignores how that ended, and
// then says it is playing. A pause (or a stop) in between makes the element
// give up starting, so webamp ends up saying Playing over a silent, paused
// player. webamp has no hook for it, but it only carries on once the element's
// promise settles: for a start that was called off, it never does.

const never = () => new Promise(() => {});

function holdPauses(audio) {
  const play = audio.play;
  audio.play = () =>
    play.call(audio).then(
      // Started, but paused before anyone was told.
      () => (audio.paused ? never() : undefined),
      (error) => {
        // Called off by a pause, or by another track being loaded, whose own
        // start is what counts. Any other failure is webamp's to handle.
        if (error?.name === "AbortError") return never();
        throw error;
      },
    );
}

module.exports = { holdPauses };
