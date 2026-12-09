/**
 * One background-music playlist, built on two audio elements so a track can
 * crossfade into the next. Everything outside `setTracks` only changes volume
 * or play state, so award, phase and mode changes never restart the track.
 */

const FADE_MS = 800;
const FADE_STEP = 40;

/** The saved playlist, falling back to the single legacy track if there is one. */
export function musicTracks(settings) {
  const list = Array.isArray(settings?.playlist) ? settings.playlist : [];
  const cleaned = list
    .filter((track) => track && typeof track.url === "string" && track.url.trim())
    .map((track, i) => ({
      id: track.id || `track-${i}`,
      title: (track.title || "").trim() || `Track ${i + 1}`,
      url: track.url.trim(),
    }));
  if (cleaned.length) return cleaned;

  const legacy = (settings?.bgm_url || "").trim();
  return legacy ? [{ id: "legacy", title: "Show music", url: legacy }] : [];
}

export function createMusicPlayer({ onState } = {}) {
  const slots = [new Audio(), new Audio()];
  slots.forEach((slot) => {
    slot.preload = "auto";
  });

  let tracks = [];
  let volume = 0.35;
  let loop = true;
  let shuffle = false;
  let index = 0;
  let active = 0;
  let status = "stopped";
  let fade = null;
  let misses = 0;
  let destroyed = false;

  const current = () => slots[active];
  const spare = () => slots[1 - active];

  const emit = () => {
    if (destroyed) return;
    onState?.({
      status,
      index,
      title: tracks[index]?.title || "",
      total: tracks.length,
    });
  };

  const setLevel = (node, factor = 1) => {
    node.volume = Math.max(0, Math.min(1, volume * factor));
  };

  const clearFade = () => {
    if (!fade) return;
    clearInterval(fade);
    fade = null;
  };

  const load = (node, i) => {
    const track = tracks[i];
    if (!track) return false;
    if (node.__track !== track.url) {
      node.__track = track.url;
      node.src = track.url;
    }
    return true;
  };

  const nextIndex = () => {
    if (!tracks.length) return -1;
    if (tracks.length === 1) return loop ? 0 : -1;
    if (shuffle) {
      let pick = index;
      while (pick === index) pick = Math.floor(Math.random() * tracks.length);
      return pick;
    }
    if (index + 1 < tracks.length) return index + 1;
    return loop ? 0 : -1;
  };

  // The next track is always warm, so the crossfade starts without a stall.
  const preloadNext = () => {
    if (fade) return;
    const next = nextIndex();
    if (next < 0) return;
    if (load(spare(), next)) spare().load?.();
  };

  const start = (i) => {
    if (!load(current(), i)) return;
    index = i;
    setLevel(current());
    const attempt = current().play();
    if (attempt?.catch) attempt.catch(() => {});
    status = "playing";
    misses = 0;
    preloadNext();
    emit();
  };

  const stop = () => {
    clearFade();
    slots.forEach((slot) => {
      slot.pause();
      try {
        slot.currentTime = 0;
      } catch {
        // not loaded yet
      }
    });
    status = "stopped";
    index = 0;
    emit();
  };

  const crossfadeTo = (next) => {
    if (!load(spare(), next)) return;
    clearFade();
    const from = current();
    const to = spare();
    setLevel(to, 0);
    const attempt = to.play();
    if (attempt?.catch) attempt.catch(() => {});
    const started = Date.now();
    fade = setInterval(() => {
      const progress = Math.min(1, (Date.now() - started) / FADE_MS);
      setLevel(to, progress);
      setLevel(from, 1 - progress);
      if (progress < 1) return;
      clearFade();
      from.pause();
      try {
        from.currentTime = 0;
      } catch {
        // ignore
      }
      active = 1 - active;
      index = next;
      setLevel(current());
      status = "playing";
      preloadNext();
      emit();
    }, FADE_STEP);
  };

  const advance = () => {
    const next = nextIndex();
    if (next < 0) {
      stop();
      return;
    }
    crossfadeTo(next);
  };

  slots.forEach((slot) => {
    slot.addEventListener("ended", () => {
      if (slot === current() && !fade) advance();
    });
    slot.addEventListener("error", () => {
      if (destroyed || slot !== current()) return;
      misses += 1;
      if (misses > Math.max(1, tracks.length)) stop();
      else advance();
    });
  });

  return {
    /** A new playlist: keeps playing the same audio if the tracks are unchanged. */
    setTracks(next) {
      const signature = (list) => list.map((track) => track.url).join("|");
      if (signature(next) === signature(tracks)) {
        tracks = next;
        return;
      }
      const wasPlaying = status === "playing";
      tracks = next;
      if (!tracks.length) {
        stop();
        return;
      }
      index = Math.min(index, tracks.length - 1);
      if (wasPlaying) {
        start(index);
        return;
      }
      // Idle or paused: drop back to the top of the new list.
      index = 0;
      status = "stopped";
      slots.forEach((slot) => {
        slot.pause();
        try {
          slot.currentTime = 0;
        } catch {
          // not loaded yet
        }
      });
      emit();
    },

    setVolume(value) {
      volume = Math.max(0, Math.min(1, Number(value) || 0));
      if (!fade) setLevel(current());
    },

    setLoop(value) {
      loop = !!value;
      preloadNext();
    },

    setShuffle(value) {
      shuffle = !!value;
    },

    /** Spends the visitor's click so the browser lets the show start music later. */
    unlock() {
      if (!tracks.length) return false;
      const node = current();
      load(node, index);
      node.muted = true;
      const settle = () => {
        node.pause();
        node.muted = false;
        try {
          node.currentTime = 0;
        } catch {
          // ignore
        }
        status = "stopped";
        emit();
      };
      const attempt = node.play();
      if (attempt?.then) attempt.then(settle).catch(() => {
        node.muted = false;
      });
      else settle();
      return true;
    },

    play() {
      if (!tracks.length || destroyed) return;
      if (status === "playing") return;
      if (status === "paused") {
        setLevel(current());
        const attempt = current().play();
        if (attempt?.catch) attempt.catch(() => {});
        status = "playing";
        preloadNext();
        emit();
        return;
      }
      start(index);
    },

    pause() {
      if (status !== "playing") return;
      clearFade();
      slots.forEach((slot) => slot.pause());
      setLevel(current());
      status = "paused";
      emit();
    },

    stop,

    next: advance,

    destroy() {
      destroyed = true;
      clearFade();
      slots.forEach((slot) => {
        slot.pause();
        slot.removeAttribute("src");
      });
    },
  };
}