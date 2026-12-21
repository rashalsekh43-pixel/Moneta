import { readFileSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";

mkdirSync("dist", { recursive: true });
for (const file of ["_headers", "index.html", "finance.js", "script.js", "style.css", "logo.png",
  "node_modules/tesseract.js/dist/tesseract.min.js",
  "node_modules/tesseract.js/dist/worker.min.js",
  "node_modules/tesseract.js/dist/tesseract.min.js.LICENSE.txt",
  "node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt",
  "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
  "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  "node_modules/lucide/dist/umd/lucide.min.js",
  "node_modules/chart.js/dist/chart.umd.min.js",
  "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2"]) {
  copyFileSync(file, "dist/" + file.split("/").pop());
}
writeFileSync("dist/script.js", readFileSync("script.js","utf8").replace("// @include workspace", () => ["workspace.js","planning.js","entry.js","device.js","backup.js","home.js"].map(file => readFileSync(file,"utf8")).join("\n")));
const translations = Object.fromEntries(["en","hi","bn"].map(lang => [lang, JSON.parse(readFileSync("locales/"+lang+".json","utf8"))]));
const origin = process.env.MONETA_API_ORIGIN;
if (origin && (new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin))
  throw Error("MONETA_API_ORIGIN must be an HTTPS origin with no trailing slash");
writeFileSync("dist/config.js", `window.translations = ${JSON.stringify(translations)};\nwindow.monetaOrigin = ${JSON.stringify(origin || "")};\n`);
for (const [name, license] of Object.entries({
  tesseract: "tesseract.js/LICENSE.md",
  core: "tesseract.js-core/LICENSE",
  manrope: "@fontsource-variable/manrope/LICENSE",
  lucide: "lucide/LICENSE",
  chart: "chart.js/LICENSE.md"
})) copyFileSync("node_modules/" + license, "dist/" + name + "-license.txt");
// Reuse the server's record checks in the bundled offline client.
const rules=["validation","records"].map(name=>readFileSync("functions/_lib/"+name+".js","utf8")
  .replace(/^import .*$/gm,"").replace(/^export /gm,"")).join("\n");
writeFileSync("dist/script.js","const validateBackup=(()=>{"+rules+"\nreturn validateRecords;})();\n"+readFileSync("dist/script.js","utf8"));
await import("./public-pages.js");
