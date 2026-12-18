import { useState, useMemo } from "react";
import {
  BookOpen,
  Trash2,
  Pencil,
  Check,
  History,
  Play,
  Heart,
} from "lucide-react";
import { songKey } from "./listens";
import { dateTime, elapsed, uid, norm, albumKey } from "./model";
import type { Listen, Entry, Track, Playlist } from "./model";
import type { Player } from "./usePlayer";
import { Cover } from "./art";
import { IconButton, Modal } from "./ui";

export const themes = [
  [
    "Musgo",
    "#c6eb90",
    "#111310",
    "#171916",
    "#232722",
    "#f2f3ed",
    "#a8aca3",
    "#30352d",
  ],
  [
    "Vinho",
    "#ffab99",
    "#1b1015",
    "#25161e",
    "#38212a",
    "#fff3e9",
    "#c4a7ac",
    "#462e38",
  ],
  [
    "Noite",
    "#9ebcff",
    "#0e141d",
    "#121c29",
    "#1e2b3d",
    "#f3f8ff",
    "#a1b2ca",
    "#293950",
  ],
  [
    "Grafite",
    "#eeeeec",
    "#101010",
    "#171717",
    "#252525",
    "#f8f8f7",
    "#aaaaaa",
    "#333333",
  ],
  [
    "Papel",
    "#874128",
    "#f4efe3",
    "#ece6d8",
    "#e7dec9",
    "#24241d",
    "#69604f",
    "#d9d0ba",
  ],
  [
    "Névoa",
    "#304f93",
    "#f5f6f8",
    "#ebeef5",
    "#dce3f1",
    "#161d29",
    "#586273",
    "#d2d9e7",
  ],
  [
    "Estúdio",
    "#bfd951",
    "#f6f5f0",
    "#f4f3ee",
    "#e9e8e1",
    "#111116",
    "#555552",
    "#d4d3cc",
  ],
];
export type Look = {
  ambience?: boolean;
  player?: string;
  theme: number;
  accent: string;
  compact: boolean;
  bg?: string;
};
export const defaultLook = { theme: 6, accent: "", compact: false };
export function contrast(hex: string) {
  const v = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((i) => (i <= 0.04045 ? i / 12.92 : ((i + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
export function readable(x: string, y: string) {
  const a = contrast(x),
    b = contrast(y);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 3;
}
export function Customize({
  look,
  set,
}: {
  look: Look;
  set: (l: Look) => void;
}) {
  const t = themes[look.theme],
    value = look.accent || t[1];
  return (
    <>
      <p>
        Escolha as cores deste aparelho. Para ampliar a capa e os controles,
        toque na capa do player ou pressione F. Use Esc para sair.
      </p>
      <div className="themes">
        {[6, 1, 2, 3, 4, 5, 0].map((i) => {
          const [name, accent, bg, side, surface, fg] = themes[i];
          return (
            <button
              key={name}
              className={i === look.theme ? "selected" : ""}
              onClick={() =>
                set({ ...look, theme: i, accent: "", bg: "", player: "" })
              }
            >
              <div style={{ background: i === 6 ? "#111115" : bg, color: fg }}>
                <span style={{ background: side }}>
                  <i style={{ background: accent }} />
                  <i style={{ background: surface }} />
                </span>
                <b style={{ background: surface, color: accent }}>◉</b>
                <em style={{ background: accent }} />
              </div>
              <strong>
                {name}
                {i === look.theme && <Check size={17} />}
              </strong>
            </button>
          );
        })}
      </div>
      <div className="settings">
        <label>
          Destaque <small>{value.toUpperCase()}</small>
          <input
            type="color"
            value={value}
            onChange={(e) => set({ ...look, accent: e.target.value })}
          />
        </label>
        <label>
          Fundo <small>{(look.bg || t[2]).toUpperCase()}</small>
          <input
            type="color"
            value={look.bg || t[2]}
            onChange={(e) => set({ ...look, bg: e.target.value })}
          />
        </label>
        <label>
          Fundo do player
          <input
            type="color"
            value={
              look.player || (look.theme === 6 ? "#101013" : look.bg || t[2])
            }
            onChange={(e) => set({ ...look, player: e.target.value })}
          />
        </label>
        <label>
          Iluminação da capa na tela cheia
          <input
            type="checkbox"
            checked={!!look.ambience}
            onChange={(e) => set({ ...look, ambience: e.target.checked })}
          />
        </label>
        <label>
          Lista compacta
          <input
            type="checkbox"
            checked={look.compact}
            onChange={(e) => set({ ...look, compact: e.target.checked })}
          />
        </label>
      </div>
      {((!!look.accent && !readable(value, look.bg || t[2])) ||
        !readable(look.bg || t[2], t[6])) && (
        <p>
          Contraste baixo. Alguns elementos usam as cores originais para manter
          a leitura.
        </p>
      )}
      <button className="btn" onClick={() => set(defaultLook)}>
        Restaurar padrão
      </button>
    </>
  );
}
export function Diary({
  p,
  notes,
  set,
}: {
  p: Player;
  notes: Entry[];
  set: (n: Entry[]) => void;
}) {
  const [body, write] = useState(""),
    [editing, edit] = useState<Entry | null>(null),
    [remove, ask] = useState<Entry | null>(null);
  const t = editing || p.current;
  return (
    <>
      <div className="box note">
        <div className="inline">
          <Cover track={p.map.get(t?.path || "")} />
          <div className="meta">
            <b>{t?.title}</b>
            <small>{t?.artist}</small>
          </div>
        </div>
        <textarea
          maxLength={4000}
          rows={4}
          placeholder="O que essa música te fez lembrar?"
          value={body}
          onChange={(e) => write(e.target.value)}
        />
        <div className="head">
          <small>{body.length} / 4000</small>
          <div className="inline">
            {editing && (
              <button
                className="btn"
                onClick={() => {
                  edit(null);
                  write("");
                }}
              >
                Cancelar
              </button>
            )}
            <button
              className="btn primary"
              disabled={!body.trim() || !t}
              onClick={() => {
                if (!t) return;
                set(
                  editing
                    ? notes.map((x) =>
                        x.id === editing.id ? { ...x, text: body.trim() } : x,
                      )
                    : [
                        {
                          id: uid(),
                          path: t.path,
                          title: t.title,
                          artist: t.artist,
                          time: Date.now(),
                          text: body.trim(),
                        },
                        ...notes,
                      ],
                );
                write("");
                edit(null);
              }}
            >
              <BookOpen size={16} />
              {editing ? "Salvar alterações" : "Registrar escuta"}
            </button>
          </div>
        </div>
      </div>
      <h3>Registros · {notes.length}</h3>
      {notes.map((n) => (
        <article className="entry" key={n.id}>
          <div className="head">
            <div>
              <small>{dateTime(n.time)}</small>
              <h3>
                {n.title} · {n.artist}
              </h3>
            </div>
            <div className="inline">
              {p.map.has(n.path) && (
                <IconButton
                  name="Ouvir registro"
                  onClick={() => p.choose([...p.map.keys()], "all", n.path)}
                >
                  <Play />
                </IconButton>
              )}
              <IconButton
                name="Editar registro"
                onClick={() => {
                  edit(n);
                  write(n.text);
                  document.querySelector("textarea")?.focus();
                }}
              >
                <Pencil />
              </IconButton>
              <IconButton name="Excluir registro" onClick={() => ask(n)}>
                <Trash2 />
              </IconButton>
            </div>
          </div>
          <p>{n.text}</p>
        </article>
      ))}
      {remove && (
        <Modal title="Excluir registro?" close={() => ask(null)}>
          <p>
            {remove.title} · {dateTime(remove.time)}
          </p>
          <button
            className="btn danger"
            onClick={() => {
              set(notes.filter((n) => n.id !== remove.id));
              if (editing?.id === remove.id) {
                edit(null);
                write("");
              }
              ask(null);
            }}
          >
            Excluir anotação
          </button>
        </Modal>
      )}
    </>
  );
}
export function Stats({
  p,
  stopSync,
  tags,
  lists,
}: {
  p: Player;
  stopSync: () => void;
  tags: Record<string, string[]>;
  lists: Playlist[];
}) {
  const [period, set] = useState("Semana"),
    [confirm, ask] = useState(false),
    [device, filter] = useState("");
  const devices = Array.from(new Set(p.log.map((x) => x.device || "Anterior")));
  const stats = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const bins: { start: number; name: string; hint: string; s: number }[] = [];
    const add = (d: Date, name: string, hint: string) =>
      bins.push({ start: +d, name, hint, s: 0 });
    const date = (d: Date) =>
      d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
    if (period === "Hoje") {
      for (let h = 0; h < 24; h += 4) {
        const d = new Date(start);
        d.setHours(h);
        add(d, h + "h", h + "h – " + (h + 4) + "h");
      }
    } else if (period === "Semana" || period === "Mês") {
      const n = period === "Semana" ? 7 : 30;
      for (let i = 1 - n; i <= 0; i++) {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        add(
          d,
          n === 7
            ? ["D", "S", "T", "Q", "Q", "S", "S"][d.getDay()]
            : i % 5 === 0
              ? String(d.getDate())
              : "",
          date(d),
        );
      }
    } else {
      const oldest = p.log.reduce((v, l) => Math.min(v, l.time), +start),
        first = new Date(oldest);
      const total =
        (start.getFullYear() - first.getFullYear()) * 12 +
        start.getMonth() -
        first.getMonth() +
        1;
      const n = period === "Ano" ? 12 : Math.max(1, total);
      const step = Math.ceil(n / 12);
      for (let i = n - 1; i >= 0; i -= step) {
        const d = new Date(start.getFullYear(), start.getMonth() - i, 1);
        add(
          d,
          d
            .toLocaleDateString("pt-BR", { month: "short" })
            .slice(0, 1)
            .toUpperCase(),
          d.toLocaleDateString("pt-BR", { month: "short", year: "numeric" }),
        );
      }
    }
    const log = p.log.filter(
      (l) =>
        l.time >= bins[0].start &&
        l.time < +end &&
        (!device || (l.device || "Anterior") === device),
    );
    let sum = 0;
    const top = new Map<string, { row: Listen; n: number; s: number }>();
    for (const row of log) {
      sum += row.seconds;
      for (let i = bins.length - 1; i >= 0; i--)
        if (row.time >= bins[i].start) {
          bins[i].s += row.seconds;
          break;
        }
      const id = songKey(row),
        x = top.get(id) || { row, n: 0, s: 0 };
      x.n++;
      x.s += row.seconds;
      top.set(id, x);
    }
    return {
      log,
      bins,
      sum,
      artists: new Set(log.map((l) => norm(l.artist))).size,
      total: top.size,
      top: [...top.values()].sort((a, b) => b.n - a.n || b.s - a.s).slice(0, 5),
    };
  }, [p.log, period, device]);
  const { log, bins, sum } = stats;
  const max = Math.max(0, ...bins.map((b) => b.s));
  const [bar, pick] = useState(-1);
  function rank(title: string, get: (l: Listen) => string[]) {
    const counts = new Map<string, number>();
    for (const s of log)
      for (const k of new Set(get(s)))
        if (k) counts.set(k, (counts.get(k) || 0) + s.seconds);
    const sorted = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return (
      <div className="box">
        <h3>{title}</h3>
        {sorted.length ? (
          sorted.map(([name, s]) => (
            <div key={name} className="ranking">
              <div className="head">
                <b>{name}</b>
                <small>{elapsed(s)}</small>
              </div>
              <i style={{ width: (100 * s) / sorted[0][1] + "%" }} />
            </div>
          ))
        ) : (
          <p>Sem escutas neste período.</p>
        )}
      </div>
    );
  }
  return (
    <>
      <div className="range-choice">
        <div className="tabs">
          {["Semana", "Mês", "Ano", "Hoje", "Tudo"].map((x) => (
            <button
              key={x}
              className={period === x ? "sel" : ""}
              onClick={() => {
                set(x);
                pick(-1);
              }}
            >
              {x}
            </button>
          ))}
        </div>
        {devices.length > 0 && (
          <select
            aria-label="Aparelho"
            value={device}
            onChange={(e) => {
              filter(e.target.value);
              pick(-1);
            }}
          >
            <option value="">Todos os aparelhos</option>
            {devices.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      <div className="stat-grid">
        <div>
          <div className="stat-chart">
            <div className="head">
              <strong>{elapsed(sum)}</strong>
              <span>
                {log.length} {log.length === 1 ? "escuta" : "escutas"}
              </span>
            </div>
            <div className="head">
              <span>Tempo ouvido</span>
              <small aria-live="polite">
                {bins[bar]
                  ? bins[bar].hint + " · " + elapsed(bins[bar].s)
                  : (
                      {
                        Semana: "Últimos 7 dias",
                        Mês: "Últimos 30 dias",
                        Ano: "Últimos 12 meses",
                      } as Record<string, string>
                    )[period] || period}
              </small>
            </div>
            <div className="chart-bars">
              {bins.map((d, i) => (
                <button
                  key={i}
                  title={d.hint + " · " + elapsed(d.s)}
                  aria-label={d.hint + " · " + elapsed(d.s)}
                  className={
                    bar === i || (bar === -1 && max > 0 && max === d.s)
                      ? "high"
                      : ""
                  }
                  onClick={() => pick(i === bar ? -1 : i)}
                >
                  <i
                    style={{ height: (max ? (d.s / max) * 90 : 0) + 3 + "%" }}
                  />
                  <small>{d.name}</small>
                </button>
              ))}
            </div>
          </div>
          <div className="figures">
            <div>
              <strong>{stats.total}</strong>Faixas
            </div>
            <div>
              <strong>{stats.artists}</strong>Artistas
            </div>
          </div>
        </div>
        <div className="top-five">
          <h2>Mais ouvidas</h2>
          {stats.top.map(({ row, n }, i) => {
            const t = p.map.get(row.path);
            return (
              <div className="most" key={songKey(row)}>
                <b>{i + 1}.</b>
                <Cover track={t || { ...row, duration: 0, cover_art: null }} />
                <div className="meta">
                  <b>{row.title}</b>
                  <small>{row.artist}</small>
                </div>
                <small>
                  {n} {n === 1 ? "escuta" : "escutas"}
                </small>
                {t && (
                  <IconButton
                    name={"Ouvir " + row.title}
                    onClick={() => p.choose([...p.map.keys()], "all", row.path)}
                  >
                    <Play size={15} />
                  </IconButton>
                )}
              </div>
            );
          })}
          {!stats.top.length && (
            <p>
              {p.log.length
                ? "Nenhuma escuta neste período."
                : "Importe uma faixa e dê play para começar seu histórico. As faixas de demonstração ficam de fora."}
            </p>
          )}
        </div>
      </div>
      <div className="columns">
        {rank("Tempo por faixa", (l) => [l.title + " · " + l.artist])}
        {rank("Aparelhos", (l) => [l.device || "Anterior"])}
        {rank("Artistas", (l) => [l.artist])}
        {rank("Álbuns", (l) => [l.album])}
        {rank("Tags", (l) => [
          ...(tags[l.path] || []),
          ...(p.map.has(l.path)
            ? tags[albumKey(p.map.get(l.path)!)] || []
            : []),
          ...(tags[l.source] || []),
        ])}
        {rank("Playlists", (l) => [
          lists.find((v) => "list:" + v.id === l.source)?.name || "",
        ])}
      </div>
      <p>
        Pausas e saltos na barra ficam de fora do tempo ouvido. O histórico
        guarda as 8 mil escutas mais recentes. Tags e playlists dependem das
        associações deste aparelho.
      </p>
      {!!p.log.length && (
        <button className="btn" onClick={() => ask(true)}>
          Limpar histórico
        </button>
      )}
      {confirm && (
        <Modal close={() => ask(false)} title="Limpar todas as escutas?">
          <p>
            Isso apaga só o histórico local e desliga a sincronização neste
            aparelho. As escutas guardadas na nuvem voltam se você sincronizar
            de novo.
          </p>
          <button
            className="btn danger"
            onClick={() => {
              stopSync();
              filter("");
              p.clearLog();
              ask(false);
            }}
          >
            Apagar histórico
          </button>
        </Modal>
      )}
    </>
  );
}
export function Revisit({
  p,
  tracks,
  favorites,
}: {
  p: Player;
  tracks: Track[];
  favorites: string[];
}) {
  const [tab, set] = useState("Recentes"),
    [query, search] = useState("");
  const seen = new Map<string, number>();
  for (const x of p.log) if (!seen.has(x.path)) seen.set(x.path, x.time);
  const list =
    tab === "Recentes"
      ? p.log
      : tracks.filter((t) =>
          tab === "Favoritos"
            ? favorites.includes(t.path)
            : !seen.has(t.path) && !t.demo,
        );
  const filtered = list.filter((t) =>
    norm(t.title + " " + t.artist).includes(norm(query)),
  );
  const [limit, more] = useState(60);
  return (
    <>
      <div className="tabs">
        {["Recentes", "Favoritos", "Ainda não ouvi"].map((t) => (
          <button
            key={t}
            className={tab === t ? "sel" : ""}
            onClick={() => set(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <input
        className="field"
        placeholder="Filtrar por música ou artista"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {!filtered.length && (
        <div className="empty">
          {tab === "Favoritos" ? <Heart /> : <History />}
          {query
            ? "Nenhuma correspondência."
            : tab === "Recentes"
              ? "Suas escutas aparecem aqui quando você ouve músicas importadas."
              : tab === "Favoritos"
                ? "Use o coração no player para guardar suas favoritas."
                : "Nenhuma faixa inédita no acervo."}
        </div>
      )}
      {(filtered as (Track | Listen)[]).slice(0, limit).map((t, i) => (
        <button
          key={i}
          className="history"
          disabled={!p.map.has(t.path)}
          onClick={() =>
            p.choose(
              filtered.map((v) => v.path),
              "custom",
              t.path,
            )
          }
        >
          <Cover track={p.map.get(t.path)} />
          <div className="meta">
            <b>{t.title}</b>
            <small>{t.artist}</small>
          </div>
          {"time" in t && (
            <small>
              {dateTime(t.time)} · {elapsed(t.seconds)}
            </small>
          )}
          <Play size={16} />
        </button>
      ))}
      {filtered.length > limit && (
        <button className="btn" onClick={() => more(limit + 60)}>
          Mostrar mais
        </button>
      )}
    </>
  );
}
