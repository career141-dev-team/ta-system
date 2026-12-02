/**
 * The app image leaves apps/ out (.dockerignore), and its build type-checks tests/.
 * A test that imports the new UI's code then breaks the release's "Build app image"
 * step while CI stays green: 29 Nov (newuixlsx, #143) and 2 Dec 2026 (uimatchcriteria).
 * Every such test must be listed in .dockerignore - this fails in CI if one is not.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const ignored = new Set(fs.readFileSync(path.join(root, ".dockerignore"), "utf8").split(/\r?\n/).map((l) => l.trim()));
const missing = fs
  .readdirSync(path.join(root, "tests"))
  .filter((f) => f.endsWith(".ts"))
  .filter((f) => /(from|import\()\s*["'](\.\.\/)+apps\//.test(fs.readFileSync(path.join(root, "tests", f), "utf8")))
  .filter((f) => !ignored.has(`tests/${f}`));

if (missing.length) {
  console.error(`  FAIL  these tests import apps/ but are not in .dockerignore (the release image build will fail): ${missing.join(", ")}`);
  process.exit(1);
}
console.log("  ok    every test that imports apps/ is left out of the app image\n\n1 passed, 0 failed");
