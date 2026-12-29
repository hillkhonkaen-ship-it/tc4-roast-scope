const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "www");
const files = [
  "index.html",
  "styles.css",
  "tc4-connection.js",
  "chart.js",
  "app.js",
  "manifest.json",
  "sw.js",
  "icon.svg",
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const f of files) {
  const src = path.join(root, f);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(outDir, f));
    console.log(`Copied ${f} -> www/${f}`);
  }
}
console.log("Done preparing www/");
