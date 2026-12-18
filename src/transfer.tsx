import { hosted } from "./storage";
import { InstallHelp, installed } from "./offline";
import { useEffect, useState, useRef } from "react";
import {
  FolderOpen,
  Search,
  Files,
  CloudUpload,
  Download,
  Smartphone,
  RefreshCw,
  Monitor,
  Wifi,
  Upload,
  HardDrive,
  ArrowUpRight,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import QRCode from "qrcode";
import { desktop, importWeb } from "./storage";
import type { Player } from "./usePlayer";
import { norm, count } from "./model";
import type { Track } from "./model";
type Tool = { available: boolean; version?: string };
type Result = number[] | null;
export const report = (r: number[]) =>
  [
    r[0] + (r[0] === 1 ? " copiado" : " copiados"),
    r[1] + (r[1] === 1 ? " ignorado" : " ignorados"),
    r[2] + (r[2] === 1 ? " erro" : " erros"),
  ].join(" · ");
export function ImportPage({
  run,
  busy,
  progress,
  refresh,
  notify,
}: {
  run: (fn: () => Promise<void>) => void;
  busy: string;
  progress: (x: string) => void;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [term, search] = useState(""),
    [site, setSite] = useState("Bandcamp");
  const [url, set] = useState(""),
    [tools, check] = useState<Tool[]>();
  const input = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (desktop)
      invoke<Tool[]>("check_download_tools")
        .then(check)
        .catch(() => check([]));
  }, []);
  function add(dir: boolean) {
    if (!desktop) {
      (dir ? folder : input).current?.click();
      return;
    }
    run(async () => {
      const r = await invoke<Result>("import_music", { folder: dir });
      if (!r) return;
      await refresh();
      notify(report(r));
    });
  }
  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length)
      run(async () => {
        try {
          if (navigator.storage?.persist)
            void navigator.storage.persist().catch(() => {});
          const [copied, skipped, failed] = await importWeb(files, (s) =>
            progress("Importando " + s),
          );
          notify(
            (copied === 1 ? "1 faixa salva" : count(copied) + " salvas") +
              " no aparelho." +
              (skipped ? " Ignoradas ou repetidas · " + skipped : "") +
              (failed ? " Falhas · " + failed : ""),
          );
        } catch (e) {
          if ((e as DOMException).name === "QuotaExceededError")
            notify(
              "Espaço insuficiente. Libere espaço e importe as faixas restantes.",
            );
          else
            notify(
              "Não consegui copiar todos os arquivos. Confira se foram baixados e tente novamente.",
            );
        } finally {
          await refresh();
        }
      });
  }
  return (
    <>
      {hosted && !installed() && <InstallHelp />}
      <div className="box">
        <span className="mono accent">
          <HardDrive size={16} /> Acervo local
        </span>
        <h2>Traga suas músicas</h2>
        <p>
          {desktop
            ? "Escolha arquivos ou uma pasta inteira. O FM LP copia os áudios para a pasta Music do aplicativo e mantém os originais onde estão."
            : "Selecione músicas no aparelho ou no Drive pelo app Arquivos. O FM LP salva uma cópia local para ouvir sem internet. Guarde os originais."}
        </p>
        <div className="inline wrap">
          <button
            className="btn primary"
            onClick={() => add(false)}
            disabled={!!busy}
          >
            <Files />
            Escolher arquivos
          </button>
          <button className="btn" onClick={() => add(true)} disabled={!!busy}>
            <FolderOpen />
            Importar pasta
          </button>
          <button
            className="btn"
            onClick={() => run(refresh)}
            disabled={!!busy}
          >
            <RefreshCw />
            Atualizar
          </button>
          {desktop && (
            <button
              className="link"
              onClick={() => run(() => invoke("open_music"))}
            >
              Abrir pasta Music <ArrowUpRight size={16} />
            </button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept="audio/*,.mp3,.flac,.opus,.m4a,.aac,.ogg,.wav,.aiff,.wma"
          onChange={pick}
        />
        <input
          ref={folder}
          type="file"
          hidden
          multiple
          {...{ webkitdirectory: "" }}
          onChange={pick}
        />
      </div>
      {desktop && (
        <div className="box">
          <span className="mono accent">
            <Download size={16} /> Importar por link
          </span>
          <h2>Baixar áudio</h2>
          <p>
            Use um link de áudio ou vídeo que você tenha autorização para
            baixar.
          </p>
          <form
            className="inline wrap"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                progress("Baixando áudio…");
                await invoke("download_audio", { url: url.trim() });
                await refresh();
                set("");
                notify("Áudio adicionado à biblioteca.");
              });
            }}
          >
            <input
              type="url"
              className="field"
              placeholder="https://…"
              required
              pattern="https?://.+"
              value={url}
              onChange={(e) => set(e.target.value)}
            />
            <button
              className="btn primary"
              disabled={
                !!busy ||
                !url.trim() ||
                !tools?.[0]?.available ||
                !tools?.[1]?.available
              }
            >
              Baixar MP3
            </button>
          </form>
          <p>
            {!tools
              ? "Verificando ferramentas…"
              : tools[0]?.available && tools[1]?.available
                ? "yt-dlp e FFmpeg disponíveis."
                : "Instale yt-dlp e FFmpeg pelo WinGet ou adicione-os ao PATH e reabra o app para ativar o download."}
          </p>
        </div>
      )}
      <div className="box">
        <span className="mono accent">
          <Search size={16} /> Descobrir
        </span>
        <h2>Procurar músicas na web</h2>
        <p>
          A busca abre no navegador. O FM LP envia a busca ao serviço escolhido
          quando você clicar em Pesquisar.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!term.trim()) return;
            const base =
              site === "Bandcamp"
                ? "https://bandcamp.com/search?q="
                : site === "SoundCloud"
                  ? "https://soundcloud.com/search?q="
                  : "https://music.youtube.com/search?q=";
            const target = base + encodeURIComponent(term.trim());
            if (desktop) run(() => openUrl(target));
            else window.open(target, "_blank", "noopener,noreferrer");
          }}
        >
          <input
            type="search"
            className="field"
            aria-label="Procurar músicas na web"
            placeholder="Música, álbum ou artista"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <div className="inline wrap">
            <select
              aria-label="Serviço de busca"
              value={site}
              onChange={(e) => setSite(e.target.value)}
            >
              <option>Bandcamp</option>
              <option>SoundCloud</option>
              <option>YouTube Music</option>
            </select>
            <button className="btn" disabled={!!busy || !term.trim()}>
              Pesquisar <ArrowUpRight size={16} />
            </button>
          </div>
        </form>
      </div>
      <p>
        Na primeira importação, o acervo substitui as quatro faixas de
        demonstração. As gravações de exemplo não entram nas estatísticas.
      </p>
    </>
  );
}
export function Devices({
  p,
  tracks,
  run,
  busy,
  backup,
  restore,
}: {
  p: Player;
  tracks: Track[];
  run: (fn: () => Promise<void>) => void;
  busy: string;
  backup: () => Promise<void>;
  restore: (f: File) => Promise<void>;
}) {
  const [qr, code] = useState(""),
    [filter, set] = useState(""),
    [sel, choose] = useState<string[]>([]),
    [msg, say] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const real = tracks.filter((x) => !x.demo);
  const rows = real.filter((t) =>
    norm(t.title + " " + t.artist + " " + t.album).includes(norm(filter)),
  );
  useEffect(() => {
    if (p.hub) QRCode.toDataURL(p.hub, { width: 256, margin: 2 }).then(code);
  }, [p.hub]);
  return (
    <>
      <div className="box">
        <span className="mono accent">
          <Wifi size={16} /> Rede local
        </span>
        <h2>Controle pelo tablet ou celular</h2>
        {desktop ? (
          <>
            <p>
              Use apenas em Wi-Fi privado de confiança. Quem tiver o link pode
              ver a fila e controlar o som do PC. A conexão é local, por HTTP,
              sem criptografia. Encerre a sessão quando terminar.
            </p>
            {p.hub ? (
              <div className="inline wrap">
                {qr && <img className="qr" src={qr} alt="QR para conectar" />}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <p>
                    Leia o QR com outro aparelho na mesma rede ou abra o
                    endereço abaixo.
                  </p>
                  <input
                    readOnly
                    className="field"
                    value={p.hub}
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    className="btn"
                    onClick={() =>
                      run(async () => {
                        await invoke("stop_hub");
                        p.setHub("");
                        code("");
                      })
                    }
                  >
                    Encerrar sessão
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="btn primary"
                disabled={!!busy}
                onClick={() =>
                  run(async () => p.setHub(await invoke<string>("start_hub")))
                }
              >
                <Smartphone />
                Ativar controle Wi-Fi
              </button>
            )}
          </>
        ) : (
          <p>
            No Windows, abra Dispositivos no FM LP e ative o controle Wi-Fi.
            Aponte a câmera do celular ou tablet para o QR exibido pelo PC. A
            reprodução acontece no computador.
          </p>
        )}
      </div>
      <div className="box">
        <span className="mono accent">
          <CloudUpload size={16} /> Transferência seletiva
        </span>
        <h2>Pasta do Google Drive</h2>
        {desktop ? (
          <>
            <p>
              Marque o que quer levar e escolha uma pasta sincronizada pelo
              Drive para computador. O Drive envia as cópias. No outro
              dispositivo, use Importar e escolha os arquivos desejados no
              Drive.
            </p>
            {real.length ? (
              <>
                <input
                  className="field"
                  placeholder="Buscar faixa, álbum ou artista"
                  value={filter}
                  onChange={(e) => set(e.target.value)}
                />
                <div className="head">
                  <button
                    className="link"
                    onClick={() =>
                      choose([...new Set([...sel, ...rows.map((t) => t.path)])])
                    }
                  >
                    Marcar resultados
                  </button>
                  <button className="link" onClick={() => choose([])}>
                    Limpar
                  </button>
                </div>
                <div className="pick-list">
                  {rows.map((t) => (
                    <label key={t.path}>
                      <input
                        type="checkbox"
                        checked={sel.includes(t.path)}
                        onChange={(e) =>
                          choose(
                            e.target.checked
                              ? [...sel, t.path]
                              : sel.filter((v) => v !== t.path),
                          )
                        }
                      />
                      <span>
                        {t.title} · {t.artist}
                      </span>
                    </label>
                  ))}
                </div>
                <button
                  className="btn primary"
                  disabled={!sel.length || !!busy}
                  onClick={() =>
                    run(async () => {
                      const res = await invoke<Result>("export_music", {
                        paths: sel,
                      });
                      if (res) say(report(res));
                    })
                  }
                >
                  <Upload />
                  Copiar {count(sel.length)} ·{" "}
                  {(
                    real
                      .filter((t) => sel.includes(t.path))
                      .reduce((s, t) => s + (t.size || 0), 0) / 1048576
                  ).toFixed(1)}{" "}
                  MB
                </button>
                <p>{msg}</p>
              </>
            ) : (
              <p>Importe músicas próprias para escolher o que transferir.</p>
            )}
          </>
        ) : (
          <p>
            Use Importar e selecione arquivos no Drive do aparelho. Se o seletor
            não mostrar o Drive, baixe as faixas que deseja pelo Google Drive e
            selecione as cópias locais.
          </p>
        )}
      </div>
      <div className="box">
        <span className="mono accent">
          <Monitor size={16} /> Cópia de segurança
        </span>
        <h2>Dados do FM LP</h2>
        <p>
          Guarde playlists, tags, favoritos, tema, histórico e diário em um
          arquivo JSON privado. As músicas vão separadas. Ao trocar de aparelho,
          importe primeiro os áudios.
        </p>
        <div className="inline wrap">
          <button className="btn" disabled={!!busy} onClick={() => run(backup)}>
            Exportar dados
          </button>
          <button
            className="btn"
            disabled={!!busy}
            onClick={() => input.current?.click()}
          >
            Restaurar dados
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept=".json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) run(() => restore(f));
            e.target.value = "";
          }}
        />
      </div>
    </>
  );
}
