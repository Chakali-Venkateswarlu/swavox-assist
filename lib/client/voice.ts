// Voice in/out with zero API keys:
//  - Listening: the browser's speech recognition (Chrome/Edge), while also recording the
//    mic so the patient's own words can be played back during the read-back.
//  - Speaking: a recorded clip from public/audio/<lang>/ if one exists, otherwise the
//    browser's speech synthesis if it has a voice for that language.
import type { Seg } from "../rx";

/* ---------------- speaking ---------------- */

const manifests: Record<string, Promise<Record<string, string>>> = {};
export function clipsFor(lang: string) {
  manifests[lang] ??= fetch(`/api/clips?lang=${lang}`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return manifests[lang];
}
export function refreshClips(lang: string) {
  delete manifests[lang];
  return clipsFor(lang);
}

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null;
function getVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve([]);
  voicesReady ??= new Promise((resolve) => {
    const v = speechSynthesis.getVoices();
    if (v.length) return resolve(v);
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
  return voicesReady;
}

export async function voiceFor(lang: string): Promise<SpeechSynthesisVoice | null> {
  const voices = await getVoices();
  const want = lang.toLowerCase();
  return (
    voices.find((v) => v.lang.toLowerCase().replace("_", "-") === `${want}-in`) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(want)) ??
    null
  );
}

let currentAudio: HTMLAudioElement | null = null;
let speakToken = 0;

export function stopSpeaking() {
  speakToken++;
  currentAudio?.pause();
  currentAudio = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel();
}

function playUrl(url: string, token: number): Promise<void> {
  return new Promise((resolve) => {
    if (token !== speakToken) return resolve();
    const a = new Audio(url);
    currentAudio = a;
    a.onended = a.onerror = () => resolve();
    a.play().catch(() => resolve());
  });
}

function synth(text: string, voice: SpeechSynthesisVoice, token: number): Promise<void> {
  return new Promise((resolve) => {
    if (token !== speakToken) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.9; // slow and clear
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

/**
 * Speaks the segments in order. Returns the segments that could not be spoken
 * (no clip and no browser voice), so the UI can say so instead of failing silently.
 */
export async function speak(segs: Seg[]): Promise<Seg[]> {
  stopSpeaking();
  const token = speakToken;
  const missed: Seg[] = [];
  for (const s of segs) {
    if (token !== speakToken) break;
    if (s.audioUrl) {
      await playUrl(s.audioUrl, token);
      continue;
    }
    const clips = s.clip ? await clipsFor(s.lang) : {};
    if (s.clip && clips[s.clip]) {
      await playUrl(`/api/clips/${s.lang}/${clips[s.clip]}`, token);
      continue;
    }
    const voice = await voiceFor(s.lang);
    if (voice) await synth(s.text, voice, token);
    else missed.push(s);
  }
  return missed;
}

/* ---------------- listening ---------------- */

export interface Heard {
  text: string;
  confidence: number;
  audioUrl?: string;
}

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export function recognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface Listening {
  result: Promise<Heard>;
  stop(): void;
}

/** Listen once. Resolves with what was heard; rejects with an error code ("no-speech", "not-allowed", "unsupported", …). */
export function listen(speechCode: string, onInterim?: (text: string) => void, recordAudio = true): Listening {
  const w = window as unknown as Record<string, new () => Recognition>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return { result: Promise.reject(new Error("unsupported")), stop() {} };

  stopSpeaking();
  const rec = new Ctor();
  rec.lang = speechCode;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let finalText = "";
  let confidence = 0;
  let error: string | null = null;
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  const chunks: Blob[] = [];

  const result = new Promise<Heard>((resolve, reject) => {
    const finish = () => {
      const done = (audioUrl?: string) => {
        stream?.getTracks().forEach((t) => t.stop());
        if (error && error !== "no-speech") return reject(new Error(error));
        if (!finalText.trim()) return reject(new Error("no-speech"));
        resolve({ text: finalText.trim(), confidence, audioUrl });
      };
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = () => done(chunks.length ? URL.createObjectURL(new Blob(chunks, { type: recorder!.mimeType })) : undefined);
        recorder.stop();
      } else done();
    };

    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          finalText += r[0].transcript + " ";
          confidence = r[0].confidence;
        } else interim += r[0].transcript;
      }
      onInterim?.((finalText + interim).trim());
    };
    rec.onerror = (e) => {
      error = e.error;
    };
    rec.onend = finish;
  });

  (async () => {
    if (recordAudio && typeof MediaRecorder !== "undefined" && navigator.mediaDevices) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        recorder.start();
      } catch {
        // Recording is a nice-to-have for read-back; recognition still works without it.
      }
    }
    try {
      rec.start();
    } catch {
      rec.onend?.();
    }
  })();

  return { result, stop: () => rec.stop() };
}

/** Human-readable reason for a listening failure. */
export function listenErrorMessage(code: string): string {
  switch (code) {
    case "unsupported":
      return "This browser has no speech recognition. Please use Chrome or Edge, or switch on Demo mode.";
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was blocked. Allow the microphone in the address bar and try again.";
    case "network":
      return "Speech recognition needs an internet connection (Chrome sends audio to Google's speech service).";
    case "audio-capture":
      return "No microphone was found.";
    default:
      return "";
  }
}
