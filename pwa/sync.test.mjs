import assert from "node:assert/strict";
import test from "node:test";
import api from "../dist-site/server/index.js";

const url = "https://player.example.org";
const sample = {
  id: "abc12",
  device: "Tablet",
  artist: "Lina",
  title: "Sertão",
  album: "Amanhã",
  seconds: 15,
  time: 1690000000000,
};
function fakeBucket() {
  let n = 0;
  const data = new Map();
  return {
    async get(key) {
      return data.get(key);
    },
    async put(key, body, { onlyIf: c }) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      const old = data.get(key);
      if (
        c.etagMatches
          ? old?.etag !== c.etagMatches
          : old && c.etagDoesNotMatch === "*"
      )
        return null;
      const now = { etag: String(++n), text: async () => body };
      data.set(key, now);
      return now;
    },
  };
}
function post(bucket, list, user = "owner", origin = url) {
  return api.fetch(
    new Request(url + "/api/escutas", {
      method: "POST",
      headers: {
        "oai-authenticated-user-id": user,
        "Content-Type": "application/json",
        "X-FM-LP": "escutas",
        Origin: origin,
      },
      body: JSON.stringify({ fmStats: 1, events: list }),
    }),
    { BUCKET: bucket },
  );
}
test("A conta e a origem são obrigatórias para combinar arquivos", async () => {
  const b = fakeBucket();
  assert.equal((await post(b, [sample], "")).status, 401);
  assert.equal(
    (await post(b, [sample], "owner", "https://example.org")).status,
    403,
  );
  assert.equal((await post(b, [{ ...sample, seconds: -1 }])).status, 400);
  assert.equal(
    (await post(b, [{ ...sample, path: "/music", journal: "não enviar" }]))
      .status,
    200,
  );
  assert.deepEqual((await (await post(b, [])).json()).events, [sample]);
  assert.deepEqual((await (await post(b, [], "another")).json()).events, []);
});
test("Sincronização simultânea preserva os três aparelhos e a duração maior", async () => {
  const b = fakeBucket();
  const all = [
    sample,
    { ...sample, id: "iphone-1234", device: "iPhone" },
    { ...sample, id: "pc-123456", device: "PC" },
  ];
  const results = await Promise.all(all.map((x) => post(b, [x])));
  assert.ok(results.every((r) => r.status === 200));
  assert.deepEqual((await (await post(b, [])).json()).events, all);
  await Promise.all([
    post(b, [{ ...sample, seconds: 98 }]),
    post(b, [{ ...sample, seconds: 37 }]),
  ]);
  const merged = await (await post(b, all)).json();
  assert.equal(merged.events.length, 3);
  assert.equal(merged.events[0].seconds, 98);
});
test("Todos os arquivos do modo offline e o intervalo de áudio são legíveis", async () => {
  const open = (p, headers = {}) =>
    api.fetch(new Request(url + p, { headers }), {});
  const sw = await (await open("/sw.js")).text();
  const files = JSON.parse(sw.match(/^const FILES=(\[.*?\]), CACHE/)[1]);
  for (const path of files) {
    const r = await open(path);
    assert.equal(r.status, 200, path);
    assert.ok((await r.arrayBuffer()).byteLength > 64);
  }
  const song = files.find((x) => x.endsWith(".mp3"));
  const r = await open(song, { Range: "bytes=0-1" });
  assert.equal(r.status, 206);
  assert.equal((await r.arrayBuffer()).byteLength, 2);
  assert.ok(!files.some((p) => p.includes("/api/")));
});
