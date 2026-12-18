import { songKey } from "./listens.ts";
import { albumKey } from "./model.ts";
import type { Listen, Track, Playlist } from "./model.ts";

export const days = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const dayLabel = (date: number) =>
  new Date(date).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
export const dayStart = (d: number) => new Date(d).setHours(0, 0, 0, 0);
function shift(d: number, n: number) {
  const date = new Date(d);
  return date.setDate(date.getDate() + n);
}
export function interval(
  period: string,
  offset: number,
  today: number,
  oldest: number,
) {
  const tomorrow = shift(today, 1);
  if (period === "Tudo")
    return {
      start: dayStart(Math.min(today, oldest)),
      end: tomorrow,
      previous: 0,
    };
  const size =
    period === "Semana"
      ? 7
      : period === "Mês"
        ? 30
        : period === "Hoje"
          ? 1
          : 365;
  const end = shift(tomorrow, -offset * size);
  return { start: shift(end, -size), end, previous: shift(end, -2 * size) };
}
export function qualifies(seconds: number, duration?: number) {
  // Keep old plays when neither the backup nor the local library knows their length.
  return duration && duration > 0
    ? seconds >= Math.min(duration / 2, 240)
    : seconds > 0;
}
const key = (s: string) => s.normalize("NFC").toLowerCase().trim();
export const recordKey = (artist: string, album: string) =>
  JSON.stringify([key(artist), key(album)]);
export type Rank = {
  id: string;
  name: string;
  artist: string;
  n: number;
  s: number;
  first: number;
  row: Listen;
  track?: Track;
};
export function analyze(
  log: Listen[],
  tracks: Map<string, Track>,
  period: string,
  offset: number,
  device: string,
  today: number,
  tags: Record<string, string[]> = {},
  lists: Playlist[] = [],
) {
  const rows = log.filter(
    (e) => !device || (e.device || "Anterior") === device,
  );
  const { start, end, previous } = interval(
    period,
    offset,
    today,
    Math.min(today, ...rows.map((e) => e.time)),
  );
  const len = Math.round((end - start) / 86400000);
  const count = period === "Hoje" ? 6 : len <= 7 ? len : len <= 30 ? 6 : 12;
  const edge = (i: number) =>
    period === "Hoje"
      ? new Date(start).setHours(4 * i)
      : shift(start, Math.floor((i * len) / count));
  const bins = Array.from({ length: count }, (_, i) => {
    const t = edge(i),
      d = new Date(t);
    const label =
      period === "Hoje"
        ? i * 4 + "h"
        : len <= 7
          ? days[d.getDay()]
          : d.getDate() + "/" + (1 + d.getMonth());
    return {
      t,
      label,
      s: 0,
      hint:
        period === "Hoje"
          ? i * 4 + "h – " + (i * 4 + 4) + "h"
          : dayLabel(t) + (len > 7 ? " – " + dayLabel(edge(i + 1) - 1) : ""),
    };
  });
  const groups: Record<string, Map<string, Rank>> = {};
  for (const name of [
    "Faixas",
    "Álbuns",
    "Artistas",
    "Tags",
    "Playlists",
    "Aparelhos",
  ])
    groups[name] = new Map();
  const heat = days.map(() => Array<number>(12).fill(0));
  const firsts = new Map<string, number>(),
    dates = new Map<number, number>();
  const playlists = new Map(lists.map((l) => ["list:" + l.id, l.name]));
  let sum = 0,
    prior = 0,
    plays = 0;
  for (const row of rows) {
    const { seconds: s, time } = row;
    if (time >= end) continue;
    const track = tracks.get(row.path);
    const artist = row.albumArtist || track?.album_artist || row.artist;
    const qualifiesPlay = qualifies(s, row.duration || track?.duration);
    const current = time >= start;
    if (current) {
      sum += s;
      const date = new Date(time),
        day = dayStart(time);
      dates.set(day, (dates.get(day) || 0) + s);
      heat[date.getDay()][Math.floor(date.getHours() / 2)] += s;
      for (let i = bins.length - 1; i >= 0; i--)
        if (time >= bins[i].t) {
          bins[i].s += s;
          break;
        }
      if (qualifiesPlay) plays++;
    } else if (previous && time >= previous) prior += s;
    function add(group: string, name: string, detail = "", id = key(name)) {
      if (!name.trim()) return;
      const k = group + id;
      if (qualifiesPlay)
        firsts.set(k, Math.min(time, firsts.get(k) ?? Infinity));
      if (!current) return;
      const map = groups[group];
      const r = map.get(id) ?? {
        id,
        name,
        artist: detail,
        n: 0,
        s: 0,
        first: 0,
        row,
        track,
      };
      if (!r.track?.cover_art && track) r.track = track;
      r.s += s;
      if (qualifiesPlay) r.n++;
      map.set(id, r);
    }
    add("Faixas", row.title, row.artist, songKey(row));
    add("Artistas", row.artist);
    if (key(row.album) !== "álbum desconhecido")
      add("Álbuns", row.album, artist, recordKey(artist, row.album));
    if (current) {
      add("Aparelhos", row.device || "Anterior");
      add("Playlists", playlists.get(row.source) || "");
      for (const tag of new Set([
        ...(tags[row.path] || []),
        ...(track ? tags[albumKey(track)] || [] : []),
        ...(tags[row.source] || []),
      ]))
        add("Tags", tag);
    }
  }
  const ranks: Record<string, Rank[]> = {};
  for (const [group, map] of Object.entries(groups)) {
    for (const r of map.values()) r.first = firsts.get(group + r.id) ?? 0;
    ranks[group] = Array.from(map.values()).sort(
      (a, b) => b.n - a.n || b.s - a.s || a.name.localeCompare(b.name),
    );
  }
  return { ranks, sum, prior, plays, heat, dates, bins, start, end };
}
