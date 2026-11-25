import console from "node:console";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import process from "node:process";

async function digest(path) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  if (!bytes) throw new Error("Stock manifest is empty");
  return hash.digest("hex");
}

const [source, restored] = process.argv.slice(2);
if (process.argv.length !== 4 || source === restored) {
  throw new Error(
    "Usage: node scripts/compare-pilot-stock.mjs <source.csv> <restored.csv>",
  );
}
const [sourceDigest, restoredDigest] = await Promise.all([
  digest(source),
  digest(restored),
]);
if (sourceDigest !== restoredDigest) {
  console.error("Source and restored stock manifests differ.");
  process.exitCode = 1;
} else {
  console.log("Source and restored stock manifests match.");
}
