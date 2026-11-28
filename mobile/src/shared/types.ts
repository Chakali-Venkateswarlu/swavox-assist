// COPIED from lib/types.ts by scripts/sync-shared.js. Do not edit here.
export type CoreKey = "problem" | "duration" | "medicines" | "allergies";
/** Core questions, plus problem-specific follow-ups keyed "fu.<question id>". */
export type AnswerKey = CoreKey | `fu.${string}`;

export interface Answer {
  text: string;
  confidence?: number;
}

export interface Match {
  en: string;
  matched: string;
}

export type ListStatus = "none" | "some" | "unknown";

export interface Summary {
  complaints: Match[];
  duration: { value: number; unit: string; matched: string } | null;
  medicines: { status: ListStatus; items: Match[] };
  allergies: { status: ListStatus; items: Match[] };
  dangerSigns: Match[];
  /** Answers to problem-specific follow-up questions (absent on older visits). */
  followUps?: FollowUpAnswer[];
  /** Follow-up questions still needed, in the order they should be asked. */
  missing: AnswerKey[];
  englishSummary: string;
}

export interface FollowUpAnswer {
  id: string;
  /** The question in English, for the doctor. */
  question: string;
  answer: "yes" | "no" | "unclear";
  /** The patient's own words. */
  words: string;
}

export type TimeOfDay = "morning" | "afternoon" | "night";

export interface RxItem {
  medicine: string;
  strength: string;
  /** "0.5" | "1" | "2" — tablets per dose */
  dose: string;
  times: TimeOfDay[];
  food: "after" | "before" | "";
  days: number | null;
}

export interface Note {
  items: RxItem[];
  tests: string[];
  followUpDays: number | null;
}

export interface Doctor {
  id: string;
  name: string;
  department: string;
  registrationNumber: string;
  pinHash: string;
}

export interface Signature {
  doctorId: string;
  doctorName: string;
  department: string;
  registrationNumber: string;
  signedAt: string;
  hash: string;
}

export interface Visit {
  id: string;
  serial: number;
  date: string;
  createdAt: string;
  lang: string;
  answers: Partial<Record<AnswerKey, Answer>>;
  summary: Summary;
  alert: { active: boolean; acknowledgedAt?: string };
  status: "waiting" | "signed";
  note?: Note;
  signature?: Signature;
  /** Doctor–patient consultation, turn by turn. Not part of the signed note. */
  conversation?: Turn[];
}

export interface Turn {
  id: string;
  who: "doctor" | "patient";
  /** Language the words were spoken in. */
  lang: string;
  text: string;
  /** The same words in the other person's language (question bank or AI translation). */
  translation?: string;
  /** No-key reading of a patient reply: yes/no, problems, how long, danger words. */
  gist?: string;
  source: "bank" | "speech";
  at: string;
}

export interface LocaleMeta {
  code: string;
  name: string;
  englishName: string;
  speechCode: string;
}

export interface RxPhrases {
  intro: string;
  dose: Record<string, string>;
  times: Record<TimeOfDay, string>;
  food: { after: string; before: string };
  daysSuffix: string;
  take: string;
  tests: string;
  followUpSuffix: string;
  numbers: Record<string, string>;
}

export interface ClientLocale {
  meta: LocaleMeta;
  prompts: { speech: Record<string, string>; ui: Record<string, string> };
  rx: RxPhrases;
  demo: { patient: Partial<Record<AnswerKey, string>>; followUpDefault?: string };
  /** Problem-specific follow-up questions as spoken to the patient. */
  followUps: { id: string; ask: string; en: string; for: string }[];
}
