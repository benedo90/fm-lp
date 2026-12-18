import { useState, useRef, useEffect, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { advance, select, formatTime, reconcile, unique } from "./model";
import type { Track, Queue, Listen, Playlist } from "./model";
import {
  desktop,
  sound,
  read,
  save,
  raw,
  put,
  restore,
  coverThumbnail,
} from "./storage";
import { restoreEvents, snapshot } from "./listens";
import type { Stamp } from "./listens";
import { uid } from "./model";
import { useArt } from "./art";

export function usePlayer(
  tracks: Track[],
  playlists: Playlist[],
  ready: boolean,
  notify: (s: string) => void,
) {
  const map = useMemo(() => new Map(tracks.map((t) => [t.path, t])), [tracks]);
  const [q, setQ] = useState<Queue>(() => select([], "all", "off", false));
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [vol, volume] = useState(() =>
    Math.min(1, Math.max(0, Number(read("volume", 0.7)) || 0)),
  );
  const [log, setLog] = useState<Listen[]>(() => read("listens", []));
  const [hub, setHub] = useState("");
  const [full, setFull] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const current = map.get(q.path);
  const artwork = useArt(current);
  const pending = useRef(false),
    initial = useRef(0),
    started = useRef(false);
  const last = useRef(0),
    stamp = useRef(0),
    entry = useRef(0),
    seconds = useRef(0);
  const latest = useRef(log);
  const backup = () => save("listens", latest.current);
  const listenId = useRef("");
  function mergeLog(remote: Stamp[]) {
    const merged = restoreEvents(latest.current, remote, tracks);
    const before = latest.current.length;
    if (!save("listens", merged))
      throw Error(
        "Espaço local insuficiente. Exporte os dados antes de continuar.",
      );
    latest.current = merged;
    setLog(merged);
    return merged.length - before;
  }
  function exportLog() {
    return snapshot(latest.current);
  }
  function replaceLog(incoming: Listen[]) {
    latest.current = restoreEvents(incoming, [], tracks);
    entry.current = 0;
    seconds.current = 0;
    setLog(latest.current);
    backup();
  }
  function clearLog() {
    latest.current = [];
    entry.current = 0;
    seconds.current = 0;
    setLog([]);
    backup();
  }
  function sample(a: HTMLAudioElement, finish = false) {
    const now = performance.now();
    const delta = Math.min(
      a.currentTime - last.current,
      (now - stamp.current) / 1000 + 0.05,
      4,
    );
    if (stamp.current && delta > 0 && !a.seeking && current && !current.demo) {
      if (!entry.current) {
        entry.current = Date.now();
        listenId.current = uid();
      }
      seconds.current += delta;
      if (seconds.current >= 0.45) {
        const top =
          latest.current[0]?.id === listenId.current
            ? latest.current[0]
            : latest.current.find((x) => x.id === listenId.current);
        if (top) top.seconds = Math.max(top.seconds, seconds.current);
        else
          latest.current = [
            {
              time: entry.current,
              id: listenId.current,
              device: read(
                "device",
                desktop
                  ? "Windows"
                  : /iPhone/.test(navigator.userAgent)
                    ? "iPhone"
                    : /iPad|Android/.test(navigator.userAgent)
                      ? "Tablet"
                      : "Navegador",
              ),
              seconds: seconds.current,
              duration:
                Number.isFinite(a.duration) && a.duration > 0
                  ? a.duration
                  : current.duration,
              albumArtist: current.album_artist || current.artist,
              path: q.path,
              title: current.title,
              artist: current.artist,
              album: current.album,
              source: q.source,
            },
            ...latest.current,
          ].slice(0, 8000);
        if (
          !top ||
          top.time !== entry.current ||
          (top.duration &&
            seconds.current >= Math.min(240, top.duration / 2) &&
            seconds.current - delta < Math.min(240, top.duration / 2)) ||
          Math.floor(seconds.current / 5) !==
            Math.floor((seconds.current - delta) / 5) ||
          finish
        ) {
          setLog([...latest.current]);
          backup();
        }
      }
    }
    last.current = a.currentTime;
    stamp.current = finish ? 0 : now;
  }
  function resetClock() {
    stamp.current = 0;
    last.current = 0;
    entry.current = 0;
    seconds.current = 0;
  }
  useEffect(() => {
    if (!ready) return;
    if (!started.current) {
      started.current = true;
      const next = restore(tracks, playlists);
      if (next.path === raw("last-track"))
        initial.current = Math.max(0, Number(raw("last-position")) || 0);
      setQ(next);
    } else {
      setQ((prev) => {
        if (!prev.path || !map.has(prev.path))
          return select(
            tracks.map((t) => t.path),
            "all",
            prev.repeat,
            prev.shuffle,
          );
        const list = playlists.find((p) => "list:" + p.id === prev.source);
        const fresh =
          prev.source === "all" || (prev.source.startsWith("list:") && !list)
            ? tracks.map((t) => t.path)
            : list
              ? list.trackPaths
              : prev.base;
        const result = reconcile(
          prev,
          fresh.filter((p) => map.has(p)),
        );
        if (!list && prev.source.startsWith("list:")) result.source = "all";
        return result;
      });
    }
  }, [ready, map, playlists]);
  useEffect(() => {
    if (ready && latest.current.some((x) => x.path.startsWith("shared:"))) {
      try {
        mergeLog([]);
      } catch {
        notify("Não foi possível atualizar o histórico local.");
      }
    }
  }, [ready, map]);
  useEffect(() => {
    if (!full || !("wakeLock" in navigator)) return;
    let live = true,
      lock: WakeLockSentinel | undefined;
    async function keep() {
      if (document.visibilityState !== "visible" || (lock && !lock.released))
        return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (live) lock = next;
        else await next.release();
      } catch {}
    }
    void keep();
    document.addEventListener("visibilitychange", keep);
    return () => {
      live = false;
      void lock?.release();
      document.removeEventListener("visibilitychange", keep);
    };
  }, [full]);
  useEffect(() => {
    if (!ready || !q.path) return;
    save("session-v2", q);
    put("repeat-mode", q.repeat);
    if (q.path !== raw("last-track")) {
      put("last-track", q.path);
      put("last-position", "0");
    }
  }, [q, ready]);
  useEffect(() => {
    if (audio.current) audio.current.volume = vol;
    save("volume", vol);
  }, [vol]);
  useEffect(() => {
    const a = audio.current!;
    let cancelled = false,
      url = "";
    resetClock();
    setTime(0);
    setDuration(0);
    setPlaying(false);
    if (current)
      sound(current)
        .then((src) => {
          if (cancelled) {
            if (src.startsWith("blob:")) URL.revokeObjectURL(src);
            return;
          }
          url = src;
          a.src = src;
          if (pending.current) {
            pending.current = false;
            playAudio(a);
          }
        })
        .catch((e) => notify(String(e)));
    return () => {
      cancelled = true;
      a.pause();
      a.removeAttribute("src");
      a.load();
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    };
  }, [q.path]);
  useEffect(() => {
    const flush = () => {
      backup();
      if (audio.current?.readyState)
        put("last-position", String(audio.current.currentTime));
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);
  function playAudio(a: HTMLAudioElement) {
    a.play().catch((e) => {
      if (e.name !== "AbortError") {
        notify(
          e.name === "NotAllowedError"
            ? "Toque em Reproduzir para liberar o áudio."
            : "Não consegui tocar esta faixa. Verifique o arquivo e o formato.",
        );
        setPlaying(false);
      }
    });
  }
  function play(next: Queue, restart = false) {
    if (!next.path) {
      notify("Adicione músicas para começar.");
      return;
    }
    const a = audio.current!;
    if (q.path === next.path && a.src) {
      if (restart || a.ended) {
        a.currentTime = 0;
        setTime(0);
        resetClock();
      }
      playAudio(a);
    } else {
      if (!a.paused) sample(a, true);
      a.pause();
      resetClock();
      initial.current = 0;
      pending.current = true;
    }
    setQ({ ...next });
  }
  function choose(
    paths: string[],
    source = "all",
    pick?: string,
    shuffle = q.shuffle,
  ) {
    const valid = paths.filter((p) => map.has(p));
    if (pick && !map.has(pick)) return;
    play(select(valid, source, q.repeat, shuffle, pick));
  }
  function jump(path: string) {
    if (!map.has(path)) return;
    const order = q.shuffle
      ? [
          ...q.order
            .slice(0, q.order.indexOf(q.path) + 1)
            .filter((p) => p !== path),
          path,
          ...q.order
            .slice(q.order.indexOf(q.path) + 1)
            .filter((p) => p !== path),
        ]
      : q.order;
    play({
      ...q,
      order,
      path,
      gap: undefined,
      history:
        q.shuffle && q.path !== path
          ? [...q.history, q.path].slice(-200)
          : q.history,
    });
  }
  function enqueue(path: string, soon: boolean) {
    if (path === q.path) {
      notify("Esta faixa já está tocando.");
      return;
    }
    const order = q.order.filter((p) => p !== path);
    const oldIndex = q.order.indexOf(path);
    const gap =
      q.gap === undefined
        ? undefined
        : Math.max(0, q.gap - (oldIndex >= 0 && oldIndex < q.gap ? 1 : 0));
    order.splice(
      soon ? (gap ?? order.indexOf(q.path) + 1) : order.length,
      0,
      path,
    );
    setQ({
      ...q,
      order,
      base: order,
      gap,
      source: "custom",
      history: q.history.filter((p) => p !== path),
    });
    notify(soon ? "Vai tocar a seguir." : "Faixa movida para o fim da fila.");
  }
  function move(dir: 1 | -1, ended = false) {
    const next = advance(q, dir, ended);
    if (next) play(next, true);
    else if (ended) {
      setPlaying(false);
      if (audio.current) audio.current.currentTime = 0;
      setTime(0);
      put("last-position", "0");
      resetClock();
    } else if (dir === -1) seek(0);
  }
  function toggle() {
    const a = audio.current!;
    if (!current) {
      choose(tracks.map((t) => t.path));
      return;
    }
    if (!a.src) pending.current = true;
    else if (a.paused) playAudio(a);
    else a.pause();
  }
  function seek(pos: number) {
    const a = audio.current!;
    if (!a.readyState) return;
    const t = Math.min(duration, Math.max(0, pos));
    last.current = t;
    a.currentTime = t;
    setTime(t);
    put("last-position", String(t));
  }
  function shuffle() {
    if (!q.order.length) return;
    const n = select(
      q.base,
      q.source,
      q.repeat,
      !q.shuffle,
      q.base.includes(q.path) ? q.path : undefined,
    );
    setQ({ ...n, path: q.path, gap: q.gap });
  }
  function repeat() {
    setQ({
      ...q,
      repeat: q.repeat === "off" ? "all" : q.repeat === "all" ? "one" : "off",
    });
  }
  async function fullscreen(value: boolean) {
    setFull(value);
    try {
      if (desktop) await getCurrentWindow().setFullscreen(value);
      else if (value) await document.documentElement.requestFullscreen?.();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      /* O modo foco também funciona em janela. */
    }
  }
  useEffect(() => {
    const update = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("dialog,[role=dialog]")) return;
      if (
        (e.key === "F11" ||
          (e.key.toLowerCase() === "f" &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey &&
            !(e.target as Element)?.closest(
              "input,textarea,select,[contenteditable]",
            ))) &&
        !e.repeat
      ) {
        e.preventDefault();
        void fullscreen(!full);
        return;
      }
      if (e.key === "Escape" && full) {
        void fullscreen(false);
        return;
      }
      if (
        (e.target instanceof HTMLElement &&
          e.target.closest(
            'input,textarea,select,button,[contenteditable],dialog,[role="dialog"]',
          )) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      }
      if (e.key === "ArrowRight") seek(time + 10);
      if (e.key === "ArrowLeft") seek(time - 10);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => {
    if (!navigator.mediaSession || !current) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: current.album,
        artwork: [{ src: artwork }],
      });
    } catch {}
    const bind = (
      key: MediaSessionAction,
      action: MediaSessionActionHandler,
    ) => {
      try {
        navigator.mediaSession.setActionHandler(key, action);
      } catch {
        /* Alguns sistemas não oferecem todas as ações. */
      }
    };
    bind("nexttrack", () => move(1));
    bind("previoustrack", () => move(-1));
    bind("play", () => playAudio(audio.current!));
    bind("pause", () => audio.current?.pause());
  }, [q, current, artwork]);
  useEffect(() => {
    if (!navigator.mediaSession) return;
    try {
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    } catch {}
  }, [playing]);
  const remote = useRef(() => {});
  const small = useRef("");
  useEffect(() => {
    let live = true;
    small.current = "";
    if (hub)
      void coverThumbnail(artwork, 300).then((x) => {
        if (live) small.current = x;
      });
    return () => {
      live = false;
    };
  }, [artwork, hub]);
  remote.current = async () => {
    const index = q.order.indexOf(q.path);
    const paths = q.order.slice(index < 0 ? q.gap || 0 : index).slice(0, 100);
    const status = JSON.stringify({
      title: current?.title || "Sem faixa",
      artist: current?.artist || "",
      art: small.current,
      now: formatTime(time),
      duration: formatTime(duration),
      volume: Math.round(vol * 100),
      seek: duration ? Math.round((time / duration) * 100) : 0,
      play: playing,
      shuffle: q.shuffle,
      repeat: q.repeat,
      list: paths.map((p) => map.get(p)?.title + " • " + map.get(p)?.artist),
    });
    try {
      const cmds = await invoke<string[]>("sync_hub", { status });
      for (const cmd of cmds) {
        const [op, val] = cmd.split("/");
        switch (op) {
          case "play":
            toggle();
            break;
          case "prev":
            move(-1);
            break;
          case "next":
            move(1);
            break;
          case "repeat":
            repeat();
            break;
          case "shuffle":
            shuffle();
            break;
          case "seek":
            seek((duration * Number(val)) / 100);
            break;
          case "volume":
            volume(Number(val) / 100);
            break;
          case "track":
            jump(paths[Number(val)]);
        }
      }
    } catch {
      setHub("");
    }
  };
  useEffect(() => {
    if (!hub) return;
    const id = setInterval(() => remote.current(), 380);
    return () => clearInterval(id);
  }, [hub]);
  const events = {
    onLoadedMetadata() {
      const a = audio.current!;
      if (!Number.isFinite(a.duration)) return;
      setDuration(a.duration);
      a.currentTime = Math.min(initial.current, Math.max(0, a.duration - 0.3));
      last.current = a.currentTime;
      setTime(a.currentTime);
      initial.current = 0;
    },
    onPlaying() {
      const a = audio.current!;
      setPlaying(true);
      stamp.current = performance.now();
      last.current = a.currentTime;
    },
    onPause() {
      const a = audio.current!;
      if (a.readyState) sample(a, true);
      setPlaying(false);
    },
    onSeeking() {
      stamp.current = 0;
    },
    onSeeked() {
      const a = audio.current!;
      last.current = a.currentTime;
      stamp.current = a.paused ? 0 : performance.now();
    },
    onTimeUpdate() {
      const a = audio.current!;
      if (!a.readyState) return;
      if (!a.paused) sample(a);
      setTime(a.currentTime);
      if (raw("last-track") === current?.path)
        put("last-position", String(a.currentTime));
    },
    onEnded() {
      sample(audio.current!, true);
      move(1, true);
    },
    onError() {
      if (audio.current?.getAttribute("src")) {
        setPlaying(false);
        notify("Formato incompatível ou arquivo indisponível.");
      }
    },
  };
  return {
    audio,
    events,
    playing,
    time,
    duration,
    seek,
    vol,
    volume,
    choose,
    enqueue,
    jump,
    toggle,
    shuffle,
    repeat,
    move,
    q,
    setQ,
    current,
    map,
    log,
    exportLog,
    mergeLog,
    clearLog,
    replaceLog,
    full,
    fullscreen,
    hub,
    setHub,
    unique,
  };
}
export type Player = ReturnType<typeof usePlayer>;
