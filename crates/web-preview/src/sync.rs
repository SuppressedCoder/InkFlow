//! Sync for the web app. The page says when, and `src/lib/web/sync.ts` calls this.

use std::future::Future;
use std::pin::Pin;
use std::rc::Rc;
use std::sync::Arc;

use inkflow_core::KeyStore;
use inkflow_sync::{Error, Event, Project, Shelf, Sync};
use js_sys::{Function, Promise, Uint8Array};
use serde_json::json;
use tokio::sync::{broadcast, Mutex};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;

use crate::Preview;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = localStorage, js_name = getItem, catch)]
    fn get_item(name: &str) -> Result<Option<String>, JsValue>;
    #[wasm_bindgen(js_namespace = localStorage, js_name = setItem, catch)]
    fn set_item(name: &str, value: &str) -> Result<(), JsValue>;
    #[wasm_bindgen(js_namespace = localStorage, js_name = removeItem, catch)]
    fn remove_item(name: &str) -> Result<(), JsValue>;
}

/// Keeps this browser signed in. Only pages of InkFlow's own address can read it.
struct BrowserKeys;
const SIGNED_IN: &str = "inkflow.session";

impl KeyStore for BrowserKeys {
    fn load(&self) -> Result<Option<String>, String> {
        get_item(SIGNED_IN).map_err(|e| format!("{e:?}"))
    }

    fn save(&self, key: Option<&str>) -> Result<(), String> {
        match key {
            Some(key) => set_item(SIGNED_IN, key),
            None => remove_item(SIGNED_IN),
        }
        .map_err(|e| format!("{e:?}"))
    }
}

/// Files that the page keeps. The function takes a hash and promises bytes, or nothing.
struct PageShelf(Function);

impl Shelf for PageShelf {
    fn read(&self, hash: &str) -> Pin<Box<dyn Future<Output = Option<Vec<u8>>>>> {
        let promise = self.0.call1(&JsValue::NULL, &hash.into());
        Box::pin(async move {
            let data = JsFuture::from(Promise::from(promise.ok()?)).await.ok()?;
            data.dyn_ref::<Uint8Array>().map(Uint8Array::to_vec)
        })
    }
}

#[wasm_bindgen]
pub struct WebSync {
    sync: Arc<Sync>,
    events: Mutex<broadcast::Receiver<Event>>,
}

fn answer<T: serde::Serialize>(result: Result<T, Error>) -> Result<String, String> {
    match result {
        Ok(value) => Ok(json!(value).to_string()),
        Err(e) => Err(json!(e).to_string()),
    }
}

#[wasm_bindgen]
impl Preview {
    /// Nothing until InkFlow has a project to sync with. Tests name one with `url`.
    pub fn sync(&self, read: Function, url: Option<String>) -> Option<WebSync> {
        let project = match url {
            Some(url) => Project {
                url,
                key: String::new(),
            },
            None => Project::configured()?,
        };
        let sync = Sync::new(self.0.clone(), project, Box::new(BrowserKeys));
        let sync = Arc::new(sync.with_shelf(Rc::new(PageShelf(read))));
        let events = Mutex::new(sync.events());
        Some(WebSync { sync, events })
    }
}

#[wasm_bindgen]
impl WebSync {
    pub fn status(&self) -> String {
        json!(self.sync.status()).to_string()
    }

    /// Mails a link to `back` and gives the secret that the link needs.
    pub async fn send_mail(&self, email: String, back: String) -> Result<String, String> {
        answer(self.sync.send_mail(&email, &back).await)
    }

    pub async fn follow_link(
        &self,
        email: String,
        code: String,
        secret: String,
    ) -> Result<String, String> {
        answer(self.sync.follow_link(&email, &code, &secret).await)
    }

    pub async fn sign_in(&self, email: String, code: String) -> Result<String, String> {
        answer(self.sync.sign_in(&email, &code).await)
    }

    pub async fn sign_out(&self) -> Result<String, String> {
        answer(self.sync.sign_out().await)
    }

    /// One round. What went wrong is in the status.
    pub async fn round(&self) -> bool {
        self.sync.sync_now().await.is_ok()
    }

    /// A file that is only online so far.
    pub async fn file(&self, hash: String) -> Result<Vec<u8>, String> {
        let file = self.sync.file(&hash).await;
        file.map_err(|e| json!(e).to_string())
    }

    /// Waits for something to tell the page.
    pub async fn event(&self) -> Option<String> {
        let mut events = self.events.lock().await;
        loop {
            match events.recv().await {
                Ok(event) => return Some(json!(event).to_string()),
                Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(broadcast::error::RecvError::Closed) => return None,
            }
        }
    }
}
