// Tiny store for the demo. Default: one JSON file (Docker volume ./data), no keys needed.
// On Vercel the disk is read-only and requests can hit different instances, so if Upstash
// Redis env vars are set (Vercel Storage → Upstash for Redis) the same JSON lives in Redis.
// Swap for Postgres for a real pilot.
import { createHash, randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import type { Doctor, Note, Signature, Turn, Visit } from "../types";

interface Db {
  doctors: Doctor[];
  visits: Visit[];
}

// Vercel only allows writing to /tmp (per instance, temporary).
const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? "/tmp/swavox-data" : path.join(process.cwd(), "data"));
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const REDIS_KEY = "swavox:db";
export const storageKind = REDIS_URL && REDIS_TOKEN ? "redis" : process.env.VERCEL ? "temporary" : "file";

async function redis(command: string[]): Promise<unknown> {
  const res = await fetch(REDIS_URL!, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  const body = (await res.json()) as { result?: unknown; error?: string };
  if (!res.ok || body.error) throw new Error(`Redis: ${body.error ?? res.status}`);
  return body.result;
}
const FILE = path.join(DATA_DIR, "db.json");

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// Demo doctor. All data is fake. PIN shown on the doctor screen for judges.
export const DEMO_PIN = process.env.DEMO_DOCTOR_PIN || "1234";
const seedDoctors = (): Doctor[] => [
  {
    id: "dr-rao",
    name: "Dr. K. Rao",
    department: "General Medicine",
    registrationNumber: "DEMO-APMC-12345",
    pinHash: sha256(`dr-rao:${DEMO_PIN}`),
  },
];

let cache: Db | null = null;
let cacheMtime = 0;
let queue: Promise<unknown> = Promise.resolve();

// Re-read when the file changed on disk, so hand-editing db.json (the tamper test) is noticed.
async function load(): Promise<Db> {
  if (storageKind === "redis") {
    // No cache: another instance may have written since.
    const raw = (await redis(["GET", REDIS_KEY])) as string | null;
    return raw ? (JSON.parse(raw) as Db) : { doctors: seedDoctors(), visits: [] };
  }
  const mtime = await fs.stat(FILE).then((s) => s.mtimeMs, () => 0);
  if (cache && mtime === cacheMtime) return cache;
  try {
    cache = JSON.parse(await fs.readFile(FILE, "utf8")) as Db;
  } catch {
    cache = cache ?? { doctors: seedDoctors(), visits: [] };
  }
  cacheMtime = mtime;
  return cache;
}

async function save(db: Db) {
  if (storageKind === "redis") {
    await redis(["SET", REDIS_KEY, JSON.stringify(db)]);
    return;
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  const json = JSON.stringify(db, null, 2);
  await fs.writeFile(tmp, json);
  // On Windows the rename can fail briefly (EPERM/EBUSY) while antivirus or an editor has
  // db.json open: retry, then fall back to writing the file directly.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, FILE);
      break;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && attempt < 5) {
        await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
        continue;
      }
      if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
        await fs.writeFile(FILE, json);
        await fs.rm(tmp, { force: true });
        break;
      }
      throw e;
    }
  }
  cacheMtime = (await fs.stat(FILE)).mtimeMs;
}

/** Serialise all writes so two requests can't interleave. */
function mutate<T>(fn: (db: Db) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const db = await load();
    const result = await fn(db);
    await save(db);
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
}

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export async function listVisits(date = today()): Promise<Visit[]> {
  const db = await load();
  return db.visits.filter((v) => v.date === date).sort((a, b) => a.serial - b.serial);
}

export async function getVisit(id: string): Promise<Visit | undefined> {
  return (await load()).visits.find((v) => v.id === id);
}

export async function getDoctor(id: string): Promise<Doctor | undefined> {
  return (await load()).doctors.find((d) => d.id === id);
}

export async function listDoctors(): Promise<Omit<Doctor, "pinHash">[]> {
  return (await load()).doctors.map(({ pinHash: _, ...d }) => d);
}

export function createVisit(v: Omit<Visit, "id" | "serial" | "date" | "createdAt">): Promise<Visit> {
  return mutate((db) => {
    const date = today();
    const serial = db.visits.filter((x) => x.date === date).reduce((m, x) => Math.max(m, x.serial), 0) + 1;
    const visit: Visit = { ...v, id: randomUUID(), serial, date, createdAt: new Date().toISOString() };
    db.visits.push(visit);
    return visit;
  });
}

export function acknowledgeAlert(id: string): Promise<Visit | undefined> {
  return mutate((db) => {
    const v = db.visits.find((x) => x.id === id);
    if (v) v.alert = { active: false, acknowledgedAt: new Date().toISOString() };
    return v;
  });
}

export function addTurn(id: string, turn: Omit<Turn, "id" | "at">): Promise<Turn | undefined> {
  return mutate((db) => {
    const v = db.visits.find((x) => x.id === id);
    if (!v) return undefined;
    const t: Turn = { ...turn, id: randomUUID(), at: new Date().toISOString() };
    (v.conversation ??= []).push(t);
    if (v.conversation.length > 200) v.conversation.shift();
    return t;
  });
}

/** Stable JSON (sorted keys) so the same content always hashes the same. */
export function stableStringify(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stableStringify).join(",")}]`;
  if (x && typeof x === "object") {
    return `{${Object.keys(x as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((x as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(x ?? null);
}

export function signedContentHash(v: Pick<Visit, "id" | "serial" | "date" | "lang">, note: Note, sig: Omit<Signature, "hash">) {
  return sha256(stableStringify({ visitId: v.id, serial: v.serial, date: v.date, lang: v.lang, note, signature: sig }));
}

export function signVisit(id: string, note: Note, doctor: Doctor): Promise<Visit | "already-signed" | undefined> {
  return mutate((db) => {
    const v = db.visits.find((x) => x.id === id);
    if (!v) return undefined;
    if (v.status === "signed") return "already-signed";
    const base: Omit<Signature, "hash"> = {
      doctorId: doctor.id,
      doctorName: doctor.name,
      department: doctor.department,
      registrationNumber: doctor.registrationNumber,
      signedAt: new Date().toISOString(),
    };
    v.note = note;
    v.signature = { ...base, hash: signedContentHash(v, note, base) };
    v.status = "signed";
    return v;
  });
}

export function verifyVisit(v: Visit): boolean {
  if (v.status !== "signed" || !v.note || !v.signature) return false;
  const { hash, ...base } = v.signature;
  return signedContentHash(v, v.note, base) === hash;
}

export function resetDemo(): Promise<void> {
  return mutate((db) => {
    db.visits = [];
    db.doctors = seedDoctors();
  });
}
