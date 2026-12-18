import { useState, useMemo } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Grid3X3,
  AudioLines,
  Disc3,
  MicVocal,
  Music2,
  CloudUpload,
} from "lucide-react";
import { analyze, dayLabel, dayStart, days, type Rank } from "./analytics";
import { Cover } from "./art";
import { Modal } from "./ui";
import { elapsed, type Playlist } from "./model";
import type { Player } from "./usePlayer";
import { computer, Collage } from "./Collage";
const tabs = ["Visão geral", "Rankings", "Hábitos", "Descobertas"];
const compact = (v: number) =>
  v >= 3600
    ? Math.floor(v / 3600) +
      "h" +
      String(Math.floor(v / 60) % 60).padStart(2, "0")
    : elapsed(v).replace(" min", "m").replace(" ", "");
const periods = ["Semana", "Mês", "Ano", "Hoje", "Tudo"];
export function Stats({
  p,
  tags,
  lists,
  stopSync,
  openSync,
}: {
  p: Player;
  tags: Record<string, string[]>;
  lists: Playlist[];
  stopSync: () => void;
  openSync: () => void;
}) {
  const [period, select] = useState("Semana"),
    [offset, move] = useState(0),
    [device, filter] = useState(""),
    [tab, setTab] = useState(0),
    [group, choose] = useState("Faixas"),
    [byTime, sort] = useState(false),
    [limit, show] = useState(25),
    [confirm, ask] = useState(false),
    [collage, open] = useState(false),
    [bar, pick] = useState(-1),
    [cell, inspect] = useState(-1);
  const today = dayStart(Date.now());
  const { ranks, sum, prior, plays, heat, dates, bins, start, end } = useMemo(
    () => analyze(p.log, p.map, period, offset, device, today, tags, lists),
    [p.log, p.map, period, offset, device, today, tags, lists],
  );
  const range =
    period === "Hoje"
      ? dayLabel(start)
      : dayLabel(start) + " – " + dayLabel(end - 1);
  const devices = Array.from(new Set(p.log.map((e) => e.device || "Anterior")));
  const max = Math.max(...bins.map((b) => b.s)),
    peak = Math.max(...heat.flat());
  const change = prior ? Math.round((sum / prior - 1) * 100) : 0;
  const times = Array.from({ length: 12 }, (_, i) =>
    heat.reduce((s, row) => s + row[i], 0),
  );
  const popular = times.indexOf(Math.max(...times));
  const best = [...dates.entries()].sort((a, b) => b[1] - a[1])[0];
  function reset() {
    pick(-1);
    inspect(-1);
    show(25);
  }
  function jump(index: number) {
    setTab(index);
    reset();
    sort(false);
    choose(index === 3 ? "Artistas" : "Faixas");
  }
  function ranking(items: Rank[], short = false) {
    const rows = short
      ? items.filter((x) => x.n).slice(0, 5)
      : items.slice(0, limit);
    return (
      <>
        {rows.map((r, i) => {
          const t = r.track,
            playable = t && (short || group === "Faixas");
          return (
            <button
              key={r.id}
              className="item"
              disabled={!playable}
              onClick={() => t && p.choose([...p.map.keys()], "all", t.path)}
              title={playable ? "Ouvir " + r.name : r.name}
            >
              <em>{String(i + 1).padStart(2, "0")}</em>
              {(short || ["Artistas", "Álbuns", "Faixas"].includes(group)) && (
                <Cover
                  track={t || { ...r.row, duration: 0, cover_art: null }}
                />
              )}
              <div>
                <b>{r.name}</b>
                <small>{tab === 3 ? dayLabel(r.first) : r.artist}</small>
              </div>
              <span>
                {r.n} {r.n === 1 ? "escuta" : "escutas"}
                {!short && <small>{elapsed(r.s)}</small>}
              </span>
            </button>
          );
        })}
        {!rows.length && (
          <p>
            {!p.log.length
              ? "Ouça uma música da sua biblioteca para começar. As demonstrações ficam de fora."
              : tab === 3
                ? "Nenhuma descoberta neste período."
                : "Nenhuma reprodução neste período para este filtro."}
          </p>
        )}
        {!short && items.length > limit && (
          <button className="btn" onClick={() => show(limit + 25)}>
            Mostrar mais
          </button>
        )}
      </>
    );
  }
  const ranked =
    tab === 3
      ? ranks[group]
          .filter((x) => x.first >= start)
          .sort((a, b) => b.first - a.first)
      : byTime
        ? ranks[group].slice().sort((a, b) => b.s - a.s)
        : ranks[group].filter((x) => x.n);
  const tone = (x: number) =>
    x
      ? "color-mix(in srgb,var(--lime) " +
        (25 + 75 * Math.sqrt(x / peak)) +
        "%,var(--surface))"
      : "var(--surface)";
  const heatmap = (
    <section className="tim">
      <div className="pr">
        <h2>Horários de escuta</h2>
        {tab !== 2 && (
          <button aria-label="Ver hábitos" onClick={() => jump(2)}>
            <ChevronRight />
          </button>
        )}
      </div>
      <div className="heat">
        {heat.map((row, i) => (
          <div key={i}>
            <span>{days[i]}</span>
            {row.map((v, j) => {
              const title =
                days[i] +
                " · " +
                j * 2 +
                "h – " +
                (j + 1) * 2 +
                "h · " +
                elapsed(v);
              return (
                <button
                  title={title}
                  aria-label={title}
                  key={j}
                  onClick={() => inspect(i * 12 + j)}
                  style={{ background: tone(v) }}
                />
              );
            })}
          </div>
        ))}
        <div className="ticks">
          <span />
          {times.map((_, i) => (
            <small key={i}>{i % 2 ? "" : i * 2 + "h"}</small>
          ))}
        </div>
      </div>
      <div className="legend">
        {cell >= 0 ? (
          <span aria-live="polite">
            {days[Math.floor(cell / 12)]} · {(cell % 12) * 2}h –{" "}
            {(cell % 12) * 2 + 2}h · {elapsed(heat.flat()[cell])}
          </span>
        ) : (
          <>
            Menos
            {[0, 0.04, 0.16, 0.36, 0.64, 1].map((x) => (
              <i key={x} style={{ background: tone(x * (peak || 0)) }} />
            ))}
            Mais
          </>
        )}
      </div>
    </section>
  );
  return (
    <div className="px">
      <div className="ph">
        <h1>Escutas</h1>
        <div className="pr">
          <select
            aria-label="Aparelho"
            className="device"
            value={device}
            onChange={(e) => {
              filter(e.target.value);
              reset();
            }}
          >
            <option value="">Todos os aparelhos</option>
            {devices.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          {computer && (
            <button className="make" onClick={() => open(true)}>
              <Grid3X3 />
              Gerar colagem
            </button>
          )}
        </div>
      </div>
      <div className="sub">
        {tabs.map((name, i) => (
          <button key={name} aria-pressed={tab === i} onClick={() => jump(i)}>
            {name}
          </button>
        ))}
        <button className="cloud" aria-label="Sincronizar" onClick={openSync}>
          <CloudUpload />
          <span>Sincronizar</span>
        </button>
      </div>
      <div className="period">
        <div>
          {periods.map((x) => (
            <button
              key={x}
              aria-pressed={x === period}
              onClick={() => {
                select(x);
                move(0);
                reset();
              }}
            >
              {x}
            </button>
          ))}
        </div>
        <div>
          {period !== "Tudo" && (
            <button
              aria-label="Período anterior"
              onClick={() => {
                move(offset + 1);
                reset();
              }}
            >
              <ChevronLeft />
            </button>
          )}
          {range}
          {period !== "Tudo" && (
            <button
              disabled={!offset}
              aria-label="Próximo período"
              onClick={() => {
                move(offset - 1);
                reset();
              }}
            >
              <ChevronRight />
            </button>
          )}
        </div>
      </div>
      {tab === 0 && (
        <>
          <div className="pair">
            <section className="black">
              <div className="pr">
                <h3>Tempo ouvido</h3>
                {prior > 0 && (
                  <small>
                    {change > 0 ? "+" : ""}
                    {change}% <span>vs. período anterior</span>
                  </small>
                )}
              </div>
              <div className="big">{elapsed(sum)}</div>
              <div className="hist">
                {bins.map((b, i) => (
                  <button
                    key={i}
                    title={b.hint + " · " + elapsed(b.s)}
                    onClick={() => pick(i === bar ? -1 : i)}
                  >
                    <b>{bins.length < 9 && b.s > 0 ? compact(b.s) : ""}</b>
                    <i
                      style={{
                        height: b.s
                          ? Math.max(3, (b.s / max) * 60) + "%"
                          : "2px",
                        background:
                          b.s > 0 && (bar === i || (bar < 0 && max === b.s))
                            ? "#f7f6ee"
                            : "",
                      }}
                    />
                    <span>
                      {bins.length < 9 || i % 2 === 0 ? b.label : " "}
                    </span>
                  </button>
                ))}
              </div>
              {bins[bar] && (
                <small>
                  {bins[bar].hint} · {elapsed(bins[bar].s)}
                </small>
              )}
            </section>
            <div className="figs">
              {[AudioLines, Disc3, MicVocal, Music2].map((Icon, i) => {
                const name = ["Reproduções", "Álbuns", "Artistas", "Faixas"][i];
                return (
                  <div key={name}>
                    <div>
                      <Icon />
                      {name}
                    </div>
                    <strong>
                      {i ? ranks[name].filter((x) => x.n).length : plays}
                    </strong>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="pair lower">
            <div className="top">
              <div className="pr">
                <h2>Mais ouvidas</h2>
                <button onClick={() => jump(1)}>
                  Ver ranking <ChevronRight />
                </button>
              </div>
              {ranking(ranks.Faixas, true)}
            </div>
            {heatmap}
          </div>
        </>
      )}
      {(tab === 1 || tab === 3) && (
        <section>
          <div className="pr">
            <select
              aria-label="Categoria"
              value={group}
              onChange={(e) => {
                choose(e.target.value);
                show(25);
              }}
            >
              {Object.keys(ranks)
                .slice(0, tab === 3 ? 3 : 6)
                .map((name) => (
                  <option key={name}>{name}</option>
                ))}
            </select>
            {tab === 1 && (
              <select
                aria-label="Ordenar por"
                value={+byTime}
                onChange={(e) => sort(!!Number(e.target.value))}
              >
                <option value="0">Reproduções</option>
                <option value="1">Tempo ouvido</option>
              </select>
            )}
          </div>
          {tab === 3 && (
            <p>
              Primeira reprodução no histórico disponível do filtro selecionado.
            </p>
          )}
          {ranking(ranked)}
        </section>
      )}
      {tab === 2 && (
        <div className="pair lower">
          {heatmap}
          <div className="habits">
            <h2>Rotina</h2>
            {best ? (
              <>
                <p>
                  Dias com música <b>{dates.size}</b>
                </p>
                <p>
                  Média por dia ativo <b>{elapsed(sum / dates.size)}</b>
                </p>
                <p>
                  Dia mais ouvido{" "}
                  <b>
                    {dayLabel(best[0])} · {elapsed(best[1])}
                  </b>
                </p>
                <p>
                  Horário favorito{" "}
                  <b>
                    {popular * 2}h – {popular * 2 + 2}h
                  </b>
                </p>
              </>
            ) : (
              <p>Nenhuma escuta neste período.</p>
            )}
          </div>
        </div>
      )}
      <details>
        <summary>Como as escutas são contadas</summary>
        <p>
          O tempo inclui escutas parciais. Uma reprodução conta ao ouvir metade
          da faixa ou 4 minutos, o que vier primeiro. Registros antigos sem
          duração conhecida mantêm a contagem original. O horário é o do início
          da escuta. O histórico guarda os últimos 8 mil registros. Tags e
          playlists dependem da biblioteca local.
        </p>
        {!!p.log.length && (
          <button className="btn" onClick={() => ask(true)}>
            Limpar histórico
          </button>
        )}
      </details>
      {confirm && (
        <Modal close={() => ask(false)} title="Limpar todas as escutas?">
          <p>
            Isso apaga o histórico local e interrompe a sincronização
            automática. Os arquivos externos continuam disponíveis e podem
            trazer as escutas de volta.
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
      {collage && computer && (
        <Collage
          albums={ranks["Álbuns"]}
          tracks={p.map}
          range={range}
          close={() => open(false)}
        />
      )}
    </div>
  );
}
