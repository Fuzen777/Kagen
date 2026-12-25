import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const assetsDir = path.resolve(process.cwd(), "dist", "assets");
if (!fs.existsSync(assetsDir)) {
  console.error(`Bundle check failed: missing ${assetsDir}`);
  process.exit(1);
}

const jsFiles = fs.readdirSync(assetsDir).filter((name) => name.endsWith(".js"));
if (jsFiles.length === 0) {
  console.error(`Bundle check failed: no JavaScript bundles found in ${assetsDir}`);
  process.exit(1);
}

const reactPattern = /__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE=/g;
const reactDomPattern = /__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE=/g;

let reactCopies = 0;
let reactDomCopies = 0;

for (const file of jsFiles) {
  const content = fs.readFileSync(path.join(assetsDir, file), "utf8");
  reactCopies += (content.match(reactPattern) || []).length;
  reactDomCopies += (content.match(reactDomPattern) || []).length;
}

if (reactCopies !== 1 || reactDomCopies !== 1) {
  console.error(
    `Bundle check failed: expected exactly 1 React and 1 ReactDOM runtime instance, found React=${reactCopies}, ReactDOM=${reactDomCopies}. Check resolve.dedupe in vite.config.ts.`,
  );
  process.exit(1);
}

console.log(
  `Bundle check passed: React=${reactCopies}, ReactDOM=${reactDomCopies} across ${jsFiles.length} asset(s).`,
);
