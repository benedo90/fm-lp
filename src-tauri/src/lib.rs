
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Manager;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::Accessor;
use lofty::picture::PictureType;
use base64::{engine::general_purpose, Engine as _};

// Procura um executável dentro de uma pasta e suas subpastas
fn find_executable(directory: &Path, executable_name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(directory).ok()?;

    for entry in entries.flatten() {
        let path = entry.path();

        if path.is_file() {
            if let Some(name) = path.file_name() {
                if name.to_string_lossy().eq_ignore_ascii_case(executable_name) {
                    return Some(path);
                }
            }
        }

        if path.is_dir() {
            if let Some(found) = find_executable(&path, executable_name) {
                return Some(found);
            }
        }
    }

    None
}

// Procura ferramentas instaladas pelo Winget
fn find_winget_tool(package_prefix: &str, executable_name: &str) -> Option<PathBuf> {
    let local_app_data = env::var_os("LOCALAPPDATA")?;

    let packages_directory = PathBuf::from(local_app_data)
        .join("Microsoft")
        .join("WinGet")
        .join("Packages");

    let entries = fs::read_dir(packages_directory).ok()?;

    for entry in entries.flatten() {
        let path = entry.path();

        if !path.is_dir() {
            continue;
        }

        let folder_name = path.file_name()?.to_string_lossy();

        if folder_name.starts_with(package_prefix) {
            if let Some(found) = find_executable(&path, executable_name) {
                return Some(found);
            }
        }
    }

    None
}

#[derive(serde::Serialize)]
struct ToolStatus {
    available: bool,
    version: Option<String>,
    path: Option<String>,
}

// Verifica se uma ferramenta está instalada e funcional
fn check_tool(path: Option<PathBuf>, command_name: &str) -> ToolStatus {
    let executable = path
        .clone()
        .unwrap_or_else(|| PathBuf::from(command_name));

    let version_argument = if command_name == "ffmpeg" {
        "-version"
    } else {
        "--version"
    };

    match Command::new(&executable)
        .arg(version_argument)
        .output()
    {
        Ok(output) if output.status.success() => {
            let version_output = if output.stdout.is_empty() {
                &output.stderr
            } else {
                &output.stdout
            };

            let version = String::from_utf8_lossy(version_output)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string();

            ToolStatus {
                available: true,
                version: Some(version),
                path: Some(executable.to_string_lossy().into_owned()),
            }
        }

        _ => ToolStatus {
            available: false,
            version: None,
            path: None,
        },
    }
}

#[tauri::command]

fn check_download_tools() -> (ToolStatus, ToolStatus) {
    let yt_dlp_path = find_winget_tool("yt-dlp.yt-dlp_", "yt-dlp.exe");
    let ffmpeg_path = find_winget_tool("yt-dlp.FFmpeg_", "ffmpeg.exe");

    eprintln!("yt-dlp encontrado: {:?}", yt_dlp_path);
    eprintln!("FFmpeg encontrado: {:?}", ffmpeg_path);

    let yt_dlp = check_tool(yt_dlp_path, "yt-dlp");
    let ffmpeg = check_tool(ffmpeg_path, "ffmpeg");

    (yt_dlp, ffmpeg)
}
// Estrutura que representa uma música
#[derive(serde::Serialize)]
struct Track {
    path: String,
    title: String,
    artist: String,
    album: String,
    duration: u64,
    cover_art: Option<String>,
}

// Cria a estrutura de diretórios do aplicativo
fn create_music_directories(app: &tauri::App) -> Result<PathBuf, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;

    let directories = [
        app_data.join("Music"),
        app_data.join("Data"),
        app_data.join("Cache"),
    ];

    for directory in &directories {
        fs::create_dir_all(directory)
            .map_err(|error| error.to_string())?;
    }

    Ok(app_data)
}

// Verifica se o arquivo possui uma extensão de áudio aceita
fn is_audio_file(path: &Path) -> bool {
    let supported_formats = [
        "mp3", "flac", "wav", "aac",
        "m4a", "ogg", "opus", "wma",
        "aiff", "alac",
    ];

    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            supported_formats.contains(&extension.to_ascii_lowercase().as_str())
        })
        .unwrap_or(false)
}

// Lê os metadados de uma música
fn read_track(path: &Path) -> Track {
    let fallback_title = path
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("Faixa desconhecida")
        .to_string();

    match lofty::read_from_path(path) {
        Ok(tagged_file) => {
            let tag = tagged_file
                .primary_tag()
                .or_else(|| tagged_file.first_tag());

            let cover_art = tag.and_then(|tag| {
                let picture = tag
                    .pictures()
                    .iter()
                    .find(|picture| picture.pic_type() == PictureType::CoverFront)
                    .or_else(|| tag.pictures().first())?;

                let mime_type = picture
                    .mime_type()
                    .map(|mime| mime.as_str())
                    .unwrap_or("image/jpeg");

                let encoded = general_purpose::STANDARD.encode(picture.data());

                Some(format!("data:{};base64,{}", mime_type, encoded))
            });

            Track {
                path: path.to_string_lossy().into_owned(),

                title: tag
                    .and_then(|tag| tag.title())
                    .map(|value| value.into_owned())
                    .unwrap_or(fallback_title),

                artist: tag
                    .and_then(|tag| tag.artist())
                    .map(|value| value.into_owned())
                    .unwrap_or_else(|| "Artista desconhecido".to_string()),

                album: tag
                    .and_then(|tag| tag.album())
                    .map(|value| value.into_owned())
                    .unwrap_or_else(|| "Álbum desconhecido".to_string()),

                duration: tagged_file.properties().duration().as_secs(),
                cover_art,

                
            }
        }

        Err(_) => Track {
            path: path.to_string_lossy().into_owned(),
            title: fallback_title,
            artist: "Artista desconhecido".to_string(),
            album: "Álbum desconhecido".to_string(),
            duration: 0,
            cover_art: None,
        },
    }
}

// Percorre uma pasta e suas subpastas procurando arquivos de áudio
fn scan_directory(
    directory: &Path,
    files: &mut Vec<Track>,
) -> Result<(), String> {
    let entries = fs::read_dir(directory)
        .map_err(|error| error.to_string())?;

    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        let file_type = entry.file_type()
            .map_err(|error| error.to_string())?;

        if file_type.is_dir() {
            scan_directory(&path, files)?;
        } else if file_type.is_file() && is_audio_file(&path) {
            files.push(read_track(&path));
        }
    }

    Ok(())
}

// Comando chamado pelo React
#[tauri::command]
fn list_music(app: tauri::AppHandle) -> Result<Vec<Track>, String> {
    let music_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("Music");

    let mut files = Vec::new();

    scan_directory(&music_directory, &mut files)?;

    files.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));

    Ok(files)
}

#[tauri::command]
async fn download_audio(
    app: tauri::AppHandle,
    url: String,
) -> Result<String, String> {
    if url.trim().is_empty() {
        return Err("Insira uma URL válida.".to_string());
    }

    let yt_dlp_path = find_winget_tool(
        "yt-dlp.yt-dlp_",
        "yt-dlp.exe",
    )
    .ok_or("yt-dlp não encontrado.")?;

    let ffmpeg_path = find_winget_tool(
        "yt-dlp.FFmpeg_",
        "ffmpeg.exe",
    )
    .ok_or("FFmpeg não encontrado.")?;

    let music_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("Music");

    fs::create_dir_all(&music_directory)
        .map_err(|error| error.to_string())?;

    let url = url.trim().to_string();

    tauri::async_runtime::spawn_blocking(move || {
        let output = Command::new(yt_dlp_path)
            .arg("--no-playlist")
            .arg("--extract-audio")
            .arg("--audio-format")
            .arg("mp3")
            .arg("--audio-quality")
            .arg("0")
            .arg("--ffmpeg-location")
            .arg(ffmpeg_path)
            .arg("--embed-metadata")
            .arg("--embed-thumbnail")
            .arg("--windows-filenames")
            .arg("--print")
            .arg("after_move:filepath")
            .arg("-P")
            .arg(&music_directory)
            .arg("-o")
            .arg("%(title)s.%(ext)s")
            .arg(&url)
            .output()
            .map_err(|error| error.to_string())?;

        if !output.status.success() {
            return Err(
                String::from_utf8_lossy(&output.stderr).to_string()
            );
        }

        let downloaded_path = String::from_utf8_lossy(&output.stdout)
            .lines()
            .last()
            .unwrap_or("")
            .trim()
            .to_string();

        if downloaded_path.is_empty() {
            return Err("Download concluído, mas o caminho do arquivo não foi identificado.".to_string());
        }

        Ok(downloaded_path)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            create_music_directories(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_music,
            check_download_tools,
            download_audio,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
