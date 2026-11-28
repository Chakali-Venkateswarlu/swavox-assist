// Talks to the SwaVox server (the same one the doctor uses on the web).
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { AnswerKey, ClientLocale, LocaleMeta, Summary, Visit } from "./shared/types";

let base = "";
export const serverUrl = () => base;

export async function loadServer(): Promise<string> {
  base = (await AsyncStorage.getItem("swavox.server")) ?? "";
  return base;
}

export async function saveServer(url: string): Promise<void> {
  let u = url.trim().replace(/\/+$/, "");
  if (u && !/^https?:\/\//.test(u)) u = `http://${u}`;
  base = u;
  await AsyncStorage.setItem("swavox.server", u);
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  if (!base) throw new Error("Server address not set");
  const res = await fetch(base + path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status}: ${(body as { error?: string }).error ?? res.statusText}`);
  return body as T;
}

export type LocaleWithClips = ClientLocale & { clips: { key: string; text: string }[] };

export const api = {
  locales: () => call<LocaleMeta[]>("/api/locales"),
  locale: (lang: string) => call<LocaleWithClips>(`/api/locales/${lang}`),
  clips: (lang: string) => call<Record<string, string>>(`/api/clips?lang=${lang}`),
  analyze: (lang: string, answers: Partial<Record<AnswerKey, { text: string }>>) =>
    call<Summary>("/api/intake/analyze", { method: "POST", body: JSON.stringify({ lang, answers }) }),
  createVisit: (lang: string, answers: Partial<Record<AnswerKey, { text: string; confidence?: number }>>) =>
    call<Visit>("/api/visits", { method: "POST", body: JSON.stringify({ lang, answers }) }),
  visit: (id: string) => call<Visit>(`/api/visits/${id}`),
  verify: (id: string) => call<{ valid: boolean }>(`/api/visits/${id}/verify`),
};

export const clipUrl = (lang: string, file: string) => `${base}/api/clips/${lang}/${file}`;
