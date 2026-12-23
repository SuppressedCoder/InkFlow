//! Sync on a computer: files in a folder, and a page of its own for the link from the mail.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use inkflow_core::sync;
use inkflow_core::{assets, Core};
use tokio::sync::Mutex;
use tokio::task::JoinHandle;

use crate::{link, lock, Error, Sync};

/// How often to look for changes from other devices.
const EVERY: Duration = Duration::from_secs(30);
/// Waits for a pause in writing before sending.
const SETTLE: Duration = Duration::from_secs(2);
const LONGEST_WAIT: Duration = Duration::from_secs(300);
/// Where the link from the mail leads. The project allows this address and no other.
const LINK_PORT: u16 = 14417;

pub struct Place {
    /// The task that waits for the link from the mail to be opened.
    waiting: StdMutex<Option<JoinHandle<()>>>,
    link_port: u16,
    /// Files being fetched, so that a page asking twice waits for one download.
    fetching: StdMutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl Default for Place {
    fn default() -> Self {
        Self {
            waiting: StdMutex::default(),
            link_port: LINK_PORT,
            fetching: StdMutex::default(),
        }
    }
}

impl Sync {
    /// Listens for the link somewhere else, so that tests can run at the same time.
    pub fn with_link_port(mut self, port: u16) -> Self {
        self.place.link_port = port;
        self
    }

    /// Runs database work off the async threads, because it can take a while.
    pub(crate) async fn on_core<T: Send + 'static>(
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
        let secret = crate::secret();
        // Without the port the code still works, so this is no reason to give up.
        let waiting = link::Waiting::start(self.place.link_port).await;
        let back = format!("http://127.0.0.1:{}/", self.place.link_port);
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
        *lock(&self.place.waiting) = Some(task);
        Ok(())
    }

    pub(crate) async fn stop_waiting(&self) {
        let task = lock(&self.place.waiting).take();
        if let Some(task) = task {
            task.abort();
            // The port is free only once the task is gone.
            let _ = task.await;
        }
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

    /// Uploads a file. False if it isn't here.
    pub(crate) async fn send_file(&self, person: &str, hash: &str) -> Result<bool, Error> {
        let wanted = hash.to_string();
        let found = self.on_core(move |core| core.locate_asset(&wanted)).await;
        let Ok((asset, path)) = found else {
            return Ok(false);
        };
        let sent = self.remote.upload(person, hash, &asset.mime, &path).await;
        sent.map(|()| true)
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
        let turn = lock(&self.place.fetching)
            .entry(hash.into())
            .or_default()
            .clone();
        let _turn = turn.lock().await;
        let result = match path.exists() {
            true => Ok(()),
            false => self.remote.download(&person, hash, &path).await,
        };
        lock(&self.place.fetching).remove(hash);
        result.map(|()| path)
    }
}
