"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SOUND_KEY = "orders-sound";
type AudioContextCtor = typeof AudioContext;

function readSoundPref(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeSoundPref(enabled: boolean) {
  try {
    window.localStorage.setItem(SOUND_KEY, enabled ? "on" : "off");
  } catch {
    // Storage bloqueado: la preferencia vale sólo para esta sesión.
  }
}

/**
 * Campana Web Audio para avisar pedidos entrantes sin depender de archivos externos.
 * Desbloquea el AudioContext en el primer toque y persiste la preferencia en localStorage.
 */
export function useOrderChime() {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundRef = useRef(soundEnabled);

  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSoundEnabled(readSoundPref());
  }, []);

  const ensureAudio = useCallback(() => {
    if (typeof window === "undefined") return null;
    if (!audioCtxRef.current) {
      const Ctor: AudioContextCtor | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
      if (!Ctor) return null;
      audioCtxRef.current = new Ctor();
    }
    if (audioCtxRef.current.state === "running") {
      setAudioUnlocked(true);
    } else if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current
        .resume()
        .then(() => {
          if (audioCtxRef.current?.state === "running") setAudioUnlocked(true);
        })
        .catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  useEffect(() => {
    const unlock = () => ensureAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [ensureAudio]);

  useEffect(
    () => () => {
      void audioCtxRef.current?.close().catch(() => {});
    },
    [],
  );

  const playChime = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== "running") return;
    const tones = [880, 1320];
    const duration = 0.12;
    const start = ctx.currentTime + 0.02;
    tones.forEach((freq, i) => {
      const t0 = start + i * (duration + 0.04);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    });
  }, []);

  const toggleSound = () => {
    const next = !soundEnabled;
    ensureAudio();
    setSoundEnabled(next);
    writeSoundPref(next);
    if (next) setTimeout(playChime, 60);
  };

  const unlockAudio = useCallback(() => {
    ensureAudio();
    setTimeout(playChime, 60);
  }, [ensureAudio, playChime]);

  const playIfEnabled = useCallback(() => {
    if (soundRef.current) playChime();
  }, [playChime]);

  return {
    soundEnabled,
    needsAudioUnlock: soundEnabled && !audioUnlocked,
    toggleSound,
    unlockAudio,
    playIfEnabled,
  };
}
