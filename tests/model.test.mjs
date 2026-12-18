import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  select,
  reconcile,
  reorder,
  groupAlbums,
  isPlaylist,
  norm,
  formatTime,
} from "../src/model.ts";
const abc = ["a", "b", "c"];
const start = (r = "off", sh = false, pick = "a") =>
  select(abc, "list:1", r, sh, pick);
test("Agrupa por artista do álbum e ordena por disco e faixa", () => {
  const songs = [
    ["A", 1, 2],
    ["B", 2, 1],
    ["Z", 1, 1],
  ].map(([title, disc, number]) => ({
    title,
    artist: title,
    disc,
    number,
    album: "Sol",
    album_artist: "Grupo",
  }));
  const groups = groupAlbums([
    ...songs,
    { ...songs[0], album: "Álbum desconhecido" },
    { ...songs[1], album_artist: "Outro" },
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups[0].tracks.map((x) => x.title),
    ["Z", "A", "B"],
  );
});
test("Busca ignora acentos e caixa", () =>
  assert.equal(norm("  CÉU de Brasília "), "ceu de brasilia"));
test("Reordena nos dois sentidos e preserva a entrada", () => {
  assert.deepEqual(reorder(abc, "a", "c"), ["b", "c", "a"]);
  assert.deepEqual(reorder(abc, "b", "a"), ["b", "a", "c"]);
  assert.deepEqual(reorder(abc, "d", "a"), abc);
  assert.deepEqual(abc, ["a", "b", "c"]);
});
test("Fim de fila sem repetição para o áudio, avanço manual volta ao início", () => {
  const last = start("off", false, "c");
  assert.equal(advance(last, 1, true), null);
  assert.equal(advance(last, 1).path, "a");
  assert.equal(advance(start(), -1).path, "c");
});
test("Repetir uma mantém a faixa só no fim natural", () => {
  const q = start("one");
  assert.equal(advance(q, 1, true).path, "a");
  assert.equal(advance(q, 1).path, "b");
});
test("Repetir a fila também funciona com uma única música", () => {
  assert.equal(advance(start("all", false, "c"), 1, true).path, "a");
  assert.equal(advance(select(["a"], "all", "all", false), 1, true).path, "a");
});
test("Aleatório toca cada faixa uma vez e volta pelo histórico", () => {
  for (let i = 0; i < 64; i++) {
    let q = start("off", true);
    const seen = [q.path];
    for (let j = 0; j < 2; j++) {
      q = advance(q, 1, true);
      seen.push(q.path);
    }
    assert.equal(advance(q, 1, true), null);
    assert.equal(advance(q, -1).path, seen[1]);
    assert.deepEqual([...seen].sort(), abc);
    const again = advance({ ...q, repeat: "all" }, 1, true);
    assert.notEqual(again.path, q.path);
    assert.equal(advance(again, -1).path, q.path);
  }
});
test("Remover a música atual preserva a reprodução e a próxima posição", () => {
  let q = reconcile(start("off", false, "b"), ["a", "c"]);
  assert.equal(q.path, "b");
  assert.equal(advance(q, 1, true).path, "c");
  assert.equal(advance(q, -1).path, "a");
  assert.equal(advance(reconcile(q, []), 1, true), null);
});
test("Atualizar uma lista embaralhada inclui músicas novas sem repetir", () => {
  const q = start("off", true);
  const fresh = reconcile(q, ["a", "c", "d", "d"]);
  assert.deepEqual(fresh.order, ["a", "c", "d"]);
  assert.deepEqual(select([...abc, ...abc], "all", "off", false).order, abc);
});
test("Formato de playlists antigas e tempo de áudio", () => {
  assert.ok(isPlaylist({ id: "a", name: "Noite", trackPaths: ["p"] }));
  assert.ok(!isPlaylist({ id: "a", name: "Noite", trackPaths: [1] }));
  assert.equal(formatTime(NaN), "0:00");
  assert.equal(formatTime(123), "2:03");
});
test("A faixa removida de uma playlist aleatória não reaparece no histórico", () => {
  const q = reconcile({ ...start("off", true, "a"), order: ["a", "b", "c"] }, [
    "b",
    "c",
  ]);
  const next = advance(q, 1, true);
  assert.equal(next.path, "b");
  assert.deepEqual(next.history, []);
  assert.equal(advance(next, -1), null);
});
