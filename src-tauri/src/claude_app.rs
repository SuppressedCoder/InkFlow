//! Connects the Claude app on this computer to the library.

use inkflow_core::Error;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::SharedCore;

const ICON: &[u8] = include_bytes!("../icons/icon.png");

/// Opens a connector file in the Claude app, which asks the person before adding it.
#[tauri::command]
pub async fn connect_claude_app(app: AppHandle, core: State<'_, SharedCore>) -> Result<(), Error> {
    // An AppImage runs from a temporary folder, so its own file is the one to start.
    let program = match std::env::var_os("APPIMAGE") {
        Some(path) => path.into(),
        None => std::env::current_exe()?,
    };
    let file = inkflow_mcp::extension::pack(&program, core.root(), ICON)
        .map_err(|e| Error::Invalid(format!("The connector couldn't be made: {e}")))?;
    let folder = app
        .path()
        .app_cache_dir()
        .map_err(|e| Error::Invalid(e.to_string()))?;
    std::fs::create_dir_all(&folder)?;
    let path = folder.join("InkFlow.mcpb");
    std::fs::write(&path, file)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|_| {
            Error::Invalid(
                "The Claude app didn't open. Install it on this computer, then try again.".into(),
            )
        })
}
