export type Track = {
  path: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  cover_art: string | null;
  album_artist?: string | null;
  number?: number | null;
  disc?: number | null;
  year?: number | null;
  size?: number;
  demo?: string;
};
export type Playlist = {
  id: string;
  name: string;
  description: string;
  trackPaths: string[];
  createdAt: string;
};
export type Entry = {
  id: string;
  time: number;
  text: string;
  path: string;
  title: string;
  artist: string;
};
export type Listen = {
  duration?: number;
  albumArtist?: string;
  id?: string;
  device?: string;
  time: number;
  path: string;
  title: string;
  artist: string;
  album: string;
  seconds: number;
  source: string;
};
export type Album = {
  id: string;
  title: string;
  artist: string;
  tracks: Track[];
  cover_art: string | null;
};
export type RepeatMode = "off" | "all" | "one";
export type Queue = {
  path: string;
  order: string[];
  base: string[];
  source: string;
  shuffle: boolean;
  repeat: RepeatMode;
  history: string[];
  gap?: number;
};
export const unique = (list: string[]) => [...new Set(list)];
export const albumKey = (t: Track) =>
  "album:" +
  JSON.stringify([t.album.trim(), t.album_artist?.trim() || t.artist.trim()]);
export const known = (t: Track) =>
  !!t.album.trim() && t.album.trim() !== "Álbum desconhecido";
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
export function groupAlbums(tracks: Track[]) {
  const map = new Map<string, Album>();
  for (const t of tracks) {
    if (!known(t)) continue;
    const id = albumKey(t);
    if (!map.has(id))
      map.set(id, {
        id,
        title: t.album.trim(),
        artist: t.album_artist?.trim() || t.artist,
        tracks: [],
        cover_art: null,
      });
    const album = map.get(id)!;
    album.tracks.push(t);
    album.cover_art ||= t.cover_art;
  }
  for (const a of map.values())
    a.tracks.sort(
      (x, y) =>
        (x.disc || 1) - (y.disc || 1) ||
        (x.number || 1e6) - (y.number || 1e6) ||
        x.title.localeCompare(y.title, "pt-BR", { numeric: true }),
    );
  return [...map.values()].sort((x, y) =>
    x.title.localeCompare(y.title, "pt-BR"),
  );
}
export function shufflePaths(paths: string[]) {
  const result = unique(paths);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
export function select(
  paths: string[],
  source: string,
  repeat: RepeatMode,
  shuffle: boolean,
  pick?: string,
): Queue {
  const base = unique(paths);
  const order = shuffle
    ? pick
      ? [pick, ...shufflePaths(base.filter((p) => p !== pick))]
      : shufflePaths(base)
    : base;
  return {
    path: pick || order[0] || "",
    base,
    order,
    repeat,
    shuffle,
    source,
    history: [],
  };
}
export function reconcile(q: Queue, paths: string[]): Queue {
  const base = unique(paths),
    allowed = new Set(base),
    before = new Set(q.order);
  const order =
    q.shuffle || q.source === "custom"
      ? [
          ...q.order.filter((p) => allowed.has(p)),
          ...base.filter((p) => !before.has(p)),
        ]
      : base;
  const index = q.order.indexOf(q.path);
  const gap = order.includes(q.path)
    ? undefined
    : q.order.slice(0, index < 0 ? q.gap : index).filter((x) => allowed.has(x))
        .length;
  return {
    ...q,
    base,
    order,
    gap,
    history: q.history.filter((p) => allowed.has(p)),
  };
}
// Fim natural respeita os três modos. Avanço manual sempre permite mudar de faixa.
export function advance(q: Queue, dir: 1 | -1, ended = false): Queue | null {
  if (ended && q.repeat === "one" && q.path) return q;
  if (!q.order.length) return null;
  const index = q.order.indexOf(q.path);
  const next = index < 0 ? (q.gap ?? 0) + (dir === 1 ? 0 : -1) : index + dir;
  let order = q.order;
  if (next >= order.length) {
    if (ended && q.repeat === "off") return null;
    if (q.shuffle) {
      order = shufflePaths(order);
      if (order.length > 1 && order[0] === q.path)
        [order[1], order[0]] = [order[0], order[1]];
    }
  }
  let path = order[(next + order.length) % order.length];
  let history = q.history;
  if (q.shuffle) {
    if (dir === 1) {
      if (index >= 0) history = [...history, q.path].slice(-200);
    } else if (history.length) {
      path = history[history.length - 1];
      history = history.slice(0, -1);
      if (next < 0 || order[next] !== path)
        order = [path, ...order.filter((p) => p !== path)];
    } else if (next < 0) return null;
  }
  return { ...q, path, order, history, gap: undefined };
}
export function reorder(paths: string[], from: string, to: string) {
  const items = [...paths],
    a = items.indexOf(from),
    b = items.indexOf(to);
  if (a >= 0 && b >= 0) items.splice(b, 0, ...items.splice(a, 1));
  return items;
}
export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  const s = Math.floor(Math.max(0, seconds));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
export function elapsed(x: number) {
  x = Math.round(x);
  return x < 60
    ? x + " s"
    : x < 3600
      ? Math.floor(x / 60) + " min"
      : Math.floor(x / 3600) + " h " + Math.floor((x % 3600) / 60) + " min";
}
export const count = (x: number) => (x === 1 ? "1 faixa" : x + " faixas");
export const uid = () =>
  crypto.randomUUID?.() ||
  Date.now().toString(36) + Math.random().toString(36).slice(2);
export const dateTime = (time: number) =>
  new Date(time).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
export function isPlaylist(p: unknown): p is Playlist {
  if (!p || typeof p !== "object") return false;
  const a = p as Playlist;
  return (
    typeof a.id === "string" &&
    typeof a.name === "string" &&
    Array.isArray(a.trackPaths) &&
    a.trackPaths.every((x) => typeof x === "string")
  );
}
