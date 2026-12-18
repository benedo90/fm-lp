import test from "node:test";
import assert from "node:assert/strict";
import { analyze, qualifies, interval } from "../src/analytics.ts";
import { snapshot, restoreEvents } from "../src/listens.ts";
const today = +new Date(2026, 11, 18),
  base = {
    path: "a",
    time: today + 1000,
    title: "Faixa",
    album: "LP",
    artist: "Voz",
    albumArtist: "Grupo",
    duration: 120,
    seconds: 60,
    source: "all",
    device: "PC",
  };
const older = { ...base, time: +new Date(2026, 11, 11), seconds: 120 };
const partial = {
  ...base,
  time: today + 5000,
  seconds: 5,
  artist: "Outra voz",
  device: "iPhone",
};
test("Metade da faixa ou quatro minutos", () => {
  assert.ok(
    !qualifies(59, 120) &&
      qualifies(60, 120) &&
      !qualifies(239, 600) &&
      qualifies(240, 600),
  );
});
test("Tempo parcial, comparações e primeira escuta", () => {
  const r = analyze([base, older, partial], new Map(), "Semana", 0, "", today);
  assert.equal(r.plays, 1);
  assert.equal(r.prior, 120);
  assert.equal(r.sum, 65);
  assert.equal(r.ranks["Álbuns"].length, 1);
  assert.equal(r.ranks["Álbuns"][0].first, older.time);
  assert.equal(r.heat[5][0], 65);
  assert.equal(r.bins[6].s, 65);
  const phone = analyze(
    [base, older, partial],
    new Map(),
    "Semana",
    0,
    "iPhone",
    today,
  );
  assert.equal(phone.plays, 0);
  assert.equal(phone.sum, 5);
});
test("Períodos adjacentes não duplicam dias", () => {
  for (const p of ["Hoje", "Semana", "Mês", "Ano"]) {
    const r = interval(p, 0, today, today),
      q = interval(p, 1, today, today);
    assert.equal(r.start, q.end);
    assert.equal(r.previous, q.start);
  }
});
test("Filtrar no outro aparelho mantém duração e artista do álbum", () => {
  const events = snapshot([partial]).events;
  const imported = restoreEvents([], events, []);
  assert.equal(imported[0].duration, 120);
  assert.equal(imported[0].albumArtist, "Grupo");
  assert.equal(analyze(imported, new Map(), "Tudo", 0, "", today).plays, 0);
});
