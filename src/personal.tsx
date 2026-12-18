import { Play } from "lucide-react";
import { useState } from "react";
import { BookOpen, Trash2, Pencil, Check, History, Heart } from "lucide-react";

import { dateTime, elapsed, uid, norm } from "./model";
import type { Listen, Entry, Track } from "./model";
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
  [
    "Roxo",
    "#c09aff",
    "#171321",
    "#211a30",
    "#312642",
    "#faf5ff",
    "#c0b3d3",
    "#453859",
  ],
  [
    "Rosa",
    "#ff97bf",
    "#21131b",
    "#2d1b24",
    "#3f2833",
    "#fff4f8",
    "#d4b5c3",
    "#543345",
  ],
  [
    "Amarelo",
    "#ffda50",
    "#191712",
    "#232019",
    "#353024",
    "#fffaea",
    "#cfc6ac",
    "#49422e",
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
        {[6, 1, 2, 3, 4, 5, 0, 7, 8, 9].map((i) => {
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
