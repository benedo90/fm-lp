import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  FolderSync,
  Download,
  Upload,
  RefreshCw,
  Share,
  FolderOpen,
} from "lucide-react";
import type { Player } from "./usePlayer";
import { desktop, read, save } from "./storage";
import { combine, decode } from "./listens";
import type { Stamp } from "./listens";

type Folder = [string, string];
const maxBytes = 16 * 1024 * 1024;
const lastLabel = (n: number) =>
  new Date(n).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });

export function useSync(p: Player, ready: boolean) {
  const [folder, update] = useState<Folder | null>(null);
  const [auto, change] = useState(
    () => desktop && read<boolean>("folder-auto", false),
  );
  const [last, setLast] = useState(() => read<number>("folder-at", 0));
  const [working, busy] = useState(false),
    [message, text] = useState("");
  const generation = useRef(0),
    locked = useRef(false),
    player = useRef(p);
  player.current = p;
  useEffect(() => {
    if (!desktop) return;
    let live = true;
    invoke<Folder | null>("folder_status")
      .then((f) => {
        if (live) update(f);
      })
      .catch(() => {
        if (live) text("Escolha sua pasta novamente.");
      });
    return () => {
      live = false;
    };
  }, []);
  function enable(v: boolean) {
    generation.current++;
    change(v);
    save("folder-auto", v);
  }
  async function select(disconnect = false) {
    if (locked.current) return;
    locked.current = true;
    busy(true);
    try {
      const f = disconnect
        ? await invoke("disconnect_folder").then(() => null)
        : await invoke<Folder | null>("pick_folder");
      if (!f && !disconnect) return;
      enable(false);
      update(f);
      setLast(0);
      save("folder-at", 0);
      text(
        f
          ? "Confira a pasta e clique em Sincronizar agora."
          : "Pasta desconectada. Os arquivos continuam no local escolhido.",
      );
    } catch (e) {
      text(String(e));
    } finally {
      busy(false);
      locked.current = false;
    }
  }
  async function run() {
    if (!folder || !ready || locked.current) return;
    const [id] = folder,
      started = generation.current;
    locked.current = true;
    busy(true);
    try {
      const packets = await invoke<string[]>("read_folder", { id });
      if (started !== generation.current) return;
      let rows: Stamp[] = [];
      for (const raw of packets) rows = combine(rows, decode(JSON.parse(raw)));
      const before = player.current.exportLog();
      if (rows.length) player.current.mergeLog(rows);
      const data = JSON.stringify(
        rows.length ? player.current.exportLog() : before,
      );
      if (started !== generation.current) return;
      await invoke("write_folder", { id, data });
      if (started === generation.current) {
        const now = Date.now();
        setLast(now);
        save("folder-at", now);
        text(
          "Pasta atualizada. Se estiver no Drive, aguarde o envio pelo aplicativo do Google.",
        );
      }
    } catch (e) {
      if (started === generation.current)
        text("Não foi possível atualizar a pasta. " + String(e).slice(0, 200));
    } finally {
      locked.current = false;
      busy(false);
    }
  }
  const current = useRef(run);
  current.current = run;
  useEffect(() => {
    if (!ready || !folder || !auto) return;
    const trigger = () => void current.current();
    const start = window.setTimeout(trigger, 350);
    const timer = window.setInterval(trigger, 90000);
    window.addEventListener("online", trigger);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
      window.removeEventListener("online", trigger);
    };
  }, [ready, folder, auto]);
  useEffect(() => {
    if (!ready || !folder || !auto || p.playing) return;
    const timer = window.setTimeout(() => void current.current(), 1600);
    return () => clearTimeout(timer);
  }, [ready, folder, auto, p.playing, p.log[0]?.id]);
  return { folder, select, auto, enable, working, message, last, run };
}

export function SyncBox({
  sync: s,
  p,
  notify,
}: {
  sync: ReturnType<typeof useSync>;
  p: Player;
  notify: (msg: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(() =>
    read(
      "device",
      desktop
        ? "Windows"
        : /iPhone/.test(navigator.userAgent)
          ? "iPhone"
          : /iPad|Android/.test(navigator.userAgent)
            ? "Tablet"
            : "Navegador",
    ),
  );
  const [lastImport, setLastImport] = useState(() =>
    read<number>("import-at", 0),
  );
  const [loading, load] = useState(false);
  const canShare =
    !desktop &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function";
  async function exportFile(share = false) {
    try {
      const data = JSON.stringify(p.exportLog());
      if (desktop) {
        if (await invoke<boolean>("save_backup", { data, stats: true }))
          notify("Arquivo de escutas salvo.");
        return;
      }
      const filename = "FM-LP-Escutas-" + (name.trim() || "Aparelho") + ".json";
      const file = new File([data], filename, { type: "application/json" });
      if (share && canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (share)
        notify(
          "Seu navegador não compartilha JSON. Salve o arquivo e envie pelo Drive.",
        );
    } catch (e) {
      if ((e as DOMException).name !== "AbortError")
        notify(
          "Não consegui compartilhar. Use Exportar escutas e salve o JSON pelo app Arquivos.",
        );
    }
  }
  async function include(files: File[]) {
    if (!files.length || loading) return;
    load(true);
    try {
      if (
        files.length > 128 ||
        files.reduce((n, f) => n + f.size, 0) > 3 * maxBytes ||
        files.some((f) => f.size > maxBytes)
      )
        throw Error("Escolha menos arquivos. Cada JSON pode ter até 16 MB.");
      let merged: Stamp[] = [];
      for (const f of files) {
        try {
          merged = combine(merged, decode(JSON.parse(await f.text())));
        } catch {
          throw Error(
            "Confira o arquivo " +
              f.name +
              ". Selecione escutas ou backups do FM LP.",
          );
        }
      }
      const n = p.mergeLog(merged),
        now = Date.now();
      setLastImport(now);
      save("import-at", now);
      notify(
        n > 0
          ? "Novas escutas · " + n
          : "Histórico atualizado, sem duplicatas.",
      );
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "Não consegui combinar as escutas.",
      );
    } finally {
      load(false);
    }
  }
  return (
    <div className="box sync-box" id="sync">
      <span className="mono accent">
        <FolderSync size={18} /> FM LP 1.3
      </span>
      <h2>Escutas entre aparelhos</h2>
      <p>
        O histórico fica neste aparelho. Para juntar suas escutas, use uma pasta
        privada no Google Drive ou transfira os arquivos diretamente.
      </p>
      <label className="device-label">
        Nome deste aparelho
        <input
          className="field"
          aria-label="Nome do aparelho"
          value={name}
          maxLength={36}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\p{L}\p{N} ._()-]/gu, "");
            setName(v);
            save("device", v.trim() || "Aparelho");
          }}
        />
      </label>
      {desktop && (
        <div className="sync-local">
          <h3>Pasta de escutas</h3>
          <p>
            Escolha uma pasta só sua no Drive para computador. O FM LP lê
            arquivos FM-LP-Escutas*.json e grava uma cópia combinada com um nome
            próprio deste PC.
          </p>
          {s.folder && <p className="folder-name">{s.folder[1]}</p>}
          <div className="inline wrap">
            {s.folder && (
              <button
                className="btn primary"
                disabled={s.working}
                onClick={() => void s.run()}
              >
                <RefreshCw />
                {s.working ? "Aguarde…" : "Sincronizar agora"}
              </button>
            )}
            <button
              className={"btn" + (!s.folder ? " primary" : "")}
              disabled={s.working}
              onClick={() => void s.select()}
            >
              <FolderOpen />
              {s.folder ? "Trocar pasta" : "Escolher pasta"}
            </button>
            {s.folder && (
              <button
                className="btn"
                disabled={s.working}
                onClick={() => void s.select(true)}
              >
                Desconectar
              </button>
            )}
          </div>
          {s.folder && (
            <label className="auto">
              <input
                type="checkbox"
                disabled={s.working}
                checked={s.auto}
                onChange={(e) => s.enable(e.target.checked)}
              />
              Atualizar a cada 90 segundos com o player aberto
            </label>
          )}
          {s.folder && !!s.last && (
            <small>Última atualização da pasta em {lastLabel(s.last)}</small>
          )}
          {s.message && <p role="status">{s.message}</p>}
        </div>
      )}
      <h3>{desktop ? "Troca manual" : "Troca por arquivo"}</h3>
      <p>
        {desktop
          ? "Exporte o JSON para o outro aparelho ou selecione uma ou mais cópias para combinar."
          : "Envie suas escutas para a pasta do Drive. Para receber as do PC, escolha Combinar escutas e selecione o JSON dele. A troca no celular é manual."}
      </p>
      <div className="inline wrap">
        {canShare && (
          <button className="btn primary" onClick={() => void exportFile(true)}>
            <Share />
            Compartilhar escutas
          </button>
        )}
        <button className="btn" onClick={() => void exportFile()}>
          <Download />
          Exportar escutas
        </button>
        <button
          className="btn"
          disabled={loading}
          onClick={() => input.current?.click()}
        >
          <Upload />
          {loading ? "Combinando…" : "Combinar escutas"}
        </button>
      </div>
      {lastImport > 0 && <p>Última importação em {lastLabel(lastImport)}</p>}
      <input
        ref={input}
        aria-label="Arquivo de escutas"
        type="file"
        multiple
        hidden
        accept=".json,application/json"
        onChange={(e) => {
          void include(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      <details>
        <summary>O que vai no arquivo?</summary>
        <p>
          Até 8 mil registros recentes, sem repetir a mesma escuta. Inclui a
          faixa, artistas, álbum, data, duração, tempo ouvido e identificação da
          escuta e do aparelho. Áudios, caminhos, playlists e diário ficam de
          fora. Cada pessoa deve usar uma pasta própria.
        </p>
      </details>
    </div>
  );
}
