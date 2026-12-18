import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Cloud, Download, Upload, RefreshCw } from "lucide-react";
import type { Player } from "./usePlayer";
import { desktop, hosted, read, save } from "./storage";
import { combine, decode } from "./listens";
import type { Snapshot } from "./listens";
import { Modal } from "./ui";

const bridge =
  hosted && location.hash.match(/^#escutas=(\d{4,5})\.([a-zA-Z0-9_-]{43})$/);
if (bridge) history.replaceState(null, "", location.pathname);

async function request(url: string, init: RequestInit, timeout = 25000) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    const r = await fetch(url, {
      ...init,
      signal: abort.signal,
      redirect: "error",
      cache: "no-store",
    });
    if (
      !r.ok ||
      (r.status !== 204 &&
        !r.headers.get("content-type")?.includes("application/json"))
    )
      throw Error("Falha na conexão. Confira sua sessão e tente novamente.");
    return r.status === 204 ? null : await r.json();
  } finally {
    clearTimeout(timer);
  }
}
async function send(data: Snapshot) {
  return decode(
    await request("/api/escutas", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-FM-LP": "escutas" },
      body: JSON.stringify(data),
    }),
  );
}

function formatLast(n: number) {
  return n
    ? "Última sincronização em " +
        new Date(n).toLocaleString("pt-BR", {
          dateStyle: "short",
          timeStyle: "short",
        })
    : "Ainda não sincronizado.";
}
export function useSync(p: Player, ready: boolean) {
  const [auto, change] = useState(
    () => hosted && read<boolean>("sync-auto", false),
  );
  const [dialog, show] = useState(!!bridge);
  const [working, busy] = useState(false),
    [message, text] = useState(""),
    [last, setLast] = useState(() => read<number>("sync-at", 0));
  const ref = useRef(p);
  ref.current = p;
  const lock = useRef(false);
  const generation = useRef(0);
  const lastStart = useRef(0);
  const active = useRef(false);
  function enable(value: boolean) {
    change(value);
    save("sync-auto", value);
    if (!value) generation.current++;
    if (!value) text("Sincronização automática desligada neste aparelho.");
  }
  async function run(pc = false) {
    if (lock.current || !ready) return;
    const startGeneration = generation.current;
    lock.current = true;
    busy(true);
    lastStart.current = Date.now();
    text(
      desktop
        ? "Confirme a troca no navegador deste PC. Mantenha o FM LP aberto."
        : "Sincronizando escutas…",
    );
    try {
      let events;
      if (desktop) {
        const data = await invoke<string>("trocar_escutas", {
          pacote: JSON.stringify(ref.current.exportLog()),
        });
        events = decode(JSON.parse(data));
      } else if (pc && bridge) {
        const port = Number(bridge[1]);
        if (port < 1024 || port > 65535) throw Error("Conexão inválida.");
        const url = "http://127.0.0.1:" + port + "/fm-lp/escutas";
        const options = {
          headers: { "X-FM-Key": bridge[2] },
          credentials: "omit" as const,
        };
        const other = decode(await request(url, options));
        events = await send({
          fmStats: 1,
          events: combine(other, ref.current.exportLog().events),
        });
        await request(url, {
          ...options,
          method: "POST",
          body: JSON.stringify({ fmStats: 1, events }),
        });
      } else if (hosted) {
        events = await send(ref.current.exportLog());
      } else return;
      if (generation.current !== startGeneration) return;
      const n = ref.current.mergeLog(events),
        now = Date.now();
      setLast(now);
      save("sync-at", now);
      text(
        (pc
          ? "Dados enviados ao PC. Confira o app. "
          : "Escutas sincronizadas. ") +
          (n > 0
            ? "Novos registros neste aparelho · " + n
            : "Tudo atualizado."),
      );
      if (pc) active.current = true;
    } catch (e) {
      text(
        desktop
          ? String(e)
          : pc
            ? "Não consegui concluir a conexão. Confirme a permissão de rede local no navegador do PC ou use o arquivo de escutas."
            : navigator.onLine
              ? "Não foi possível sincronizar. Verifique sua sessão no site e o espaço disponível."
              : "Sem internet. As escutas continuam salvas aqui.",
      );
    } finally {
      busy(false);
      lock.current = false;
    }
  }
  const syncNow = useRef(run);
  syncNow.current = run;
  useEffect(() => {
    if (!auto || !ready || dialog) return;
    const pull = () => {
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        Date.now() - lastStart.current > 4000
      )
        void syncNow.current();
    };
    const start = window.setTimeout(pull, 350);
    const timer = window.setInterval(pull, 90000);
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", pull);
    return () => {
      clearInterval(timer);
      clearTimeout(start);
      window.removeEventListener("online", pull);
      document.removeEventListener("visibilitychange", pull);
    };
  }, [auto, ready, dialog]);
  const first = p.log[0]?.id || p.log[0]?.time;
  useEffect(() => {
    if (!auto || !ready || dialog || !first) return;
    const t = window.setTimeout(
      () => {
        if (navigator.onLine && document.visibilityState === "visible")
          void syncNow.current();
      },
      p.playing ? 8000 : 800,
    );
    return () => clearTimeout(t);
  }, [p.playing, first, auto, ready, dialog]);
  const prompt = dialog ? (
    <Modal title="Sincronizar com o Windows?" close={() => show(false)}>
      <p>
        Continue apenas se você iniciou a troca no FM LP deste PC. O navegador
        vai combinar as escutas do aplicativo, deste navegador e da sua conta.
        Autorize o acesso à rede local se o navegador solicitar.
      </p>
      {message && <p role="status">{message}</p>}
      <div className="inline wrap">
        {!active.current && (
          <button
            className="btn primary"
            disabled={working || !ready}
            onClick={() => run(true)}
          >
            Confirmar troca
          </button>
        )}
        <button className="btn" onClick={() => show(false)}>
          {active.current ? "Concluir" : "Fechar"}
        </button>
      </div>
    </Modal>
  ) : null;
  return { auto, enable, working, run, message, last, prompt };
}

export function SyncBox({
  sync: s,
  p,
  notify,
}: {
  sync: ReturnType<typeof useSync>;
  p: Player;
  notify: (s: string) => void;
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
  async function exportFile() {
    try {
      const data = JSON.stringify(p.exportLog());
      if (desktop) {
        if (await invoke<boolean>("save_backup", { data, stats: true }))
          notify("Arquivo de escutas salvo.");
        return;
      }
      const url = URL.createObjectURL(
        new Blob([data], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "FM-LP-Escutas.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      notify("Não consegui exportar as escutas.");
    }
  }
  async function include(f: File) {
    try {
      if (f.size > 16 * 1024 * 1024) throw Error();
      const rows = decode(JSON.parse(await f.text()));
      const total = p.mergeLog(rows);
      notify(
        total > 0
          ? "Novas escutas · " + total
          : "Histórico atualizado, sem duplicatas.",
      );
    } catch {
      notify(
        "Confira se o JSON é um arquivo de escutas ou backup do FM LP de até 16 MB e se há espaço livre.",
      );
    }
  }
  return (
    <div className="box sync-box" id="sync">
      <span className="mono accent">
        <Cloud size={18} /> Estatísticas
      </span>
      <h2>Escutas em todos os aparelhos</h2>
      <p>
        Combine até 8 mil escutas recentes. Só entram título, artista, álbum,
        data, duração ouvida e identificação da escuta e do aparelho. Áudios,
        caminhos, playlists e diário ficam de fora.
      </p>
      <label className="device-label">
        Nome para novas escutas
        <input
          className="field"
          aria-label="Nome do aparelho"
          value={name}
          maxLength={36}
          onChange={(e) => {
            const value = e.target.value.replace(/[^\p{L}\p{N} ._()-]/gu, "");
            setName(value);
            save("device", value.trim() || "Aparelho");
          }}
        />
      </label>
      {(desktop || hosted) && (
        <>
          {desktop ? (
            <p>
              Abra a troca no navegador padrão deste PC e confirme com a mesma
              conta que usa no celular. Repita para receber novas escutas.
            </p>
          ) : (
            <label className="auto">
              <input
                type="checkbox"
                checked={s.auto}
                onChange={(e) => s.enable(e.target.checked)}
              />{" "}
              Sincronizar automaticamente com minha conta enquanto o app estiver
              aberto
            </label>
          )}
          <div className="inline wrap">
            <button
              className="btn primary"
              disabled={s.working}
              onClick={() => s.run()}
            >
              <RefreshCw size={17} />
              {s.working
                ? "Aguardando…"
                : desktop
                  ? "Sincronizar pelo navegador"
                  : "Sincronizar agora"}
            </button>
            <small>{formatLast(s.last)}</small>
          </div>
          {s.message && <p role="status">{s.message}</p>}
        </>
      )}
      <details open={!hosted && !desktop}>
        <summary>Compartilhar por arquivo ou Google Drive</summary>
        <p>
          Exporte o arquivo e abra em “Combinar escutas” no outro aparelho. Para
          trazer o resultado de volta, repita no sentido inverso. Importar de
          novo preserva a contagem. Guarde o arquivo em uma pasta privada.
        </p>
        <div className="inline wrap">
          <button className="btn" onClick={exportFile}>
            <Download />
            Exportar escutas
          </button>
          <button className="btn" onClick={() => input.current?.click()}>
            <Upload />
            Combinar escutas
          </button>
        </div>
        <input
          ref={input}
          aria-label="Arquivo de escutas"
          type="file"
          hidden
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void include(f);
            e.target.value = "";
          }}
        />
      </details>
    </div>
  );
}
