import React, { useCallback, useEffect, useLayoutEffect } from "react";
import { canSetMediaVolume, rampMediaVolume } from "../../components/slideshow/clipAudio";

type VolumeRamp = { phase: "in" | "out"; active: boolean; cancel: () => void };

function cancelRamp(ramps: Map<HTMLVideoElement, VolumeRamp>, element: HTMLVideoElement) {
  ramps.get(element)?.cancel();
  ramps.delete(element);
}

function startRamp(
  ramps: Map<HTMLVideoElement, VolumeRamp>,
  element: HTMLVideoElement,
  phase: VolumeRamp["phase"],
  to: number,
  fadeMs: number,
) {
  cancelRamp(ramps, element);
  const entry = { phase, active: true, cancel: () => {} };
  ramps.set(element, entry);
  entry.cancel = rampMediaVolume(element, to, fadeMs, () => {
    entry.active = false;
    if (phase === "out") element.pause();
  });
}

function setIncomingVolume(
  ramps: Map<HTMLVideoElement, VolumeRamp>,
  element: HTMLVideoElement,
  rampSound: boolean,
  revealed: boolean,
  volume: number,
  fadeMs: number,
) {
  // Keep an unrevealed clip silent. After the first ramp the volume slider
  // should act immediately without scheduling another fade.
  const ramp = ramps.get(element);
  if (!rampSound || !revealed) {
    cancelRamp(ramps, element);
    element.volume = rampSound ? 0 : volume;
  } else if (ramp?.phase === "in" && !ramp.active) {
    element.volume = volume;
  } else {
    startRamp(ramps, element, "in", volume, fadeMs);
  }
}

type ClipPlaybackOptions = {
  mountedKey: string | null;
  revealed: boolean;
  isPaused: boolean;
  playClips: boolean;
  clipMuted: boolean;
  setClipMuted: (muted: boolean) => void;
  clipVolume: number;
  fadeMs: number;
};

export function useClipPlayback({
  mountedKey,
  revealed,
  isPaused,
  playClips,
  clipMuted,
  setClipMuted,
  clipVolume,
  fadeMs,
}: ClipPlaybackOptions) {
  const topKeyRef = React.useRef(mountedKey);
  useLayoutEffect(() => {
    topKeyRef.current = mountedKey;
  }, [mountedKey]);

  const effectiveClipMuted = clipMuted || !playClips;
  // A storage value is not validated the way the URL's is, and a volume outside
  // 0–1 makes the element throw.
  const safeClipVolume = Number.isFinite(clipVolume) ? Math.min(1, Math.max(0, clipVolume)) : 0.5;

  // iOS ignores a page-set volume, so the slider is not offered there and the
  // cross-fade's volume ramp is skipped (it would only delay the pause).
  const [volumeAdjustable] = React.useState(
    () => typeof document === "undefined" || canSetMediaVolume(),
  );
  // A clip is only asked to play while the show is running in a visible
  // document; the playback effect and the first-frame deadline both read this.
  const [documentVisible, setDocumentVisible] = React.useState(true);
  useEffect(() => {
    const sync = () => setDocumentVisible(document.visibilityState === "visible");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  // The slide whose unmuted autoplay the browser refused. The clip plays on
  // muted, and this is what remembers that the mute was the browser's and not
  // the reader's: the next gesture anywhere on the page — the only thing that
  // can permit sound — takes it off again. It used to be written to the
  // element and nowhere else, so the setting said sound and the clip stayed
  // silent until the reader toggled Mute twice.
  const [soundBlockedKey, setSoundBlockedKey] = React.useState<string | null>(null);
  const videoElementsRef = React.useRef(new Map<string, HTMLVideoElement>());
  const registerVideoElement = useCallback((key: string, element: HTMLVideoElement | null) => {
    if (element) {
      videoElementsRef.current.set(key, element);
      return;
    }
    const removed = videoElementsRef.current.get(key);
    videoElementsRef.current.delete(key);
    // Defer disposal through a possible Strict Mode ref replay. A detached
    // preload="auto" element can otherwise keep buffering until collection.
    queueMicrotask(() => {
      if (removed && videoElementsRef.current.get(key) !== removed) {
        // A browser refusal belongs to this element, even if a later
        // showing of the same clip has the same slide key.
        setSoundBlockedKey((blocked) => (blocked === key ? null : blocked));
        cancelRamp(clipRampsRef.current, removed);
        removed.removeAttribute("src");
        removed.load();
      }
    });
  }, []);
  // A deliberate mute supersedes any earlier refusal by the browser.
  if (effectiveClipMuted && soundBlockedKey !== null) setSoundBlockedKey(null);
  const soundBlocked =
    !effectiveClipMuted && soundBlockedKey !== null && soundBlockedKey === mountedKey;
  const playingClipRef = React.useRef<Promise<void> | null>(null);
  const playClipElement = useCallback((key: string, element: HTMLVideoElement) => {
    const request = element.play();
    playingClipRef.current = request;
    request.catch((error: unknown) => {
      if (
        playingClipRef.current !== request ||
        videoElementsRef.current.get(key) !== element ||
        topKeyRef.current !== key
      )
        return;
      // An unmuted autoplay without a gesture — a reload or a kiosk restart
      // after the reader unmuted — is refused. Play it muted rather than leave
      // it on its first frame. Anything else is the clip failing, which its
      // error handler shows as the poster.
      if (error instanceof Error && error.name === "NotAllowedError" && !element.muted) {
        element.muted = true;
        setSoundBlockedKey(key);
        element.play().catch(() => {});
      }
    });
  }, []);
  // Volume ramps in flight, by element. An outgoing clip fades out across the
  // cross-fade and an incoming one stays silent until its layer is revealed,
  // then fades in — only with sound on, and only where a volume can be set.
  const clipRampsRef = React.useRef(new Map<HTMLVideoElement, VolumeRamp>());
  useEffect(() => {
    const ramps = clipRampsRef.current;
    return () => {
      for (const ramp of ramps.values()) ramp.cancel();
      ramps.clear();
    };
  }, []);
  const clipShouldPlay = !isPaused && documentVisible;
  useEffect(() => {
    const ramps = clipRampsRef.current;
    const rampSound = !effectiveClipMuted && volumeAdjustable;
    for (const [key, element] of videoElementsRef.current) {
      const ramp = ramps.get(element);
      if (key !== mountedKey) {
        // The outgoing clip. With sound it fades out under the cross-fade and
        // pauses at the end; silent, it pauses as the cross-fade starts.
        if (clipShouldPlay && rampSound && !element.paused) {
          if (ramp?.phase !== "out") startRamp(ramps, element, "out", 0, fadeMs);
        } else {
          cancelRamp(ramps, element);
          element.pause();
        }
        continue;
      }
      setIncomingVolume(ramps, element, rampSound, revealed, safeClipVolume, fadeMs);
    }
  }, [
    mountedKey,
    revealed,
    clipShouldPlay,
    safeClipVolume,
    effectiveClipMuted,
    volumeAdjustable,
    fadeMs,
  ]);

  // iOS needs play() to fetch the first frame. Changing volume or revealing
  // that frame should never ask the browser to start playback again.
  useEffect(() => {
    playingClipRef.current = null;
    if (!mountedKey) return;
    const element = videoElementsRef.current.get(mountedKey);
    if (!element) return;
    if (clipShouldPlay) playClipElement(mountedKey, element);
    else element.pause();
  }, [mountedKey, clipShouldPlay, playClipElement]);

  // Take the browser's mute off again. Called from inside a gesture, which is
  // what makes the unmuted play() permissible.
  const restoreClipSound = useCallback(() => {
    setSoundBlockedKey(null);
    const key = topKeyRef.current;
    if (!key) return;
    const element = videoElementsRef.current.get(key);
    if (!element) return;
    element.muted = false;
    if (clipShouldPlay) playClipElement(key, element);
  }, [clipShouldPlay, playClipElement]);
  useEffect(() => {
    if (!soundBlocked) return;
    const onGesture = (event: Event) => {
      // The chip is a gesture too, and answers for itself.
      if (event.target instanceof Element && event.target.closest("[data-clip-chip]")) return;
      restoreClipSound();
    };
    const gestures = ["pointerup", "keydown", "click"] as const;
    for (const type of gestures) window.addEventListener(type, onGesture, true);
    return () => {
      for (const type of gestures) window.removeEventListener(type, onGesture, true);
    };
  }, [soundBlocked, restoreClipSound]);
  // Mute, from the chip, the M key or the toolbar. Where the browser forced
  // the mute, the press asks for the sound the setting already promises.
  // Unmuting also writes the element here, inside the gesture, rather than
  // waiting for the render that follows it.
  const toggleClipSound = useCallback(() => {
    if (!playClips) return;
    if (soundBlocked && !clipMuted) {
      restoreClipSound();
      return;
    }
    if (clipMuted) {
      const top = topKeyRef.current ? videoElementsRef.current.get(topKeyRef.current) : undefined;
      if (top) top.muted = false;
    }
    setClipMuted(!clipMuted);
  }, [playClips, soundBlocked, clipMuted, restoreClipSound, setClipMuted]);

  return {
    registerVideoElement,
    clipShouldPlay,
    effectiveClipMuted,
    soundBlocked,
    volumeAdjustable,
    toggleClipSound,
  };
}
