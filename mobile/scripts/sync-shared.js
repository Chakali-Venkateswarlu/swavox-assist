// Copies the web app's shared, dependency-free logic into the app, so the phone builds
// the patient-language prescription exactly like the web. Run: npm run sync-shared
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..", "..");
for (const f of ["types.ts", "rx.ts"]) {
  const src = fs.readFileSync(path.join(root, "lib", f), "utf8");
  fs.writeFileSync(path.join(__dirname, "..", "src", "shared", f), `// COPIED from lib/${f} by scripts/sync-shared.js. Do not edit here.\n${src}`);
}
console.log("synced lib/types.ts and lib/rx.ts");
