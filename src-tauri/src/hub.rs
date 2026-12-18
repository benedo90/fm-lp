// Controle local opcional. O celular só recebe o estado da reprodução.
// Não servimos arquivos, caminhos locais nem invocações genéricas do Tauri.
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use std::{
    net::{IpAddr, UdpSocket},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tiny_http::{Header, Method, Response, Server};

#[derive(Default)]
struct Room {
    ended: AtomicBool,
    status: Mutex<String>,
    commands: Mutex<Vec<String>>,
}
#[derive(Default)]
pub struct Hub(Mutex<Option<Arc<Room>>>);
fn allowed(s: &str) -> bool {
    if matches!(s, "play" | "prev" | "next" | "shuffle" | "repeat") {
        return true;
    }
    if let Some((key, n)) = s.split_once('/') {
        if let Ok(v) = n.parse::<u32>() {
            return match key {
                "volume" | "seek" => v <= 100,
                "track" => v < 100,
                _ => false,
            };
        }
    }
    false
}
fn serve(server: Server, room: Arc<Room>, key: String) {
    while !room.ended.load(Ordering::Relaxed) {
        let Ok(Some(req)) = server.recv_timeout(Duration::from_millis(300)) else {
            continue;
        };
        if room.ended.load(Ordering::Relaxed) {
            break;
        }
        let url = req.url();
        let auth = req
            .headers()
            .iter()
            .any(|h| h.field.equiv("X-FM") && h.value.as_str() == key);
        let (code, mime, body) = if req.method() == &Method::Get && url == "/" {
            (
                200,
                "text/html; charset=utf-8",
                include_str!("remote.html").to_owned(),
            )
        } else if !auth {
            (403, "text/plain", String::new())
        } else if req.method() == &Method::Get && url == "/status" {
            (200, "application/json", room.status.lock().unwrap().clone())
        } else if req.method() == &Method::Post && url.strip_prefix("/cmd/").is_some_and(allowed) {
            let mut q = room.commands.lock().unwrap();
            if q.len() < 24 {
                q.push(url[5..].to_owned());
            }
            (204, "text/plain", String::new())
        } else {
            (404, "text/plain", String::new())
        };
        let mut reply = Response::from_string(body).with_status_code(code);
        for (k, v) in [
            ("Content-Type", mime),
            ("Cache-Control", "no-store"),
            ("Referrer-Policy", "no-referrer"),
            ("X-Frame-Options", "DENY"),
            (
                "Content-Security-Policy",
                "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'",
            ),
        ] {
            reply.add_header(Header::from_bytes(k, v).unwrap());
        }
        let _ = req.respond(reply);
    }
}

#[tauri::command]
pub fn start_hub(state: tauri::State<Hub>) -> Result<String, String> {
    let socket = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
    // Descobre a interface de saída sem enviar dados.
    socket
        .connect("192.0.2.1:9")
        .map_err(|_| "Conecte-se a uma rede local.")?;
    let IpAddr::V4(ip) = socket.local_addr().map_err(|e| e.to_string())?.ip() else {
        return Err("Use uma rede IPv4 local.".into());
    };
    if !ip.is_private() {
        return Err("Escolha uma rede Wi-Fi privada.".into());
    }
    let server = Server::http((ip, 0)).map_err(|e| e.to_string())?;
    let mut bytes = [0; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    let key = URL_SAFE_NO_PAD.encode(bytes);
    let url = format!("http://{}/#{key}", server.server_addr());
    let room = Arc::new(Room::default());
    *room.status.lock().unwrap() = "{}".into();
    if let Some(old) = state.0.lock().unwrap().replace(room.clone()) {
        old.ended.store(true, Ordering::Relaxed);
    }
    std::thread::spawn(move || serve(server, room, key));
    Ok(url)
}
#[tauri::command]
pub fn stop_hub(state: tauri::State<Hub>) {
    if let Some(old) = state.0.lock().unwrap().take() {
        old.ended.store(true, Ordering::Relaxed);
    }
}
#[tauri::command]
pub fn sync_hub(state: tauri::State<Hub>, status: String) -> Result<Vec<String>, String> {
    let guard = state.0.lock().unwrap();
    let room = guard.as_ref().ok_or("Sessão encerrada")?;
    *room.status.lock().unwrap() = status;
    let commands = std::mem::take(&mut *room.commands.lock().unwrap());
    Ok(commands)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_must_be_known_and_in_range() {
        for ok in [
            "play",
            "next",
            "prev",
            "shuffle",
            "repeat",
            "volume/100",
            "seek/0",
            "track/99",
        ] {
            assert!(allowed(ok));
        }
        for bad in [
            "",
            "stop",
            "volume/101",
            "seek/-1",
            "track/100",
            "track/1/2",
            "play/0",
        ] {
            assert!(!allowed(bad));
        }
    }
}
