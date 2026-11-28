# SwaVox Assist

**Your voice, heard. Your doctor decides.**

A voice-first visit to a government hospital OPD (outpatient department) in India. Ramaiah, 62, speaks only Telugu and cannot read. He describes his problem by voice. The doctor sees an English summary with a red alert for danger signs, dictates the prescription and signs it with a PIN. Ramaiah then hears the signed prescription in Telugu.

Theme: **Healthcare access** · India Runs on Voice (Scaler × Wispr Flow), Round 2.

## Run it: one command, no API keys

```bash
docker compose up --build
```

Open **http://localhost:3000** in **Chrome or Edge**.

Without Docker: `npm install && npm run build && npm start`.

**Windows:** double-click `start-windows.bat` (uses Docker Desktop if it is running, otherwise Node.js 22). To build the Android app, double-click `build-apk-windows.bat`.

## Two apps, one server

- **Patient: Android app** in [`mobile/`](mobile/README.md). Install the APK on the patient's phone (or a hospital tablet) and point it at the server. The web kiosk at `/patient` does the same in a browser, so the demo also works with no phone.
- **Doctor: web portal** at `/doctor`: queue, danger alerts, summary, consultation, dictation and PIN signing.

## The core flow

| # | Who | What happens |
|---|---|---|
| 1 | Patient (kiosk) | Picks a language and gives consent with a big ✓. Taps one big mic button and speaks: *"రెండు రోజుల నుండి ఛాతీ లో నొప్పి, బీపీ మాత్రలు వాడుతున్నాను"* (chest pain for two days, I take BP tablets). |
| 2 | SwaVox | Asks by voice only for what is missing: since when, current medicines, allergies. It also asks up to 3 **questions specific to the problem**, for example for chest pain: "Does the pain spread to your arm, jaw or back?" A "yes" to a red-flag question raises the doctor's alert. Then it plays the patient's own words back and asks "Is this correct?" The patient answers ✓ or ✗. |
| 3 | Doctor | Sees the queue. A **red danger-sign alert** shows the patient's exact words. The English summary reads, for example: *"Chest pain for 2 days. Current medicines: BP tablets. Allergies: none reported."* |
| 4 | Doctor | Dictates the prescription in English, checks the fields and what the patient will hear, then **signs with a PIN**. The note becomes read-only and gets a SHA-256 hash. |
| 5 | Patient | The kiosk switches to the prescription: big medicine cards (☀️ 🌤️ 🌙, before or after food, days) and a ▶ button that **speaks it in Telugu**. |

**Consultation (doctor ↔ patient, one shared screen).** In the doctor portal, the doctor picks a ready question (spoken in the patient's language in the team's recorded voice) or presses *Doctor speaks*; the patient answers with *Patient speaks*. The doctor sees the patient's words and what SwaVox understood (yes/no, problems, how long, ⚠ danger words). With a `SARVAM_API_KEY`, free speech is translated both ways; without it the screen shows "key not set" and the question list still works. The conversation is saved with the visit.

**Demo mode** (a checkbox on the kiosk, and the "Demo dictation" button for the doctor) fills in scripted answers. The whole flow then works without a microphone, for example in a noisy hall.

Demo doctor PIN: **1234**.

## Safety rules built into the code

- SwaVox never diagnoses, suggests medicines or gives advice. It only records, organises and reads back what was said.
- The patient view shows and speaks **only signed content**. The spoken Telugu is built from the signed fields and fixed phrases in `locales/te/rx.json`, so nothing is added or softened.
- Danger signs only raise an alert. The queue is never reordered automatically, and the patient is never told what is wrong.
- If speech is unclear, the app asks again and never guesses.
- Changing any character of a signed note makes verification show **NOT VALID**. Try it: edit `data/db.json`, then reload the patient view.
- All data is fake demo data.

## Deploy to Vercel (optional live link)

1. On vercel.com: **Add New → Project**, import this GitHub repo, keep the defaults, **Deploy**. Every push to `main` redeploys.
2. For a shared queue between the kiosk and doctor screens, open the project's **Storage** tab, add **Upstash for Redis** (free), connect it to the project, and **Redeploy**. The app picks up `KV_REST_API_URL` / `KV_REST_API_TOKEN` automatically.

Without Redis the hosted app still runs, but storage is temporary and the doctor screen shows a warning. `docker compose up` always uses a local JSON file and needs no keys.

## How it works with no keys

| Part | Without keys (default) |
|---|---|
| Speech to text | The browser's speech recognition (`te-IN`, `hi-IN`, `en-IN`). Needs Chrome or Edge and an internet connection. |
| Text to speech | Recorded clips in `public/audio/<lang>/` when present, otherwise the browser's voices. Telugu uses the team's recorded clips, since many desktop PCs have no Telugu voice. Chrome on Android has Telugu built in. |
| Understanding | Rule-based matching against word lists in `locales/<lang>/lexicon.json`: Telugu script, romanised and English code-mixed forms. |
| Patient-language prescription | Fixed phrase templates (`locales/<lang>/rx.json`). Medicine names stay in English, the way patients hear them. |
| Storage | One JSON file (`data/db.json`) in a Docker volume. No database server. |

Optional: `SARVAM_API_KEY` (see `.env.example`) turns on free-speech translation in the consultation via Sarvam AI. Nothing else needs a key.

## Add a language without changing code

Copy `locales/hi/` to `locales/<code>/`, for example `ta` for Tamil, and translate these files:

- `meta.json`: the language name and speech code, such as `ta-IN`
- `prompts.json`: everything the app says and shows
- `lexicon.json`: symptom, danger-sign, medicine, number and duration words
- `rx.json`: the prescription phrases
- `followups.json`: yes/no questions for each problem (optional)
- `demo.json`: the scripted demo answers

The new language appears on the kiosk automatically.

## Voice clips

Telugu (61 phrases) and English (43 phrases) are recorded by a team member and included in `public/audio/te/` and `public/audio/en/`, so the kiosk speaks Telugu on any PC, even without a Telugu text-to-speech voice. Hindi uses the browser's built-in Hindi voice (Chrome and Edge both have one).

To record or replace clips:

1. Run `npm run dev` (or `ALLOW_CLIP_UPLOAD=1 npm start`) and open http://localhost:3000/record.
2. Record each phrase once. A green dot shows it is saved; ▶ plays it back.
3. Commit the files in `public/audio/<lang>/`.

## Optional: local AI translation (no key)

```bash
docker compose --profile ai up --build
```

This adds a translator service running Meta's open **NLLB-200** model (distilled 1.3B; trained on 200 languages) on your own machine, with a **SwaVox medical adapter** we trained with LoRA on our GPU (`translator/adapter/`, 47 MB). On held-out Telugu answers, the English now names the right symptom 90% of the time instead of 64%, with no extra false alarms. Method, data and limits: [`translator/train/RESULTS.md`](translator/train/RESULTS.md). The consultation then translates free speech Telugu/Hindi ⇄ English with **no API key and no cloud**. The first build downloads about 5 GB; on a laptop CPU each sentence takes a few seconds. On a slow laptop use the smaller model: `TRANSLATOR_MODEL=facebook/nllb-200-distilled-600M docker compose --profile ai up --build`.

Order of preference: local translator → Sarvam AI (`SARVAM_API_KEY`) → "key not set" (the question list still works).

Honest limits: Telugu → English is the hard direction. The adapter fixed many medical words ("ఆయాసం" now comes back as *breathlessness*, not "tired"), but it still makes mistakes (phlegm became "shivering"). So the doctor always sees three things for a patient reply: the patient's own words, the AI translation, and SwaVox's rule-based reading ("Understood: ⚠ breathlessness · 2 days"), which is measured below. NLLB-200's licence is CC-BY-NC-4.0 (non-commercial: fine for this prototype); a commercial pilot can swap in AI4Bharat's MIT-licensed IndicTrans2 (needs a free Hugging Face token).

## Accuracy (measured)

Speech recognition often misspells Indian-language words (జువరం for జ్వరం, नुप्पि-style vowel slips, "fevar"). SwaVox matches symptoms on a consonant "skeleton" that ignores those slips, and when two symptoms compete for the same words the closer match wins. On a 177-answer test set in Telugu, Hindi and English (`tests/eval/`):

| | Exact word lists | With fuzzy matching |
|---|---|---|
| Symptoms found (recall) | 39% | **97%** |
| Correct when found (precision) | 100% | **100%** |
| False alarms on no-symptom sentences (e.g. దగ్గర "near" vs దగ్గు "cough") | 0% | **0%** |

Details and the remaining misses: [`tests/eval/RESULTS.md`](tests/eval/RESULTS.md). Re-run with `npm run eval`. The test set is hand-written plus real transcripts of our recordings, so treat it as a development benchmark, not a clinical validation.

## Tests

```bash
npm test
```

The tests cover:
- Telugu, Hindi and English extraction, including spacing variants and code-mixed forms
- danger-sign detection
- prescription parsing
- the Telugu read-back
- signature hash tampering

## Project layout

```
mobile/           Android patient app (Expo)
app/patient       Patient kiosk in the browser (zero reading)
app/doctor        Doctor portal: queue, alerts, summary, consultation, dictation, PIN signing
app/rx/[id]       Patient prescription view (signed content only)
app/record        Team tool for recording voice clips
app/api/...       Visits, signing, verification, locales, clips
lib/extract.ts    Rule-based intake extraction
lib/rx.ts         Prescription parser and patient-language speech builder
lib/client/voice.ts  Browser speech in and out
lib/server/store.ts  JSON store and SHA-256 signing
locales/<lang>/   All language-specific text and word lists
```

## What comes next (not in this prototype)

Nurse registration with spoken vitals, a live two-way translator for the consultation, pharmacy QR verification, spoken dose reminders, follow-up history, SMS and voice calls for keypad phones, and ABHA integration.
