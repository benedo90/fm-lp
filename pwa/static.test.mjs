import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (path) => fs.readFileSync("dist-pwa/" + path, "utf8");
const html = read("index.html"),
  manifest = JSON.parse(read("manifest.webmanifest")),
  worker = read("sw.js");
const precache = JSON.parse(
  worker.split("const FILES=")[1].split(", VERSION=")[0],
);
test("Todos os recursos são locais e funcionam em subpastas", () => {
  for (const p of [
    ...precache,
    ...manifest.icons.map((icon) => icon.src),
    manifest.start_url,
    manifest.scope,
    manifest.id,
    ...Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), (m) => m[1]).filter(
      (p) => !p.startsWith("data:"),
    ),
  ]) {
    assert.ok(p.startsWith("./"), p);
    assert.ok(fs.existsSync("dist-pwa/" + p));
    assert.ok(precache.includes(p));
  }
  assert.ok(precache.includes("./"));
  assert.ok(precache.filter((f) => f.endsWith(".mp3")).length === 4);
});
test("O player não usa o servidor privado nem login para escutas", () => {
  const js = precache
    .filter((f) => f.endsWith(".js"))
    .map(read)
    .join("");
  assert.doesNotMatch(
    js + worker + html,
    /chatgpt\.site|\/api\/escutas|trocar_escutas|oai-authenticated-user-id/,
  );
  assert.match(html, /fm-lp-shell/);
  assert.ok(precache.includes("./manifest.webmanifest"));
});
