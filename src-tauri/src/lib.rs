use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Manager;
mod escutas;
mod hub;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
fn tool(file: &Path) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(file);
    #[cfg(windows)]
    c.creation_flags(0x08000000);
    c
}

use base64::{Engine as _, engine::general_purpose};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::PictureType;
use lofty::tag::Accessor;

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

        if path.is_dir() && !path.is_symlink() {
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
    let executable = path.clone().unwrap_or_else(|| PathBuf::from(command_name));

    let version_argument = if command_name == "ffmpeg" {
        "-version"
    } else {
        "--version"
    };

    match tool(&executable).arg(version_argument).output() {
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
async fn check_download_tools() -> Result<(ToolStatus, ToolStatus), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let yt_dlp_path = find_winget_tool("yt-dlp.yt-dlp_", "yt-dlp.exe");
        let ffmpeg_path = find_winget_tool("yt-dlp.FFmpeg_", "ffmpeg.exe");

        let yt_dlp = check_tool(yt_dlp_path, "yt-dlp");
        let ffmpeg = check_tool(ffmpeg_path, "ffmpeg");

        (yt_dlp, ffmpeg)
    })
    .await
    .map_err(|e| e.to_string())
}
// Estrutura que representa uma música
#[derive(serde::Serialize)]
struct Track {
    path: String,
    title: String,
    artist: String,
    album: String,
    duration: u64,
    number: Option<u32>,
    disc: Option<u32>,
    year: Option<u32>,
    album_artist: Option<String>,
    size: u64,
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
        fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    }

    Ok(app_data)
}

// Verifica se o arquivo possui uma extensão de áudio aceita
fn is_audio_file(path: &Path) -> bool {
    let supported_formats = [
        "mp3", "flac", "wav", "aac", "m4a", "ogg", "opus", "wma", "aiff", "alac",
    ];

    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| supported_formats.contains(&extension.to_ascii_lowercase().as_str()))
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

            // Não transfira capas em base64 para todas as faixas de uma vez.
            let cover_art = tag
                .filter(|tag| !tag.pictures().is_empty())
                .map(|_| "@cover".into());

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

                number: tag.and_then(|t| t.track()),
                disc: tag.and_then(|t| t.disk()),
                year: tag.and_then(|t| t.year()),
                album_artist: tag
                    .and_then(|t| t.get_string(&lofty::tag::ItemKey::AlbumArtist))
                    .map(str::to_owned),
                size: path.metadata().map(|m| m.len()).unwrap_or(0),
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
            number: None,
            disc: None,
            year: None,
            album_artist: None,
            size: path.metadata().map(|m| m.len()).unwrap_or(0),
            cover_art: None,
        },
    }
}

// Percorre uma pasta e suas subpastas procurando arquivos de áudio
fn scan_directory(directory: &Path, files: &mut Vec<Track>) -> Result<(), String> {
    let entries = fs::read_dir(directory).map_err(|error| error.to_string())?;

    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        let file_type = entry.file_type().map_err(|error| error.to_string())?;

        if file_type.is_dir() {
            scan_directory(&path, files)?;
        } else if file_type.is_file() && is_audio_file(&path) {
            files.push(read_track(&path));
        }
    }

    Ok(())
}

#[tauri::command]
async fn get_cover(app: tauri::AppHandle, path: PathBuf) -> Option<String> {
    let dir = music(&app).ok()?.canonicalize().ok()?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = path.canonicalize().ok()?;
        if !path.starts_with(&dir) || !is_audio_file(&path) {
            return None;
        }
        let file = lofty::read_from_path(path).ok()?;
        let tag = file.primary_tag().or_else(|| file.first_tag());
        tag.and_then(|tag| {
            let picture = tag
                .pictures()
                .iter()
                .find(|picture| picture.pic_type() == PictureType::CoverFront)
                .or_else(|| tag.pictures().first())?;

            let mime_type = picture
                .mime_type()
                .map(|mime| mime.as_str())
                .unwrap_or("image/jpeg");

            if !matches!(
                mime_type,
                "image/jpeg"
                    | "image/jpg"
                    | "image/png"
                    | "image/webp"
                    | "image/gif"
                    | "image/bmp"
                    | "image/avif"
            ) || picture.data().len() > 20 * 1024 * 1024
            {
                return None;
            }
            let encoded = general_purpose::STANDARD.encode(picture.data());

            Some(format!("data:{};base64,{}", mime_type, encoded))
        })
    })
    .await
    .ok()
    .flatten()
}

// Comando chamado pelo React
#[tauri::command]
async fn list_music(app: tauri::AppHandle) -> Result<Vec<Track>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let music_directory = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?
            .join("Music");

        let mut files = Vec::new();

        scan_directory(&music_directory, &mut files)?;

        files.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));

        Ok(files)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn download_audio(app: tauri::AppHandle, url: String) -> Result<String, String> {
    if !matches!(tauri::Url::parse(url.trim()),Ok(u) if matches!(u.scheme(),"http"|"https") && u.host_str().is_some())
    {
        return Err("Insira uma URL válida.".to_string());
    }

    let yt_dlp_path =
        find_winget_tool("yt-dlp.yt-dlp_", "yt-dlp.exe").unwrap_or_else(|| PathBuf::from("yt-dlp"));

    let ffmpeg_path = find_winget_tool("yt-dlp.FFmpeg_", "ffmpeg.exe");

    let music_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("Music");

    fs::create_dir_all(&music_directory).map_err(|error| error.to_string())?;

    let url = url.trim().to_string();

    tauri::async_runtime::spawn_blocking(move || {
        let mut command = tool(&yt_dlp_path);
        if let Some(ff) = ffmpeg_path {
            command.arg("--ffmpeg-location").arg(ff);
        }
        let output = command
            .arg("--ignore-config")
            .arg("--no-overwrites")
            .arg("--no-playlist")
            .arg("--extract-audio")
            .arg("--audio-format")
            .arg("mp3")
            .arg("--audio-quality")
            .arg("0")
            .arg("--embed-metadata")
            .arg("--embed-thumbnail")
            .arg("--windows-filenames")
            .arg("--print")
            .arg("after_move:filepath")
            .arg("-P")
            .arg(&music_directory)
            .arg("-o")
            .arg("%(title).140B [%(id)s].%(ext)s")
            .arg("--")
            .arg(&url)
            .output()
            .map_err(|error| error.to_string())?;

        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }

        let downloaded_path = String::from_utf8_lossy(&output.stdout)
            .lines()
            .last()
            .unwrap_or("")
            .trim()
            .to_string();

        if downloaded_path.is_empty() {
            return Err(
                "Download concluído, mas o caminho do arquivo não foi identificado.".to_string(),
            );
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
        .manage(hub::Hub::default())
        .manage(escutas::Folders::default())
        .setup(|app| {
            create_music_directories(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_music,
            get_cover,
            import_music,
            export_music,
            open_music,
            save_backup,
            save_collage,
            escutas::pick_folder,
            escutas::folder_status,
            escutas::disconnect_folder,
            escutas::read_folder,
            escutas::write_folder,
            hub::start_hub,
            hub::stop_hub,
            hub::sync_hub,
            check_download_tools,
            download_audio,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

// Apenas o seletor nativo fornece os caminhos de entrada e de saída.
fn music(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("Music"))
        .map_err(|e| e.to_string())
}
fn digest(path: &Path) -> std::io::Result<Vec<u8>> {
    let mut f = fs::File::open(path)?;
    let mut hash = Sha256::new();
    let mut b = [0; 65536];
    loop {
        let n = f.read(&mut b)?;
        if n == 0 {
            break;
        }
        hash.update(&b[..n]);
    }
    Ok(hash.finalize().to_vec())
}
fn copy_audio(file: &Path, dir: &Path) -> std::io::Result<bool> {
    if !is_audio_file(file) || !file.is_file() || file.is_symlink() {
        return Ok(false);
    }
    let name = file.file_name().unwrap();
    let mut dest = dir.join(name);
    for i in 1..10000 {
        if dest.exists() {
            if dest.is_file()
                && (file.canonicalize()? == dest.canonicalize()?
                    || (dest.metadata()?.len() == file.metadata()?.len()
                        && digest(file)? == digest(&dest)?))
            {
                return Ok(false);
            }
            dest = dir.join(format!(
                "{} ({i}).{}",
                file.file_stem().unwrap().to_string_lossy(),
                file.extension().unwrap().to_string_lossy()
            ));
            continue;
        }
        let mut src = fs::File::open(file)?;
        let mut out = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&dest)?;
        if let Err(e) = std::io::copy(&mut src, &mut out).and_then(|_| out.sync_all()) {
            drop(out);
            let _ = fs::remove_file(&dest);
            return Err(e);
        }
        return Ok(true);
    }
    Err(std::io::Error::other("Muitos nomes iguais"))
}
fn collect(dir: &Path, out: &mut Vec<PathBuf>, skip: &Path) -> Result<(), String> {
    if dir
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(skip)
    {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let e = entry.map_err(|e| e.to_string())?;
        let ty = e.file_type().map_err(|e| e.to_string())?;
        if ty.is_dir() {
            collect(&e.path(), out, skip)?
        } else if ty.is_file() && is_audio_file(&e.path()) {
            out.push(e.path());
        }
    }
    Ok(())
}
fn transfer(files: Vec<PathBuf>, dir: &Path) -> [usize; 3] {
    let mut counts = [0; 3];
    for path in files {
        counts[match copy_audio(&path, dir) {
            Ok(true) => 0,
            Ok(false) => 1,
            Err(_) => 2,
        }] += 1;
    }
    counts
}
#[tauri::command]
async fn import_music(app: tauri::AppHandle, folder: bool) -> Result<Option<[usize; 3]>, String> {
    let dir = music(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let picker = rfd::FileDialog::new().set_title("Copiar para o FM LP");
        let files = if folder {
            let Some(path) = picker.pick_folder() else {
                return Ok(None);
            };
            let mut files = Vec::new();
            collect(
                &path,
                &mut files,
                &dir.canonicalize().map_err(|e| e.to_string())?,
            )?;
            files
        } else {
            let Some(paths) = picker
                .add_filter(
                    "Áudio",
                    &[
                        "mp3", "flac", "wav", "aac", "m4a", "ogg", "opus", "wma", "aiff", "alac",
                    ],
                )
                .pick_files()
            else {
                return Ok(None);
            };
            paths
        };
        Ok(Some(transfer(files, &dir)))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn export_music(
    app: tauri::AppHandle,
    paths: Vec<PathBuf>,
) -> Result<Option<[usize; 3]>, String> {
    let dir = music(&app)?.canonicalize().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(out) = rfd::FileDialog::new()
            .set_title("Escolha a pasta de destino ou do Google Drive")
            .pick_folder()
        else {
            return Ok(None);
        };
        if out
            .canonicalize()
            .map_err(|e| e.to_string())?
            .starts_with(&dir)
        {
            return Err("Escolha uma pasta fora do acervo.".to_string());
        }
        let files = paths
            .into_iter()
            .filter(|f| f.canonicalize().is_ok_and(|p| p.starts_with(&dir)))
            .collect();
        Ok(Some(transfer(files, &out)))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn save_collage(data: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if data.len() > 48 * 1024 * 1024 {
            return Err("Imagem grande demais.".to_string());
        }
        let bytes = general_purpose::STANDARD
            .decode(data)
            .map_err(|_| "PNG inválido.".to_string())?;
        if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("Imagem inválida.".to_string());
        }
        let Some(path) = rfd::FileDialog::new()
            .set_file_name("FM-LP.png")
            .add_filter("PNG", &["png"])
            .save_file()
        else {
            return Ok(false);
        };
        if path
            .extension()
            .is_none_or(|x| !x.eq_ignore_ascii_case("png"))
        {
            return Err("Use um arquivo .png".into());
        }
        fs::write(path, bytes).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn save_backup(data: String, stats: Option<bool>) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(path) = rfd::FileDialog::new()
            .set_file_name(if stats.unwrap_or(false) {
                "FM-LP-Escutas.json"
            } else {
                "FM-LP.json"
            })
            .add_filter("JSON", &["json"])
            .save_file()
        {
            if path
                .extension()
                .is_none_or(|x| !x.eq_ignore_ascii_case("json"))
            {
                return Err("Use um arquivo .json".to_string());
            }
            fs::write(path, data).map_err(|e| e.to_string())?;
            return Ok(true);
        }
        Ok(false)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn open_music(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(music(&app)?.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn imports_never_overwrite_a_file() {
        let mut random = [0; 8];
        getrandom::fill(&mut random).unwrap();
        let root = env::temp_dir().join(format!("fm-lp-test-{}", u64::from_le_bytes(random)));
        let out = root.join("Music");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&out).unwrap();
        let file = root.join("Teste.MP3");
        fs::write(&file, b"teste").unwrap();
        assert!(copy_audio(&file, &out).unwrap());
        assert!(!copy_audio(&file, &out).unwrap());
        fs::write(&file, b"outro").unwrap();
        assert!(copy_audio(&file, &out).unwrap());
        assert_eq!(fs::read(out.join("Teste.MP3")).unwrap(), b"teste");
        assert_eq!(fs::read(out.join("Teste (1).MP3")).unwrap(), b"outro");
        let mut files = vec![];
        collect(&root, &mut files, &out.canonicalize().unwrap()).unwrap();
        assert_eq!(files, vec![file]);
        fs::remove_dir_all(root).unwrap();
    }
}
