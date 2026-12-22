//! Waits for the person to open the link from the sign-in mail. The link leads through the
//! server to a page that this computer serves to itself, with a code that is worthless
//! without the secret kept here.

use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{timeout, Instant};

use crate::Error;

/// Links stop working after an hour.
const LASTS: Duration = Duration::from_secs(3600);

/// 256 random bits, less a few fixed ones.
pub fn secret() -> String {
    let half = || uuid::Uuid::new_v4().simple().to_string();
    half() + &half()
}

pub struct Waiting {
    listener: TcpListener,
    until: Instant,
}

/// Someone opened the link, and their browser waits for a page.
pub struct Visit {
    pub code: String,
    stream: TcpStream,
}

impl Waiting {
    pub async fn start(port: u16) -> std::io::Result<Self> {
        Ok(Self {
            listener: TcpListener::bind(("127.0.0.1", port)).await?,
            until: Instant::now() + LASTS,
        })
    }

    /// The next visit with a code. `None` once the link is too old.
    pub async fn next(&self) -> Option<Visit> {
        loop {
            let left = self.until.checked_duration_since(Instant::now())?;
            let Ok((mut stream, _)) = timeout(left, self.listener.accept()).await.ok()? else {
                continue;
            };
            let read = timeout(Duration::from_secs(5), read_code(&mut stream)).await;
            match read.ok().flatten() {
                Some(code) => return Some(Visit { code, stream }),
                None => respond(&mut stream, "404 Not Found", "There is nothing here.").await,
            }
        }
    }
}

impl Visit {
    pub async fn answer(mut self, problem: Option<&Error>) {
        let words = match problem {
            None => "You are signed in. Close this page and go back to InkFlow.".into(),
            Some(e) => format!("That link didn't work. {e} You can ask InkFlow for a new one."),
        };
        respond(&mut self.stream, "200 OK", &words).await;
    }
}

/// The code from a request for `/?code=…`.
async fn read_code(stream: &mut TcpStream) -> Option<String> {
    let mut request = Vec::new();
    let mut part = [0; 1024];
    while !request.windows(4).any(|w| w == b"\r\n\r\n") && request.len() < 16_384 {
        match stream.read(&mut part).await.ok()? {
            0 => break,
            n => request.extend_from_slice(&part[..n]),
        }
    }
    let request = String::from_utf8_lossy(&request);
    let query = request.strip_prefix("GET /?")?.split(' ').next()?;
    let code = query.split('&').find_map(|p| p.strip_prefix("code="))?;
    let plain = |c: char| c.is_ascii_alphanumeric() || "-_.".contains(c);
    (!code.is_empty() && code.chars().all(plain)).then(|| code.to_string())
}

async fn respond(stream: &mut TcpStream, status: &str, words: &str) {
    let words = words.replace('&', "&amp;").replace('<', "&lt;");
    let page = format!(
        "<!doctype html><meta charset=utf-8><title>InkFlow</title>\
         <style>body{{font:18px system-ui;margin:20vh auto;max-width:28em;padding:0 1em;\
         color-scheme:light dark}}</style><p>{words}</p>"
    );
    let answer = format!(
        "HTTP/1.1 {status}\r\ncontent-type: text/html\r\ncontent-length: {}\r\n\
         connection: close\r\n\r\n{page}",
        page.len()
    );
    // The browser may have gone; the sign-in counts all the same.
    let _ = stream.write_all(answer.as_bytes()).await;
    let _ = stream.shutdown().await;
}
