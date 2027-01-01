use std::sync::Arc;

use inkflow_ai::{
    Ai, Ask, CardDraft, Error, Event, HandMath, HandText, KeyStore, Make, OnWork, Practice,
    QuizDraft,
};
use inkflow_core::{exam, Core};
use tauri::ipc::Channel;
use tauri::State;

type SharedAi = Arc<Ai>;

/// One secret in Windows Credential Manager, macOS Keychain, or the Secret Service on Linux.
pub struct SystemKeys(pub &'static str);

impl SystemKeys {
    fn entry(&self) -> Result<keyring::Entry, String> {
        keyring::Entry::new("InkFlow", self.0).map_err(|e| e.to_string())
    }
}

impl KeyStore for SystemKeys {
    fn load(&self) -> Result<Option<String>, String> {
        match self.entry()?.get_password() {
            Ok(key) => Ok(Some(key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn save(&self, key: Option<&str>) -> Result<(), String> {
        let entry = self.entry()?;
        let result = match key {
            Some(key) => entry.set_password(key),
            None => entry.delete_credential(),
        };
        match result {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

pub fn start(core: Arc<Core>) -> SharedAi {
    Arc::new(Ai::new(core, Box::new(SystemKeys("claude-api-key"))))
}

#[tauri::command]
pub async fn ai_ask(
    ai: State<'_, SharedAi>,
    ask: Ask,
    on_event: Channel<Event>,
) -> Result<(), Error> {
    let ai = ai.inner().clone();
    // A closed window only means nobody is listening; the answer is stored either way.
    ai.ask(ask, move |event| drop(on_event.send(event))).await
}

#[tauri::command]
pub async fn ai_make_cards(ai: State<'_, SharedAi>, make: Make) -> Result<Vec<CardDraft>, Error> {
    ai.make_cards(make).await
}

#[tauri::command]
pub async fn ai_make_quiz(ai: State<'_, SharedAi>, make: Make) -> Result<QuizDraft, Error> {
    ai.make_quiz(make).await
}

#[tauri::command]
pub async fn ai_read_math(ai: State<'_, SharedAi>, make: Make) -> Result<HandMath, Error> {
    ai.read_math(make).await
}

#[tauri::command]
pub async fn ai_read_text(ai: State<'_, SharedAi>, make: Make) -> Result<HandText, Error> {
    ai.read_text(make).await
}

#[tauri::command]
pub async fn ai_make_practice(ai: State<'_, SharedAi>, make: Practice) -> Result<exam::Set, Error> {
    ai.make_practice(make).await
}

#[tauri::command]
pub async fn ai_check_work(ai: State<'_, SharedAi>, make: OnWork) -> Result<exam::Marks, Error> {
    ai.check_work(make).await
}

#[tauri::command]
pub async fn ai_tidy_work(ai: State<'_, SharedAi>, make: OnWork) -> Result<exam::Tidied, Error> {
    ai.tidy_work(make).await
}

#[tauri::command]
pub fn ai_stop(ai: State<'_, SharedAi>, page: String) {
    ai.stop(&page);
}

#[tauri::command]
pub async fn ai_has_key(ai: State<'_, SharedAi>) -> Result<bool, Error> {
    let ai = ai.inner().clone();
    tauri::async_runtime::spawn_blocking(move || ai.has_key())
        .await
        .map_err(|e| Error::new("ai_key", e.to_string()))?
}

/// Checks and stores an API key. It is never sent back to the UI.
#[tauri::command]
pub async fn ai_set_key(ai: State<'_, SharedAi>, key: Option<String>) -> Result<(), Error> {
    ai.set_key(key).await
}
