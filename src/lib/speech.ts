"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// Minimal Web Speech API types (not in TypeScript's DOM lib).
type SpeechAlt = { transcript: string };
type SpeechResult = { isFinal: boolean; 0: SpeechAlt; length: number };
type SpeechEvent = { resultIndex: number; results: { length: number; [i: number]: SpeechResult } };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechSupported = () => ctor() !== null;

export const VOICE_LANGS = [
  { value: "en", label: "English", short: "EN" },
  { value: "ta-IN", label: "தமிழ்", short: "த" },
] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number]["value"];
const LANG_KEY = "pad-voice-lang";

export function storedVoiceLang(): VoiceLang {
  try {
    return localStorage.getItem(LANG_KEY) === "ta-IN" ? "ta-IN" : "en";
  } catch {
    return "en";
  }
}
export function storeVoiceLang(l: VoiceLang) {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {}
}

/** "en" follows the browser's English variant (en-GB, en-IN…) so local accents are understood. */
function bcp47(l: VoiceLang) {
  if (l !== "en") return l;
  const nav = typeof navigator !== "undefined" ? navigator.language : "en-GB";
  return nav.toLowerCase().startsWith("en") ? nav : "en-GB";
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access is off. Allow it in your browser's site settings.",
  "service-not-allowed": "Voice input isn't allowed here. Check your browser's settings.",
  "no-speech": "Didn't hear anything. Tap the mic and try again.",
  "audio-capture": "No microphone found.",
  network: "Voice input needs an internet connection.",
  "language-not-supported": "This language isn't supported for voice input in this browser.",
};

/**
 * One utterance of speech-to-text. `interim` updates while speaking; `onFinal`
 * gets the whole transcript once the person stops.
 */
export function useSpeech(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const cb = useRef(onFinal);
  cb.current = onFinal;

  useEffect(() => () => rec.current?.abort(), []);

  const start = useCallback((lang: VoiceLang) => {
    const C = ctor();
    if (!C) {
      setError("Voice input isn't supported in this browser. Try Chrome, Edge or Safari.");
      return;
    }
    rec.current?.abort();
    const r = new C();
    r.lang = bcp47(lang);
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let finalText = "";
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) finalText += res[0].transcript;
        else live += res[0].transcript;
      }
      setInterim((finalText + live).trim());
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setError(ERRORS[e.error] ?? "Voice input stopped. Try again.");
    };
    r.onend = () => {
      setListening(false);
      setInterim("");
      rec.current = null;
      const t = finalText.trim();
      if (t) cb.current(t);
    };
    setError(null);
    setInterim("");
    try {
      r.start();
      rec.current = r;
      setListening(true);
    } catch {
      setError("Couldn't start voice input. Tap the mic to try again.");
    }
  }, []);

  const stop = useCallback(() => rec.current?.stop(), []);
  return { listening, interim, error, start, stop };
}
