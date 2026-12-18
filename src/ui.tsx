import { useRef, useState, useEffect } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  Volume2,
  Volume1,
  VolumeX,
  Shuffle,
  Repeat,
  Repeat1,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Ellipsis,
  Minimize2,
  Maximize2,
  Monitor,
  Smartphone,
  Plus,
  ListMusic,
  X,
} from "lucide-react";
import { Cover } from "./art";
import { formatTime } from "./model";
import type { Track } from "./model";
import type { Player } from "./usePlayer";

export function IconButton({
  name,
  onClick,
  children,
  active = false,
  cls = "",
  disabled = false,
}: {
  name: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
  active?: boolean;
  cls?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={"icon " + cls + (active ? " active" : "")}
      aria-label={name}
      title={name}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-body">
        <div className="head">
          <h2>{title}</h2>
          <IconButton name="Fechar" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Mark() {
  return (
    <svg
      className="mark"
      viewBox="0 0 44 44"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
    >
      <circle cx="22" cy="22" r="19" />
      <circle cx="22" cy="22" r="13.2" />
      <circle cx="22" cy="22" r="7.4" />
      <path stroke="var(--side)" strokeWidth="7" d="M23 20L33 0" />
      <path strokeLinecap="round" d="M22 22L32 3" />
    </svg>
  );
}
export const rangeBg = (x: number) =>
  ({ "--pct": Math.min(100, Math.max(0, x * 100)) + "%" }) as CSSProperties;
function Transport({ p }: { p: Player }) {
  const { q, duration, time, playing } = p;
  const key =
    q.repeat === "off"
      ? "Repetição desligada"
      : q.repeat === "one"
        ? "Repetir faixa"
        : "Repetir fila";
  return (
    <div className="transport">
      <div className="slider">
        <span>{formatTime(time)}</span>
        <input
          aria-label="Posição da música"
          type="range"
          max={duration || 1}
          value={Math.min(time, duration)}
          step=".01"
          onChange={(e) => p.seek(+e.target.value)}
          disabled={!duration}
          style={rangeBg(duration ? time / duration : 0)}
        />
        <span>{formatTime(duration || p.current?.duration || 0)}</span>
      </div>
      <div className="keys">
        <IconButton
          name={q.shuffle ? "Desativar aleatório" : "Ativar aleatório"}
          onClick={p.shuffle}
          active={q.shuffle}
        >
          <Shuffle />
        </IconButton>
        <IconButton name="Faixa anterior" cls="step" onClick={() => p.move(-1)}>
          <SkipBack fill="currentColor" />
        </IconButton>
        <IconButton
          name={playing ? "Pausar" : "Reproduzir"}
          cls="primary play"
          onClick={p.toggle}
        >
          {playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </IconButton>
        <IconButton name="Próxima faixa" cls="step" onClick={() => p.move(1)}>
          <SkipForward fill="currentColor" />
        </IconButton>
        <IconButton name={key} onClick={p.repeat} active={q.repeat !== "off"}>
          {q.repeat === "one" ? <Repeat1 /> : <Repeat />}
        </IconButton>
      </div>
    </div>
  );
}
function Volume({ p }: { p: Player }) {
  const [pre, setPre] = useState(0.7);
  return (
    <div className="volume">
      <IconButton
        name={p.vol ? "Silenciar" : "Ativar som"}
        onClick={() => {
          if (p.vol) setPre(p.vol);
          p.volume(p.vol ? 0 : pre);
        }}
      >
        {!p.vol ? <VolumeX /> : p.vol < 0.5 ? <Volume1 /> : <Volume2 />}
      </IconButton>
      <input
        type="range"
        min="0"
        max="1"
        step=".01"
        aria-label="Volume"
        value={p.vol}
        onChange={(e) => p.volume(+e.target.value)}
        style={rangeBg(p.vol)}
      />
    </div>
  );
}
export function Star({ on, click }: { on: boolean; click: () => void }) {
  return (
    <IconButton
      name={on ? "Tirar dos favoritos" : "Favoritar"}
      onClick={click}
      active={on}
    >
      <Heart fill={on ? "currentColor" : "none"} />
    </IconButton>
  );
}
export type Actions = {
  go: (s: string) => void;
  fav: (t: Track) => void;
  liked: (t: Track) => boolean;
  menu: (t: Track, e: React.MouseEvent) => void;
  viewAlbum: (t: Track) => void;
};
export function Now({
  p,
  a,
  label,
  empty,
}: {
  p: Player;
  a: Actions;
  label: string;
  empty: boolean;
}) {
  const t = p.current;
  const index = p.q.order.indexOf(p.q.path);
  const next = p.q.order
    .slice(index < 0 ? p.q.gap || 0 : index + 1)
    .slice(0, 3)
    .map((x) => p.map.get(x))
    .filter((x): x is Track => !!x);
  if (!t) return <div className="empty">Escolha uma música na biblioteca.</div>;
  return (
    <div className="stage">
      {p.full && <Cover track={t} className="ambient" />}
      <div className="deck">
        <button
          className="sleeve"
          onClick={() => p.fullscreen(!p.full)}
          aria-label={
            p.full ? "Sair do modo imersivo" : "Ampliar capa e player"
          }
        >
          <Cover track={t} alt={"Capa de " + t.album} />
        </button>
        <div className="info">
          <div className="title-line">
            <h1 title={t.title} className={t.title.length > 22 ? "long" : ""}>
              {t.title}
            </h1>
            <Star on={a.liked(t)} click={() => a.fav(t)} />
          </div>
          <div className="by">{t.artist}</div>
          <div className="record-label">
            <button onClick={() => a.viewAlbum(t)} title={t.album}>
              {t.album}
              {!!t.year && " · " + t.year}
            </button>
            <IconButton name="Opções da faixa" onClick={(e) => a.menu(t, e)}>
              <Ellipsis />
            </IconButton>
          </div>
          <Transport p={p} />
          {!p.full && (
            <div className="coming">
              <div className="head">
                <h3>A seguir</h3>
                <button className="link" onClick={() => a.go("Fila")}>
                  Ver fila <ListMusic size={16} />
                </button>
              </div>
              {next.map((x) => (
                <div className="later" key={x.path}>
                  <button
                    className="start-later"
                    onClick={() => p.jump(x.path)}
                  >
                    <Cover track={x} />
                    <div className="meta">
                      <b>{x.title}</b>
                      <small>{x.artist}</small>
                    </div>
                    <time>{formatTime(x.duration)}</time>
                  </button>
                  <IconButton
                    name={"Opções de " + x.title}
                    onClick={(e) => a.menu(x, e)}
                  >
                    <Ellipsis />
                  </IconButton>
                </div>
              ))}
              {!next.length && (
                <div className="no-next">
                  {p.q.repeat === "all"
                    ? "A fila vai recomeçar."
                    : "Fim da fila."}
                  {empty && (
                    <button className="link" onClick={() => a.go("Importar")}>
                      <Plus size={16} />
                      Importar músicas
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {p.full && <Volume p={p} />}
        </div>
      </div>
      {!p.full && (
        <div className="source-bar">
          <button onClick={() => a.go("Dispositivos")}>
            <Monitor size={18} />
            <span>Este computador</span>
            <Smartphone size={18} />
            <span>Neste aparelho</span>
          </button>
          <button
            className="context"
            onClick={() => a.go(empty ? "Importar" : "Fila")}
          >
            {empty ? "Demonstração · Importar músicas" : label}
          </button>
          <Volume p={p} />
        </div>
      )}
    </div>
  );
}
export function FullButton({ p }: { p: Player }) {
  return (
    <IconButton
      name={p.full ? "Sair da tela cheia" : "Tela cheia"}
      onClick={() => p.fullscreen(!p.full)}
    >
      {p.full ? <Minimize2 /> : <Maximize2 />}
    </IconButton>
  );
}
export function Mini({ p, a }: { p: Player; a: Actions }) {
  const t = p.current;
  if (!t) return null;
  return (
    <footer>
      <div className="inline mini-meta">
        <button className="inline" onClick={() => a.go("Player")}>
          <Cover track={t} />
          <div className="meta">
            <b>{t.title}</b>
            <small>{t.artist}</small>
          </div>
        </button>
        <Star on={a.liked(t)} click={() => a.fav(t)} />
      </div>
      <Transport p={p} />
      <div className="extra">
        <Volume p={p} />
        <IconButton name="Abrir fila" onClick={() => a.go("Fila")}>
          <ListMusic />
        </IconButton>
        <FullButton p={p} />
      </div>
    </footer>
  );
}
