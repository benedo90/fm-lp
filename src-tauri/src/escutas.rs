// Ponte de uso único. Apenas o navegador deste computador acessa a conta.
// O executável não recebe credenciais, cookies nem caminhos de áudio remotos.
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use std::{
    io::Read,
    time::{Duration, Instant},
};
use tauri_plugin_opener::OpenerExt;
use tiny_http::{Header, Method, Response, Server};

const MAX: usize = 8 * 1024 * 1024;

#[tauri::command]
pub async fn trocar_escutas(app: tauri::AppHandle, pacote: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let configured = std::env::var("FM_LP_SYNC_ORIGIN")
            .ok()
            .or_else(|| option_env!("FM_LP_SYNC_ORIGIN").map(str::to_owned))
            .ok_or("Defina FM_LP_SYNC_ORIGIN no Windows ou use Compartilhar por arquivo.")?;
        let site = tauri::Url::parse(configured.trim())
            .map_err(|_| "Endereço de sincronização inválido.")?;
        if site.scheme() != "https"
            || !site.username().is_empty()
            || site.password().is_some()
            || site.path() != "/"
            || site.query().is_some()
            || site.fragment().is_some()
        {
            return Err("Informe apenas a origem HTTPS do seu FM LP privado.".to_owned());
        }
        let origin = site.origin().ascii_serialization();
        exchange(&origin, pacote, |url| {
            app.opener()
                .open_url(url, None::<&str>)
                .map_err(|_| "Não consegui abrir o navegador padrão.".to_owned())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn exchange(
    origin: &str,
    pacote: String,
    open: impl FnOnce(String) -> Result<(), String>,
) -> Result<String, String> {
    if pacote.len() > MAX {
        return Err("Histórico grande demais para sincronizar.".into());
    }
    let server = Server::http("127.0.0.1:0").map_err(|_| "Falha ao abrir a conexão local.")?;
    let addr = server.server_addr().to_ip().ok_or("Sem porta local.")?;
    let mut random = [0; 32];
    getrandom::fill(&mut random).map_err(|_| "Não foi possível iniciar a troca.")?;
    let nonce = URL_SAFE_NO_PAD.encode(random);
    open(format!("{origin}/#escutas={}.{}", addr.port(), nonce))?;
    let until = Instant::now() + Duration::from_secs(180);
    let mut entregou = false;
    while Instant::now() < until {
        let Ok(Some(mut req)) = server.recv_timeout(Duration::from_millis(400)) else {
            continue;
        };
        let has = |k: &'static str, v: &str| {
            req.headers()
                .iter()
                .any(|h| h.field.equiv(k) && h.value.as_str() == v)
        };
        if !has("Origin", origin)
            || !has("Host", &addr.to_string())
            || req.url() != "/fm-lp/escutas"
        {
            let _ = req.respond(Response::empty(403));
            continue;
        }
        let mut result = None;
        let (status, data) = if req.method() == &Method::Options {
            (204, String::new())
        } else if !has("X-FM-Key", &nonce) {
            (403, String::new())
        } else if req.method() == &Method::Get {
            entregou = true;
            (200, pacote.clone())
        } else if req.method() == &Method::Post && entregou {
            let mut body = String::new();
            if req
                .as_reader()
                .take((MAX + 1) as u64)
                .read_to_string(&mut body)
                .is_ok()
                && body.len() <= MAX
                && serde_json::from_str::<serde_json::Value>(&body).is_ok_and(|v| {
                    v["fmStats"] == 1 && v["events"].as_array().is_some_and(|a| a.len() <= 8000)
                })
            {
                result = Some(body);
                (204, String::new())
            } else {
                (400, String::new())
            }
        } else {
            (405, String::new())
        };
        let mut response = Response::from_string(data).with_status_code(status);
        for (k, v) in [
            ("Content-Type", "application/json"),
            ("Cache-Control", "no-store"),
            ("Access-Control-Allow-Origin", origin),
            ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
            ("Access-Control-Allow-Headers", "Content-Type, X-FM-Key"),
            ("Access-Control-Allow-Private-Network", "true"),
            ("X-Content-Type-Options", "nosniff"),
        ] {
            response.add_header(Header::from_bytes(k, v).unwrap());
        }
        if req.respond(response).is_ok() {
            if let Some(text) = result {
                return Ok(text);
            }
        }
    }
    Err("O tempo de conexão terminou. Tente de novo com o navegador aberto ou use o arquivo de escutas.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    const SITE: &str = "https://player.example.org";
    use std::{io::Write, net::TcpStream, sync::mpsc, thread};
    #[test]
    fn only_the_paired_browser_can_merge_and_finish() {
        let (tx, rx) = mpsc::channel();
        let input = r#"{"fmStats":1,"events":[]}"#;
        let handle = thread::spawn(move || {
            exchange(SITE, input.to_owned(), move |url| {
                tx.send(url).unwrap();
                Ok(())
            })
        });
        let url = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let (port, key) = url
            .strip_prefix(&format!("{SITE}/#escutas="))
            .unwrap()
            .split_once('.')
            .unwrap();
        assert_eq!(key.len(), 43);
        let addr = format!("127.0.0.1:{port}");
        let request = |method: &str, site: &str, token: &str, body: &str, status: &str| {
            let mut stream = TcpStream::connect(&addr).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            write!(stream,"{method} /fm-lp/escutas HTTP/1.1\r\nHost: {addr}\r\nOrigin: {site}\r\nX-FM-Key: {token}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
            let mut response = String::new();
            stream.read_to_string(&mut response).unwrap();
            assert!(
                response.starts_with(&format!("HTTP/1.1 {status}")),
                "{response}"
            );
            response
        };
        request("GET", "https://example.org", key, "", "403");
        request("GET", SITE, "wrong", "", "403");
        request("POST", SITE, key, input, "405");
        let options = request("OPTIONS", SITE, "", "", "204");
        assert!(options.contains(&format!("Access-Control-Allow-Origin: {SITE}")));
        let copy = request("GET", SITE, key, "", "200");
        assert!(copy.ends_with(input));
        request("POST", SITE, key, "invalid", "400");
        request("POST", SITE, key, input, "204");
        assert_eq!(handle.join().unwrap().unwrap(), input);
    }
}
