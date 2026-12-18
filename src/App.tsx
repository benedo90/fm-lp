import { useState, useMemo, useEffect, useRef } from "react";
import type { CSSProperties, MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AudioLines,
  Heart,
  SlidersHorizontal,
  LibraryBig,
  ListMusic,
  History,
  ChartNoAxesColumn,
  BookOpen,
  Palette,
  MonitorSmartphone,
  Plus,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Disc3,
  Shuffle,
  MoreHorizontal,
  ChevronLeft,
  Play,
  Trash2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Tag,
  ListStart,
  ListEnd,
  FolderInput,
  Pencil,
  CloudUpload,
  X,
  Check,
  Radio,
} from "lucide-react";
import {
  count,
  formatTime,
  groupAlbums,
  albumKey,
  known,
  unique,
  norm,
  uid,
  isPlaylist,
  reorder,
  elapsed,
} from "./model";
import type { Playlist, Track, Entry, Listen } from "./model";
import {
  desktop,
  hosted,
  loadTracks,
  read,
  save,
  samples,
  webRemove,
} from "./storage";
import { Cover } from "./art";
import { usePlayer } from "./usePlayer";
import { FullButton, IconButton, Mark, Mini, Modal, Now, Star } from "./ui";
import {
  Customize,
  Diary,
  Stats,
  Revisit,
  themes,
  contrast,
  readable,
  defaultLook,
} from "./personal";
import type { Look } from "./personal";
import { Devices, ImportPage, report } from "./transfer";
import { OfflineIndicator } from "./offline";
import "./App.css";
import "./mobile.css";
import "./studio.css";
import { decode } from "./listens";
import { SyncBox, useSync } from "./sync";

type Item = {
  id: string;
  title: string;
  detail: string;
  kind: "Álbum" | "Playlist" | "Faixa";
  paths: string[];
  cover?: Track;
};
type Tags = Record<string, string[]>;
type Dialog = {
  name: "new" | "edit" | "tags" | "del" | "drop" | "restore" | "add";
  item?: Item;
  perform?: () => void;
};
const mainNav = [
  ["Player", Disc3],
  ["Biblioteca", LibraryBig],
  ["Fila", ListMusic],
  ["Revisitar", History],
  ["Estatísticas", ChartNoAxesColumn],
  ["Diário", BookOpen],
] as const;
const settings = [
  ["Dispositivos", MonitorSmartphone],
  ["Personalizar", Palette],
] as const;
const trackItem = (t: Track): Item => ({
  id: t.path,
  title: t.title,
  detail: t.artist,
  kind: "Faixa",
  paths: [t.path],
  cover: t,
});
function safeList() {
  const lists = read<unknown>("playlists", null);
  if (Array.isArray(lists) && lists.every(isPlaylist)) return lists;
  try {
    const old = localStorage.getItem("fm-lp-playlists");
    if (old) localStorage.setItem("fm-lp-playlists-recovery", old);
  } catch {}
  return [] as Playlist[];
}

export default function App() {
  const [mobileMore, setMobileMore] = useState(false);
  const [filters, setFilters] = useState(false);
  const searchOpen = () => {
    go("Biblioteca");
    setFilters(true);
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>("#search")?.focus(),
    );
  };
  const [page, pageSet] = useState("Player"),
    [tab, tabSet] = useState("Tudo"),
    [detail, open] = useState(""),
    [related, filter] = useState(""),
    [query, search] = useState(""),
    [sort, order] = useState("Título");
  const [lists, setLists] = useState<Playlist[]>(safeList);
  const [tags, setTags] = useState<Tags>(() => read("tags", {}));
  const [fav, setFav] = useState<string[]>(() => read("favorites", []));
  const [notes, setNotes] = useState<Entry[]>(() => read("notes", []));
  const [look, setLook] = useState<Look>(() => {
    const old = read<Look>("look", defaultLook);
    return old.theme === 0 &&
      !old.bg &&
      !old.accent &&
      !read("studio-seen", false)
      ? { ...old, theme: 6 }
      : old;
  });
  const [files, setFiles] = useState<Track[]>([]),
    [ready, init] = useState(false);
  const [busy, wait] = useState(""),
    [toast, message] = useState("");
  const [compact, collapse] = useState(false),
    [limit, show] = useState(80);
  const [dialog, showDialog] = useState<Dialog | null>(null),
    [draft, write] = useState(""),
    [desc, describe] = useState("");
  const [menu, pop] = useState<{
    item: Item;
    x: number;
    y: number;
    source?: string;
  } | null>(null);
  const [drag, dragging] = useState("");
  const area = useRef<HTMLElement>(null),
    timer = useRef<number>(0);
  const tracks = files.length ? files : samples;
  function notify(s: string) {
    message(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => message(""), 5500);
  }
  async function refresh() {
    setFiles(await loadTracks());
    init(true);
  }
  useEffect(() => {
    let live = true;
    loadTracks()
      .then((ts) => {
        if (live) {
          setFiles(ts);
          init(true);
        }
      })
      .catch((e) => {
        if (live) {
          notify("Falha ao ler o acervo. " + String(e));
          init(true);
        }
      });
    const fail = () =>
      notify(
        "Armazenamento cheio ou indisponível. Exporte seus dados em Dispositivos.",
      );
    window.addEventListener("fm-storage-error", fail);
    return () => {
      live = false;
      window.removeEventListener("fm-storage-error", fail);
    };
  }, []);
  useEffect(() => {
    save("playlists", lists);
  }, [lists]);
  useEffect(() => {
    save("tags", tags);
  }, [tags]);
  useEffect(() => {
    save("favorites", fav);
  }, [fav]);
  useEffect(() => {
    save("notes", notes);
  }, [notes]);
  useEffect(() => {
    save("look", look);
    save("studio-seen", true);
  }, [look]);
  const p = usePlayer(tracks, lists, ready, notify);
  const { q, current, map } = p;
  const sync = useSync(p, ready);
  const src = p.full ? "Player" : page;
  const albums = useMemo(
    () =>
      groupAlbums(tracks).map((a): Item => ({
        id: a.id,
        title: a.title,
        kind: "Álbum",
        detail: a.artist,
        paths: a.tracks.map((t) => t.path),
        cover: a.tracks.find((t) => t.cover_art) || a.tracks[0],
      })),
    [tracks],
  );
  const playlists = useMemo(
    () =>
      lists.map((l): Item => ({
        id: "list:" + l.id,
        title: l.name,
        detail: l.description || count(l.trackPaths.length),
        kind: "Playlist",
        paths: l.trackPaths,
        cover: l.trackPaths.map((x) => map.get(x)).find(Boolean),
      })),
    [lists, map],
  );
  const collections = [...albums, ...playlists];
  const active = collections.find((x) => x.id === detail);
  const source = collections.find((x) => x.id === q.source);
  const label =
    source?.title ||
    (q.source === "all"
      ? files.length
        ? "Biblioteca"
        : "Demonstração"
      : "Fila pessoal");
  const all = useMemo(() => tracks.map((t) => t.path), [tracks]);
  const fields = useMemo(
    () => unique(Object.values(tags).flat()).sort(),
    [tags],
  );
  const like = (t: Track) =>
    setFav((f) =>
      f.includes(t.path) ? f.filter((x) => x !== t.path) : [...f, t.path],
    );
  const liked = (t: Track) => fav.includes(t.path);
  function go(next: string) {
    setMobileMore(false);
    setFilters(false);
    if (p.full && next !== "Player") void p.fullscreen(false);
    pageSet(next);
    open("");
    pop(null);
    search("");
    filter("");
    tabSet("Tudo");
    show(80);
    if (area.current) area.current.scrollTop = 0;
  }
  function details(id: string) {
    go("Biblioteca");
    open(id);
  }
  function displayAlbum(t: Track) {
    if (known(t)) details(albumKey(t));
    else {
      go("Biblioteca");
      tabSet("Faixas");
      search(t.artist);
    }
  }
  function showMenu(item: Item, e: MouseEvent, source?: string) {
    e.preventDefault();
    e.stopPropagation();
    pop({
      item,
      x: Math.max(8, Math.min(innerWidth - 264, e.clientX)),
      y: Math.max(8, Math.min(innerHeight - 375, e.clientY)),
      source,
    });
  }
  const actions = {
    go,
    viewAlbum: displayAlbum,
    menu: (t: Track, e: MouseEvent) => showMenu(trackItem(t), e),
    fav: like,
    liked,
  };
  function modal(name: Dialog["name"], item?: Item, perform?: () => void) {
    pop(null);
    showDialog({ name, item, perform });
    write(
      name === "tags" && item
        ? (tags[item.id] || []).join(", ")
        : name === "edit"
          ? item!.title
          : "",
    );
    describe(
      name === "edit"
        ? lists.find((l) => "list:" + l.id === item?.id)?.description || ""
        : "",
    );
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") pop(null);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !dialog) {
        e.preventDefault();
        searchOpen();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait("Processando…");
    try {
      await fn();
    } catch (e) {
      notify(String(e).slice(0, 380));
    } finally {
      wait("");
    }
  }
  function update(id: string, fn: (paths: string[]) => string[]) {
    if (id === "queue") {
      const next = fn(q.order);
      p.setQ({
        ...q,
        base: next,
        order: next,
        source: "custom",
        history: [],
        gap: next.includes(q.path)
          ? undefined
          : Math.max(0, q.order.indexOf(q.path)),
      });
    } else
      setLists((old) =>
        old.map((l) =>
          "list:" + l.id === id ? { ...l, trackPaths: fn(l.trackPaths) } : l,
        ),
      );
  }
  function remove(source: string, path: string) {
    update(source, (items) => items.filter((x) => x !== path));
    pop(null);
    notify(
      source === "queue"
        ? "Faixa retirada da fila."
        : "Faixa retirada da playlist.",
    );
  }
  function submit() {
    if (!dialog) return;
    const { item, name } = dialog;
    if (name === "new") {
      if (!draft.trim()) return;
      const id = uid();
      setLists([
        ...lists,
        {
          id,
          name: draft.trim(),
          description: desc.trim(),
          trackPaths: unique(item?.paths || []),
          createdAt: new Date().toISOString(),
        },
      ]);
      details("list:" + id);
    } else if (name === "edit" && item && draft.trim()) {
      setLists(
        lists.map((l) =>
          "list:" + l.id === item.id
            ? { ...l, name: draft.trim(), description: desc.trim() }
            : l,
        ),
      );
    } else if (name === "tags" && item) {
      const clean = unique(
        draft
          .split(",")
          .map((x) => x.trim().replace(/^#/, "").toLowerCase())
          .filter(Boolean),
      );
      setTags({ ...tags, [item.id]: clean });
      filter("");
    } else if (name === "del" && item) {
      setLists(lists.filter((l) => "list:" + l.id !== item.id));
      setTags((old) => {
        const copy = { ...old };
        delete copy[item.id];
        return copy;
      });
      if (detail === item.id) open("");
      notify("Playlist excluída. Os arquivos foram mantidos.");
    } else if (name === "drop" && item) {
      void run(async () => {
        await webRemove(item.id);
        await refresh();
        notify("Cópia offline removida.");
      });
    } else if (name === "restore") {
      dialog.perform?.();
    }
    showDialog(null);
  }
  function exportFiles(item: Item) {
    pop(null);
    void run(async () => {
      const paths = item.paths.filter((x) => map.has(x) && !map.get(x)?.demo);
      if (!paths.length) {
        notify("Escolha arquivos importados para copiar.");
        return;
      }
      const res = await invoke<number[] | null>("export_music", { paths });
      if (res) notify(report(res));
    });
  }
  async function backup() {
    const data = JSON.stringify({
      fm: 1,
      lists,
      tags,
      fav,
      notes,
      look,
      log: p.log,
      index: files.map(({ path, title, artist, size }) => ({
        path,
        title,
        artist,
        size,
      })),
    });
    if (desktop) {
      if (await invoke("save_backup", { data, stats: false }))
        notify("Cópia de segurança salva.");
    } else {
      const link = document.createElement("a");
      link.download = "FM-LP.json";
      link.href = URL.createObjectURL(
        new Blob([data], { type: "application/json" }),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
  }
  async function restore(f: File) {
    if (f.size > 16 * 1024 * 1024)
      throw Error("Arquivo de dados muito grande.");
    const data = JSON.parse(await f.text());
    const validStrings = (x: unknown): x is string[] =>
      Array.isArray(x) && x.every((k) => typeof k === "string");
    const legacy = Array.isArray(data);
    const pl = legacy ? data : data?.lists;
    if (
      !Array.isArray(pl) ||
      !pl.every(
        (l: Playlist) =>
          isPlaylist(l) &&
          (!l.description || typeof l.description === "string"),
      )
    )
      throw Error("Playlists inválidas.");
    const dict = new Map<string, string>();
    if (!legacy) {
      const color = (s: string) =>
        !s || (typeof s === "string" && /^#[\da-f]{6}$/i.test(s));
      if (
        data.fm !== 1 ||
        !validStrings(data.fav) ||
        !data.tags ||
        !Object.values(data.tags).every(validStrings) ||
        !Array.isArray(data.index) ||
        !data.index.every(
          (v: Track) =>
            v &&
            [v.title, v.artist, v.path].every((k) => typeof k === "string"),
        ) ||
        !data.look ||
        !Number.isInteger(data.look.theme) ||
        !themes[data.look.theme] ||
        !color(data.look.bg) ||
        !color(data.look.player) ||
        !color(data.look.accent)
      )
        throw Error("Arquivo incompatível.");
      for (const ls of [data.notes, data.log])
        if (
          !Array.isArray(ls) ||
          !ls.every(
            (x: Listen & Entry) =>
              Number.isFinite(x.time) &&
              [
                x.path,
                x.artist,
                x.title,
                ...(ls === data.log ? [x.album, x.source] : [x.text, x.id]),
              ].every((v) => typeof v === "string") &&
              (ls !== data.log || Number.isFinite(x.seconds)),
          )
        )
          throw Error("Histórico inválido.");
      decode(data);
      const signature = (x: Track) =>
        JSON.stringify([x.size, norm(x.title), norm(x.artist)]);
      const byTrack = new Map<string, Track[]>();
      for (const x of files) {
        const key = signature(x);
        const bucket = byTrack.get(key) || [];
        bucket.push(x);
        byTrack.set(key, bucket);
      }
      for (const old of data.index) {
        const matches = byTrack.get(signature(old)) || [];
        if (matches.length === 1 && !map.has(old.path))
          dict.set(old.path, matches[0].path);
      }
    }
    const remap = (x: string) => dict.get(x) || x;
    modal("restore", undefined, () => {
      const incoming = pl.map((l: Playlist) => ({
        ...l,
        trackPaths: unique(l.trackPaths.map(remap)),
      }));
      setLists(
        legacy
          ? [
              ...lists.filter(
                (l) => !incoming.some((x: Playlist) => x.id === l.id),
              ),
              ...incoming,
            ]
          : incoming,
      );
      if (!legacy) {
        setFav(unique(data.fav.map(remap)));
        setNotes(data.notes.map((n: Entry) => ({ ...n, path: remap(n.path) })));
        setTags(
          Object.fromEntries(
            Object.entries(data.tags).map(([k, v]) => [
              remap(k),
              v as string[],
            ]),
          ),
        );
        setLook(data.look);
        p.replaceLog(
          data.log.map((l: Listen) => ({ ...l, path: remap(l.path) })),
        );
      }
      notify("Dados restaurados.");
      go("Biblioteca");
    });
  }
  const theme = themes[look.theme] || themes[6];
  const bg = look.bg && readable(look.bg, theme[6]) ? look.bg : theme[2];
  const accent = look.accent || theme[1];
  const light = contrast(theme[2]) > 0.4;
  const plbg = look.player || (look.theme === 6 ? "#101013" : bg);
  const playLight = contrast(plbg) > 0.18;
  const style = {
    "--plbg": plbg,
    "--plfg": playLight ? "#141414" : "#fafafa",
    "--plmuted": playLight ? "#504f52" : "#b8b8bd",
    "--placcent": readable(accent, plbg)
      ? accent
      : playLight
        ? "#46520b"
        : "#c1d958",
    "--darkbg": light ? "#141417" : theme[3],
    "--signal": readable(accent, light ? "#141417" : theme[3])
      ? accent
      : "#c1d958",
    "--accent":
      readable(accent, bg) && readable(accent, theme[3])
        ? accent
        : light
          ? "#4b5e05"
          : theme[1],
    "--button": accent,
    "--ink": contrast(accent) > 0.18 ? "#10140d" : "#fff",
    "--bg": bg,
    "--side": theme[3],
    "--surface": theme[4],
    "--fg": theme[5],
    "--muted": theme[6],
    "--line": theme[7],
  } as CSSProperties;
  const isQueue = src === "Fila";
  const listId = isQueue
    ? "queue"
    : active?.kind === "Playlist"
      ? active.id
      : undefined;
  const visiblePaths = isQueue ? q.order : active?.paths || all;
  function row(path: string, index: number, items: string[]) {
    const t = map.get(path),
      on = current?.path === path;
    const shift = (to: string) => {
      if (listId && to) update(listId, (arr) => reorder(arr, path, to));
    };
    const start = () => {
      if (!t) return;
      if (isQueue) {
        if (on) p.toggle();
        else p.jump(path);
      } else if (active) p.choose(active.paths, active.id, path);
      else if (
        tab === "Favoritas" ||
        related ||
        query.trim() ||
        sort !== "Título"
      )
        p.choose(pool.paths, "custom", path);
      else p.choose(all, "all", path);
    };
    return (
      <div
        className={"row" + (on ? " on" : "") + (drag === path ? " over" : "")}
        key={path}
        draggable={!!listId}
        onDragStart={(e) => {
          if (!listId) return;
          e.dataTransfer.setData("text/fm", path);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(e) => {
          if (listId) {
            e.preventDefault();
            dragging(path);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const before = e.dataTransfer.getData("text/fm");
          if (listId && before)
            update(listId, (arr) => reorder(arr, before, path));
          dragging("");
        }}
        onDragEnd={() => dragging("")}
        onContextMenu={(e) => {
          if (t) showMenu(trackItem(t), e, listId);
        }}
      >
        {listId && <GripVertical className="grip" size={16} />}
        <button className="rowmain" onClick={start} disabled={!t}>
          <span className="index">
            {on && p.playing ? (
              <AudioLines size={16} />
            ) : (
              String(index + 1).padStart(2, "0")
            )}
          </span>
          <Cover track={t} />
          <span className="meta">
            <b>{t?.title || path.split(/[\\/]/).pop()}</b>
            <small>{t?.artist || "Arquivo indisponível"}</small>
          </span>
        </button>
        {t && (
          <>
            <span className="album-name">{t.album}</span>
            <time>{formatTime(t.duration)}</time>
            <Star on={liked(t)} click={() => like(t)} />
          </>
        )}
        {listId && (
          <div className="adjust">
            <IconButton
              name="Mover para cima"
              onClick={() => shift(items[index - 1])}
              disabled={index === 0}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              name="Mover para baixo"
              onClick={() => shift(items[index + 1])}
              disabled={index === items.length - 1}
            >
              <ArrowDown />
            </IconButton>
          </div>
        )}
        {t ? (
          <IconButton
            name={"Opções de " + t.title}
            onClick={(e) => showMenu(trackItem(t), e, listId)}
          >
            <MoreHorizontal />
          </IconButton>
        ) : (
          listId && (
            <IconButton
              name="Remover indisponível"
              onClick={() => remove(listId, path)}
            >
              <Trash2 />
            </IconButton>
          )
        )}
      </div>
    );
  }
  function chip(tag: string) {
    return (
      <button
        className="tag"
        key={tag}
        onClick={() => {
          go("Biblioteca");
          filter(tag);
        }}
      >
        #{tag}
      </button>
    );
  }
  function card(item: Item) {
    const t = item.cover;
    return (
      <article
        key={item.id}
        className="card"
        onContextMenu={(e) => showMenu(item, e)}
      >
        <button
          className="card-main"
          onClick={() =>
            item.kind === "Faixa"
              ? p.choose(all, "all", item.id)
              : details(item.id)
          }
        >
          <div className="square">
            <Cover track={t} alt={item.title} />
            {item.kind === "Playlist" && (
              <span>
                <ListMusic />
              </span>
            )}
          </div>
          <div className="meta">
            <b>{item.title}</b>
            <small>{item.detail}</small>
          </div>
        </button>
        <IconButton
          name={"Opções de " + item.title}
          onClick={(e) => showMenu(item, e)}
        >
          <MoreHorizontal />
        </IconButton>
        <div className="inline wrap">{(tags[item.id] || []).map(chip)}</div>
      </article>
    );
  }
  const pool = useMemo(() => {
    const has = (i: Item) =>
      (!related || tags[i.id]?.includes(related)) &&
      norm([i.title, i.detail, ...(tags[i.id] || [])].join(" ")).includes(
        norm(query),
      );
    const groups = (
      tab === "Álbuns"
        ? albums
        : tab === "Playlists"
          ? playlists
          : tab === "Tudo"
            ? collections
            : []
    ).filter(has);
    const songs = (
      tab === "Tudo" || tab === "Faixas"
        ? tracks.filter(
            (x) => tab === "Faixas" || query.trim() || related || !known(x),
          )
        : tab === "Favoritas"
          ? tracks.filter(liked)
          : []
    ).filter((x) => has({ ...trackItem(x), detail: x.artist + " " + x.album }));
    const cmp = (a: Item, b: Item) =>
      (sort === "Artista" ? a.detail.localeCompare(b.detail, "pt-BR") : 0) ||
      a.title.localeCompare(b.title, "pt-BR", { numeric: true });
    return {
      groups: groups.sort(cmp),
      paths: songs
        .sort((a, b) => cmp(trackItem(a), trackItem(b)))
        .map((t) => t.path),
    };
  }, [query, tab, related, sort, tracks, lists, fav, tags]);
  const more = (n: number) =>
    limit < n && (
      <button className="btn" onClick={() => show(limit + 80)}>
        Mostrar mais · {n - limit}
      </button>
    );
  const caption = (t: string) =>
    t === "Player" ? "Tocando agora" : t === "Estatísticas" ? "Escutas" : t;
  function navigation(
    links: readonly (readonly [string, typeof AudioLines])[],
  ) {
    return links.map(([title, Icon]) => (
      <button
        className={
          (
            title === "Favoritas"
              ? src === "Biblioteca" && tab === "Favoritas"
              : src === title &&
                !(title === "Biblioteca" && tab === "Favoritas")
          )
            ? "nav selected"
            : "nav"
        }
        key={title}
        aria-label={title}
        title={caption(title)}
        onClick={() => {
          if (title === "Favoritas") {
            go("Biblioteca");
            tabSet(title);
          } else go(title);
        }}
      >
        <Icon />
        <span>{caption(title)}</span>
        {title === "Dispositivos" && p.hub && <i />}
      </button>
    ));
  }
  const mi = menu?.item;
  const matches = useMemo(
    () =>
      related || query
        ? unique([
            ...pool.groups.flatMap((i) => i.paths),
            ...pool.paths,
          ]).filter((x) => map.has(x))
        : [],
    [related, query, pool, map],
  );
  const title = active && src === "Biblioteca" ? active.title : src;
  return (
    <main
      style={style}
      className={[
        "app",
        light ? "light" : "dark",
        look.theme === 6 ? "studio" : "",
        look.ambience ? "glow" : "",
        compact ? "thin" : "",
        p.full ? "full" : "",
        look.compact ? "dense" : "",
        src === "Player" ? "home" : "",
      ].join(" ")}
    >
      {sync.prompt}
      <audio ref={p.audio} preload="metadata" playsInline {...p.events} />
      <aside>
        <button
          className="brand"
          onClick={() => go("Player")}
          aria-label="FM LP"
        >
          <Mark />
          <span>FM LP</span>
        </button>
        <button
          className="side-search"
          onClick={searchOpen}
          aria-label="Buscar"
        >
          <Search size={19} />
          <span>Buscar</span>
          <kbd>Ctrl K</kbd>
        </button>
        <nav>
          {navigation([
            mainNav[0],
            mainNav[1],
            ["Favoritas", Heart],
            mainNav[2],
            mainNav[3],
            mainNav[4],
            mainNav[5],
          ])}
        </nav>
        <div className="side-lists">
          <div className="head">
            <span className="mono">Playlists</span>
            <IconButton name="Nova playlist" onClick={() => modal("new")}>
              <Plus />
            </IconButton>
          </div>
          <div className="my-lists">
            {playlists.map((i) => (
              <button
                className={detail === i.id ? "active" : ""}
                key={i.id}
                onClick={() => details(i.id)}
                onContextMenu={(e) => showMenu(i, e)}
              >
                <ListMusic size={16} />
                <span>{i.title}</span>
              </button>
            ))}
          </div>
          {!lists.length && (
            <button className="first" onClick={() => modal("new")}>
              Criar primeira playlist
            </button>
          )}
        </div>
        <div className="foot-nav">
          {navigation(settings)}
          <button
            className={"nav import " + (src === "Importar" ? "selected" : "")}
            title="Importar"
            aria-label="Importar"
            onClick={() => go("Importar")}
          >
            <FolderInput />
            <span>Importar</span>
          </button>
        </div>
      </aside>
      <nav className="pocket" aria-label="Navegação principal">
        {navigation([mainNav[1], mainNav[0], mainNav[4], mainNav[5]])}
        <button
          className={
            "nav " +
            (!["Player", "Biblioteca", "Estatísticas", "Diário"].includes(src)
              ? "selected"
              : "")
          }
          onClick={() => setMobileMore(true)}
        >
          <MoreHorizontal />
          <span>Mais</span>
        </button>
      </nav>
      {mobileMore && (
        <Modal title="Mais" close={() => setMobileMore(false)}>
          <div className="more-page">
            {navigation([
              ["Importar", FolderInput],
              mainNav[2],
              mainNav[3],
              ["Favoritas", Heart],
              ...settings,
            ])}
          </div>
        </Modal>
      )}
      <section className="main">
        <header>
          <div className="inline crumb">
            <IconButton
              name={compact ? "Expandir menu" : "Recolher menu"}
              cls="collapse"
              onClick={() => collapse(!compact)}
            >
              {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
            </IconButton>
            <strong>{caption(src)}</strong>
          </div>
          <div className="inline tools">
            <IconButton
              name="Pesquisar na biblioteca"
              onClick={searchOpen}
              cls="top-search"
            >
              <Search />
            </IconButton>
            {hosted && <OfflineIndicator tracks={files} go={go} />}
            {src === "Player" && current && (
              <IconButton
                cls="phone-options"
                name="Mais opções da faixa"
                onClick={(e) => actions.menu(current, e)}
              >
                <MoreHorizontal />
              </IconButton>
            )}
            <FullButton p={p} />
          </div>
        </header>
        <section
          className="scroll"
          ref={area}
          key={src + (p.full ? "-full" : "")}
          onScroll={() => pop(null)}
        >
          {!ready ? (
            <div className="empty">Carregando seu acervo…</div>
          ) : src === "Player" ? (
            <Now p={p} a={actions} label={label} empty={!files.length} />
          ) : (
            <div className="content">
              {!(active && src === "Biblioteca") && (
                <div className="head heading">
                  <h1>{caption(title)}</h1>
                  {src === "Biblioteca" && (
                    <IconButton
                      name="Busca, ordem e tags"
                      active={filters || !!query || !!related}
                      cls="filters"
                      onClick={() => setFilters(!filters)}
                    >
                      <SlidersHorizontal />
                    </IconButton>
                  )}
                  {src === "Estatísticas" && (
                    <button
                      className="sync-short"
                      onClick={() => go("Dispositivos")}
                    >
                      <CloudUpload size={19} /> <span>Sincronizar</span>
                    </button>
                  )}
                  {isQueue && (
                    <button className="btn" onClick={p.shuffle}>
                      <Shuffle />
                      {q.shuffle ? "Ordem original" : "Embaralhar"}
                    </button>
                  )}
                </div>
              )}
              {src === "Biblioteca" && !active && (
                <>
                  <div
                    className={
                      "tools-library" +
                      (filters || query || related ? " open" : "")
                    }
                  >
                    <div className="search-bar">
                      <Search size={17} />
                      <input
                        id="search"
                        placeholder="Faixas, artistas, álbuns, playlists e tags"
                        value={query}
                        onChange={(e) => {
                          search(e.target.value);
                          show(80);
                        }}
                      />
                      {query && (
                        <IconButton
                          name="Limpar busca"
                          onClick={() => search("")}
                        >
                          <X />
                        </IconButton>
                      )}
                    </div>
                    <select
                      aria-label="Ordenar por"
                      value={sort}
                      onChange={(e) => order(e.target.value)}
                    >
                      <option>Título</option>
                      <option>Artista</option>
                    </select>
                    {!!fields.length && (
                      <select
                        aria-label="Filtrar por tag"
                        value={related}
                        onChange={(e) => filter(e.target.value)}
                      >
                        <option value="">Todas as tags</option>
                        {fields.map((x) => (
                          <option key={x} value={x}>
                            #{x}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="head wrap library-tabs">
                    <div className="tabs">
                      {[
                        "Tudo",
                        "Álbuns",
                        "Faixas",
                        "Playlists",
                        "Favoritas",
                      ].map((t) => (
                        <button
                          className={tab === t ? "sel" : ""}
                          key={t}
                          onClick={() => {
                            tabSet(t);
                            show(80);
                          }}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    {tab === "Playlists" ? (
                      <button className="link" onClick={() => modal("new")}>
                        <Plus size={16} />
                        Nova playlist
                      </button>
                    ) : (
                      <button className="link" onClick={() => go("Importar")}>
                        <Plus size={16} />
                        Importar
                      </button>
                    )}
                  </div>
                  {tab !== "Playlists" && (
                    <button
                      className="mix"
                      onClick={() => p.choose(all, "all", undefined, true)}
                    >
                      <Shuffle size={25} />
                      <span>
                        <b>Misturar tudo</b>
                        <small>
                          {count(all.length)}
                          {!files.length && " · demonstração"}
                        </small>
                      </span>
                      <i aria-hidden="true">
                        {[11, 20, 28, 16, 34, 24, 40].map((n) => (
                          <u key={n} style={{ height: n }} />
                        ))}
                      </i>
                    </button>
                  )}
                  {(!!related || !!query) && !!matches.length && (
                    <button
                      className="btn"
                      onClick={() => p.choose(matches, "custom")}
                    >
                      <Play />
                      Ouvir resultados · {matches.length}
                    </button>
                  )}
                  {!!pool.groups.length && (
                    <div className="grid">
                      {pool.groups.slice(0, limit).map(card)}
                    </div>
                  )}
                  {pool.paths
                    .slice(0, limit)
                    .map((path, i, items) => row(path, i, items))}
                  {more(Math.max(pool.groups.length, pool.paths.length))}
                  {!pool.groups.length && !pool.paths.length && (
                    <div className="empty">
                      {tab === "Playlists" && !query
                        ? "Crie uma playlist pelo botão acima."
                        : tab === "Favoritas"
                          ? "Marque o coração em uma faixa para salvá-la aqui."
                          : "Nada encontrado com esses filtros."}
                    </div>
                  )}
                </>
              )}
              {(isQueue || (src === "Biblioteca" && active)) && (
                <>
                  {isQueue ? (
                    <div className="head wrap">
                      <p>
                        {label} · {count(visiblePaths.length)}
                      </p>
                      <button
                        className="link"
                        onClick={() =>
                          modal("new", {
                            id: "queue",
                            kind: "Playlist",
                            title: "Fila",
                            detail: "",
                            paths: q.order,
                          })
                        }
                      >
                        Salvar como playlist
                      </button>
                    </div>
                  ) : (
                    active && (
                      <>
                        <button
                          className="link"
                          onClick={() => {
                            open("");
                            if (active.kind === "Playlist") tabSet("Playlists");
                          }}
                        >
                          <ChevronLeft size={16} />
                          Biblioteca
                        </button>
                        <div className="record">
                          <Cover track={active.cover} />
                          <div>
                            <span className="mono accent">{active.kind}</span>
                            <h1>{active.title}</h1>
                            <p>
                              {active.detail}
                              {active.detail !== count(active.paths.length) &&
                                " · " + count(active.paths.length)}{" "}
                              ·{" "}
                              {elapsed(
                                active.paths.reduce(
                                  (s, x) => s + (map.get(x)?.duration || 0),
                                  0,
                                ),
                              )}
                            </p>
                            <div className="inline wrap">
                              {(tags[active.id] || []).map(chip)}
                            </div>
                            <div className="inline wrap">
                              <button
                                className="btn primary"
                                disabled={!active.paths.some((x) => map.has(x))}
                                onClick={() =>
                                  p.choose(
                                    active.paths,
                                    active.id,
                                    undefined,
                                    false,
                                  )
                                }
                              >
                                <Play fill="currentColor" />
                                Reproduzir
                              </button>
                              <IconButton
                                name="Embaralhar seleção"
                                onClick={() =>
                                  p.choose(
                                    active.paths,
                                    active.id,
                                    undefined,
                                    true,
                                  )
                                }
                              >
                                <Shuffle />
                              </IconButton>
                              <IconButton
                                name="Editar tags"
                                onClick={() => modal("tags", active)}
                              >
                                <Tag />
                              </IconButton>
                              <IconButton
                                name="Mais opções"
                                onClick={(e) => showMenu(active, e)}
                              >
                                <MoreHorizontal />
                              </IconButton>
                            </div>
                          </div>
                        </div>
                      </>
                    )
                  )}
                  {visiblePaths
                    .slice(0, limit)
                    .map((path, i) => row(path, i, visiblePaths))}
                  {more(visiblePaths.length)}
                  {!visiblePaths.length && (
                    <div className="empty">
                      {isQueue
                        ? "Sua fila está vazia."
                        : "Adicione faixas ou álbuns pelo menu de três pontos."}
                      <button className="btn" onClick={() => go("Biblioteca")}>
                        Ver biblioteca
                      </button>
                    </div>
                  )}
                </>
              )}
              {src === "Revisitar" && (
                <Revisit p={p} tracks={tracks} favorites={fav} />
              )}
              {src === "Diário" && <Diary p={p} notes={notes} set={setNotes} />}
              {src === "Estatísticas" && (
                <Stats
                  stopSync={() => sync.enable(false)}
                  p={p}
                  tags={tags}
                  lists={lists}
                />
              )}
              {src === "Personalizar" && (
                <Customize look={look} set={setLook} />
              )}
              {src === "Importar" && (
                <ImportPage
                  run={run}
                  busy={busy}
                  progress={wait}
                  refresh={refresh}
                  notify={notify}
                />
              )}
              {src === "Dispositivos" && (
                <>
                  <SyncBox sync={sync} p={p} notify={notify} />
                  <Devices
                    p={p}
                    tracks={tracks}
                    busy={busy}
                    run={run}
                    backup={backup}
                    restore={restore}
                  />
                </>
              )}
            </div>
          )}
        </section>
      </section>
      {src !== "Player" && <Mini p={p} a={actions} />}
      {menu && mi && (
        <div
          className="veil"
          onClick={() => pop(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            pop(null);
          }}
        >
          <div
            className="menu"
            role="dialog"
            aria-label="Opções"
            style={{ left: menu.x, top: menu.y }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="meta">
              <b>{mi.title}</b>
              <small>{mi.detail}</small>
            </div>
            {mi.kind === "Faixa" && (
              <>
                <button
                  onClick={() => {
                    p.enqueue(mi.id, true);
                    pop(null);
                  }}
                >
                  <ListStart />
                  Tocar a seguir
                </button>
                <button
                  onClick={() => {
                    p.enqueue(mi.id, false);
                    pop(null);
                  }}
                >
                  <ListEnd />
                  Fim da fila
                </button>
              </>
            )}
            {!!mi.paths.length && (
              <button onClick={() => modal("add", mi)}>
                <ListMusic />
                Adicionar à playlist
              </button>
            )}
            <button onClick={() => modal("tags", mi)}>
              <Tag />
              Editar tags
            </button>
            {mi.kind === "Playlist" && (
              <button onClick={() => modal("edit", mi)}>
                <Pencil />
                Editar playlist
              </button>
            )}
            {desktop &&
              mi.paths.some((x) => map.has(x) && !map.get(x)?.demo) && (
                <button onClick={() => exportFiles(mi)}>
                  <CloudUpload />
                  Copiar para pasta ou Drive
                </button>
              )}
            {menu.source && (
              <button
                className="danger"
                onClick={() => remove(menu.source!, mi.id)}
              >
                <X />
                {menu.source === "queue"
                  ? "Remover da fila"
                  : "Remover desta playlist"}
              </button>
            )}
            {mi.kind === "Playlist" && (
              <button className="danger" onClick={() => modal("del", mi)}>
                <Trash2 />
                Excluir playlist
              </button>
            )}
            {!desktop &&
              !menu.source &&
              mi.kind === "Faixa" &&
              !mi.cover?.demo && (
                <button className="danger" onClick={() => modal("drop", mi)}>
                  <Trash2 />
                  Remover cópia offline
                </button>
              )}
          </div>
        </div>
      )}
      {dialog && (
        <Modal
          close={() => showDialog(null)}
          title={
            {
              new: "Nova playlist",
              tags: "Editar tags",
              del: "Excluir playlist?",
              drop: "Remover cópia offline?",
              edit: "Editar playlist",
              restore: "Restaurar dados?",
              add: "Adicionar à playlist",
            }[dialog.name]
          }
        >
          {dialog.name === "add" ? (
            <>
              <p>
                {dialog.item?.title} · {count(dialog.item?.paths.length || 0)}
              </p>
              <div className="pick-list">
                {playlists
                  .filter((l) => l.id !== dialog.item?.id)
                  .map((l) => (
                    <button
                      key={l.id}
                      onClick={() => {
                        const add = dialog.item!.paths.filter(
                          (x) => !l.paths.includes(x),
                        );
                        update(l.id, (paths) => unique([...paths, ...add]));
                        showDialog(null);
                        notify(
                          add.length
                            ? "Adicionado a " + l.title
                            : "Já está nesta playlist.",
                        );
                      }}
                    >
                      <ListMusic />
                      {l.title}
                    </button>
                  ))}
              </div>
              <button
                className="btn primary"
                onClick={() => modal("new", dialog.item)}
              >
                <Plus />
                Nova playlist
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {dialog.name === "del" ? (
                <p>
                  A playlist “{dialog.item?.title}” será excluída. Todas as
                  músicas ficam na biblioteca.
                </p>
              ) : dialog.name === "drop" ? (
                <p>
                  A cópia de “{dialog.item?.title}” será removida deste
                  navegador. As referências nas playlists serão mantidas.
                </p>
              ) : dialog.name === "restore" ? (
                <p>
                  Os dados do backup substituirão a organização e o histórico
                  locais. Se o arquivo contiver apenas playlists antigas, elas
                  serão mescladas por ID. Os áudios permanecem intactos.
                </p>
              ) : dialog.name === "tags" ? (
                <>
                  <p>{dialog.item?.title}</p>
                  <label>
                    Separe as tags por vírgulas
                    <input
                      className="field"
                      autoFocus
                      maxLength={300}
                      placeholder="madrugada, ambient, viagem"
                      value={draft}
                      onChange={(e) => write(e.target.value)}
                    />
                  </label>
                  <div className="inline wrap">
                    {fields.map((x) => (
                      <button
                        type="button"
                        className="tag"
                        key={x}
                        onClick={() =>
                          write(
                            unique([
                              ...draft
                                .split(",")
                                .map((y) => y.trim())
                                .filter(Boolean),
                              x,
                            ]).join(", "),
                          )
                        }
                      >
                        #{x}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <label>
                    Nome
                    <input
                      className="field"
                      autoFocus
                      required
                      maxLength={100}
                      value={draft}
                      onChange={(e) => write(e.target.value)}
                    />
                  </label>
                  <label>
                    Descrição opcional
                    <textarea
                      value={desc}
                      rows={3}
                      maxLength={240}
                      onChange={(e) => describe(e.target.value)}
                    />
                  </label>
                </>
              )}
              <div className="end">
                <button
                  className="btn"
                  type="button"
                  onClick={() => showDialog(null)}
                >
                  Cancelar
                </button>
                <button
                  className={
                    "btn " +
                    (["del", "drop"].includes(dialog.name)
                      ? "danger"
                      : "primary")
                  }
                  disabled={
                    ["new", "edit"].includes(dialog.name) && !draft.trim()
                  }
                >
                  {
                    {
                      new: "Criar playlist",
                      edit: "Salvar",
                      tags: "Salvar tags",
                      del: "Excluir playlist",
                      drop: "Remover cópia",
                      restore: "Restaurar",
                    }[dialog.name]
                  }
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
      {(busy || toast) && (
        <div className="toast" role="status">
          {busy ? <Radio /> : <Check />}
          <span>{busy || toast}</span>
          {!busy && (
            <IconButton name="Fechar aviso" onClick={() => message("")}>
              <X />
            </IconButton>
          )}
        </div>
      )}
    </main>
  );
}
