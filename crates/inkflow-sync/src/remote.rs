//! Requests to the Supabase project: sign-in, the sync functions, and file storage.

#[cfg(not(target_family = "wasm"))]
use std::path::Path;
use std::sync::Mutex as StdMutex;
use std::time::Duration;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use inkflow_core::clock::now_ms;
use inkflow_core::sync::{Incoming, Outgoing, PageUpdate};
use inkflow_core::KeyStore;
use reqwest::{Client, RequestBuilder, Response};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
#[cfg(not(target_family = "wasm"))]
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

use crate::Error;

/// Bytes per second below which an upload counts as stuck.
const SLOWEST_UPLOAD: u64 = 20_000;

/// Which project to use. The key is the publishable one, which is safe to ship: what a
/// person may see is decided by the rules in the database.
#[derive(Debug, Clone, Deserialize)]
pub struct Project {
    pub url: String,
    pub key: String,
}

/// Requests move between threads on a computer. In a browser there is only one.
#[cfg(not(target_family = "wasm"))]
trait MaybeSend: Send + Sync {}
#[cfg(not(target_family = "wasm"))]
impl<T: Send + Sync> MaybeSend for T {}
#[cfg(target_family = "wasm")]
trait MaybeSend {}
#[cfg(target_family = "wasm")]
impl<T> MaybeSend for T {}

struct Session {
    access: String,
    /// By the clock on the wall, because the other one stops while a computer sleeps.
    until: i64,
}

pub struct Remote {
    http: Client,
    /// Without the limit on how long an answer may take, which counts while sending.
    uploads: Client,
    project: Project,
    /// Keeps the refresh token, which signs this device in again after a restart.
    keys: Box<dyn KeyStore>,
    /// The same token in memory, for computers whose credential store doesn't work.
    kept: StdMutex<Option<String>>,
    session: Mutex<Option<Session>>,
}

impl Project {
    /// The project this build belongs to, or the one that development points it at.
    /// `None` until there is one, which leaves sync out of the app.
    pub fn configured() -> Option<Self> {
        if let Ok(url) = std::env::var("INKFLOW_SYNC_URL") {
            let key = std::env::var("INKFLOW_SYNC_KEY").unwrap_or_default();
            return Some(Self { url, key });
        }
        let project: Self = serde_json::from_str(include_str!("../project.json")).ok()?;
        (!project.url.is_empty()).then_some(project)
    }
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: String,
    expires_in: u64,
    #[serde(default)]
    user: Option<User>,
}

#[derive(Deserialize)]
pub struct User {
    pub id: String,
}

/// Turns an unsuccessful answer into an error with the server's own words.
async fn check(response: Response) -> Result<Response, Error> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let body: Value = response.json().await.unwrap_or_default();
    let field = |key: &str| body[key].as_str().unwrap_or_default().to_string();
    // Storage reports every refusal as 400, with the real status in the body.
    let real = field("statusCode").parse().unwrap_or(status.as_u16());
    let message = [field("message"), field("msg"), field("error_description")]
        .into_iter()
        .find(|m| !m.is_empty())
        .unwrap_or_else(|| status.to_string());
    Err(match real {
        401 => Error::SignedOut,
        409 => Error::Duplicate,
        413 => Error::TooLarge,
        429 => Error::Busy,
        500.. => Error::Offline,
        _ => Error::Server(message),
    })
}

impl Remote {
    pub fn new(project: Project, keys: Box<dyn KeyStore>) -> Self {
        #[cfg(not(target_family = "wasm"))]
        let (http, uploads) = {
            let client = || Client::builder().connect_timeout(Duration::from_secs(15));
            let http = client().read_timeout(Duration::from_secs(60)).build();
            (http, client().build())
        };
        // A browser has its own limit on how long to wait for a connection.
        #[cfg(target_family = "wasm")]
        let (http, uploads) = (Client::builder().build(), Client::builder().build());
        Self {
            http: http.unwrap_or_default(),
            uploads: uploads.unwrap_or_default(),
            project,
            keys,
            kept: StdMutex::new(None),
            session: Mutex::new(None),
        }
    }

    fn post(&self, path: &str) -> RequestBuilder {
        let url = format!("{}{path}", self.project.url.trim_end_matches('/'));
        self.http.post(url).header("apikey", &self.project.key)
    }

    /// Mails a link and, if the project's email has one, a code. Makes an account if
    /// there is none. The link works only with `secret`, which never leaves this device.
    pub async fn send_mail(&self, email: &str, secret: &str, back: &str) -> Result<(), Error> {
        let request = self.post("/auth/v1/otp").query(&[("redirect_to", back)]);
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(secret));
        let body = json!({
            "email": email,
            "create_user": true,
            "code_challenge": challenge,
            "code_challenge_method": "s256",
        });
        check(request.json(&body).send().await?).await?;
        Ok(())
    }

    /// Finishes signing in after the person opened the link from the mail.
    pub async fn follow_link(&self, code: &str, secret: &str) -> Result<User, Error> {
        let request = self.post("/auth/v1/token?grant_type=pkce");
        let body = json!({ "auth_code": code, "code_verifier": secret });
        let answer = check(request.json(&body).send().await?).await?;
        self.start(answer.json().await?).await
    }

    async fn start(&self, mut tokens: Tokens) -> Result<User, Error> {
        let user = tokens.user.take().ok_or(Error::SignedOut)?;
        *self.session.lock().await = Some(self.keep(tokens));
        Ok(user)
    }

    pub async fn sign_in(&self, email: &str, code: &str) -> Result<User, Error> {
        let request = self.post("/auth/v1/verify");
        let body = json!({ "type": "email", "email": email, "token": code });
        let answer = check(request.json(&body).send().await?).await;
        let answer = answer.map_err(|e| match e {
            Error::Server(_) | Error::SignedOut => {
                Error::Server("That code is wrong or too old. Check it or send a new one.".into())
            }
            other => other,
        })?;
        self.start(answer.json().await?).await
    }

    pub async fn sign_out(&self) {
        let session = self.session.lock().await.take();
        if let Some(session) = session {
            // Being offline is no reason to stay signed in here.
            let request = self.post("/auth/v1/logout?scope=local");
            let _ = request.bearer_auth(session.access).send().await;
        }
        self.save(None);
    }

    fn save(&self, token: Option<&str>) {
        *self.kept.lock().unwrap_or_else(|e| e.into_inner()) = token.map(String::from);
        if let Err(e) = self.keys.save(token) {
            eprintln!("The sign-in couldn't be saved: {e}");
        }
    }

    fn keep(&self, tokens: Tokens) -> Session {
        self.save(Some(&tokens.refresh_token));
        // Renewed a minute early, so that it can't run out on the way.
        let lasts = tokens.expires_in.saturating_sub(60) as i64 * 1000;
        Session {
            access: tokens.access_token,
            until: now_ms() + lasts,
        }
    }

    async fn access(&self) -> Result<String, Error> {
        // Held while renewing, because each refresh token works only once.
        let mut session = self.session.lock().await;
        if let Some(session) = session.as_ref().filter(|s| s.until > now_ms()) {
            return Ok(session.access.clone());
        }
        let kept = self.kept.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let token = match kept {
            Some(token) => token,
            None => self
                .keys
                .load()
                .map_err(Error::Server)?
                .ok_or(Error::SignedOut)?,
        };
        let request = self.post("/auth/v1/token?grant_type=refresh_token");
        let answer = request.json(&json!({ "refresh_token": token })).send();
        let answer = check(answer.await?).await.map_err(|e| match e {
            Error::Server(_) => Error::SignedOut,
            other => other,
        })?;
        let renewed = self.keep(answer.json().await?);
        let access = renewed.access.clone();
        *session = Some(renewed);
        Ok(access)
    }

    /// Sends a request as the signed-in person. If the server no longer accepts the
    /// token, gets a new one and tries once more.
    async fn send(
        &self,
        make: impl Fn() -> Result<RequestBuilder, Error> + MaybeSend,
    ) -> Result<Response, Error> {
        let access = self.access().await?;
        let answer = make()?.bearer_auth(&access).send().await?;
        match check(answer).await {
            Err(Error::SignedOut) => {
                let mut session = self.session.lock().await;
                if session.as_ref().is_some_and(|s| s.access == access) {
                    *session = None;
                }
                drop(session);
                let access = self.access().await?;
                check(make()?.bearer_auth(&access).send().await?).await
            }
            other => other,
        }
    }

    async fn rpc(&self, name: &str, args: &Value) -> Result<Response, Error> {
        let path = format!("/rest/v1/rpc/{name}");
        self.send(|| Ok(self.post(&path).json(args))).await
    }

    pub async fn push(&self, batch: &Outgoing) -> Result<(), Error> {
        let args = json!({ "items": batch.items, "updates": batch.updates });
        self.rpc("sync_push", &args).await?;
        Ok(())
    }

    pub async fn pull(&self, after: i64) -> Result<Incoming, Error> {
        let answer = self.rpc("sync_pull", &json!({ "after": after })).await?;
        Ok(answer.json().await?)
    }

    pub async fn crowded(&self) -> Result<Vec<String>, Error> {
        Ok(self.rpc("sync_crowded", &json!({})).await?.json().await?)
    }

    pub async fn compact(&self, through: i64, whole: &PageUpdate) -> Result<(), Error> {
        let args = json!({ "page": whole.page_id, "through": through, "replacement": whole });
        self.rpc("sync_compact", &args).await?;
        Ok(())
    }

    /// The address of a file. Files are read from another address than they are sent to.
    fn file_url(&self, kind: &str, person: &str, hash: &str) -> String {
        let project = self.project.url.trim_end_matches('/');
        format!("{project}/storage/v1/object/{kind}assets/{person}/{hash}")
    }

    fn upload_of(&self, person: &str, hash: &str, mime: &str, size: u64) -> RequestBuilder {
        self.uploads
            .post(self.file_url("", person, hash))
            .header("apikey", &self.project.key)
            .timeout(Duration::from_secs(60 + size / SLOWEST_UPLOAD))
            .header("content-type", mime)
    }

    #[cfg(target_family = "wasm")]
    pub async fn upload(
        &self,
        person: &str,
        hash: &str,
        mime: &str,
        file: Vec<u8>,
    ) -> Result<(), Error> {
        let size = file.len() as u64;
        let sent = self
            .send(|| Ok(self.upload_of(person, hash, mime, size).body(file.clone())))
            .await;
        stored(sent)
    }

    #[cfg(target_family = "wasm")]
    pub async fn download(&self, person: &str, hash: &str) -> Result<Vec<u8>, Error> {
        let url = self.file_url("authenticated/", person, hash);
        let answer = self
            .send(|| Ok(self.http.get(&url).header("apikey", &self.project.key)))
            .await?;
        let data = answer.bytes().await?.to_vec();
        if hex(&Sha256::digest(&data)) != hash {
            return Err(Error::Server("A file arrived damaged.".into()));
        }
        Ok(data)
    }

    #[cfg(not(target_family = "wasm"))]
    pub async fn upload(
        &self,
        person: &str,
        hash: &str,
        mime: &str,
        file: &Path,
    ) -> Result<(), Error> {
        let sent = self
            .send(|| {
                let file = std::fs::File::open(file)?;
                let size = file.metadata()?.len();
                let stream = tokio_util::io::ReaderStream::new(tokio::fs::File::from_std(file));
                let body = reqwest::Body::wrap_stream(stream);
                Ok(self
                    .upload_of(person, hash, mime, size)
                    .header("content-length", size)
                    .body(body))
            })
            .await;
        stored(sent)
    }

    #[cfg(not(target_family = "wasm"))]
    /// Fetches a file to `target`, which appears only once it is whole and right.
    pub async fn download(&self, person: &str, hash: &str, target: &Path) -> Result<(), Error> {
        let url = self.file_url("authenticated/", person, hash);
        let mut answer = self
            .send(|| Ok(self.http.get(&url).header("apikey", &self.project.key)))
            .await?;
        if let Some(folder) = target.parent() {
            tokio::fs::create_dir_all(folder).await?;
        }
        let part = target.with_extension("part");
        let mut file = tokio::fs::File::create(&part).await?;
        let mut digest = Sha256::new();
        while let Some(chunk) = answer.chunk().await? {
            digest.update(&chunk);
            file.write_all(&chunk).await?;
        }
        file.sync_all().await?;
        drop(file);
        if hex(&digest.finalize()) != hash {
            tokio::fs::remove_file(&part).await?;
            return Err(Error::Server("A file arrived damaged.".into()));
        }
        tokio::fs::rename(&part, target).await?;
        Ok(())
    }
}

fn hex(digest: &[u8]) -> String {
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Files are named by their content, so one that is there already is the same.
fn stored(sent: Result<Response, Error>) -> Result<(), Error> {
    match sent {
        Ok(_) | Err(Error::Duplicate) => Ok(()),
        Err(e) => Err(e),
    }
}

impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        if e.is_decode() {
            Error::Server("The sync server gave an answer InkFlow doesn't understand.".into())
        } else {
            Error::Offline
        }
    }
}
