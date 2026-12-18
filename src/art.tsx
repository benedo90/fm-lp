import type { Track } from "./model";
import { memo, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { coverThumbnail } from "./storage";
const cache = new Map<string, string>();
// Gravuras procedurais: o mesmo disco sem capa sempre recebe a mesma paisagem.
export function sleeve(key: string, n = 0) {
  const id = key + "_" + n;
  if (cache.has(id)) return cache.get(id)!;
  const demo = key === "Entre quadras";
  let seed = Array.from(id).reduce(
    (v, c) => Math.imul(v ^ c.charCodeAt(0), 16777619) >>> 0,
    2166136261,
  );
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const canvas = document.createElement("canvas");
  const size = demo ? 900 : 360;
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.scale(size / 900, size / 900);
  const palettes = [
    [
      "#193a46",
      "#86a79a",
      "#e6c795",
      "#ff7047",
      "#85988b",
      "#597977",
      "#315c5b",
      "#204448",
      "#152e32",
      "#10282a",
      "#0c1e22",
    ],
    [
      "#24223f",
      "#a68aa6",
      "#f1bda3",
      "#faefbb",
      "#ae7990",
      "#925e7b",
      "#614268",
      "#45324d",
      "#342d41",
      "#262435",
      "#1c1a2a",
    ],
    [
      "#5f311f",
      "#ee8852",
      "#f8cd92",
      "#fceab0",
      "#db6b45",
      "#a6513b",
      "#873931",
      "#613533",
      "#472d2e",
      "#35232a",
      "#1a1a1c",
    ],
    [
      "#17253d",
      "#7394b6",
      "#cbdac6",
      "#fff0bf",
      "#8396a5",
      "#607592",
      "#3d617e",
      "#365072",
      "#29375d",
      "#242f43",
      "#152031",
    ],
  ];
  const pal = palettes[demo ? n % 3 : Math.floor(rand() * 4)];
  const sky = c.createLinearGradient(0, 0, 0, 640);
  sky.addColorStop(0, pal[0]);
  sky.addColorStop(0.58, pal[1]);
  sky.addColorStop(1, pal[2]);
  c.fillStyle = sky;
  c.fillRect(0, 0, 900, 900);
  for (let a = 0; a < 180; a++) {
    c.fillStyle = "rgba(255,247,220," + rand() * 0.56 + ")";
    c.fillRect(rand() * 900, rand() * 350, 1 + rand() * 2, 1 + rand() * 2);
  }
  const x = demo ? 579 : 245 + rand() * 440,
    y = demo ? 371 : 300 + rand() * 130;
  c.fillStyle = pal[3];
  c.beginPath();
  c.arc(x, y, demo ? 146 : 80 + rand() * 120, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 1;
  c.strokeStyle = "#fff7da80";
  c.beginPath();
  c.arc(x, y, 166, 0, Math.PI * 2);
  c.stroke();
  for (let i = 0; i < 22; i++) {
    c.fillStyle = "#fff0d42c";
    c.fillRect(rand() * 880, 300 + rand() * 175, rand() * 215, rand() * 2.7);
  }
  for (let i = 0; i < 7; i++) {
    c.fillStyle = pal[4 + i];
    const a = rand() * 14,
      b = rand() * 45,
      d = rand() * 25;
    c.beginPath();
    c.moveTo(0, 900);
    let offset = 0;
    for (let u = 0; u <= 900; u++) {
      offset = offset * 0.965 + (rand() - 0.5) * 3.1;
      const m =
        464 +
        56 * i +
        34 * Math.sin(u * 0.007 + a) +
        8 * Math.sin(u * 0.036 + b) +
        14 * Math.sin(u * 0.018 + d) +
        offset +
        (i % 2 === 0 ? 1 : -1) * (u - 450) * 0.14;
      c.lineTo(u, m);
    }
    c.lineTo(900, 900);
    c.fill();
  }
  if (demo) {
    c.fillStyle = "#f7f4de";
    c.font = "normal 84px Georgia,serif";
    c.fillText("Entre quadras", 54, 116);
    c.font = "20px monospace";
    c.fillText("F M   L P    /    0 0 1", 60, 166);
    c.font = "17px monospace";
    c.fillText("ESTUDOS PARA ESCUTA", 55, 845);
    c.fillText("33 ⅓", 784, 845);
    c.strokeStyle = "#f7f4de";
    c.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.arc(815, 91, 11 + 8 * i, 0, Math.PI * 2);
      c.stroke();
    }
  }
  const img = c.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const g = (rand() + rand() - 1) * 39;
    for (let j = 0; j < 3; j++) img.data[i + j] += g;
  }
  c.putImageData(img, 0, 0);
  const url = canvas.toDataURL("image/jpeg", 0.91);
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  cache.set(id, url);
  return url;
}
// Limita o número de leituras simultâneas e compartilha as capas entre o player e a lista.
const covers = new Map<string, Promise<string>>();
let active = 0;
const waiters: Array<() => void> = [];
export function loadCover(path: string) {
  let work = covers.get(path);
  if (!work) {
    work = (async () => {
      if (active >= 4)
        await new Promise<void>((resume) => waiters.push(resume));
      active++;
      try {
        const data = await invoke<string | null>("get_cover", { path });
        return data ? await coverThumbnail(data, 1000) : "";
      } catch {
        return "";
      } finally {
        active--;
        waiters.shift()?.();
      }
    })();
    if (covers.size >= 150) covers.delete(covers.keys().next().value!);
    covers.set(path, work);
  }
  return work;
}
export function useArt(t?: Track) {
  const [loaded, set] = useState({ path: "", src: "" });
  const path = t?.cover_art === "@cover" ? t.path : "";
  useEffect(() => {
    if (!path) return;
    let live = true;
    loadCover(path).then((src) => {
      if (live) set({ path, src });
    });
    return () => {
      live = false;
    };
  }, [path]);
  return (
    (path ? (loaded.path === path ? loaded.src : "") : t?.cover_art) ||
    sleeve(
      t?.album === "Álbum desconhecido"
        ? t.artist + t.title
        : t?.album || "FM LP",
      t?.demo ? (t.number || 1) - 1 : 0,
    )
  );
}
export const Cover = memo(function Cover({
  track,
  alt = "",
  className = "",
}: {
  track?: Track;
  alt?: string;
  className?: string;
}) {
  const [bad, setBad] = useState("");
  const img = useArt(track);
  return (
    <img
      draggable={false}
      className={"cover " + className}
      alt={alt}
      loading="lazy"
      src={bad === img ? sleeve(track?.title || "FM LP") : img}
      onError={() => setBad(img)}
    />
  );
});
