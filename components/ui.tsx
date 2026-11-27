"use client";
import { useEffect, useState } from "react";
import type { ClientLocale } from "@/lib/types";

export type LocaleWithClips = ClientLocale & { clips: { key: string; text: string }[] };

export function useLocale(lang: string | null) {
  const [locale, setLocale] = useState<LocaleWithClips | null>(null);
  useEffect(() => {
    if (!lang) return;
    let live = true;
    fetch(`/api/locales/${lang}`)
      .then((r) => r.json())
      .then((l) => live && setLocale(l));
    return () => {
      live = false;
    };
  }, [lang]);
  return locale && locale.meta.code === lang ? locale : null;
}

export function MicButton({
  listening,
  onClick,
  label,
  disabled,
}: {
  listening: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={`relative flex h-56 w-56 items-center justify-center rounded-full text-8xl shadow-xl transition active:scale-95 disabled:opacity-40 sm:h-64 sm:w-64 ${
        listening ? "bg-red-600 text-white" : "bg-teal-700 text-white hover:bg-teal-800"
      }`}
    >
      {listening && <span className="absolute inset-0 animate-ping rounded-full bg-red-500 opacity-30" />}
      <span aria-hidden>{listening ? "■" : "🎤"}</span>
    </button>
  );
}

export function TickCross({ onYes, onNo, yes, no }: { onYes: () => void; onNo: () => void; yes: string; no: string }) {
  return (
    <div className="flex gap-6">
      <button
        onClick={onYes}
        aria-label={yes}
        className="flex h-36 w-36 flex-col items-center justify-center rounded-3xl bg-green-600 text-6xl text-white shadow-lg active:scale-95 sm:h-44 sm:w-44"
      >
        ✓<span className="mt-1 text-xl">{yes}</span>
      </button>
      <button
        onClick={onNo}
        aria-label={no}
        className="flex h-36 w-36 flex-col items-center justify-center rounded-3xl bg-red-600 text-6xl text-white shadow-lg active:scale-95 sm:h-44 sm:w-44"
      >
        ✗<span className="mt-1 text-xl">{no}</span>
      </button>
    </div>
  );
}

export function NoVoiceNote({ show, language }: { show: boolean; language: string }) {
  if (!show) return null;
  return (
    <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
      This computer has no {language} voice, so some speech is shown as text only. Record the voice clips at{" "}
      <a className="underline" href="/record">/record</a>, or open this page in Chrome on Android.
    </p>
  );
}

export function SafetyNote() {
  return (
    <p className="text-xs text-slate-500">
      SwaVox does not diagnose or prescribe. It only records, organises and reads back what people said. The doctor decides and signs.
    </p>
  );
}
