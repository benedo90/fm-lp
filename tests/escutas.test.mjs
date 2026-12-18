import test from "node:test";
import assert from "node:assert/strict";
import {
  combine,
  decode,
  snapshot,
  restoreEvents,
  LIMIT,
} from "../src/listens.ts";
const item = {
  path: "C:/Users/colecao/a.mp3",
  source: "list:particular",
  seconds: 17,
  time: 1670000000000,
  artist: "Artista",
  title: "Canção",
  album: "Disco",
};
const entry = { ...item, id: "device-session-a", device: "PC" };
test("O arquivo de escutas só contém o necessário e pode ser reimportado", () => {
  const s = snapshot([{ ...entry, notes: "pessoal", cover_art: "base64" }]);
  assert.deepEqual(Object.keys(s.events[0]).sort(), [
    "album",
    "artist",
    "device",
    "id",
    "seconds",
    "time",
    "title",
  ]);
  const combined = restoreEvents([entry], decode(s), []);
  assert.deepEqual(combined, [entry]);
  assert.equal(
    combine(s.events, [{ ...s.events[0], seconds: 42 }])[0].seconds,
    42,
  );
});
test("Uma sessão antiga vinda de um backup é reconhecida em outro caminho", () => {
  const legacy = decode({ fm: 1, log: [{ ...item, path: "ios-path" }] });
  assert.equal(restoreEvents([item], legacy, []).length, 1);
  assert.equal(restoreEvents([], legacy, [item])[0].path, item.path);
  assert.match(
    restoreEvents([], legacy, [item, { ...item, path: "ambiguous" }])[0].path,
    /^shared:/,
  );
});
test("A mesma faixa ouvida ao mesmo tempo em aparelhos distintos gera duas escutas", () => {
  const other = { ...entry, id: "phone-0001", device: "iPhone" };
  assert.equal(combine([entry], [other]).length, 2);
});
test("A ordem é estável e o histórico conserva as 8 mil escutas mais novas", () => {
  const many = Array.from({ length: LIMIT }, (_, i) => ({
    ...entry,
    id: "event-" + i,
    time: i + 1,
  }));
  const out = combine(many, [entry]);
  assert.equal(out.length, LIMIT);
  assert.equal(out[0].time, entry.time);
  assert.equal(out.at(-1).time, 2);
  assert.deepEqual(out, combine([entry], many));
});
test("Rejeita históricos com dados inválidos", () => {
  for (const patch of [
    { time: 0 },
    { time: 1.5 },
    { album: 3 },
    { seconds: NaN },
    { seconds: -10 },
  ]) {
    assert.throws(() =>
      decode({ fmStats: 1, events: [{ ...entry, ...patch }] }),
    );
  }
  assert.throws(() => decode({ fmStats: 2, events: [] }));
});
