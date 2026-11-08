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

function App() {
  const [activePage, setActivePage] = useState("Biblioteca");
  const [isPlaying, setIsPlaying] = useState(false);
  const [musicFiles, setMusicFiles] = useState<Track[]>([]);
  const [error, setError] = useState("");
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.7);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    invoke<Track[]>("list_music")
      .then((files) => {
        setMusicFiles(files);
      })
      .catch((err) => {
        setError(String(err));
      });
  }, []);
  const tracks = musicFiles;
  function playTrack(track: Track) {
    setCurrentTrack(track);
    setIsPlaying(true);
  }
  function nextTrack() {
    if (!currentTrack || tracks.length === 0) return;

    const currentIndex = tracks.findIndex(
      (track) => track.path === currentTrack.path
    );

    const nextIndex = (currentIndex + 1) % tracks.length;

    playTrack(tracks[nextIndex]);
  }

  function previousTrack() {
    if (!currentTrack || tracks.length === 0) return;

    const currentIndex = tracks.findIndex(
      (track) => track.path === currentTrack.path
    );

    const previousIndex =
      (currentIndex - 1 + tracks.length) % tracks.length;

    playTrack(tracks[previousIndex]);
  }

  function formatTime(seconds: number) {
    if (!Number.isFinite(seconds)) return "00:00";

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);

    return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
  }

  useEffect(() => {
    if (!currentTrack || !audioRef.current) return;
    audioRef.current.volume = volume;
    audioRef.current.play()
      .then(() => setIsPlaying(true))
      .catch((err) => {
        console.error("Erro ao reproduzir:", err);
        setIsPlaying(false);
      });
  }, [currentTrack]);

  return (
    <main className="app">
      <audio
        ref={audioRef}
        src={currentTrack ? convertFileSrc(currentTrack.path) : undefined}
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
        
      />
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-symbol">◉</span>
          <span>music player</span>
        </div>

        <div className="nav-section">
          <span className="section-label">MENU</span>

          {["Biblioteca", "Playlists", "Histórico"].map((page) => (
            <button
              key={page}
              className={`nav-item ${activePage === page ? "active" : ""}`}
              onClick={() => setActivePage(page)}
            >
              {page}
            </button>
          ))}
        </div>

        <div className="sidebar-bottom">
          <span className="section-label">SUA MÚSICA</span>
          <p>Um espaço para ouvir<br />o que é seu.</p>
        </div>
      </aside>

      <section className="main-content">
        <header className="topbar">
          <span className="breadcrumb">COLEÇÃO / {activePage.toUpperCase()}</span>
          <span className="status">● OFFLINE</span>
        </header>

        <div className="library-content">
          <div className="page-heading">
            <div>
              <span className="eyebrow">SEU ACERVO PESSOAL</span>
              <h1>{activePage}</h1>
            </div>
            <span className="track-count">
              {tracks.length.toString().padStart(2, "0")} FAIXAS
            </span>
          </div>

          <section className="featured">
            <div className="featured-cover">
              <span>NO.</span>
              <strong>001</strong>
            </div>

            <div className="featured-info">
              <span className="eyebrow">OUVINDO AGORA</span>
              <h2>{currentTrack?.title || "Nenhuma música selecionada"}</h2>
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
              <span> {tracks.length === 0 ? "00 — 00" : `01 — ${String(tracks.length).padStart(2, "0")}`}
              </span>
            </div>
            {error && <p>Erro ao carregar músicas: {error}</p>} {!error && tracks.length === 0 && (
              <p>Nenhuma música encontrada na sua pasta Music.</p>
            )}
            <div className="track-list">
              {tracks.map((track, index) => (
                <div className="track-row"
                  key={track.path}
                  onClick={() => playTrack(track)}
                >
                  <span className="track-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <div className="track-cover">
                    {track.cover_art ? (
                      <img src={track.cover_art} alt={`Capa de ${track.album}`} />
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
                    {Math.floor(track.duration / 60)
                      .toString()
                      .padStart(2, "0")}
                    :
                    {(track.duration % 60).toString().padStart(2, "0")}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </section>

      <footer className="player-bar">
        <div className="now-playing">
          <div className="mini-cover">
            {currentTrack?.cover_art ? (
              <img src={currentTrack.cover_art} alt={`Capa de ${currentTrack.album}`} />
            ) : (
              "—"
            )}
          </div>
          <div>
            <strong>{currentTrack?.title || "Nenhuma faixa"}</strong>
            <span>{currentTrack?.artist || "Selecione uma música"}</span>
          </div>
        </div>

        <div className="playback">
          <div className="playback-buttons">
            <button onClick={previousTrack} aria-label="Faixa anterior">  |◀
            </button>
            <button
              className="play-button"
              onClick={() => {
                const audio = audioRef.current;
                if (!audio || !currentTrack) return;

                if (audio.paused) {
                  audio.play().then(() => setIsPlaying(true));
                } else {
                  audio.pause();
                  setIsPlaying(false);
                }
              }}
              aria-label={isPlaying ? "Pausar" : "Reproduzir"}
            >
              {isPlaying ? "Ⅱ" : "▶"}
            </button>
            <button onClick={nextTrack} aria-label="Próxima faixa">  ▶|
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

          <div className="player-extra"></div>
        </div>
      </footer>
    </main>
  );
}

export default App;