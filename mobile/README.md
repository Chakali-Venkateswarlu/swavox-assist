# SwaVox — patient app (Android)

The patient side of SwaVox Assist as a native Android app. The doctor uses the web portal of the same server.

**Flow:** language → consent (✓/✗) → one big mic button → problem-specific follow-up questions → read-back of the patient's own voice → token number → the doctor signs on the web → the prescription appears with medicine cards and is spoken in Telugu (the team's recorded voice) or Hindi/English.

No API keys. Speech recognition is Android's own (Google, `te-IN` / `hi-IN` / `en-IN`); speech is the recorded clips from the server, otherwise the phone's text-to-speech.

## Connect to a server

On first launch, enter the address the doctor uses, for example the Vercel URL (`https://….vercel.app`) or `http://<laptop-ip>:3000` when the laptop runs `docker compose up` on the same Wi-Fi. Change it later with ⚙.

## Build the APK (Expo cloud, no Android SDK needed)

```bash
cd mobile
npm install
npx eas-cli login          # free Expo account
npx eas-cli build -p android --profile preview
```

EAS prints a link to download `SwaVox.apk`. Open it on the phone and allow "install unknown apps".

## Develop

```bash
npm run typecheck
npm run sync-shared   # after changing ../lib/rx.ts or ../lib/types.ts
```

`src/shared/` is copied from the web app so the phone builds the prescription speech exactly like the web.
