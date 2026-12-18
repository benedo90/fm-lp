// A pasta é escolhida pelo usuário no diálogo nativo. O front-end não fornece caminhos.
// Cada instalação escreve seu próprio arquivo, sem sobrescrever o de outro aparelho.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::Manager;
const MAX: u64 = 16 * 1024 * 1024;
#[derive(Default)]
pub struct Folders(Mutex<()>);
#[derive(Serialize, Deserialize)]
struct Folder {
    dir: PathBuf,
    id: String,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Event {
    id: String,
    time: u64,
    title: String,
    artist: String,
    album: String,
    seconds: f64,
    device: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    album_artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    duration: Option<f64>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Packet {
    fm_stats: u8,
    events: Vec<Event>,
}
fn validate(data: &str) -> Result<Packet, String> {
    let err = "Arquivo de escutas inválido.".to_owned();
    if data.len() as u64 > MAX {
        return Err(err);
    }
    let packet: Packet = serde_json::from_str(data).map_err(|_| err.clone())?;
    if packet.fm_stats != 1
        || packet.events.len() > 8000
        || packet.events.iter().any(|e| {
            e.time == 0
                || e.time > 8640000000000000
                || !(0.0..=31536000.0).contains(&e.seconds)
                || e.duration.is_some_and(|n| n <= 0.)
                || !(5..=96).contains(&e.id.len())
                || !e
                    .id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                || e.device.chars().count() > 36
                || [&e.title, &e.artist, &e.album]
                    .iter()
                    .any(|s| s.chars().count() > 1024)
                || e.album_artist
                    .as_ref()
                    .is_some_and(|s| s.chars().count() > 1024)
        })
    {
        return Err(err);
    }
    Ok(packet)
}
fn config(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("escutas-pasta-v1.json"))
}
fn random() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(format!("{:032x}", u128::from_le_bytes(bytes)))
}
fn atomic(dir: &Path, dest: &Path, data: &[u8]) -> Result<(), String> {
    let temp = dir.join(format!(".fm-{}.tmp", random()?));
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|e| e.to_string())?;
    let result = f.write_all(data).and_then(|_| f.sync_all());
    drop(f);
    if let Err(e) = result.and_then(|_| fs::rename(&temp, dest)) {
        let _ = fs::remove_file(temp);
        return Err(e.to_string());
    }
    Ok(())
}
fn get(cfg: &Path) -> Result<Folder, String> {
    let folder: Folder =
        serde_json::from_slice(&fs::read(cfg).map_err(|_| "Escolha uma pasta primeiro.")?)
            .map_err(|_| "Escolha a pasta de novo.")?;
    if folder.id.len() != 32
        || !folder.id.bytes().all(|b| b.is_ascii_hexdigit())
        || !folder.dir.is_absolute()
    {
        return Err("Configuração inválida.".into());
    }
    Ok(folder)
}
impl Folder {
    fn check(&self, id: &str) -> Result<(), String> {
        if self.id != id || !self.dir.is_dir() {
            return Err("Pasta indisponível ou alterada. Confira a conexão com o Drive.".into());
        }
        Ok(())
    }
    fn read(&self) -> Result<Vec<String>, String> {
        let mut packets = vec![];
        let mut total = 0;
        for item in fs::read_dir(&self.dir).map_err(|e| e.to_string())? {
            let item = item.map_err(|e| e.to_string())?;
            let name = item.file_name().to_string_lossy().to_lowercase();
            if !name.starts_with("fm-lp-escutas")
                || !name.ends_with(".json")
                || !item.file_type().map_err(|e| e.to_string())?.is_file()
            {
                continue;
            }
            let mut data = String::new();
            fs::File::open(item.path())
                .and_then(|f| f.take(MAX + 1).read_to_string(&mut data))
                .map_err(|_| format!("Não consegui ler {name}."))?;
            total += data.len();
            if total > 48 * 1024 * 1024 || packets.len() >= 128 {
                return Err("Muitos arquivos de escutas. Separe as cópias antigas.".into());
            }
            validate(&data)
                .map_err(|_| format!("Confira o arquivo {name} antes de sincronizar."))?;
            packets.push(data);
        }
        Ok(packets)
    }
    fn write(&self, data: &str) -> Result<(), String> {
        validate(data)?;
        let dest = self.dir.join(format!("FM-LP-Escutas-{}.json", self.id));
        if dest.is_symlink() {
            return Err("Destino inválido.".into());
        }
        if dest.exists() {
            let old = fs::read_to_string(&dest).map_err(|e| e.to_string())?;
            validate(&old)?;
            if old == data {
                return Ok(());
            }
        }
        atomic(&self.dir, &dest, data.as_bytes())
    }
}
#[tauri::command]
pub fn folder_status(app: tauri::AppHandle) -> Result<Option<(String, String)>, String> {
    let cfg = config(&app)?;
    if !cfg.exists() {
        return Ok(None);
    }
    let f = get(&cfg)?;
    Ok(Some((f.id, f.dir.display().to_string())))
}
#[tauri::command]
pub async fn pick_folder(app: tauri::AppHandle) -> Result<Option<(String, String)>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(dir) = rfd::FileDialog::new()
            .set_title("Pasta privada de escutas do FM LP")
            .pick_folder()
        else {
            return Ok(None);
        };
        if !dir.is_dir() || dir.parent().is_none() {
            return Err("Escolha uma subpasta privada para as escutas.".into());
        }
        let state = app.state::<Folders>();
        let _guard = state.0.lock().map_err(|_| "Pasta ocupada.")?;
        let cfg = config(&app)?;
        let f = Folder { dir, id: random()? };
        let data = serde_json::to_vec(&f).map_err(|e| e.to_string())?;
        atomic(cfg.parent().ok_or("Pasta inválida.")?, &cfg, &data)?;
        Ok(Some((f.id, f.dir.display().to_string())))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn disconnect_folder(app: tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<Folders>();
    let _guard = state.0.lock().map_err(|_| "Pasta ocupada.")?;
    let cfg = config(&app)?;
    if cfg.exists() {
        fs::remove_file(cfg).map_err(|e| e.to_string())?
    }
    Ok(())
}
#[tauri::command]
pub async fn read_folder(app: tauri::AppHandle, id: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = get(&config(&app)?)?;
        folder.check(&id)?;
        folder.read()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn write_folder(app: tauri::AppHandle, id: String, data: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Folders>();
        let _guard = state.0.lock().map_err(|_| "Pasta ocupada.")?;
        let folder = get(&config(&app)?)?;
        folder.check(&id)?;
        folder.write(&data)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    const EMPTY: &str = r#"{"fmStats":1,"events":[]}"#;
    const SONG: &str = r#"{"fmStats":1,"events":[{"id":"test-song","device":"PC","time":12700,"artist":"Grupo","album":"LP","title":"Canção","seconds":125.35,"albumArtist":"Grupo","duration":213}]}"#;
    #[test]
    fn exports_only_escutas() {
        assert!(validate(SONG).is_ok());
        assert!(validate(&SONG.replace("125.35", "-1")).is_err());
        assert!(validate(&SONG.replace("\"PC\"", "\"PC\",\"path\":\"local.mp3\"")).is_err());
        assert!(validate(r#"{"fm":1,"log":[]}"#).is_err());
    }
    #[test]
    fn independent_files_and_stale_folders() {
        let dir = std::env::temp_dir().join(random().unwrap());
        fs::create_dir(&dir).unwrap();
        let first = Folder {
            dir: dir.clone(),
            id: random().unwrap(),
        };
        let second = Folder {
            dir: dir.clone(),
            id: random().unwrap(),
        };
        assert!(first.check(&second.id).is_err());
        first.write(EMPTY).unwrap();
        second.write(EMPTY).unwrap();
        first.write(SONG).unwrap();
        fs::write(dir.join("FM-LP.json"), "private").unwrap();
        let items = first.read().unwrap();
        assert_eq!(items.len(), 2);
        assert!(items.iter().any(|it| it == EMPTY) && items.iter().any(|it| it == SONG));
        fs::write(dir.join("FM-LP-Escutas-iPhone.json"), "not ready").unwrap();
        assert!(second.read().is_err());
        assert!(first.write("bad").is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
