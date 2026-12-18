import art0 from "./sleeves/0.jpg";
import art1 from "./sleeves/1.jpg";
import art2 from "./sleeves/2.jpg";
import art3 from "./sleeves/3.jpg";
import { parseBlob } from "music-metadata";
import { isTauri, invoke, convertFileSrc } from "@tauri-apps/api/core";
import type { Track, Playlist, Queue } from "./model";
import { unique, select, reconcile, albumKey } from "./model";
import zero from "./audio/0.mp3";
import one from "./audio/1.mp3";
import two from "./audio/2.mp3";
import three from "./audio/3.mp3";
export const desktop = isTauri();
export const hosted =
  !desktop && location.protocol === "https:" && import.meta.env.MODE === "pwa";
export const samples: Track[] = [
  "Luz rasante",
  "Febre",
  "Maré",
  "Sol a pino",
].map((title, i) => ({
  title,
  path: "fm-demo-" + i,
  artist: ["Entre Quadras", "Lina", "Sal", "Duna"][i],
  album: i === 0 ? "Depois da chuva" : title,
  year: 2026,
  number: i + 1,
  duration: [112, 94, 126, 86][i],
  demo: [zero, one, two, three][i],
  cover_art: [art0, art1, art2, art3][i],
}));
export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem("fm-lp-" + key);
    return raw ? (JSON.parse(raw) ?? fallback) : fallback;
  } catch {
    return fallback;
  }
}
export function save(key: string, data: unknown) {
  try {
    localStorage.setItem("fm-lp-" + key, JSON.stringify(data));
    return true;
  } catch {
    window.dispatchEvent(new Event("fm-storage-error"));
    return false;
  }
}
export function raw(key: string) {
  try {
    return localStorage.getItem("fm-lp-" + key) || "";
  } catch {
    return "";
  }
}
export function put(key: string, value: string) {
  try {
    localStorage.setItem("fm-lp-" + key, value);
  } catch {
    window.dispatchEvent(new Event("fm-storage-error"));
  }
}
export function restore(files: Track[], lists: Playlist[]) {
  const paths = files.map((t) => t.path),
    all = new Set(paths),
    prev = read<Queue | null>("session-v2", null);
  if (
    prev &&
    typeof prev.source === "string" &&
    Array.isArray(prev.base) &&
    Array.isArray(prev.order) &&
    Array.isArray(prev.history) &&
    all.has(prev.path)
  ) {
    const list = lists.find((p) => prev.source === "list:" + p.id);
    const fresh =
      prev.source === "all"
        ? paths
        : list
          ? list.trackPaths
          : prev.source.startsWith("album:")
            ? files
                .filter((t) => albumKey(t) === prev.source)
                .sort(
                  (a, b) =>
                    (a.disc || 1) - (b.disc || 1) ||
                    (a.number || 1e6) - (b.number || 1e6),
                )
                .map((t) => t.path)
            : prev.base;
    const q = reconcile(
      prev,
      fresh.filter((p) => all.has(p)),
    );
    if (q.order.length || !prev.order.length) return q;
  }
  const last = raw("last-track");
  const id = raw("active-playlist-id");
  const playlist = lists.find((p) => p.id === id);
  const queue = read<string[] | null>("last-playback-queue", null);
  const base = (
    playlist?.trackPaths || (Array.isArray(queue) ? queue : paths)
  ).filter((p) => all.has(p));
  const sh = read<{
    enabled?: boolean;
    history?: string[];
    forward?: string[];
    remaining?: string[];
  }>("shuffle-state", {});
  const rp = raw("repeat-mode");
  const repeat = rp === "all" || rp === "one" ? rp : "off";
  if (!base.length || !base.includes(last))
    return select(paths, "all", repeat, false);
  const q = select(
    base,
    playlist ? "list:" + playlist.id : queue ? "custom" : "all",
    repeat,
    !!sh.enabled,
    last,
  );
  if (sh.enabled) {
    q.history = (Array.isArray(sh.history) ? sh.history : []).filter((p) =>
      base.includes(p),
    );
    q.order = unique([
      ...q.history.filter((x) => x !== last),
      last,
      ...(Array.isArray(sh.forward) ? sh.forward.slice().reverse() : []),
      ...(Array.isArray(sh.remaining) ? sh.remaining : []),
      ...q.order,
    ]).filter((p) => base.includes(p));
  }
  return q;
}
let database: Promise<IDBDatabase> | undefined;
function db() {
  if (!database)
    database = new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open("fm-lp-offline", 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("audio");
        r.result.createObjectStore("tracks");
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  return database;
}
async function query<T>(store: string, key?: string) {
  const data = await db();
  return new Promise<T>((ok, no) => {
    const s = data.transaction(store).objectStore(store);
    const req = key === undefined ? s.getAll() : s.get(key);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
}
async function copyWeb(path: string, file?: Blob, track?: Track) {
  const data = await db();
  return new Promise<void>((ok, no) => {
    const tx = data.transaction(["audio", "tracks"], "readwrite");
    tx.oncomplete = () => ok();
    tx.onabort = () => no(tx.error || Error("Espaço insuficiente"));
    if (file && track) {
      tx.objectStore("audio").put(file, path);
      tx.objectStore("tracks").put(track, path);
    } else {
      tx.objectStore("audio").delete(path);
      tx.objectStore("tracks").delete(path);
    }
  });
}
export function coverThumbnail(url: string, side = 380) {
  return new Promise<string>((ok) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      const size =
        Math.min(side, image.naturalWidth, image.naturalHeight) || side;
      canvas.width = canvas.height = size;
      const dim = Math.min(image.naturalWidth, image.naturalHeight);
      canvas
        .getContext("2d")!
        .drawImage(
          image,
          (image.naturalWidth - dim) / 2,
          (image.naturalHeight - dim) / 2,
          dim,
          dim,
          0,
          0,
          size,
          size,
        );
      ok(canvas.toDataURL("image/jpeg", 0.88));
    };
    image.onerror = () => ok("");
    image.src = url;
  });
}
export async function importWeb(files: File[], progress: (s: string) => void) {
  let count = 0,
    skipped = 0;
  for (const file of files) {
    if (
      !/\.(mp3|m4a|aac|flac|wav|opus|ogg|aiff?|wma|alac|webm|mp4)$/i.test(
        file.name,
      )
    ) {
      skipped++;
      continue;
    }
    progress(file.name);
    const path = "web:" + file.name + ":" + file.size + ":" + file.lastModified;
    if (
      (await query<Track>("tracks", path)) &&
      (await query<Blob>("audio", path))?.size === file.size
    ) {
      skipped++;
      continue;
    }
    const tr: Track = {
      path,
      title: file.name.replace(/\.[^.]+$/, ""),
      artist: "Artista desconhecido",
      album: "Álbum desconhecido",
      cover_art: null,
      duration: 0,
      size: file.size,
    };
    try {
      const { common: c, format: f } = await parseBlob(file, {
        duration: true,
      });
      Object.assign(tr, {
        title: c.title || tr.title,
        artist: c.artist || tr.artist,
        album: c.album || tr.album,
        duration: f.duration || 0,
        disc: c.discNumber,
        number: c.trackNumber,
        year: c.year,
        album_artist: c.albumArtist,
      });
      const pic = c.picture?.[0];
      if (pic && /^image\/(jpe?g|png|webp|gif)$/i.test(pic.format)) {
        const temp = URL.createObjectURL(
          new Blob([new Uint8Array(pic.data)], { type: pic.format }),
        );
        tr.cover_art = await coverThumbnail(temp, 850);
        URL.revokeObjectURL(temp);
      }
    } catch {
      /* O áudio ainda pode ser reproduzido sem metadados. */
    }
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    const mime: Record<string, string> = {
      mp3: "audio/mpeg",
      m4a: "audio/mp4",
      wav: "audio/wav",
      aac: "audio/aac",
      flac: "audio/flac",
      ogg: "audio/ogg",
      opus: "audio/ogg",
    };
    const type = mime[ext] || file.type;
    // Materializa uma cópia independente de referências temporárias do app Arquivos.
    const parts: ArrayBuffer[] = [];
    for (let start = 0; start < file.size; start += 4 * 1024 * 1024)
      parts.push(
        await file.slice(start, start + 4 * 1024 * 1024).arrayBuffer(),
      );
    const local = new Blob(parts, { type });
    if (!file.size || local.size !== file.size) {
      skipped++;
      continue;
    }
    await copyWeb(path, local, tr);
    count++;
  }
  return [count, skipped, 0];
}
export const webRemove = (path: string) => copyWeb(path);
export async function loadTracks() {
  const files = desktop
    ? await invoke<Track[]>("list_music")
    : await query<Track[]>("tracks");
  return files.sort((a, b) =>
    a.title.localeCompare(b.title, "pt-BR", { numeric: true }),
  );
}
export async function sound(t: Track) {
  if (t.demo) return t.demo;
  if (desktop) return convertFileSrc(t.path);
  const file = await query<File>("audio", t.path);
  if (!file) throw Error("O arquivo não está mais disponível.");
  return URL.createObjectURL(file);
}

export async function checkAudio(tracks: Track[]) {
  let missing = 0;
  for (const t of tracks) {
    const blob = await query<Blob>("audio", t.path);
    if (!blob || blob.size !== t.size || blob.size === 0) {
      missing++;
      continue;
    }
    try {
      await blob.slice(-1).arrayBuffer();
    } catch {
      missing++;
    }
  }
  return missing;
}
