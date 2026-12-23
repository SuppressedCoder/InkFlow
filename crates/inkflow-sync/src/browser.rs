//! Sync in a browser tab. The page keeps the files and decides when to sync, because it
//! knows when it is in sight.

use std::future::Future;
use std::pin::Pin;
use std::rc::Rc;

use inkflow_core::sync;
use inkflow_core::{assets, Core};

use crate::{Error, Sync};

/// Reads a file that the page keeps, by hash.
pub trait Shelf {
    fn read(&self, hash: &str) -> Pin<Box<dyn Future<Output = Option<Vec<u8>>>>>;
}

#[derive(Default)]
pub struct Place {
    shelf: Option<Rc<dyn Shelf>>,
}

impl Sync {
    pub fn with_shelf(mut self, shelf: Rc<dyn Shelf>) -> Self {
        self.place.shelf = Some(shelf);
        self
    }

    pub(crate) async fn on_core<T: 'static>(
        &self,
        work: impl FnOnce(&Core) -> inkflow_core::Result<T> + 'static,
    ) -> Result<T, Error> {
        work(&self.core).map_err(Error::from)
    }

    /// Mails a way to sign in, with a link that leads to `back`. Gives the secret that the
    /// link needs, which the page keeps until then.
    pub async fn send_mail(&self, email: &str, back: &str) -> Result<String, Error> {
        let email = email.trim();
        if !email.contains('@') {
            return Err(Error::Server("That isn't an email address.".into()));
        }
        let secret = crate::secret();
        self.remote.send_mail(email, &secret, back).await?;
        Ok(secret)
    }

    pub(crate) async fn stop_waiting(&self) {}

    /// Uploads a file. False if it isn't here.
    pub(crate) async fn send_file(&self, person: &str, hash: &str) -> Result<bool, Error> {
        let asset = assets::get(&self.core.conn(), hash)?;
        let data = match &self.place.shelf {
            Some(shelf) => shelf.read(hash).await,
            None => None,
        };
        let Some(data) = data else { return Ok(false) };
        let sent = self.remote.upload(person, hash, &asset.mime, data).await;
        sent.map(|()| true)
    }

    /// Fetches a known file that only exists online so far.
    pub async fn file(&self, hash: &str) -> Result<Vec<u8>, Error> {
        let account = {
            let conn = self.core.conn();
            assets::get(&conn, hash)?;
            sync::account(&conn)?
        };
        let (person, _) = account.ok_or(Error::SignedOut)?;
        self.remote.download(&person, hash).await
    }
}
