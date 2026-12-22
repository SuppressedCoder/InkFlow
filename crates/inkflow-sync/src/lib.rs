//! Keeps one person's devices the same. Every change is stored on this device first; this
//! crate sends it on and fetches what other devices sent, whenever there is a connection.

mod link;
mod remote;

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use inkflow_core::clock::now_ms;
use inkflow_core::sync::{self, Changes};
use inkflow_core::{assets, Core, KeyStore};
use serde::ser::{SerializeStruct, Serializer};
use serde::Serialize;
use tokio::sync::{broadcast, Mutex, MutexGuard, Notify};
use tokio::task::JoinHandle;

pub use remote::Project;
use remote::{Remote, User};

/// How often to look for changes from other devices.
const EVERY: Duration = Duration::from_secs(30);
/// Waits for a pause in writing before sending.
const SETTLE: Duration = Duration::from_secs(2);
/// Where the link from the mail leads. The project allows this address and no other.
const LINK_PORT: u16 = 14417;
const LONGEST_WAIT: Duration = Duration::from_secs(300);

#[derive(Debug, Clone)]
pub enum Error {
    Offline,
    SignedOut,
    TooLarge,
    /// Too many requests in a short time.
    Busy,
    /// The file is stored already.
    Duplicate,
    Server(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Offline => {
                f.write_str("InkFlow can't reach the sync server. Check your connection.")
            }
            Error::SignedOut => f.write_str("Sign in again to keep syncing."),
            Error::Busy => f.write_str("Too many tries. Wait a minute and try again."),
            Error::TooLarge => f.write_str("That file is too large to sync."),
            Error::Duplicate => f.write_str("That is stored already."),
            Error::Server(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for Error {}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut out = s.serialize_struct("Error", 2)?;
        out.serialize_field("kind", "sync")?;
        out.serialize_field("message", &self.to_string())?;
        out.end()
    }
}

impl From<inkflow_core::Error> for Error {
    fn from(e: inkflow_core::Error) -> Self {
        Error::Server(e.to_string())
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Server(format!("InkFlow couldn't read or write a file: {e}"))
    }
}

/// What the UI shows about sync.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Status {
    /// The address signed in with, if any.
    pub email: Option<String>,
    pub busy: bool,
    /// When everything was last up to date.
    pub synced_at: Option<i64>,
    pub problem: Option<String>,
    /// Whether that problem goes away by signing in again.
    pub signed_out: bool,
    /// Files that the server refuses because of their size.
    pub too_large: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    Status(Status),
    Changed(Changes),
}

pub struct Sync {
    core: Arc<Core>,
    remote: Remote,
    status: StdMutex<Status>,
    events: broadcast::Sender<Event>,
    wake: Notify,
    /// One round at a time.
    round: Mutex<Files>,
    /// The task that waits for the link from the mail to be opened.
    waiting: StdMutex<Option<JoinHandle<()>>>,
    link_port: u16,
    /// Files being fetched, so that a page asking twice waits for one download.
    fetching: StdMutex<HashMap<String, Arc<Mutex<()>>>>,
}

#[derive(Default)]
struct Files {
    too_large: HashSet<String>,
    tidied: bool,
}

fn lock<T>(mutex: &StdMutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Sync {
    pub fn new(core: Arc<Core>, project: Project, keys: Box<dyn KeyStore>) -> Self {
        let account = core.with_clock(|conn, _| sync::account(conn));
        let status = Status {
            email: account.ok().flatten().map(|(_, email)| email),
            ..Status::default()
        };
        Self {
            core,
            remote: Remote::new(project, keys),
            status: StdMutex::new(status),
            events: broadcast::channel(64).0,
            wake: Notify::new(),
            round: Mutex::default(),
            waiting: StdMutex::default(),
            link_port: LINK_PORT,
            fetching: StdMutex::default(),
        }
    }

    /// Listens for the link somewhere else, so that tests can run at the same time.
    pub fn with_link_port(mut self, port: u16) -> Self {
        self.link_port = port;
        self
    }

    pub fn status(&self) -> Status {
        lock(&self.status).clone()
    }

    pub fn events(&self) -> broadcast::Receiver<Event> {
        self.events.subscribe()
    }

    fn update(&self, change: impl FnOnce(&mut Status)) {
        let mut status = lock(&self.status);
        let before = status.clone();
        change(&mut status);
        if *status != before {
            // Fails only when no window listens.
            let _ = self.events.send(Event::Status(status.clone()));
        }
    }

    /// Runs database work off the async threads, because it can take a while.
    async fn on_core<T: Send + 'static>(
        &self,
        work: impl FnOnce(&Core) -> inkflow_core::Result<T> + Send + 'static,
    ) -> Result<T, Error> {
        let core = self.core.clone();
        let done = tokio::task::spawn_blocking(move || work(&core)).await;
        done.map_err(|e| Error::Server(e.to_string()))?
            .map_err(Error::from)
    }

    /// Mails a way to sign in, and waits in the background for the person to open the
    /// link on this computer. They can also type the code, if the mail has one.
    pub async fn send_mail(self: &Arc<Self>, email: &str) -> Result<(), Error> {
        let email = email.trim().to_string();
        if !email.contains('@') {
            return Err(Error::Server("That isn't an email address.".into()));
        }
        self.stop_waiting().await;
        let secret = link::secret();
        // Without the port the code still works, so this is no reason to give up.
        let waiting = link::Waiting::start(self.link_port).await;
        let back = format!("http://127.0.0.1:{}/", self.link_port);
        self.remote.send_mail(&email, &secret, &back).await?;
        let Ok(waiting) = waiting else {
            return Ok(());
        };
        let sync = self.clone();
        let task = tokio::spawn(async move {
            while let Some(visit) = waiting.next().await {
                let done = sync.follow_link(&email, &visit.code, &secret).await;
                visit.answer(done.as_ref().err()).await;
                if done.is_ok() {
                    break;
                }
            }
        });
        *lock(&self.waiting) = Some(task);
        Ok(())
    }

    async fn stop_waiting(&self) {
        let task = lock(&self.waiting).take();
        if let Some(task) = task {
            task.abort();
            // The port is free only once the task is gone.
            let _ = task.await;
        }
    }

    async fn follow_link(&self, email: &str, code: &str, secret: &str) -> Result<(), Error> {
        let round = self.round.lock().await;
        let user = self.remote.follow_link(code, secret).await?;
        self.join(round, email.into(), user).await
    }

    pub async fn sign_in(&self, email: &str, code: &str) -> Result<(), Error> {
        let round = self.round.lock().await;
        let email = email.trim().to_string();
        let user = self.remote.sign_in(&email, code.trim()).await?;
        self.stop_waiting().await;
        self.join(round, email, user).await
    }

    /// Joins this library to the account. Nothing may sync in the meantime.
    async fn join(
        &self,
        round: MutexGuard<'_, Files>,
        email: String,
        user: User,
    ) -> Result<(), Error> {
        let shown = email.clone();
        let linked = self
            .on_core(move |core| {
                core.with_clock(|conn, clock| sync::link(conn, clock.device(), &user.id, &email))
            })
            .await;
        if let Err(e) = linked {
            self.remote.sign_out().await;
            return Err(e);
        }
        drop(round);
        self.update(|s| {
            *s = Status {
                email: Some(shown),
                ..Status::default()
            }
        });
        self.wake.notify_one();
        Ok(())
    }

    pub async fn sign_out(&self) -> Result<(), Error> {
        let _round = self.round.lock().await;
        self.remote.sign_out().await;
        self.on_core(|core| core.with_clock(|conn, _| sync::unlink(conn)))
            .await?;
        self.update(|s| *s = Status::default());
        Ok(())
    }

    /// Says that something was written here, or that the person is back at the window.
    pub fn nudge(&self) {
        self.wake.notify_one();
    }

    /// Syncs until the app closes.
    pub async fn run(&self) {
        let mut wait = Duration::ZERO;
        loop {
            tokio::select! {
                () = tokio::time::sleep(wait) => {}
                () = self.wake.notified() => tokio::time::sleep(SETTLE).await,
            }
            wait = match self.sync_now().await {
                Ok(()) => EVERY,
                // Asking less often is kinder to the server and to a battery.
                Err(_) => (wait * 2).clamp(EVERY, LONGEST_WAIT),
            };
        }
    }

    /// Fetches everything new, then sends everything unsent.
    pub async fn sync_now(&self) -> Result<(), Error> {
        let mut files = self.round.lock().await;
        let account = self
            .on_core(|core| core.with_clock(|conn, _| sync::account(conn)))
            .await?;
        let Some((person, _)) = account else {
            return Ok(());
        };
        self.update(|s| s.busy = true);
        let result = self.exchange(&person, &mut files).await;
        self.update(|s| {
            s.busy = false;
            s.too_large = files.too_large.len();
            match &result {
                Ok(()) => {
                    s.synced_at = Some(now_ms());
                    s.problem = None;
                    s.signed_out = false;
                }
                Err(e) => {
                    s.problem = Some(e.to_string());
                    s.signed_out = matches!(e, Error::SignedOut);
                }
            }
        });
        result
    }

    async fn exchange(&self, person: &str, files: &mut Files) -> Result<(), Error> {
        self.fetch_changes().await?;
        self.send_changes().await?;
        for hash in self
            .on_core(|core| sync::files_to_upload(&core.conn()))
            .await?
        {
            if files.too_large.contains(&hash) {
                continue;
            }
            let wanted = hash.clone();
            let found = self.on_core(move |core| core.locate_asset(&wanted)).await;
            // A file that has gone missing here can't be sent, but the rest can.
            let Ok((asset, path)) = found else { continue };
            match self.remote.upload(person, &hash, &asset.mime, &path).await {
                Ok(()) => {
                    self.on_core(move |core| sync::file_uploaded(&core.conn(), &hash))
                        .await?;
                }
                Err(Error::TooLarge) => {
                    files.too_large.insert(hash);
                }
                Err(e) => return Err(e),
            }
            self.send_changes().await?;
        }
        if !files.tidied {
            self.tidy().await?;
            files.tidied = true;
        }
        Ok(())
    }

    async fn fetch_changes(&self) -> Result<(), Error> {
        let (mut cursor, starter) = self
            .on_core(|core| {
                core.with_clock(|conn, _| {
                    let cursor = sync::cursor(conn)?;
                    // Only a device's first look can find it has an unneeded notebook.
                    let starter = match cursor {
                        0 => sync::untouched_starter(conn)?,
                        _ => None,
                    };
                    Ok((cursor, starter))
                })
            })
            .await?;
        let mut changes = Changes::default();
        loop {
            let batch = self.remote.pull(cursor).await?;
            let more = batch.more && batch.cursor > cursor;
            cursor = batch.cursor;
            let new = self
                .on_core(move |core| {
                    core.with_clock(|conn, clock| sync::incoming(conn, clock, batch))
                })
                .await?;
            changes.add(new);
            if !more {
                break;
            }
        }
        if let Some(id) = starter {
            changes.tree |= self
                .on_core(move |core| core.with_clock(|conn, _| sync::drop_starter(conn, &id)))
                .await?;
        }
        if !changes.is_empty() {
            let _ = self.events.send(Event::Changed(changes));
        }
        Ok(())
    }

    async fn send_changes(&self) -> Result<(), Error> {
        loop {
            let batch = self
                .on_core(|core| core.with_clock(|conn, clock| sync::outgoing(conn, clock.device())))
                .await?;
            if batch.is_empty() {
                return Ok(());
            }
            self.remote.push(&batch).await?;
            self.on_core(move |core| core.with_clock(|conn, _| sync::sent(conn, batch)))
                .await?;
        }
    }

    /// Folds pages that have piled up many changes online, so a new device has less to
    /// fetch. This device has read everything up to its cursor, so nothing is lost.
    async fn tidy(&self) -> Result<(), Error> {
        for page_id in self.remote.crowded().await? {
            let (cursor, whole) = self
                .on_core(move |core| {
                    core.with_clock(|conn, clock| {
                        Ok((
                            sync::cursor(conn)?,
                            sync::whole_page(conn, clock.device(), &page_id)?,
                        ))
                    })
                })
                .await?;
            if let Some(whole) = whole {
                self.remote.compact(cursor, &whole).await?;
            }
        }
        Ok(())
    }

    /// Where a known file is on disk, after fetching it if it only exists online so far.
    pub async fn file(&self, hash: &str) -> Result<PathBuf, Error> {
        let wanted = hash.to_string();
        let (account, path) = self
            .on_core(move |core| {
                let conn = core.conn();
                let asset = assets::get(&conn, &wanted)?;
                let path = assets::path_for(&core.asset_folder(), &asset.hash);
                Ok((sync::account(&conn)?, path))
            })
            .await?;
        if path.exists() {
            return Ok(path);
        }
        let (person, _) = account.ok_or(Error::SignedOut)?;
        let turn = lock(&self.fetching).entry(hash.into()).or_default().clone();
        let _turn = turn.lock().await;
        let result = match path.exists() {
            true => Ok(()),
            false => self.remote.download(&person, hash, &path).await,
        };
        lock(&self.fetching).remove(hash);
        result.map(|()| path)
    }
}
