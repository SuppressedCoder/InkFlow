//! Fetches new versions in the background and installs them when asked.
//!
//! Only release builds are configured for this (see `tauri.release.conf.json`), so a
//! build made from source never replaces itself.

use std::path::PathBuf;

use inkflow_core::Error;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

/// The new version waiting to be installed. Its package stays on disk, because an
/// installer in memory would outweigh the rest of the app.
#[derive(Default)]
pub struct Waiting(Mutex<Option<(Update, PathBuf)>>);

pub fn configured(app: &AppHandle) -> bool {
    app.config().plugins.0.contains_key("updater")
}

pub fn start(app: &AppHandle) -> tauri::Result<()> {
    app.manage(Waiting::default());
    if configured(app) {
        app.plugin(tauri_plugin_updater::Builder::new().build())?;
    }
    Ok(())
}

#[tauri::command]
pub fn update_on(app: AppHandle) -> bool {
    configured(&app)
}

/// Downloads the newest version if there is one, and says which version is ready.
#[tauri::command]
pub async fn update_fetch(
    app: AppHandle,
    waiting: State<'_, Waiting>,
) -> Result<Option<String>, Error> {
    // Held throughout, so two checks can't download the same package.
    let mut waiting = waiting.0.lock().await;
    let offline = |e: tauri_plugin_updater::Error| {
        eprintln!("The update check failed: {e}");
        Error::Invalid(
            "InkFlow couldn’t check for updates. Check your connection and try again.".into(),
        )
    };
    let found = app
        .updater()
        .map_err(offline)?
        .check()
        .await
        .map_err(offline)?;
    let Some(update) = found else {
        return Ok(waiting.as_ref().map(|(u, _)| u.version.clone()));
    };
    let version = update.version.clone();
    if waiting.as_ref().is_some_and(|(u, _)| u.version == version) {
        return Ok(Some(version));
    }
    let package = update.download(|_, _| {}, || {}).await.map_err(offline)?;
    let folder = app
        .path()
        .app_cache_dir()
        .map_err(|e| Error::Invalid(e.to_string()))?;
    let path = folder.join("update");
    tokio::fs::create_dir_all(&folder).await?;
    tokio::fs::write(&path, package).await?;
    *waiting = Some((update, path));
    Ok(Some(version))
}

/// Replaces the app with the waiting version and starts it again.
#[tauri::command]
pub async fn update_install(app: AppHandle, waiting: State<'_, Waiting>) -> Result<(), Error> {
    let mut waiting = waiting.0.lock().await;
    let Some((update, path)) = waiting.take() else {
        return Err(Error::Invalid("There is no update to install.".into()));
    };
    let package = tokio::fs::read(&path).await?;
    // The signature is checked again here. On Windows this ends the app, and the
    // installer starts the new one.
    let installed = tauri::async_runtime::spawn_blocking(move || update.install(package))
        .await
        .map_err(|e| Error::Invalid(e.to_string()))?;
    let _ = tokio::fs::remove_file(&path).await;
    installed.map_err(|e| Error::Invalid(format!("InkFlow couldn’t install the update: {e}")))?;
    app.restart();
}
