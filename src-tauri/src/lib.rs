
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::Accessor;
use lofty::picture::PictureType;
use base64::{engine::general_purpose, Engine as _};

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

    // Ordena as músicas pelo título
    files.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));

    Ok(files)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            create_music_directories(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![list_music])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
