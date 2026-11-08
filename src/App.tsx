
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

type ToolStatus = {
  available: boolean;
  version: string | null;
  path: string | null;
};

type DownloadTools = [ToolStatus, ToolStatus];

function App() {
  // Estados principais
  const [activePage, setActivePage] = useState("Home");
  const [libraryView, setLibraryView] = useState("All");
  const [isPlaying, setIsPlaying] = useState(false);
  const [musicFiles, setMusicFiles] = useState<Track[]>([]);
  const [error, setError] = useState("");
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.7);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [downloadTools, setDownloadTools] = useState<DownloadTools | null>(null);
  const [downloadUrl, setDownloadUrl] = useState("");
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState("");

  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Carrega as músicas
  useEffect(() => {
    invoke<Track[]>("list_music")
      .then((files) => {
        setMusicFiles(files);
        setError("");
      })
      .catch((err) => {
        setError(String(err));
      });
  }, []);
  useEffect(() => {
  invoke<DownloadTools>("check_download_tools")
    .then(setDownloadTools)
    .catch((error) => {
      console.error("Erro ao verificar ferramentas:", error);
    });
}, []);

  const tracks = musicFiles;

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

  // Reproduz uma faixa
  function playTrack(track: Track) {
    const audio = audioRef.current;

    if (!audio) return;

    // Se for a mesma música, retoma a reprodução
    if (currentTrack?.path === track.path) {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch((err) => {
          console.error("Erro ao reproduzir:", err);
          setIsPlaying(false);
        });

      return;
    }

    // Se for outra música, atualiza a faixa atual
    setCurrentTime(0);
    setDuration(0);
    setCurrentTrack(track);
  }

  async function handleDownload() {
  if (!downloadUrl.trim() || isDownloading) return;

  setIsDownloading(true);
  setDownloadMessage("Preparando download...");

  try {
    const filePath = await invoke<string>("download_audio", {
      url: downloadUrl,
    });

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

  // Próxima faixa
  function nextTrack() {
    if (!currentTrack || tracks.length === 0) return;

    const currentIndex = tracks.findIndex(
      (track) => track.path === currentTrack.path
    );

    const nextIndex = (currentIndex + 1) % tracks.length;

    playTrack(tracks[nextIndex]);
  }

  // Faixa anterior
  function previousTrack() {
    if (!currentTrack || tracks.length === 0) return;

    const currentIndex = tracks.findIndex(
      (track) => track.path === currentTrack.path
    );

    const previousIndex =
      (currentIndex - 1 + tracks.length) % tracks.length;

    playTrack(tracks[previousIndex]);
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
      {downloadTools && (
        <div style={{
          position: "fixed",
          top: 10,
          right: 10,
          zIndex: 9999,
          padding: "12px 16px",
          background: "#20201e",
          color: "#e8e7e2",
          fontSize: "12px",
          fontFamily: "monospace",
          border: "1px solid #444",
        }}>
          <div>
            yt-dlp: {downloadTools[0].available
              ? downloadTools[0].version
              : "não encontrado"}
          </div>
          <div>
            FFmpeg: {downloadTools[1].available
              ? downloadTools[1].version
              : "não encontrado"}
          </div>
        </div>
      )}
      <audio
        ref={audioRef}
        src={
          currentTrack
            ? convertFileSrc(currentTrack.path)
            : undefined
        }
        volume={volume}
        onLoadedMetadata={(event) => {
          setDuration(event.currentTarget.duration);
          setCurrentTime(0);
        }}
        onTimeUpdate={(event) => {
          setCurrentTime(event.currentTarget.currentTime);
        }}
        onEnded={() => {
          setIsPlaying(false);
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

          {["Home", "Library", "Revisit", "Stats", "Diary", "Import"].map((page) => (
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
              {["All", "Albums", "Tracks"].map((view) => (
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
                      onClick={() =>
                        playTrack(selectedAlbum.tracks[0])
                      }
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
                        onClick={() => playTrack(track)}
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
                        playTrack(item.track);
                      }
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
                  onClick={() => playTrack(track)}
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
            </div>

            <div className="progress">
              <span>{formatTime(currentTime)}</span>

              <input
                className="progress-slider"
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
