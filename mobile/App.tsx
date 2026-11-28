// SwaVox Assist — patient app (Android). Zero reading: one big button, everything spoken.
// Flow: language → consent → speak the problem → follow-up questions → read-back →
// token number → (doctor signs on the web) → prescription spoken in the patient's language.
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { api, loadServer, saveServer, serverUrl, type LocaleWithClips } from "./src/api";
import { buildRxSegments, numberSegs, type Seg } from "./src/shared/rx";
import type { AnswerKey, CoreKey, LocaleMeta, Note, Summary, Visit } from "./src/shared/types";
import { listen, listenErrorMessage, speak, stopSpeaking, type Heard, type Listening } from "./src/voice";

type Step =
  | { name: "loading" }
  | { name: "setup" }
  | { name: "lang" }
  | { name: "consent" }
  | { name: "declined" }
  | { name: "ask"; key: AnswerKey; queue: AnswerKey[] }
  | { name: "readback" }
  | { name: "token"; visit: Visit }
  | { name: "rx"; visit: Visit; valid: boolean };

const ASK_PROMPT: Record<CoreKey, string> = { problem: "askProblem", duration: "askDuration", medicines: "askMedicines", allergies: "askAllergies" };
const isFollowUp = (k: AnswerKey) => k.startsWith("fu.");
const C = { teal: "#0f766e", tealDark: "#115e59", bg: "#f8fafc", ink: "#0f172a", soft: "#475569", red: "#dc2626", green: "#16a34a" };

export default function App() {
  const [step, setStep] = useState<Step>({ name: "loading" });
  const [langs, setLangs] = useState<LocaleMeta[]>([]);
  const [locale, setLocale] = useState<LocaleWithClips | null>(null);
  const [clips, setClips] = useState<Record<string, string>>({});
  const [answers, setAnswers] = useState<Partial<Record<AnswerKey, Heard>>>({});
  const [listening, setListening] = useState<Listening | null>(null);
  const [interim, setInterim] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const spokenFor = useRef("");

  // ---------- startup: find the server ----------
  const connect = useCallback(async () => {
    setError("");
    try {
      setLangs(await api.locales());
      setStep({ name: "lang" });
    } catch (e) {
      setError(`Cannot reach the SwaVox server at ${serverUrl() || "(not set)"}: ${(e as Error).message}`);
      setStep({ name: "setup" });
    }
  }, []);
  useEffect(() => {
    loadServer().then((u) => (u ? connect() : setStep({ name: "setup" })));
    return () => stopSpeaking();
  }, [connect]);

  // ---------- speaking ----------
  const say = useCallback(
    async (segs: Seg[]) => {
      setSubtitle(segs.map((s) => s.text).join(" "));
      const missed = await speak(segs, clips);
      if (missed.length) setError("No voice for this language on this phone: please read or ask the nurse.");
    },
    [clips],
  );
  const prompt = useCallback(
    (key: string) => locale && say([{ text: locale.prompts.speech[key], lang: locale.meta.code, clip: `p.${key}` }]),
    [locale, say],
  );
  const askQuestion = useCallback(
    (key: AnswerKey) => {
      if (!locale) return;
      if (!isFollowUp(key)) return prompt(ASK_PROMPT[key as CoreKey]);
      const q = locale.followUps.find((f) => `fu.${f.id}` === key);
      if (q) say([{ text: q.ask, lang: locale.meta.code, clip: key }]);
    },
    [locale, prompt, say],
  );

  // Speak each step's prompt once when it starts.
  const stepId = step.name === "ask" ? `ask:${step.key}` : step.name;
  useEffect(() => {
    if (!locale || spokenFor.current === stepId) return;
    spokenFor.current = stepId;
    const L = locale.meta.code;
    if (step.name === "consent") prompt("consent");
    if (step.name === "declined") prompt("consentDeclined");
    if (step.name === "ask") askQuestion(step.key);
    if (step.name === "readback") {
      const said = (Object.keys(answers) as AnswerKey[]).map<Seg>((k) => ({ text: answers[k]!.text, lang: L, audioUrl: answers[k]!.audioUri }));
      say([{ text: locale.prompts.speech.readbackIntro, lang: L, clip: "p.readbackIntro" }, ...said, { text: locale.prompts.speech.readbackQuestion, lang: L, clip: "p.readbackQuestion" }]);
    }
    if (step.name === "token") {
      say([
        { text: locale.prompts.speech.thanksBefore, lang: L, clip: "p.thanksBefore" },
        ...numberSegs(step.visit.serial, L, locale.rx),
        { text: locale.prompts.speech.thanksAfter, lang: L, clip: "p.thanksAfter" },
      ]);
    }
    if (step.name === "rx" && step.valid) prompt("rxReady");
  }, [stepId, step, locale, answers, prompt, askQuestion, say]);

  // Waiting for the doctor: poll until the prescription is signed.
  useEffect(() => {
    if (step.name !== "token") return;
    const t = setInterval(async () => {
      try {
        const v = await api.visit(step.visit.id);
        if (v.status === "signed") {
          clearInterval(t);
          const { valid } = await api.verify(v.id);
          setStep({ name: "rx", visit: v, valid });
        }
      } catch {
        /* keep waiting */
      }
    }, 3000);
    return () => clearInterval(t);
  }, [step]);

  // ---------- actions ----------
  async function chooseLang(code: string) {
    setBusy(true);
    setError("");
    try {
      const [l, c] = await Promise.all([api.locale(code), api.clips(code)]);
      setLocale(l);
      setClips(c);
      spokenFor.current = "";
      setStep({ name: "consent" });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function afterAnswer(key: AnswerKey, heard: Heard, queue: AnswerKey[]) {
    const next = { ...answers, [key]: heard };
    setAnswers(next);
    setInterim("");
    let remaining = queue;
    if (key === "problem" && locale) {
      setBusy(true);
      try {
        const s: Summary = await api.analyze(locale.meta.code, Object.fromEntries(Object.entries(next).map(([k, a]) => [k, { text: a!.text }])));
        remaining = s.missing.slice(0, 6);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    }
    setStep(remaining.length ? { name: "ask", key: remaining[0], queue: remaining.slice(1) } : { name: "readback" });
  }

  async function onMic() {
    if (step.name !== "ask" || !locale) return;
    if (listening) return listening.stop();
    stopSpeaking();
    setError("");
    const l = listen(locale.meta.speechCode, setInterim);
    setListening(l);
    try {
      const heard = await l.result;
      setListening(null);
      await afterAnswer(step.key, heard, step.queue);
    } catch (e) {
      setListening(null);
      setInterim("");
      const msg = listenErrorMessage((e as Error).message);
      if (msg) setError(msg);
      else prompt("didNotHear"); // unclear or silent: ask again, never guess
    }
  }

  function onDemoAnswer() {
    if (step.name !== "ask" || !locale) return;
    afterAnswer(step.key, { text: locale.demo.patient[step.key] ?? locale.demo.followUpDefault ?? "" }, step.queue);
  }

  async function submit() {
    if (!locale || busy) return;
    setBusy(true);
    setError("");
    try {
      const visit = await api.createVisit(locale.meta.code, Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, { text: a!.text, confidence: a!.confidence }])));
      setStep({ name: "token", visit });
    } catch (e) {
      setError(`Could not save. Please call the nurse. (${(e as Error).message})`);
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    stopSpeaking();
    listening?.stop();
    setAnswers({});
    setInterim("");
    setError("");
    setSubtitle("");
    spokenFor.current = "";
    setLocale(null);
    setStep({ name: "lang" });
  }

  const ui = locale?.prompts.ui;

  // ---------- screens ----------
  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <View style={s.header}>
        <Text style={s.brand}>SwaVox</Text>
        {step.name !== "setup" && step.name !== "loading" && (
          <View style={s.row}>
            <Text style={s.headerSmall}>Demo</Text>
            <Switch value={demo} onValueChange={setDemo} />
            <Pressable onPress={restart} style={s.headerBtn}><Text style={s.headerBtnText}>⟲</Text></Pressable>
            <Pressable onPress={() => setStep({ name: "setup" })} style={s.headerBtn}><Text style={s.headerBtnText}>⚙</Text></Pressable>
          </View>
        )}
      </View>

      <ScrollView contentContainerStyle={s.body}>
        {step.name === "loading" && <ActivityIndicator size="large" color={C.teal} />}

        {step.name === "setup" && <Setup onSaved={connect} />}

        {step.name === "lang" && (
          <>
            <Text style={s.nurse}>Nurse: choose the patient&apos;s language</Text>
            {langs.map((l) => (
              <Pressable key={l.code} onPress={() => chooseLang(l.code)} disabled={busy} style={({ pressed }) => [s.langBtn, pressed && s.pressed]}>
                <Text style={s.langName}>{l.name}</Text>
                <Text style={s.langEn}>{l.englishName}</Text>
              </Pressable>
            ))}
          </>
        )}

        {locale && ui && !["setup", "loading", "lang"].includes(step.name) && (
          <>
            {!!subtitle && step.name !== "rx" && <Text style={s.subtitle}>{subtitle}</Text>}
            {step.name !== "rx" && step.name !== "token" && (
              <Pressable onPress={() => { spokenFor.current = ""; setStep({ ...step }); }} hitSlop={12}>
                <Text style={s.repeat}>🔊</Text>
              </Pressable>
            )}

            {step.name === "consent" && <TickCross yes={ui.yes} no={ui.no} onYes={() => setStep({ name: "ask", key: "problem", queue: [] })} onNo={() => setStep({ name: "declined" })} />}

            {step.name === "ask" && (
              <View style={s.center}>
                <Pressable onPress={onMic} disabled={busy} style={({ pressed }) => [s.mic, listening && s.micOn, pressed && s.pressed]}>
                  {busy ? <ActivityIndicator size="large" color="#fff" /> : <Text style={s.micIcon}>{listening ? "■" : "🎤"}</Text>}
                </Pressable>
                <Text style={s.hint}>{listening ? ui.listening : ui.tapToSpeak}</Text>
                {!!interim && <Text style={s.interim}>{interim}</Text>}
                {demo && (
                  <Pressable onPress={onDemoAnswer} style={s.demoBtn}>
                    <Text style={s.demoText}>▶ Demo: “{locale.demo.patient[step.key] ?? locale.demo.followUpDefault}”</Text>
                  </Pressable>
                )}
              </View>
            )}

            {step.name === "readback" && (
              <View style={s.full}>
                {Object.entries(answers).map(([k, a]) => (
                  <Text key={k} style={s.answer}>{a!.text}</Text>
                ))}
                <TickCross
                  yes={ui.yes}
                  no={ui.no}
                  onYes={submit}
                  onNo={() => {
                    setAnswers({});
                    prompt("retry");
                    spokenFor.current = "ask:problem";
                    setStep({ name: "ask", key: "problem", queue: [] });
                  }}
                />
                {busy && <ActivityIndicator color={C.teal} />}
              </View>
            )}

            {step.name === "token" && (
              <View style={s.center}>
                <Text style={s.hint}>{ui.yourNumber}</Text>
                <Text style={s.token}>{step.visit.serial}</Text>
                <Text style={s.hint}>⏳ {ui.waiting}</Text>
              </View>
            )}

            {step.name === "rx" && <Prescription visit={step.visit} valid={step.valid} locale={locale} onPlay={(segs) => say(segs)} />}

            {step.name === "declined" && <Text style={s.hint}>🙏</Text>}
          </>
        )}

        {!!error && <Text style={s.error}>{error}</Text>}
        <Text style={s.safety}>SwaVox only records and reads back. Your doctor decides.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------- pieces ----------

function Setup({ onSaved }: { onSaved: () => void }) {
  const [url, setUrl] = useState(serverUrl());
  return (
    <View style={s.full}>
      <Text style={s.title}>Connect to the hospital&apos;s SwaVox server</Text>
      <Text style={s.soft}>The same address the doctor opens on the computer, for example https://swavox.vercel.app or http://192.168.1.20:3000 (same Wi-Fi).</Text>
      <TextInput value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://…" style={s.input} />
      <Pressable onPress={async () => { await saveServer(url); onSaved(); }} style={({ pressed }) => [s.primary, pressed && s.pressed]}>
        <Text style={s.primaryText}>Connect</Text>
      </Pressable>
    </View>
  );
}

function TickCross({ yes, no, onYes, onNo }: { yes: string; no: string; onYes: () => void; onNo: () => void }) {
  return (
    <View style={s.tickRow}>
      <Pressable onPress={onYes} style={({ pressed }) => [s.tick, { backgroundColor: C.green }, pressed && s.pressed]}>
        <Text style={s.tickIcon}>✓</Text>
        <Text style={s.tickLabel}>{yes}</Text>
      </Pressable>
      <Pressable onPress={onNo} style={({ pressed }) => [s.tick, { backgroundColor: C.red }, pressed && s.pressed]}>
        <Text style={s.tickIcon}>✗</Text>
        <Text style={s.tickLabel}>{no}</Text>
      </Pressable>
    </View>
  );
}

const TIME_ICON = { morning: "☀️", afternoon: "🌤️", night: "🌙" } as const;

function Prescription({ visit, valid, locale, onPlay }: { visit: Visit; valid: boolean; locale: LocaleWithClips; onPlay: (s: Seg[]) => void }) {
  const ui = locale.prompts.ui;
  if (!valid || !visit.note) {
    return (
      <View style={[s.full, s.invalid]}>
        <Text style={s.invalidTitle}>⚠ NOT VALID</Text>
        <Text style={s.soft}>This prescription failed its signature check. Please show it to the nurse.</Text>
      </View>
    );
  }
  const note: Note = visit.note;
  const segs = buildRxSegments(note, locale.meta.code, locale.rx);
  return (
    <View style={s.full}>
      <Text style={s.title}>{ui.prescription}</Text>
      <Pressable onPress={() => onPlay(segs)} style={({ pressed }) => [s.play, pressed && s.pressed]}>
        <Text style={s.playText}>▶ {ui.play}</Text>
      </Pressable>
      {note.items.map((it, i) => (
        <View key={i} style={s.card}>
          <Text style={s.med}>{it.medicine} <Text style={s.strength}>{it.strength}</Text></Text>
          <Text style={s.dose}>{locale.rx.dose[it.dose] ?? it.dose}</Text>
          <View style={s.timesRow}>
            {(["morning", "afternoon", "night"] as const).map((t) => (
              <View key={t} style={[s.timeBox, !it.times.includes(t) && s.timeOff]}>
                <Text style={s.timeIcon}>{TIME_ICON[t]}</Text>
                <Text style={s.timeLabel}>{ui[t]}</Text>
              </View>
            ))}
          </View>
          <Text style={s.cardLine}>
            {it.food === "after" ? `🍚 ${ui.afterFood}` : it.food === "before" ? `🍚 ${ui.beforeFood}` : ""}
            {it.days ? `   📅 ${it.days} ${ui.days}` : ""}
          </Text>
        </View>
      ))}
      {note.tests.length > 0 && <Text style={s.cardLine}>🧪 {ui.tests}: {note.tests.join(", ")}</Text>}
      {note.followUpDays ? <Text style={s.cardLine}>🔁 {ui.followUp}: {note.followUpDays} {ui.days}</Text> : null}
      <Text style={s.signed}>✔ {visit.signature?.doctorName} · {visit.signature?.registrationNumber}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: C.teal, paddingHorizontal: 16, paddingTop: 36, paddingBottom: 12 },
  brand: { color: "#fff", fontSize: 22, fontWeight: "800" },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerSmall: { color: "#ccfbf1", fontSize: 13 },
  headerBtn: { paddingHorizontal: 10, paddingVertical: 4 },
  headerBtnText: { color: "#fff", fontSize: 22 },
  body: { padding: 20, gap: 18, alignItems: "center", flexGrow: 1 },
  center: { alignItems: "center", gap: 14, width: "100%" },
  full: { width: "100%", gap: 14 },
  nurse: { color: C.soft, fontSize: 15 },
  langBtn: { width: "100%", backgroundColor: C.teal, borderRadius: 28, paddingVertical: 26, alignItems: "center", elevation: 3 },
  langName: { color: "#fff", fontSize: 40, fontWeight: "800" },
  langEn: { color: "#ccfbf1", fontSize: 15, marginTop: 4 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.97 }] },
  subtitle: { fontSize: 24, lineHeight: 36, textAlign: "center", color: C.ink },
  repeat: { fontSize: 34 },
  mic: { width: 220, height: 220, borderRadius: 110, backgroundColor: C.teal, alignItems: "center", justifyContent: "center", elevation: 8 },
  micOn: { backgroundColor: C.red },
  micIcon: { fontSize: 90, color: "#fff" },
  hint: { fontSize: 20, color: C.soft, textAlign: "center" },
  interim: { fontSize: 22, backgroundColor: "#e2e8f0", borderRadius: 14, padding: 12, textAlign: "center" },
  demoBtn: { borderWidth: 2, borderStyle: "dashed", borderColor: C.teal, borderRadius: 14, padding: 12 },
  demoText: { color: C.tealDark, fontSize: 15 },
  answer: { fontSize: 22, backgroundColor: "#e2e8f0", borderRadius: 14, padding: 14 },
  tickRow: { flexDirection: "row", gap: 16, width: "100%" },
  tick: { flex: 1, borderRadius: 28, paddingVertical: 26, alignItems: "center", elevation: 4 },
  tickIcon: { color: "#fff", fontSize: 64, fontWeight: "900" },
  tickLabel: { color: "#fff", fontSize: 20, fontWeight: "700" },
  token: { fontSize: 140, fontWeight: "900", color: C.tealDark },
  title: { fontSize: 26, fontWeight: "800", color: C.ink },
  soft: { fontSize: 15, color: C.soft },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12, padding: 14, fontSize: 17, backgroundColor: "#fff" },
  primary: { backgroundColor: C.teal, borderRadius: 14, padding: 16, alignItems: "center" },
  primaryText: { color: "#fff", fontSize: 18, fontWeight: "700" },
  play: { backgroundColor: C.teal, borderRadius: 22, paddingVertical: 20, alignItems: "center" },
  playText: { color: "#fff", fontSize: 26, fontWeight: "800" },
  card: { backgroundColor: "#fff", borderRadius: 18, padding: 16, gap: 10, elevation: 2 },
  med: { fontSize: 22, fontWeight: "800", color: C.ink },
  strength: { fontSize: 18, fontWeight: "400", color: C.soft },
  dose: { fontSize: 20, color: C.tealDark, fontWeight: "700" },
  timesRow: { flexDirection: "row", gap: 8 },
  timeBox: { flex: 1, alignItems: "center", backgroundColor: "#ccfbf1", borderRadius: 12, paddingVertical: 8 },
  timeOff: { opacity: 0.18 },
  timeIcon: { fontSize: 30 },
  timeLabel: { fontSize: 13, color: C.ink },
  cardLine: { fontSize: 18, color: C.ink },
  signed: { fontSize: 13, color: C.green, textAlign: "center" },
  invalid: { backgroundColor: "#fee2e2", borderRadius: 18, padding: 20 },
  invalidTitle: { fontSize: 30, fontWeight: "900", color: C.red },
  error: { color: "#991b1b", backgroundColor: "#fee2e2", borderRadius: 12, padding: 12, fontSize: 15, width: "100%" },
  safety: { marginTop: "auto", fontSize: 12, color: "#94a3b8", textAlign: "center" },
});
