import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = process.cwd();
const html = fs.readFileSync(path.join(root, "miniapp/index.html"), "utf8");
const appJs = fs.readFileSync(path.join(root, "miniapp/js/app.js"), "utf8");
const uiJs = fs.readFileSync(path.join(root, "miniapp/js/ui.js"), "utf8");
const motionJs = fs.readFileSync(path.join(root, "miniapp/js/motion.js"), "utf8");
const ru = JSON.parse(fs.readFileSync(path.join(root, "miniapp/locales/ru.json"), "utf8"));
const uz = JSON.parse(fs.readFileSync(path.join(root, "miniapp/locales/uz.json"), "utf8"));

// 1. Check RU/UZ locale parity
const ruKeys = Object.keys(ru).sort();
const uzKeys = Object.keys(uz).sort();
if (JSON.stringify(ruKeys) !== JSON.stringify(uzKeys)) {
  console.error("FAIL: Locale keys mismatch between ru.json and uz.json");
  process.exit(1);
}

// 2. Check every button/interactive id in miniapp/index.html has a handler in app.js
const btnMatches = [...html.matchAll(/<button[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
const missingHandlers = btnMatches.filter((id) => !appJs.includes(`'${id}'`) && !appJs.includes(`"${id}"`));
if (missingHandlers.length) {
  console.error("FAIL: Mini App buttons without JS handler:", missingHandlers);
  process.exit(1);
}

// 3. Check banned compliance phrases & unflagged "Скоро"
const banned = [
  /безопасно для детей/i,
  /соответствует закону/i,
  /гарантированный заработок/i,
  /100%\s*премодерац/i,
  /(?:^|[^\p{L}])скоро(?:$|[^\p{L}])/iu,
];
for (const [label, text] of [
  ["miniapp/index.html", html],
  ["ru.json", JSON.stringify(ru)],
  ["uz.json", JSON.stringify(uz)],
]) {
  for (const re of banned) {
    if (re.test(text)) {
      console.error(`FAIL: Banned phrase ${re} found in ${label}`);
      process.exit(1);
    }
  }
}

// 4. Verify initial JS gzip size <= 200 KB
const jsGzipBytes = zlib.gzipSync(Buffer.from(motionJs + uiJs + appJs, "utf8")).length;
if (jsGzipBytes > 200 * 1024) {
  console.error(`FAIL: Mini App JS gzip size ${jsGzipBytes} exceeds 200 KB`);
  process.exit(1);
}

console.log(
  `AUDIT OK: ${btnMatches.length} wired buttons, ${ruKeys.length} RU/UZ locale keys verified, 0 banned phrases, JS ${(jsGzipBytes / 1024).toFixed(1)} KB gzip.`,
);
