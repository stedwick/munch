const SOUND_PATHS = {
  "orchard-loop": "cdn/value.3ba145fa67f7bca8a80f64560be70c7e4c43e09c56e83a2422f6e7a9f794dc6b.mp3",
  "player-bite": "cdn/value.62ff8fe710b780c1403ad74ac98f8593acffa06c3de3e8a895f44ba228510190.mp3",
  "player-bite-alt": "cdn/value.fea0ecdfed5347d9926cd0ca832f4e8ccf7fc60e5f79c4f5f22972f8098c76f6.mp3",
  "computer-bite": "cdn/value.788ba3814ea781e53f3d307ee99d4353d1e30e85ee4c0c3f2a83cd615483e730.mp3",
  "computer-bite-alt": "cdn/value.9dad13de128388833d415829e5f3ce4d123f7b0890f11310132b25ff4c6646bf.mp3",
  "poison-bite": "cdn/value.37300106bb0ef2fe09e2bb72926e6fa71f29569e6fe3e7af29cc172387d04a08.mp3",
  "board-fire": "cdn/value.0762bd47a66be842b30c9fd9a1a81643f9d9e79a24afdf1f4ba4d2277cf8c551.mp3",
  "bite-rustle": "cdn/value.44b3a4aa6687233102886f3a54e808a21b3882f6f2f96137a11298b999582fa1.mp3",
  "win": "cdn/value.623cee4383c5d596dab64712e4e4249c711a247bdc9bc5dfeb6a2ba39a8cde55.mp3",
  "loss": "cdn/value.e37fd10ac6a7a37e42198e861244f0374b1cb763142825386e2ef9a72ed26693.mp3",
  "victory-fireworks-finale": "cdn/value.abf640eb9a25836d6cfbec7db23268e3898bd87fcacf5f268aa8dc19adff5945.mp3",
};

const CUES = {
  human: ["player-bite", "player-bite-alt"],
  computer: ["computer-bite", "computer-bite-alt"],
  poison: ["poison-bite"],
  fire: ["board-fire"],
  won: ["win"],
  lost: ["loss"],
};

const MUSIC_VOLUME = 0.5;

export function createOrchardAudio() {
  const loads = new Map();
  const playing = new Set();
  const nextTake = { human: 0, computer: 0 };
  let context = null;
  let enabled = false;
  let session = 0;
  let round = 0;
  let musicPos = 0;
  let music = null;

  function load(name) {
    const path = SOUND_PATHS[name];
    if (!path || !context) return Promise.resolve(null);
    if (!loads.has(name)) {
      loads.set(
        name,
        files
          .bytes(path)
          .then((bytes) => {
            const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            return context.decodeAudioData(copy);
          })
          .catch(() => {
            loads.delete(name);
            return null;
          }),
      );
    }
    return loads.get(name);
  }

  function startMusic(buffer) {
    const source = context.createBufferSource();
    const gain = context.createGain();
    const now = context.currentTime;
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain).connect(context.destination);
    gain.gain.setValueAtTime(0, now);
    gain.gain.setTargetAtTime(MUSIC_VOLUME, now, 0.04);
    source.start(now, musicPos);
    music = { source, gain, began: now, duration: buffer.duration };
  }

  function pauseMusic() {
    if (!music || !context) return;
    const now = context.currentTime;
    musicPos = (musicPos + now - music.began) % music.duration;
    music.gain.gain.cancelScheduledValues(now);
    music.gain.gain.setTargetAtTime(0, now, 0.015);
    music.source.stop(now + 0.08);
    music = null;
  }

  function cancelEffects() {
    round += 1;
    for (const s of playing) {
      try { s.stop(); } catch {}
    }
    playing.clear();
  }

  function toggle() {
    if (enabled) {
      enabled = false;
      session += 1;
      cancelEffects();
      pauseMusic();
      return false;
    }
    if (typeof AudioContext === "undefined") return false;
    context ??= new AudioContext();
    enabled = true;
    const curSession = ++session;
    context.resume().catch(() => {});
    load("orchard-loop").then((buf) => {
      if (buf && enabled && session === curSession) startMusic(buf);
    });
    for (const name of Object.keys(SOUND_PATHS)) {
      if (name !== "orchard-loop") void load(name);
    }
    return true;
  }

  function play(cue, count = 1) {
    const takes = CUES[cue];
    if (!enabled || !takes || !context) return;
    const take = nextTake[cue] ?? 0;
    if (takes.length > 1) nextTake[cue] = (take + 1) % takes.length;
    const curRound = round;

    function fire(name, delay = 0) {
      load(name).then((buf) => {
        if (!buf || !enabled || round !== curRound) return;
        const src = context.createBufferSource();
        src.buffer = buf;
        src.connect(context.destination);
        playing.add(src);
        src.addEventListener("ended", () => playing.delete(src), { once: true });
        src.start(context.currentTime + delay);
      });
    }

    fire(takes[take]);
    if (cue === "won") fire("victory-fireworks-finale");
    if (takes.length > 1 && count >= 7) fire("bite-rustle", 0.035);
  }

  return {
    toggle,
    play,
    reset: cancelEffects,
    isEnabled: () => enabled,
  };
}
