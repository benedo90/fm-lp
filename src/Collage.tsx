import { useState, useEffect, useRef, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download } from "lucide-react";
import { desktop } from "./storage";
import { Modal } from "./ui";
import { loadCover } from "./art";
import { recordKey, type Rank } from "./analytics";
import type { Track } from "./model";
export const computer =
  desktop ||
  (!/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) &&
    !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) &&
    matchMedia("(pointer:fine)").matches);
export function Collage({
  albums,
  tracks,
  range,
  close,
}: {
  albums: Rank[];
  tracks: Map<string, Track>;
  range: string;
  close: () => void;
}) {
  const [grid, size] = useState(3),
    [byTime, sort] = useState(false),
    [found, set] = useState(-1),
    [status, message] = useState(""),
    [busy, saving] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const covers = useMemo(() => {
    const index = new Map<string, Track[]>();
    for (const t of tracks.values()) {
      if (!t.cover_art || t.demo) continue;
      const k = recordKey(t.album_artist || t.artist, t.album);
      const arr = index.get(k) || [];
      arr.push(t);
      index.set(k, arr);
    }
    return index;
  }, [tracks]);
  const order = albums
    .map((a) => [a.id, a.n > 0, a.s] as const)
    .filter((a) => byTime || a[1]);
  if (byTime) order.sort((a, b) => b[2] - a[2]);
  const ids = JSON.stringify(order.map((a) => a[0]));
  useEffect(() => {
    let live = true;
    const c = ref.current!,
      ctx = c.getContext("2d")!;
    const side = grid === 3 ? 600 : grid === 4 ? 500 : grid === 5 ? 400 : 250;
    c.width = c.height = grid * side;
    ctx.fillStyle = "#171717";
    ctx.fillRect(0, 0, c.width, c.height);
    set(-1);
    message("");
    async function render() {
      let n = 0;
      for (const id of JSON.parse(ids) as string[]) {
        if (!live || n >= grid * grid) break;
        for (const t of covers.get(id) || []) {
          if (!live) return;
          try {
            const img = new Image();
            const src =
              t.cover_art === "@cover" ? await loadCover(t.path) : t.cover_art;
            if (!src || !src.startsWith("data:image/")) continue;
            img.src = src;
            await img.decode();
            if (!live) return;
            const s = Math.min(img.width, img.height);
            ctx.drawImage(
              img,
              (img.width - s) / 2,
              (img.height - s) / 2,
              s,
              s,
              (n % grid) * side,
              Math.floor(n / grid) * side,
              side,
              side,
            );
            n++;
            break;
          } catch {
            continue;
          }
        }
      }
      if (live) set(n);
    }
    void render();
    return () => {
      live = false;
    };
  }, [ids, grid, covers]);
  async function save() {
    saving(true);
    try {
      const png = ref.current!.toDataURL("image/png");
      if (desktop) {
        if (
          !(await invoke<boolean>("save_collage", { data: png.split(",")[1] }))
        )
          return;
      } else {
        const a = document.createElement("a");
        a.href = png;
        a.download = "FM-LP-" + grid + "x" + grid + ".png";
        a.click();
      }
      message(desktop ? "Colagem salva." : "Download solicitado.");
    } catch {
      message("Não foi possível salvar a imagem. Tente novamente.");
    } finally {
      saving(false);
    }
  }
  return (
    <Modal title="Gerar colagem" close={close}>
      <div className="collage-tool">
        <canvas ref={ref} aria-label="Prévia da colagem" />
        <div>
          <b>Grade</b>
          <div className="grid-choice">
            {[3, 4, 5, 10].map((n) => (
              <button key={n} aria-pressed={grid === n} onClick={() => size(n)}>
                {n} × {n}
              </button>
            ))}
          </div>
          <b>Período selecionado</b>
          <span>{range}</span>
          <label>
            Ordenar álbuns por
            <select
              value={+byTime}
              onChange={(e) => sort(!!Number(e.target.value))}
            >
              <option value="0">Reproduções</option>
              <option value="1">Tempo ouvido</option>
            </select>
          </label>
          <small role="status">
            {found < 0
              ? "Carregando capas…"
              : found < grid * grid
                ? found +
                  " de " +
                  grid * grid +
                  " capas disponíveis neste computador. As posições vazias ficam pretas."
                : status || "Somente as capas, sem texto ou bordas."}
          </small>
          <button
            className="btn save-png"
            disabled={found < 1 || busy}
            onClick={save}
          >
            <Download size={19} />
            Salvar em PNG
          </button>
          {found < grid * grid && status && <small>{status}</small>}
        </div>
      </div>
    </Modal>
  );
}
