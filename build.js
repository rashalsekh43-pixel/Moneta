import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

mkdirSync("dist", { recursive: true });
for (const file of ["index.html", "script.js", "style.css", "mark.svg",
  "node_modules/lucide/dist/umd/lucide.min.js",
  "node_modules/chart.js/dist/chart.umd.min.js",
  "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2"]) {
  copyFileSync(file, "dist/" + file.split("/").pop());
}
const origin = process.env.MONETA_API_ORIGIN;
if (origin && (new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin))
  throw Error("MONETA_API_ORIGIN must be an HTTPS origin with no trailing slash");
writeFileSync("dist/config.js", `window.monetaOrigin = ${JSON.stringify(origin || "")};\n`);
for (const [name, license] of Object.entries({
  manrope: "@fontsource-variable/manrope/LICENSE",
  lucide: "lucide/LICENSE",
  chart: "chart.js/LICENSE.md"
})) copyFileSync("node_modules/" + license, "dist/" + name + "-license.txt");
