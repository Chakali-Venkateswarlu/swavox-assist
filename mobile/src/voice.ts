// Voice on the phone, no API keys:
//  - Listening: Android's speech recognizer (Google), which supports te-IN / hi-IN / en-IN.
//    The audio is also saved, so the patient hears their own words in the read-back.
//  - Speaking: the team's recorded clips from the server; otherwise the phone's
//    text-to-speech voice for that language (Google TTS has Telugu and Hindi).
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import * as Speech from "expo-speech";
import { ExpoSpeechRecognitionModule as Rec } from "expo-speech-recognition";
import { clipUrl } from "./api";
import type { Seg } from "./shared/rx";

let token = 0;
let player: AudioPlayer | null = null;

export function stopSpeaking() {
  token++;
  player?.remove();
  player = null;
  Speech.stop();
}

function playUri(uri: string, t: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (t !== token) return resolve(true);
    const p = createAudioPlayer(uri);
    player = p;
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      sub.remove();
      clearTimeout(loadTimer);
      clearTimeout(maxTimer);
      p.remove();
      if (player === p) player = null;
      resolve(ok);
    };
    const sub = p.addListener("playbackStatusUpdate", (s) => {
      if (s.didJustFinish) finish(true);
    });
    // Not loaded after 6 s: treat as missing so the caller can fall back to TTS.
    const loadTimer = setTimeout(() => !p.isLoaded && finish(false), 6000);
    const maxTimer = setTimeout(() => finish(true), 30000);
    p.play();
  });
}

const voiceCache: Record<string, Promise<boolean>> = {};
export function hasVoice(lang: string): Promise<boolean> {
  voiceCache[lang] ??= Speech.getAvailableVoicesAsync()
    .then((vs) => vs.some((v) => v.language.toLowerCase().replace("_", "-").startsWith(lang)))
    .catch(() => false);
  return voiceCache[lang];
}

function say(text: string, lang: string, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (t !== token) return resolve();
    Speech.speak(text, { language: `${lang}-IN`, rate: 0.9, onDone: resolve, onStopped: resolve, onError: () => resolve() });
  });
}

/** Speak segments in order. Returns the segments that could not be voiced (show them as text). */
export async function speak(segs: Seg[], clips: Record<string, string>): Promise<Seg[]> {
  stopSpeaking();
  const t = token;
  const missed: Seg[] = [];
  for (const s of segs) {
    if (t !== token) break;
    if (s.audioUrl && (await playUri(s.audioUrl, t))) continue;
    if (s.clip && clips[s.clip] && (await playUri(clipUrl(s.lang, clips[s.clip]), t))) continue;
    if (await hasVoice(s.lang)) await say(s.text, s.lang, t);
    else missed.push(s);
  }
  return missed;
}

export type Heard = { text: string; confidence?: number; audioUri?: string };
export type Listening = { result: Promise<Heard>; stop: () => void };

/** Listen once. Rejects with a code: "no-speech", "not-allowed", "language-not-supported", … */
export function listen(speechCode: string, onInterim?: (t: string) => void): Listening {
  let finalText = "";
  let confidence: number | undefined;
  let uri: string | undefined;
  let error: string | undefined;
  const subs: { remove: () => void }[] = [];
  const result = new Promise<Heard>((resolve, reject) => {
    subs.push(
      Rec.addListener("result", (e) => {
        const r = e.results[0];
        if (!r) return;
        onInterim?.(r.transcript);
        if (e.isFinal) {
          finalText = r.transcript;
          confidence = r.confidence >= 0 ? r.confidence : undefined;
        }
      }),
      Rec.addListener("error", (e) => {
        error = e.error;
      }),
      Rec.addListener("audioend", (e) => {
        if (e.uri) uri = e.uri;
      }),
      Rec.addListener("end", () => {
        // audioend can arrive just after end; give it a moment.
        setTimeout(() => {
          subs.forEach((s) => s.remove());
          if (error && error !== "no-speech") return reject(new Error(error));
          if (!finalText.trim()) return reject(new Error("no-speech"));
          resolve({ text: finalText.trim(), confidence, audioUri: uri });
        }, 300);
      }),
    );
    Rec.requestPermissionsAsync().then((p) => {
      if (!p.granted) {
        subs.forEach((s) => s.remove());
        return reject(new Error("not-allowed"));
      }
      Rec.start({ lang: speechCode, interimResults: true, continuous: false, recordingOptions: { persist: true } });
    }, reject);
  });
  return { result, stop: () => Rec.stop() };
}

export function listenErrorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
      return "Microphone permission is off. Allow it in the phone's Settings for SwaVox.";
    case "language-not-supported":
      return "This phone's speech service has no support for this language. Install Google app / Speech Services.";
    case "network":
      return "Speech recognition needs internet on this phone.";
    case "audio-capture":
      return "Microphone not available.";
    case "service-not-allowed":
      return "Speech recognition is not available on this phone. Install the Google app.";
    default:
      return "";
  }
}
