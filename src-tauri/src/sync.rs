use std::sync::Arc;

use inkflow_core::Core;
use inkflow_sync::{Error, Event, Project, Status, Sync};
use tauri::ipc::Channel;
use tauri::State;
use tokio::sync::broadcast::error::RecvError;

use crate::ai::SystemKeys;

/// `None` in a build that has no server to sync with.
pub type SharedSync = Option<Arc<Sync>>;

pub fn start(core: Arc<Core>) -> SharedSync {
    let project = Project::configured()?;
    let sync = Arc::new(Sync::new(
        core,
        project,
        Box::new(SystemKeys("sync-session")),
    ));
    let running = sync.clone();
    tauri::async_runtime::spawn(async move { running.run().await });
    Some(sync)
}

/// How sync is doing, or null if this build can't sync.
#[tauri::command]
pub fn sync_status(sync: State<'_, SharedSync>) -> Option<Status> {
    sync.as_ref().map(|sync| sync.status())
}

/// Reports every change of status and everything that arrives.
#[tauri::command]
pub fn sync_watch(sync: State<'_, SharedSync>, on_event: Channel<Event>) {
    let Some(sync) = sync.inner().clone() else {
        return;
    };
    let mut events = sync.events();
    tauri::async_runtime::spawn(async move {
        loop {
            match events.recv().await {
                Ok(event) => {
                    if on_event.send(event).is_err() {
                        break;
                    }
                }
                Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => break,
            }
        }
    });
}

#[tauri::command]
pub async fn sync_send_mail(sync: State<'_, SharedSync>, email: String) -> Result<(), Error> {
    match sync.inner() {
        Some(sync) => sync.send_mail(&email).await,
        None => Ok(()),
    }
}

#[tauri::command]
pub async fn sync_sign_in(
    sync: State<'_, SharedSync>,
    email: String,
    code: String,
) -> Result<(), Error> {
    match sync.inner() {
        Some(sync) => sync.sign_in(&email, &code).await,
        None => Ok(()),
    }
}

#[tauri::command]
pub async fn sync_sign_out(sync: State<'_, SharedSync>) -> Result<(), Error> {
    match sync.inner() {
        Some(sync) => sync.sign_out().await,
        None => Ok(()),
    }
}

/// Syncs soon instead of at the next regular time.
#[tauri::command]
pub fn sync_nudge(sync: State<'_, SharedSync>) {
    if let Some(sync) = sync.as_ref() {
        sync.nudge();
    }
}
