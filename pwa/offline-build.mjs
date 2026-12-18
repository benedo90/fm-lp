import fs from "node:fs";
import { createHash } from "node:crypto";
const files = fs
  .readdirSync("dist-pwa", { recursive: true })
  .filter(
    (name) => !fs.statSync("dist-pwa/" + name).isDirectory() && name !== "sw.js",
  )
  .sort();
const paths = files.map((file) =>
  file === "index.html" ? "/" : "/" + file.split("\\").join("/"),
);
const h = createHash("sha256");
for (const file of files)
  h.update(file).update(fs.readFileSync("dist-pwa/" + file));
const src = fs.readFileSync("pwa/offline-worker.js", "utf8");
const id = h.update(src).digest("hex").slice(0, 16);
fs.writeFileSync(
  "dist-pwa/sw.js",
  "const FILES=" +
    JSON.stringify(paths) +
    ', CACHE="fmlp-shell-' +
    id +
    '";\n' +
    src,
);
console.log(id, paths);
