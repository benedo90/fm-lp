import { useEffect, useState } from "react";
import {
  CircleCheck,
  Download,
  HardDrive,
  RefreshCw,
  Share,
  WifiOff,
} from "lucide-react";
import { Modal } from "./ui";
import type { Track } from "./model";
import { count } from "./model";
import { checkAudio } from "./storage";

type Status = "loading" | "ready" | "missing";
export const installed = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  !!(navigator as Navigator & { standalone?: boolean }).standalone;
export const apple =
  /iPhone|iPod|iPad/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function verify(worker: ServiceWorker): Promise<boolean> {
  return new Promise((ok) => {
    const channel = new MessageChannel();
    const end = (result: boolean) => {
      clearTimeout(timeout);
      channel.port1.close();
      ok(result);
    };
    const timeout = window.setTimeout(() => end(false), 8000);
    channel.port1.onmessage = (e) => end(e.data?.ready === true);
    worker.postMessage("verify", [channel.port2]);
  });
}
export function OfflineIndicator({
  tracks,
  go,
}: {
  tracks: Track[];
  go: (s: string) => void;
}) {
  const [phase, set] = useState<Status>("loading");
  const [info, show] = useState(false);
  const [revision, refresh] = useState(0);
  const [result, report] = useState("");
  const [checking, check] = useState(false);
  const [notice, say] = useState("");
  useEffect(() => {
    let live = true,
      attempt = 0;
    const sw = navigator.serviceWorker;
    async function start() {
      const id = ++attempt;
      const finish = (next: Status, why = "") => {
        if (live && attempt === id) {
          set(next);
          say(why);
        }
      };
      if (!sw || !window.isSecureContext) {
        finish(
          "missing",
          "Abra o endereço HTTPS no Safari ou Chrome, fora do navegador do chat.",
        );
        return;
      }
      try {
        const shell = new URL("./sw.js", location.href).href;
        if (
          sw.controller?.scriptURL === shell &&
          (await verify(sw.controller))
        ) {
          finish("ready");
          if (navigator.onLine)
            void sw
              .getRegistration()
              .then((r) => r?.update())
              .catch(() => {});
          return;
        }
        if (!live || id !== attempt) return;
        finish("loading");
        const reg = await sw.register("./sw.js", {
          scope: "./",
          updateViaCache: "none",
        });
        if (
          reg.active &&
          !reg.installing &&
          !reg.waiting &&
          sw.controller?.scriptURL === shell &&
          !(await verify(sw.controller))
        ) {
          await reg.unregister();
          finish(
            "missing",
            "Faltam arquivos do player. Reabra com internet e tente de novo.",
          );
          return;
        }
        const w = reg.installing;
        if (w)
          w.addEventListener("statechange", () => {
            if (w.state === "redundant")
              finish(
                "missing",
                "Não foi possível salvar o player. Confira a conexão e o espaço disponível.",
              );
          });
        const ready = await sw.ready;
        const active =
          sw.controller?.scriptURL === shell ? sw.controller : ready.active;
        if (active && (await verify(active))) finish("ready");
        else finish("missing", "Não consegui verificar os arquivos do player.");
      } catch (e) {
        finish(
          "missing",
          "O navegador não conseguiu preparar o modo offline. Abra no Safari, com conexão, e tente novamente.",
        );
      }
    }
    const run = () => void start();
    const visible = () => {
      if (!document.hidden) run();
    };
    const timeout = window.setTimeout(() => {
      if (live) set((v) => (v === "loading" ? "missing" : v));
    }, 45000);
    sw?.addEventListener("controllerchange", run);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", visible);
    run();
    return () => {
      live = false;
      clearTimeout(timeout);
      sw?.removeEventListener("controllerchange", run);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [revision]);
  useEffect(() => {
    report("");
  }, [tracks]);
  const ready = phase === "ready";
  const label = ready
    ? "Offline pronto"
    : phase === "loading"
      ? "Preparando…"
      : "Ver offline";
  const Icon = ready ? CircleCheck : phase === "loading" ? Download : WifiOff;
  return (
    <>
      <button
        className={"pwa-button " + phase}
        onClick={() => show(true)}
        aria-label={label}
      >
        <Icon size={16} />
        {label}
      </button>
      {info && (
        <Modal title="Ouvir offline" close={() => show(false)}>
          <div className="offline-panel">
            <div className="inline">
              <Icon size={20} />
              <b>
                {ready
                  ? "Player salvo no aparelho"
                  : phase === "loading"
                    ? "Salvando o player…"
                    : "O player ainda não está salvo"}
              </b>
            </div>
            <p>
              {ready
                ? "Você já pode testar sem internet. Feche e reabra o FM LP em modo avião antes de sair."
                : notice ||
                  "Mantenha esta tela aberta com internet até a confirmação."}
            </p>
            {!ready && (
              <button
                className="btn"
                onClick={() => {
                  set("loading");
                  refresh((x) => x + 1);
                }}
              >
                <RefreshCw />
                Tentar de novo
              </button>
            )}
            {!installed() && <InstallHelp />}
            <div className="inline">
              <HardDrive size={20} />
              <b>
                {count(tracks.length)} ·{" "}
                {(
                  tracks.reduce((s, t) => s + (t.size || 0), 0) / 1048576
                ).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}{" "}
                MB
              </b>
            </div>
            <p>
              {tracks.length
                ? "As músicas importadas ficam neste aparelho. Guarde os originais para o caso de os dados do navegador serem apagados."
                : "Importe suas músicas pelo seletor de arquivos. As quatro faixas de demonstração já vêm com o player."}
            </p>
            <div className="inline wrap">
              <button
                className="btn primary"
                onClick={() => {
                  show(false);
                  go("Importar");
                }}
              >
                Importar músicas
              </button>
              {!!tracks.length && (
                <button
                  className="btn"
                  disabled={checking}
                  onClick={async () => {
                    check(true);
                    report("");
                    try {
                      const missing = await checkAudio(tracks);
                      report(
                        missing
                          ? missing +
                              " arquivo(s) indisponível(is). Importe os originais novamente."
                          : "Todas as faixas estão salvas no aparelho.",
                      );
                    } catch {
                      report("Falha ao conferir os arquivos do aparelho.");
                    } finally {
                      check(false);
                    }
                  }}
                >
                  {checking ? "Conferindo…" : "Verificar músicas"}
                </button>
              )}
            </div>
            {result && <p role="status">{result}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
export function InstallHelp() {
  return (
    <div className="install-note">
      <div className="inline">
        <Share size={17} />
        <strong>Leve o FM LP com você</strong>
      </div>
      <p>
        {apple
          ? "No Safari, toque em Compartilhar e em Adicionar à Tela de Início. Ative Abrir como App da Web, se aparecer. Abra pelo ícone antes de importar as músicas."
          : "No iPhone, use Compartilhar no Safari e escolha Adicionar à Tela de Início. No Android, procure Instalar aplicativo no menu do Chrome. Abra pelo ícone antes de importar."}
      </p>
    </div>
  );
}
