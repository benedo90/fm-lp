import type { Listen, Track } from "./model.ts";

// Only these fields can cross a device boundary. File paths and playlists stay local.
export type Stamp = Pick<
  Listen,
  "duration" | "albumArtist" | "time" | "title" | "artist" | "album" | "seconds"
> & { id: string; device: string };
export type Snapshot = { fmStats: 1; events: Stamp[] };
export const LIMIT = 8000;
function key(t: string) {
  return t.normalize("NFC").toLowerCase().trim();
}
export function songKey(x: Pick<Stamp, "title" | "artist" | "album">) {
  return JSON.stringify([key(x.artist), key(x.title), key(x.album)]);
}
const isName = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 1024;
export function eventId(e: Listen | Stamp) {
  if (typeof e.id === "string" && /^[a-z0-9_-]{5,96}$/i.test(e.id)) return e.id;
  // Older backups have a millisecond start time but no device ID.
  let hash = 2166136261;
  for (const c of songKey(e))
    hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return "v1-" + e.time + "-" + (hash >>> 0).toString(36);
}
export function project(e: Listen | Stamp): Stamp {
  const { time, seconds, title, artist, album } = e;
  if (
    ![title, artist, album].every(isName) ||
    !Number.isSafeInteger(time) ||
    time <= 0 ||
    time > 8640000000000000 ||
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    seconds > 31536000
  )
    throw Error("Escuta inválida.");
  const device =
    typeof e.device === "string" && /^[\p{L}\p{N} ._()-]{1,36}$/u.test(e.device)
      ? e.device
      : "Anterior";
  return {
    id: eventId(e),
    device,
    time,
    title,
    artist,
    album,
    seconds,
    ...(typeof e.duration === "number" &&
    Number.isFinite(e.duration) &&
    e.duration > 0
      ? { duration: e.duration }
      : {}),
    ...(isName(e.albumArtist) ? { albumArtist: e.albumArtist } : {}),
  };
}
export function decode(raw: unknown): Stamp[] {
  const v = raw as {
    fmStats?: number;
    events?: Stamp[];
    fm?: number;
    log?: Listen[];
  } | null;
  const a = v?.fmStats === 1 ? v.events : v?.fm === 1 ? v.log : null;
  if (!Array.isArray(a) || a.length > LIMIT)
    throw Error("Escolha um arquivo de escutas ou backup do FM LP.");
  return a.map(project);
}
export function combine<T extends Stamp>(a: T[], b: T[]): T[] {
  const index = new Map<string, T>();
  for (const row of [...a, ...b]) {
    const prev = index.get(row.id);
    if (!prev) index.set(row.id, row);
    else
      index.set(row.id, {
        ...prev,
        seconds: Math.max(row.seconds, prev.seconds),
        ...(row.duration && !prev.duration ? { duration: row.duration } : {}),
        ...(row.albumArtist && !prev.albumArtist
          ? { albumArtist: row.albumArtist }
          : {}),
      });
  }
  return [...index.values()]
    .sort((x, y) => y.time - x.time || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
    .slice(0, LIMIT);
}
export function snapshot(log: Listen[]): Snapshot {
  return { fmStats: 1, events: combine([], log.map(project)) };
}
export function restoreEvents(
  log: Listen[],
  remote: Stamp[],
  tracks: Track[],
): Listen[] {
  const bySong = new Map<string, string>(),
    local = new Set<string>();
  for (const t of tracks) {
    if (t.demo) continue;
    const k = songKey(t);
    bySong.set(k, bySong.has(k) ? "" : t.path);
    local.add(t.path);
  }
  const old = log.map((l) => ({ ...l, ...project(l) }));
  const others = remote.map((l) => ({
    ...l,
    path: "shared:" + l.id,
    source: "shared",
  }));
  return combine(old, others).map((l) =>
    local.has(l.path) ? l : { ...l, path: bySong.get(songKey(l)) || l.path },
  );
}
