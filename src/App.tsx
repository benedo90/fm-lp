

import { useState, useEffect, useRef } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import "./App.css";

type Track = {
  path: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  cover_art: string | null;
};

type Album = {
  id: string;
  title: string;
  artist: string;
  tracks: Track[];
  cover_art: string | null;
};

type Playlist = {
  id: string;
  name: string;
  description: string;
  trackPaths: string[];
  createdAt: string;
};

type ToolStatus = {
  available: boolean;
  version: string | null;
  path: string | null;
};

type DownloadTools = [ToolStatus, ToolStatus];

type SavedShuffleState = {
  enabled: boolean;
  history: string[];
  forward: string[];
  remaining: string[];
};

const SHUFFLE_STORAGE_KEY = "fm-lp-shuffle-state";

function readSavedShuffleState(): SavedShuffleState {
  const empty: SavedShuffleState = {
    enabled: false,
    history: [],
    forward: [],
    remaining: [],
  };

  try {
    const saved = localStorage.getItem(SHUFFLE_STORAGE_KEY);
    if (!saved) return empty;

    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return empty;
    }

    const value = parsed as Record<string, unknown>;
    const paths = (item: unknown): string[] =>
      Array.isArray(item)
        ? item.filter((path): path is string => typeof path === "string")
        : [];

    return {
      enabled: value.enabled === true,
      history: paths(value.history),
      forward: paths(value.forward),
      remaining: paths(value.remaining),
    };
  } catch (error) {
    console.warn("Estado do Shuffle inválido; usando valores padrão:", error);
    return empty;
  }
}

type RepeatMode = "off" | "all" | "one";

function shufflePaths(paths: string[]): string[] {
  const result = [...new Set(paths)];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}


function App() {
  // Estados principais
  const [activePage, setActivePage] = useState("Home");
  const [libraryView, setLibraryView] = useState("All");
  const [isPlaying, setIsPlaying] = useState(false);
  const [initialShuffleState] = useState(readSavedShuffleState);
  const [shuffleEnabled, setShuffleEnabled] = useState(initialShuffleState.enabled);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => {
    const saved = localStorage.getItem("fm-lp-repeat-mode");
    return saved === "all" || saved === "one"
      ? saved
      : "off";
  });
  const [musicFiles, setMusicFiles] = useState<Track[]>([]);
  const [error, setError] = useState("");
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.7);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [, setDownloadTools] = useState<DownloadTools | null>(null);
  const [downloadUrl, setDownloadUrl] = useState("");
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState("");
  const draggedTrackPathRef = useRef<string | null>(null);
  const [dragOverTrackPath, setDragOverTrackPath] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
  const saved = localStorage.getItem("fm-lp-playlists");
  return saved ? JSON.parse(saved) : [];
});
  const [contextMenu, setContextMenu] = useState<{
  x: number;
  y: number;
  tracks: Track[];
  playlistId?: string;
  sourcePlaylistId?: string;
} | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackQueueRef = useRef<string[] | null>(null);
  const shuffleHistoryRef = useRef<string[]>([...initialShuffleState.history]);
  const shuffleRemainingRef = useRef<string[]>([...initialShuffleState.remaining]);
  const shuffleForwardRef = useRef<string[]>([...initialShuffleState.forward]);
  const activePlaylistIdRef = useRef<string | null>(null);
  const removedTrackIndexRef = useRef<number | null>(null);
  const restoringTrackRef = useRef(false);
  // Só recupera a posição ao abrir o app, nunca ao mudar para outra faixa.
  const restorePositionRef = useRef<number | null>(null);

  // Carrega a biblioteca e restaura o contexto na ordem correta.
  useEffect(() => {
    invoke<Track[]>("list_music")
      .then((files) => {
        setMusicFiles(files);
        const availablePaths = new Set(files.map((track) => track.path));

        // 1. Recupera a fila salva, descartando arquivos indisponíveis.
        let savedQueue: string[] | null = null;
        try {
          const raw = localStorage.getItem("fm-lp-last-playback-queue");
          if (raw) {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.every((p) => typeof p === "string")) {
              const filtered = [...new Set(parsed as string[])].filter((p) =>
                availablePaths.has(p)
              );
              savedQueue = filtered.length > 0 ? filtered : null;
            }
          }
        } catch (error) {
          console.warn("Não foi possível restaurar a fila:", error);
        }

        // 2. Uma playlist existente é a fonte de verdade para sua ordem.
        //    Se a playlist foi excluída, não mantemos sua fila órfã.
        const savedPlaylistId = localStorage.getItem("fm-lp-active-playlist-id");
        const savedPlaylist = savedPlaylistId
          ? playlists.find((playlist) => playlist.id === savedPlaylistId)
          : null;

        if (savedPlaylistId) {
          const validPlaylistPaths = savedPlaylist
            ? [...new Set(savedPlaylist.trackPaths)].filter((path) =>
                availablePaths.has(path)
              )
            : [];

          playbackQueueRef.current =
            validPlaylistPaths.length > 0 ? validPlaylistPaths : null;
          activePlaylistIdRef.current =
            validPlaylistPaths.length > 0 && savedPlaylist
              ? savedPlaylist.id
              : null;
        } else {
          playbackQueueRef.current = savedQueue;
          activePlaylistIdRef.current = null;
        }

        // 3. Recupera e valida o histórico, avanço e pendentes do Shuffle.
        const validQueue = new Set(
          playbackQueueRef.current ?? files.map((track) => track.path)
        );
        shuffleHistoryRef.current = shuffleHistoryRef.current.filter((path) =>
          validQueue.has(path)
        );
        shuffleForwardRef.current = shuffleForwardRef.current.filter((path) =>
          validQueue.has(path)
        );
        shuffleRemainingRef.current = [
          ...new Set(shuffleRemainingRef.current),
        ].filter((path) => validQueue.has(path));

        // 4. Recupera a faixa, deixando o áudio pausado até o usuário dar Play.
        const lastPath = localStorage.getItem("fm-lp-last-track");
        const lastTrack = files.find((track) => track.path === lastPath);
        if (lastTrack) {
          const savedPosition = Number(
            localStorage.getItem("fm-lp-last-position") ?? "0"
          );
          restorePositionRef.current =
            Number.isFinite(savedPosition) && savedPosition > 0
              ? savedPosition
              : 0;
          restoringTrackRef.current = true;
          setCurrentTrack(lastTrack);
        }

        if (!shuffleEnabled) {
          shuffleHistoryRef.current = [];
          shuffleForwardRef.current = [];
          shuffleRemainingRef.current = [];
        } else {
          shuffleRemainingRef.current = shuffleRemainingRef.current.filter(
            (path) => path !== lastTrack?.path
          );
        }

        // Atualiza o armazenamento caso os caminhos salvos tenham mudado.
        persistPlaybackState();
        setError("");
      })
      .catch((err) => setError(String(err)));
    // O carregamento ocorre uma única vez, com os dados iniciais das playlists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    invoke<DownloadTools>("check_download_tools")
      .then(setDownloadTools)
      .catch((error) => console.error("Erro ao verificar ferramentas:", error));
  }, []);

  useEffect(() => {
    localStorage.setItem("fm-lp-playlists", JSON.stringify(playlists));
  }, [playlists]);

  const tracks = musicFiles;

  function getQueuePaths(): string[] {
    const available = new Set(tracks.map((track) => track.path));
    const source = playbackQueueRef.current ?? tracks.map((track) => track.path);
    return [...new Set(source)].filter((path) => available.has(path));
  }

  function persistPlaybackState(enabled = shuffleEnabled) {
    localStorage.setItem(
      "fm-lp-last-playback-queue",
      JSON.stringify(playbackQueueRef.current)
    );
    localStorage.setItem(
      "fm-lp-active-playlist-id",
      activePlaylistIdRef.current ?? ""
    );
    localStorage.setItem(
      SHUFFLE_STORAGE_KEY,
      JSON.stringify({
        enabled,
        history: shuffleHistoryRef.current,
        forward: shuffleForwardRef.current,
        remaining: shuffleRemainingRef.current,
      } satisfies SavedShuffleState)
    );
  }

  function resetShuffleForSelection(selectedPath: string) {
    shuffleHistoryRef.current = [];
    shuffleForwardRef.current = [];
    shuffleRemainingRef.current = shuffleEnabled
      ? shufflePaths(getQueuePaths().filter((path) => path !== selectedPath))
      : [];
  }

  function pruneShuffleToQueue() {
    const valid = new Set(getQueuePaths());
    shuffleHistoryRef.current = shuffleHistoryRef.current.filter((path) =>
      valid.has(path)
    );
    shuffleForwardRef.current = shuffleForwardRef.current.filter((path) =>
      valid.has(path)
    );
    shuffleRemainingRef.current = [
      ...new Set(shuffleRemainingRef.current),
    ].filter((path) => valid.has(path) && path !== currentTrack?.path);
  }

  // Começa uma seleção manual (álbum, playlist ou biblioteca geral).
  function selectTrackInContext(
    track: Track,
    queue: string[] | null,
    playlistId: string | null
  ) {
    playbackQueueRef.current = queue ? [...queue] : null;
    activePlaylistIdRef.current = playlistId;
    removedTrackIndexRef.current = null;
    resetShuffleForSelection(track.path);
    playTrack(track);
  }

  function toggleShuffle() {
    const willEnable = !shuffleEnabled;
    shuffleHistoryRef.current = [];
    shuffleForwardRef.current = [];
    shuffleRemainingRef.current = willEnable
     ? shufflePaths(
    getQueuePaths().filter((path) => path !== currentTrack?.path)
  )
      : [];
    setShuffleEnabled(willEnable);
    persistPlaybackState(willEnable);
  }

  
  function toggleRepeat() {
    const nextMode: RepeatMode =
      repeatMode === "off"
        ? "all"
        : repeatMode === "all"
          ? "one"
          : "off";

    setRepeatMode(nextMode);
    localStorage.setItem("fm-lp-repeat-mode", nextMode);
  }


  // Agrupa as faixas que pertencem a álbuns
  const albums: Album[] = Array.from(
    tracks.reduce((groups, track) => {
      const albumName = track.album.trim();

      if (!albumName || albumName === "Álbum desconhecido") {
        return groups;
      }

      const key = `${albumName}::${track.artist}`;
      const existing = groups.get(key);

      if (existing) {
        existing.push(track);
      } else {
        groups.set(key, [track]);
      }

      return groups;
    }, new Map<string, Track[]>())
  ).map(([id, albumTracks]) => ({
    id,
    title: albumTracks[0].album,
    artist: albumTracks[0].artist,
    tracks: albumTracks,
    cover_art:
      albumTracks.find((track) => track.cover_art)?.cover_art ?? null,
  }));

  // Identifica as faixas avulsas
  const singles = tracks.filter(
    (track) =>
      !track.album.trim() ||
      track.album === "Álbum desconhecido"
  );

  // Combina álbuns e faixas avulsas
  const libraryItems = [
    ...albums.map((album) => ({
      type: "album" as const,
      id: album.id,
      title: album.title,
      artist: album.artist,
      cover_art: album.cover_art,
      tracks: album.tracks,
    })),

    ...singles.map((track) => ({
      type: "track" as const,
      id: track.path,
      title: track.title,
      artist: track.artist,
      cover_art: track.cover_art,
      track,
    })),
  ].sort((a, b) => a.title.localeCompare(b.title));

  // Define o conteúdo de cada categoria da biblioteca
  const visibleLibraryItems =
    libraryView === "Albums"
      ? libraryItems.filter((item) => item.type === "album")
      : libraryView === "Tracks"
        ? tracks.map((track) => ({
            type: "track" as const,
            id: track.path,
            title: track.title,
            artist: track.artist,
            cover_art: track.cover_art,
            track,
          }))
        : libraryItems;

        
const availableQueuePaths = getQueuePaths();

const queueDisplayPaths = shuffleEnabled
  ? [
      ...(currentTrack &&
      availableQueuePaths.includes(currentTrack.path)
        ? [currentTrack.path]
        : []),

      ...[...shuffleForwardRef.current].reverse(),

      ...shuffleRemainingRef.current,
    ].filter((path) => availableQueuePaths.includes(path))
  : availableQueuePaths;


  // Reprodução: preserva a fila, a última faixa e a posição.
  function playTrack(track: Track) {
    const audio = audioRef.current;
    if (!audio) return;

    persistPlaybackState();

    if (currentTrack?.path === track.path) {
      audio.play().then(() => setIsPlaying(true)).catch((err) => {
        console.error("Erro ao reproduzir:", err);
        setIsPlaying(false);
      });
      return;
    }

    removedTrackIndexRef.current = null;
    restorePositionRef.current = null;
    setCurrentTime(0);
    setDuration(0);
    setCurrentTrack(track);
    localStorage.setItem("fm-lp-last-track", track.path);
    localStorage.setItem("fm-lp-last-position", "0");
  }

  async function handleDownload() {
    if (!downloadUrl.trim() || isDownloading) return;
    setIsDownloading(true);
    setDownloadMessage("Preparando download...");

    try {
      const filePath = await invoke<string>("download_audio", { url: downloadUrl });
      const updatedTracks = await invoke<Track[]>("list_music");
      setMusicFiles(updatedTracks);
      setDownloadMessage(`Download concluído: ${filePath}`);
      setDownloadUrl("");
    } catch (err) {
      console.error("Erro no download:", err);
      setDownloadMessage(`Erro: ${String(err)}`);
    } finally {
      setIsDownloading(false);
    }
  }

  // Próxima: percorre o histórico de avanço antes de sortear novas faixas.
  function nextTrack() {
    if (!currentTrack || tracks.length === 0) return;
    const queuePaths = getQueuePaths();
    if (queuePaths.length === 0) return;
    const available = new Set(queuePaths);

    if (shuffleEnabled) {
      while (shuffleForwardRef.current.length > 0) {
        const forwardPath = shuffleForwardRef.current.pop();
        const forwardTrack = tracks.find(
          (track) => track.path === forwardPath && available.has(track.path)
        );
        if (forwardTrack) {
          if (available.has(currentTrack.path)) {
            shuffleHistoryRef.current.push(currentTrack.path);
          }
          playTrack(forwardTrack);
          return;
        }
      }

      if (queuePaths.length > 1) {
        const candidates = queuePaths.filter((path) => path !== currentTrack.path);
        shuffleRemainingRef.current = [
          ...new Set(shuffleRemainingRef.current),
        ].filter((path) => candidates.includes(path));

        // Só reinicia o ciclo depois de esgotar as músicas pendentes.
        if (shuffleRemainingRef.current.length === 0) {
          shuffleRemainingRef.current = shufflePaths(candidates);
        }

        const randomPath = shuffleRemainingRef.current.shift();
        const next = tracks.find((track) => track.path === randomPath);
        if (next) {
          if (available.has(currentTrack.path)) {
            shuffleHistoryRef.current.push(currentTrack.path);
          }
          playTrack(next);
          return;
        }
      }
    }

    // Sem Shuffle, mantém a navegação circular existente.
    const currentIndex = queuePaths.indexOf(currentTrack.path);
    const nextIndex = currentIndex >= 0
      ? (currentIndex + 1) % queuePaths.length
      : removedTrackIndexRef.current !== null
        ? removedTrackIndexRef.current % queuePaths.length
        : 0;
    const next = tracks.find((track) => track.path === queuePaths[nextIndex]);
    if (next) playTrack(next);
  }

  // Anterior: usa o histórico verdadeiro quando o Shuffle está ligado.
  function previousTrack() {
    if (!currentTrack || tracks.length === 0) return;
    const queuePaths = getQueuePaths();
    if (queuePaths.length === 0) return;
    const available = new Set(queuePaths);

    if (shuffleEnabled) {
      while (shuffleHistoryRef.current.length > 0) {
        const previousPath = shuffleHistoryRef.current.pop();
        const previous = tracks.find(
          (track) => track.path === previousPath && available.has(track.path)
        );
        if (previous) {
          if (available.has(currentTrack.path)) {
            shuffleForwardRef.current.push(currentTrack.path);
          }
          playTrack(previous);
          return;
        }
      }
      persistPlaybackState();
      return;
    }

    const currentIndex = queuePaths.indexOf(currentTrack.path);
    const previousIndex = currentIndex >= 0
      ? (currentIndex - 1 + queuePaths.length) % queuePaths.length
      : removedTrackIndexRef.current !== null
        ? (removedTrackIndexRef.current - 1 + queuePaths.length) % queuePaths.length
        : queuePaths.length - 1;
    const previous = tracks.find((track) => track.path === queuePaths[previousIndex]);
    if (previous) playTrack(previous);
  }

  function createPlaylist() {
    const name = window.prompt("Nome da playlist:");
    if (!name?.trim()) return;

    const newPlaylist: Playlist = {
      id: crypto.randomUUID(),
      name: name.trim(),
      description: "",
      trackPaths: [],
      createdAt: new Date().toISOString(),
    };
    setPlaylists((current) => [...current, newPlaylist]);
    setSelectedPlaylist(newPlaylist);
  }

  function addTrackToPlaylist(playlistId: string, tracksToAdd: Track[]) {
    const target = playlists.find((playlist) => playlist.id === playlistId);
    if (!target) {
      setContextMenu(null);
      return;
    }

    const existing = new Set(target.trackPaths);
    const pathsToAdd = [...new Set(tracksToAdd.map((track) => track.path))]
      .filter((path) => !existing.has(path));
    if (pathsToAdd.length === 0) {
      setContextMenu(null);
      return;
    }

    setPlaylists((current) => current.map((playlist) =>
      playlist.id === playlistId
        ? { ...playlist, trackPaths: [...playlist.trackPaths, ...pathsToAdd.filter(
            (path) => !playlist.trackPaths.includes(path)
          )] }
        : playlist
    ));
    setSelectedPlaylist((current) =>
      current?.id === playlistId
        ? { ...current, trackPaths: [...current.trackPaths, ...pathsToAdd.filter(
            (path) => !current.trackPaths.includes(path)
          )] }
        : current
    );

    if (activePlaylistIdRef.current === playlistId) {
      const queue = playbackQueueRef.current ?? [];
      const queueSet = new Set(queue);
      playbackQueueRef.current = [
        ...queue,
        ...pathsToAdd.filter((path) => !queueSet.has(path)),
      ];
      if (shuffleEnabled) {
        const remaining = new Set(shuffleRemainingRef.current);
        for (const path of pathsToAdd) {
          if (path !== currentTrack?.path && !remaining.has(path)) {
            shuffleRemainingRef.current.push(path);
          }
        }
      }
      persistPlaybackState();
    }

    setContextMenu(null);
  }

  function removeTrackFromPlaylist(playlistId: string, trackPath: string) {
    if (activePlaylistIdRef.current === playlistId && playbackQueueRef.current) {
      const queue = playbackQueueRef.current;
      const removedIndex = queue.indexOf(trackPath);
      if (currentTrack?.path === trackPath && removedIndex !== -1) {
        // Continua tocando a faixa retirada, mas guarda onde ela estava.
        removedTrackIndexRef.current = removedIndex;
      } else if (
        removedTrackIndexRef.current !== null &&
        removedIndex !== -1 &&
        removedIndex < removedTrackIndexRef.current
      ) {
        removedTrackIndexRef.current -= 1;
      }

      const updatedQueue = queue.filter((path) => path !== trackPath);
      if (updatedQueue.length === 0) {
        activePlaylistIdRef.current = null;
        playbackQueueRef.current = null;
        removedTrackIndexRef.current = null;
        resetShuffleForSelection(currentTrack?.path ?? "");
      } else {
        playbackQueueRef.current = updatedQueue;
        pruneShuffleToQueue();
      }
      persistPlaybackState();
    }

    setPlaylists((current) => current.map((playlist) =>
      playlist.id === playlistId
        ? { ...playlist, trackPaths: playlist.trackPaths.filter(
            (path) => path !== trackPath
          ) }
        : playlist
    ));
    setSelectedPlaylist((current) =>
      current?.id === playlistId
        ? { ...current, trackPaths: current.trackPaths.filter(
            (path) => path !== trackPath
          ) }
        : current
    );
  }

  function deletePlaylist(playlistId: string) {
    if (!window.confirm("Deseja realmente excluir esta playlist?")) return;

    if (activePlaylistIdRef.current === playlistId) {
      // Os arquivos não são excluídos. A reprodução retorna à biblioteca.
      activePlaylistIdRef.current = null;
      playbackQueueRef.current = null;
      removedTrackIndexRef.current = null;
      resetShuffleForSelection(currentTrack?.path ?? "");
      persistPlaybackState();
    }
    setPlaylists((current) => current.filter((playlist) => playlist.id !== playlistId));
    setSelectedPlaylist((current) => current?.id === playlistId ? null : current);
    setContextMenu(null);
  }

  function reorderPlaylist(
    playlistId: string,
    draggedPath: string,
    targetPath: string
  ) {
    if (draggedPath === targetPath) return;

    const reorder = (paths: string[]) => {
      const updated = [...paths];
      const fromIndex = updated.indexOf(draggedPath);
      const toIndex = updated.indexOf(targetPath);
      if (fromIndex === -1 || toIndex === -1) return paths;
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    };

    if (activePlaylistIdRef.current === playlistId && playbackQueueRef.current) {
      playbackQueueRef.current = reorder(playbackQueueRef.current);
      persistPlaybackState();
    }

    setPlaylists((current) => current.map((playlist) =>
      playlist.id === playlistId
        ? { ...playlist, trackPaths: reorder(playlist.trackPaths) }
        : playlist
    ));
    setSelectedPlaylist((current) =>
      current?.id === playlistId
        ? { ...current, trackPaths: reorder(current.trackPaths) }
        : current
    );
  }

  // Formata a duração
  function formatTime(seconds: number) {
    if (!Number.isFinite(seconds)) return "00:00";

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);

    return `${String(minutes).padStart(2, "0")}:${String(
      remainingSeconds
    ).padStart(2, "0")}`;
  }

  // Inicia a reprodução quando a faixa atual muda
  useEffect(() => {
    const audio = audioRef.current;

    if (!currentTrack || !audio) return;

    if (restoringTrackRef.current) {
  restoringTrackRef.current = false;
  setIsPlaying(false);
  return;
}

    audio.volume = volume;

    audio
      .play()
      .then(() => {
        setIsPlaying(true);
      })
      .catch((err) => {
        console.error("Erro ao reproduzir:", err);
        setIsPlaying(false);
      });
  }, [currentTrack]);

  // Alterna entre reproduzir e pausar
  function togglePlayback() {
    const audio = audioRef.current;

    if (!audio || !currentTrack) return;

    if (audio.paused) {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch((err) => {
          console.error("Erro ao reproduzir:", err);
          setIsPlaying(false);
        });
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }

  return (
    <main className={`app ${activePage === "Home" ? "app-home" : ""}`}>
      <audio
        ref={audioRef}
        src={
          currentTrack
            ? convertFileSrc(currentTrack.path)
            : undefined
        }
        volume={volume}
        
        onLoadedMetadata={(event) => {
          const audio = event.currentTarget;
          setDuration(audio.duration);

          const pendingPosition = restorePositionRef.current;
          restorePositionRef.current = null;
          const restoredTime =
            pendingPosition !== null &&
            Number.isFinite(pendingPosition) &&
            Number.isFinite(audio.duration)
              ? Math.min(Math.max(0, pendingPosition), Math.max(0, audio.duration - 1))
              : 0;

          audio.currentTime = restoredTime;
          setCurrentTime(restoredTime);
        }}

        onTimeUpdate={(event) => {
          const time = event.currentTarget.currentTime;

          setCurrentTime(time);

          localStorage.setItem(
            "fm-lp-last-position",
            String(time)
          );
        }}

        
        onEnded={() => {
          setIsPlaying(false);

          const audio = audioRef.current;
          const queuePaths = getQueuePaths();

          // REPEAT ONE — Repete a música atual
          if (
            repeatMode === "one" ||
            (repeatMode === "all" && queuePaths.length === 1)
          ) {
            if (!audio) return;

            audio.currentTime = 0;
            setCurrentTime(0);

            audio
              .play()
              .then(() => setIsPlaying(true))
              .catch((error) => {
                console.error("Erro ao repetir música:", error);
                setIsPlaying(false);
              });

            return;
          }

          // REPEAT OFF — Para ao terminar a fila
          if (repeatMode === "off") {
            if (!currentTrack || queuePaths.length === 0) return;

            if (shuffleEnabled) {
              const hasForward = shuffleForwardRef.current.some(
                (path) => queuePaths.includes(path)
              );

              const hasRemaining = shuffleRemainingRef.current.some(
                (path) =>
                  path !== currentTrack.path &&
                  queuePaths.includes(path)
              );

              if (!hasForward && !hasRemaining) {
                return;
              }
            } else {
              const lastPath = queuePaths[queuePaths.length - 1];

              if (currentTrack.path === lastPath) {
                return;
              }
            }
          }

          // REPEAT ALL ou músicas ainda pendentes
          nextTrack();
        }}

        onError={() => {
          console.error("Não foi possível carregar o arquivo de áudio.");
          setIsPlaying(false);
        }}
      />

      {/* SIDEBAR */}
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-symbol">◉</span>
          <span>FM LP</span>
        </div>

        <div className="nav-section">
          <span className="section-label">MENU</span>

          {["Home", "Library", "Queue", "Revisit", "Stats", "Diary", "Import"].map((page) => (
            <button
              key={page}
              className={`nav-item ${
                activePage === page ? "active" : ""
              }`}
              onClick={() => setActivePage(page)}
            >
              {page}
            </button>
          ))}
        </div>

        <div className="nav-section nav-tools">
          <span className="section-label">PERSONALIZAÇÃO</span>

          <button
            className={`nav-item ${
              activePage === "Customize" ? "active" : ""
            }`}
            onClick={() => setActivePage("Customize")}
          >
            Customize interface
          </button>
        </div>

        <div className="sidebar-bottom">
          <span className="section-label">SUA MÚSICA</span>
          <p>
            Um espaço para ouvir
            <br />
            o que é seu.
          </p>
        </div>
      </aside>

      {/* CONTEÚDO PRINCIPAL */}
      <section className="main-content">
        <header className="topbar">
          <span className="breadcrumb">
            COLEÇÃO / {activePage.toUpperCase()}
          </span>
          <span className="status">● OFFLINE</span>
        </header>

        {/* HOME */}
        {activePage === "Home" && (
          <section className="home-screen">
            <div className="home-artwork">
              {currentTrack?.cover_art ? (
                <img
                  src={currentTrack.cover_art}
                  alt={`Capa de ${currentTrack.album}`}
                />
              ) : (
                <div className="home-artwork-placeholder">
                  <span>FM LP</span>
                </div>
              )}
            </div>

            <div className="home-info">
              <span className="home-label">NOW PLAYING</span>

              <h1>{currentTrack?.title || "Escolha uma faixa"}</h1>

              <p>
                {currentTrack?.artist ||
                  "Sua biblioteca, no seu ritmo."}
              </p>

              <div className="home-album">
                {currentTrack?.album || "FM LP"}
              </div>
            </div>

            <div className="home-bottom">
              <div className="home-controls">
                <button onClick={previousTrack}>⏮</button>

                <button
                  className="home-play-button"
                  onClick={togglePlayback}
                >
                  {isPlaying ? "Ⅱ" : "▶"}
                </button>

                <button onClick={nextTrack}>⏭</button>
              </div>
            </div>

            <div className="home-progress">
              <span>{formatTime(currentTime)}</span>

              <input
                type="range"
                min="0"
                max={duration || 0}
                step="0.1"
                value={Math.min(currentTime, duration || 0)}
                disabled={!currentTrack || !duration}
                onChange={(event) => {
                  const newTime = Number(event.target.value);

                  if (audioRef.current) {
                    audioRef.current.currentTime = newTime;
                    setCurrentTime(newTime);
                  }
                }}
              />

              <span>{formatTime(duration)}</span>
            </div>

            <div className="home-volume">
              <span>VOL.</span>

              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                onChange={(event) => {
                  const newVolume = Number(event.target.value);
                  setVolume(newVolume);

                  if (audioRef.current) {
                    audioRef.current.volume = newVolume;
                  }
                }}
              />
            </div>
          </section>
        )}

        {/* PÁGINAS */}
        <div className={`page-content page-${activePage.toLowerCase()}`}>
          {/* ABAS DA BIBLIOTECA */}
          {activePage === "Library" && !selectedAlbum && (
            <div className="library-tabs">
              {["All", "Albums", "Tracks", "Playlists"].map((view) => (
                <button
                  key={view}
                  className={libraryView === view ? "selected" : ""}
                  onClick={() => setLibraryView(view)}
                >
                  {view}
                </button>
              ))}
            </div>
          )}

          {/* CABEÇALHO */}
          {!selectedAlbum && (
            <div className="page-heading">
              <div>
                <span className="eyebrow">SEU ACERVO PESSOAL</span>
                <h1>{activePage}</h1>
              </div>

              <span className="track-count">
                {tracks.length.toString().padStart(2, "0")} FAIXAS
              </span>
            </div>
          )}


{/* FILA DE REPRODUÇÃO */}
{activePage === "Queue" && (
  <section className="queue-section">
    <div className="section-heading">
      <h2>FILA DE REPRODUÇÃO</h2>
      <span>{queueDisplayPaths.length} FAIXAS</span>
    </div>

    {queueDisplayPaths.length === 0 ? (
      <p>Nenhuma música disponível na fila.</p>
    ) : (
      queueDisplayPaths.map((path, index) => {
        const track = tracks.find(
          (item) => item.path === path
        );

        if (!track) return null;

        const isCurrent = currentTrack?.path === path;

        return (
          
<div
  key={`${path}-${index}`}
  className="track-row"
  role="button"
  tabIndex={0}
  onClick={() =>
    selectTrackInContext(
      track,
      playbackQueueRef.current,
      activePlaylistIdRef.current
    )
  }
  onKeyDown={(event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectTrackInContext(
        track,
        playbackQueueRef.current,
        activePlaylistIdRef.current
      );
    }
  }}
  style={{
    background: isCurrent ? "#22231d" : "transparent",
    cursor: "pointer"
  }}
>

            <span className="track-number">
              {isCurrent ? "▶" : index + 1}
            </span>

            <div className="track-cover">
              {track.cover_art ? (
                <img
                  src={track.cover_art}
                  alt={track.title}
                />
              ) : (
                "♪"
              )}
            </div>

            <div className="track-info">
              <strong>{track.title}</strong>
              <span>{track.artist}</span>
            </div>

            <span className="track-album">
              {track.album}
            </span>

            <span className="track-duration">
              {formatTime(track.duration)}
            </span>
          </div>
        );
      })
    )}
  </section>
)}


          {/* IMPORT */}
          {activePage === "Import" && (
            <section className="import-section">
              <span className="eyebrow">ADICIONAR À SUA COLEÇÃO</span>
              <h2>Importar música</h2>
              <p>
                Cole o endereço de um vídeo para extrair o áudio
                e adicionar o arquivo à sua biblioteca.
              </p>

              <div className="import-form">
                <input
                  type="text"
                  placeholder="Cole a URL aqui..."
                  value={downloadUrl}
                  onChange={(event) => setDownloadUrl(event.target.value)}
                  disabled={isDownloading}
                />

                <button
                  onClick={handleDownload}
                  disabled={!downloadUrl.trim() || isDownloading}
                >
                  {isDownloading ? "BAIXANDO..." : "↓  BAIXAR ÁUDIO"}
                </button>
              </div>

              {downloadMessage && (
                <p className="import-message">{downloadMessage}</p>
              )}
            </section>
          )}

          {/* DETALHES DO ÁLBUM OU GRADE DA BIBLIOTECA */}
          {activePage === "Library" &&
            (selectedAlbum ? (
              <section className="album-detail">
                <button
                  className="album-back"
                  onClick={() => setSelectedAlbum(null)}
                >
                  ← VOLTAR À BIBLIOTECA
                </button>

                <div className="album-detail-content">
                  <div className="album-detail-left">
                    <div className="album-detail-cover">
                      {selectedAlbum.cover_art ? (
                        <img
                          src={selectedAlbum.cover_art}
                          alt={`Capa de ${selectedAlbum.title}`}
                        />
                      ) : (
                        <span>FM LP</span>
                      )}
                    </div>

                    <div className="album-detail-info">
                      <h2>{selectedAlbum.title}</h2>
                      <p>{selectedAlbum.artist}</p>
                      <span>
                        {selectedAlbum.tracks.length} FAIXAS
                      </span>
                    </div>

                    <button
                      className="album-play"
                      
                      
                    onClick={() => {
                        if (selectedAlbum.tracks.length === 0) return;
                        selectTrackInContext(
                          selectedAlbum.tracks[0],
                          selectedAlbum.tracks.map((track) => track.path),
                          null
                        );
                      }}
                    >
                      ▶ REPRODUZIR ÁLBUM
                    </button>
                  </div>

                  <div className="album-detail-right">
                    <div className="album-tracklist-header">
                      <span>#</span>
                      <span>FAIXA</span>
                      <span>DURAÇÃO</span>
                    </div>

                    {selectedAlbum.tracks.map((track, index) => (
                      <button
                        className="album-track"
                        key={track.path}
                        
                        
                      onClick={() =>
                          selectTrackInContext(
                            track,
                            selectedAlbum.tracks.map((item) => item.path),
                            null
                          )
                        }
                        onContextMenu={(event) => {
                          event.preventDefault();

                          setContextMenu({
                            x: event.clientX,
                            y: event.clientY,
                            tracks: [track],
                          });
                        }}


                      >
                        <span>
                          {String(index + 1).padStart(2, "0")}
                        </span>

                        <span className="album-track-title">
                          {track.title}
                        </span>

                        <span>{formatTime(track.duration)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
          ) : libraryView === "Playlists" ? (
        <section className="playlists-view">
            {selectedPlaylist ? (
              <div className="playlist-details">
                <button
                  className="back-button"
                  onClick={() => setSelectedPlaylist(null)}
                >
                  ← VOLTAR ÀS PLAYLISTS
                </button>

                <div className="playlist-header">
                  <span className="eyebrow">PLAYLIST</span>
                  <h2>{selectedPlaylist.name}</h2>
                  <p>
                    {selectedPlaylist.trackPaths.length} faixas
                  </p>
                </div>
                
                {selectedPlaylist.trackPaths.length === 0 ? (
                  <p>Esta playlist ainda não possui músicas.</p>
                ) : (
                  <div className="album-detail-right">
                    <div className="album-tracklist-header">
                      <span>#</span>
                      <span>FAIXA</span>
                      <span>DURAÇÃO</span>
                    </div>

                    {selectedPlaylist.trackPaths.map((path, index) => {
                      const track = tracks.find((item) => item.path === path);

                      if (!track) return null;

                      return (
                       
                      
                    <button
                      className={`album-track ${
                        dragOverTrackPath === path ? "drag-over" : ""
                      }`}
                      key={path}
                      
                        
                      onClick={() =>
                        selectTrackInContext(
                          track,
                          selectedPlaylist.trackPaths,
                          selectedPlaylist.id
                        )
                      }
                      onContextMenu={(event) => {
                        event.preventDefault();

                        setContextMenu({
                          x: event.clientX,
                          y: event.clientY,
                          tracks: [track],
                          sourcePlaylistId: selectedPlaylist.id,
                        });
                      }}
                      draggable
                      
                      onDragStart={(event) => {
                        draggedTrackPathRef.current = path;

                        event.dataTransfer.setData("text/plain", path);
                        event.dataTransfer.effectAllowed = "move";

                      }}

                      onDragOver={(event) => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                        setDragOverTrackPath(path);
                      }}
                      
                      onDrop={(event) => {
                        event.preventDefault();

                        const draggedPath =
                          event.dataTransfer.getData("text/plain") ||
                          draggedTrackPathRef.current;


                        if (draggedPath && draggedPath !== path) {
                          reorderPlaylist(
                            selectedPlaylist.id,
                            draggedPath,
                            path
                          );
                        }

                        draggedTrackPathRef.current = null;
                        setDragOverTrackPath(null);
                      }}

                      onDragEnd={() => {
                        draggedTrackPathRef.current = null;
                        setDragOverTrackPath(null);
                      }}
                    >


                          <span>{String(index + 1).padStart(2, "0")}</span>

                          <span className="album-track-title">
                            {track.title} — {track.artist}
                          </span>

                          <span>{formatTime(track.duration)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

              </div>
            ) : (
              <>
                <button
                  className="create-playlist-button"
                  onClick={createPlaylist}
                >
                  + NOVA PLAYLIST
                </button>

                {playlists.length === 0 ? (
                  <p className="empty-playlists">
                    Sua coleção de playlists começa aqui.
                  </p>
                ) : (
                  <div className="library-grid">
                    {playlists.map((playlist) => {
                      const firstTrack = tracks.find(
                        (track) => track.path === playlist.trackPaths[0]
                      );

                      return (
                        <button
                          className="library-card"
                          key={playlist.id}
                          onClick={() => setSelectedPlaylist(playlist)}
                          onContextMenu={(event) => {
                            event.preventDefault();

                            setContextMenu({
                              x: event.clientX,
                              y: event.clientY,
                              tracks: [],
                              playlistId: playlist.id,
                            });
                          }}
                        >
                          <div className="library-card-cover">
                            {firstTrack?.cover_art ? (
                              <img
                                src={firstTrack.cover_art}
                                alt={playlist.name}
                              />
                            ) : (
                              <span>FM LP</span>
                            )}
                          </div>

                          <div className="library-card-info">
                            <strong>{playlist.name}</strong>
                            <span>{playlist.trackPaths.length} faixas</span>
                            <small>PLAYLIST</small>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
          ) : (
            <section className="library-grid">
                {visibleLibraryItems.map((item) => (
                  <button
  className="library-card"
  key={`${item.type}-${item.id}`}
  onClick={() => {
                    if (item.type === "album") {
                      setSelectedAlbum({
                        id: item.id,
                        title: item.title,
                        artist: item.artist,
                        tracks: item.tracks,
                        cover_art: item.cover_art,
                      });
                    } else {
                      selectTrackInContext(item.track, null, null);
                    }
                  }}
                  onContextMenu={(event) => {
  event.preventDefault();

  setContextMenu({
    x: event.clientX,
    y: event.clientY,
    tracks: item.type === "album" ? item.tracks : [item.track],
  });
}}
>
                    
                    <div className="library-card-cover">
                      {item.cover_art ? (
                        <img
                          src={item.cover_art}
                          alt={`Capa de ${item.title}`}
                        />
                      ) : (
                        <span>FM LP</span>
                      )}
                    </div>

                    <div className="library-card-info">
                      <strong>{item.title}</strong>
                      <span>{item.artist}</span>
                      <small>
                        {item.type === "album" ? "ÁLBUM" : "FAIXA"}
                      </small>
                    </div>
                  </button>
                ))}
              </section>
            ))}

          {/* SEÇÕES ANTIGAS */}
          <section className="featured">
            <div className="featured-cover">
              <span>NO.</span>
              <strong>001</strong>
            </div>

            <div className="featured-info">
              <span className="eyebrow">OUVINDO AGORA</span>
              <h2>
                {currentTrack?.title ||
                  "Nenhuma música selecionada"}
              </h2>

              <p>
                {currentTrack
                  ? `${currentTrack.artist} — ${currentTrack.album}`
                  : "Sua próxima escuta começa aqui."}
              </p>
            </div>
          </section>

          <section className="track-section">
            <div className="section-heading">
              <h2>Suas faixas</h2>

              <span>
                {tracks.length === 0
                  ? "00 — 00"
                  : `01 — ${String(tracks.length).padStart(2, "0")}`}
              </span>
            </div>

            {error && <p>Erro ao carregar músicas: {error}</p>}

            {!error && tracks.length === 0 && (
              <p>Nenhuma música encontrada na sua pasta Music.</p>
            )}

            <div className="track-list">
              {tracks.map((track, index) => (
                <div
                  className="track-row"
                  key={track.path}
                  onClick={() => selectTrackInContext(track, null, null)}
                >
                  <span className="track-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <div className="track-cover">
                    {track.cover_art ? (
                      <img
                        src={track.cover_art}
                        alt={`Capa de ${track.album}`}
                      />
                    ) : (
                      String(index + 1).padStart(2, "0")
                    )}
                  </div>

                  <div className="track-info">
                    <strong>{track.title}</strong>
                    <span>{track.artist}</span>
                  </div>

                  <span className="track-album">{track.album}</span>

                  <span className="track-duration">
                    {formatTime(track.duration)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </section>

      {contextMenu && (
        <div
          className="context-menu-backdrop"
          onClick={() => setContextMenu(null)}
        >
          <div
            className="context-menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
          >
            {contextMenu.playlistId ? (
              <>
                <span>PLAYLIST</span>
                <button onClick={() => deletePlaylist(contextMenu.playlistId!)}>
                  EXCLUIR PLAYLIST
                </button>
              </>
            ) : (
              <>
                {contextMenu.sourcePlaylistId && (
                  <button
                    onClick={() => {
                      const track = contextMenu.tracks[0];
                      if (track && contextMenu.sourcePlaylistId) {
                        removeTrackFromPlaylist(contextMenu.sourcePlaylistId, track.path);
                      }
                      setContextMenu(null);
                    }}
                  >
                    REMOVER DESTA PLAYLIST
                  </button>
                )}

                {contextMenu.sourcePlaylistId && (
                  <hr className="context-menu-divider" />
                )}
                <span>ADICIONAR À PLAYLIST</span>

                {playlists.map((playlist) => (
                  <button
                    key={playlist.id}
                    onClick={() => addTrackToPlaylist(playlist.id, contextMenu.tracks)}
                  >
                    {playlist.name}
                  </button>
                ))}
                <button
                  onClick={() => {
                    const name = window.prompt("Nome da playlist:");
                    if (!name?.trim()) return;
                    const newPlaylist: Playlist = {
                      id: crypto.randomUUID(),
                      name: name.trim(),
                      description: "",
                      trackPaths: [...new Set(contextMenu.tracks.map((track) => track.path))],
                      createdAt: new Date().toISOString(),
                    };
                    setPlaylists((current) => [...current, newPlaylist]);
                    setContextMenu(null);
                  }}
                >
                  + NOVA PLAYLIST
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* MINI PLAYER */}
      {activePage !== "Home" && (
        <footer className="player-bar">
          <div className="now-playing">
            <div className="mini-cover">
              {currentTrack?.cover_art ? (
                <img
                  src={currentTrack.cover_art}
                  alt={`Capa de ${currentTrack.album}`}
                />
              ) : (
                "—"
              )}
            </div>

            <div>
              <strong>
                {currentTrack?.title || "Nenhuma faixa"}
              </strong>
              <span>
                {currentTrack?.artist || "Selecione uma música"}
              </span>
            </div>
          </div>

          <div className="playback">
            <div className="playback-buttons">
              
           
          <button
            type="button"
            className={shuffleEnabled ? "shuffle-button active" : "shuffle-button"}
            onClick={toggleShuffle}
            aria-label={shuffleEnabled ? "Desativar aleatório" : "Ativar aleatório"}
            aria-pressed={shuffleEnabled}
            title="Reprodução aleatória"
          >
 
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none" 
            stroke={shuffleEnabled ? "#c6e28a" : "#777772"}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m18 14 4 4-4 4" />
            <path d="m18 2 4 4-4 4" />
            <path d="M2 18h2.5a6 6 0 0 0 5-2.6l5-6.8A6 6 0 0 1 19.5 6H22" />
            <path d="M2 6h2.5a6 6 0 0 1 5 2.6l5 6.8A6 6 0 0 0 19.5 18H22" />
          </svg>
          <span>{shuffleEnabled ? "ON" : "OFF"}</span>
          </button>

              <button
                onClick={previousTrack}
                aria-label="Faixa anterior"
              >
                |◀
              </button>

              <button
                className="play-button"
                onClick={togglePlayback}
                aria-label={isPlaying ? "Pausar" : "Reproduzir"}
              >
                {isPlaying ? "Ⅱ" : "▶"}
              </button>

              <button
                onClick={nextTrack}
                aria-label="Próxima faixa"
              >
                ▶|
              </button>

              
              <button
                type="button"
                onClick={toggleRepeat}
                aria-label={
                  repeatMode === "off"
                    ? "Repetição desativada"
                    : repeatMode === "all"
                      ? "Repetir fila"
                      : "Repetir faixa"
                }
                aria-pressed={repeatMode !== "off"}
                title="Modo de repetição"
                style={{
                  color: repeatMode === "off" ? "#777772" : "#c6e28a"
                }}
              >
                {repeatMode === "one" ? "↻₁" : "↻"}
              </button>


            </div>

            <div className="progress">
              <span>{formatTime(currentTime)}</span>

              <input
                className="progress-slider"
                style={{
                  background: `linear-gradient(to right,
                    #c6e28a 0%,
                    #c6e28a ${duration ? (currentTime / duration) * 100 : 0}%,
                    #41413b ${duration ? (currentTime / duration) * 100 : 0}%,
                    #41413b 100%
                  ) center / 100% 5px no-repeat`
                }}
                type="range"
                min="0"
                max={duration || 0}
                step="0.1"
                value={Math.min(currentTime, duration || 0)}
                disabled={!currentTrack || !duration}
                onChange={(event) => {
                  const newTime = Number(event.target.value);

                  if (audioRef.current) {
                    audioRef.current.currentTime = newTime;
                    setCurrentTime(newTime);
                  }
                }}
              />

              <span>{formatTime(duration)}</span>
            </div>

            <div className="player-extra">
              <span>VOL.</span>

              <input
                className="volume-slider"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                onChange={(event) => {
                  const newVolume = Number(event.target.value);
                  setVolume(newVolume);

                  if (audioRef.current) {
                    audioRef.current.volume = newVolume;
                  }
                }}
              />
            </div>
          </div>
        </footer>
      )}
    </main>
  );
}

export default App;

