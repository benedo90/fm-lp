// Bundle the offline PWA, sync protocol and request handler into a single ES module.
import fs from "node:fs";
import ts from "typescript";
import { extname } from "node:path";
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".mp3": "audio/mpeg",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
};
const assets = {};
for (const file of fs.readdirSync("dist-pwa", { recursive: true })) {
  const p = "dist-pwa/" + file;
  if (!fs.statSync(p).isFile()) continue;
  const type = types[extname(file)];
  if (!type) throw Error("Unknown asset " + file);
  assets["/" + file.replaceAll("\\", "/")] = [
    type,
    fs.readFileSync(p).toString("base64"),
  ];
}
if (!assets["/sw.js"] || !assets["/index.html"])
  throw Error("Incomplete shell");
const protocol = ts
  .transpileModule(fs.readFileSync("src/listens.ts", "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  })
  .outputText.replace(/^export /gm, "");
const result =
  protocol +
  "\n" +
  fs.readFileSync("pwa/worker.js", "utf8") +
  "\nconst assets=" +
  JSON.stringify(assets) +
  ";\n";
fs.mkdirSync("dist-site/server", { recursive: true });
fs.writeFileSync("dist-site/server/index.js", result);
