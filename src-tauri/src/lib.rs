mod ai;
mod claude_app;
mod handwriting;
mod refresh;
mod sync;
mod update;

use std::sync::Arc;

use inkflow_core::{assets, backup, settings, Core, Error, Request};
use tauri::http::{header, Response, StatusCode};
use tauri::ipc::{InvokeBody, Request as IpcRequest};
use tauri::window::Color;
use tauri::{Manager, State, Theme};

type SharedCore = Arc<Core>;

/// Every structured call from the UI. Runs off the main thread so that a slow query
/// can't hold up the pen.
#[tauri::command]
async fn invoke_core(
    core: State<'_, SharedCore>,
    sync: State<'_, sync::SharedSync>,
    request: Request,
) -> Result<serde_json::Value, Error> {
    let core = core.inner().clone();
    let changes = request.is_change();
    let done = blocking(move || core.handle(request)).await;
    if let Some(sync) = sync.as_ref().filter(|_| changes && done.is_ok()) {
        sync.nudge();
    }
    done
}

/// Imports a file whose bytes are the request body. The name and type come as headers.
#[tauri::command]
async fn import_asset(
    core: State<'_, SharedCore>,
    request: IpcRequest<'_>,
) -> Result<assets::Asset, Error> {
    let field = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_string()
    };
    let name = percent_decode(&field("x-name"));
    let mime = field("x-mime");
    let InvokeBody::Raw(data) = request.body() else {
        return Err(Error::Invalid("The file arrived empty.".into()));
    };
    let data = data.clone();
    let core = core.inner().clone();
    blocking(move || core.import_asset(&name, &mime, &data)).await
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| Error::Invalid(format!("InkFlow stopped in the middle of a task: {e}")))?
}

/// Header values are ASCII, so the UI percent-encodes file names.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%')
            .then(|| text.get(i + 1..i + 3))
            .flatten()
            .and_then(|h| u8::from_str_radix(h, 16).ok());
        match hex {
            Some(byte) => {
                out.push(byte);
                i += 3;
            }
            None => {
                out.push(bytes[i]);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Answers `inkflow://localhost/<hash>` with the file of that name.
fn serve_asset(
    core: &Core,
    sync: &sync::SharedSync,
    request: &tauri::http::Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    let hash = request.uri().path().trim_start_matches('/');
    let mut located = core.locate_asset(hash);
    // A file from another device is fetched when a page first shows it.
    if let (Err(_), Some(sync)) = (&located, sync) {
        if tauri::async_runtime::block_on(sync.file(hash)).is_ok() {
            located = core.locate_asset(hash);
        }
    }
    let found = located.and_then(|(asset, path)| assets::read(&asset, &path, range));
    let response = match found {
        Ok(slice) => {
            let mut builder = Response::builder()
                .header(header::CONTENT_TYPE, slice.mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, slice.data.len())
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(
                    header::ACCESS_CONTROL_EXPOSE_HEADERS,
                    "Content-Range, Accept-Ranges, Content-Length",
                )
                // The name is the hash of the content, so it can never change.
                .header(
                    header::CACHE_CONTROL,
                    "private, max-age=31536000, immutable",
                );
            if let Some((first, last)) = slice.range {
                builder = builder.status(StatusCode::PARTIAL_CONTENT).header(
                    header::CONTENT_RANGE,
                    format!("bytes {first}-{last}/{}", slice.total),
                );
            }
            builder.body(slice.data)
        }
        Err(_) => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Vec::new()),
    };
    response.unwrap_or_default()
}

/// The color of a page in the theme that will be shown, as in `src/app.css`. Until the window has
/// loaded, it is all there is to see, and the other theme would flash.
fn page_color(core: &Core, system: Theme) -> Color {
    let choice = settings::get(&core.conn(), "theme").ok().flatten();
    let dark = match choice.as_ref().and_then(|theme| theme.as_str()) {
        Some("dark") => true,
        Some("light") => false,
        _ => system == Theme::Dark,
    };
    if dark {
        Color(0x14, 0x17, 0x1e, 0xff)
    } else {
        Color(0xfd, 0xfc, 0xfa, 0xff)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let root = match std::env::var_os("INKFLOW_LIBRARY") {
                Some(path) => path.into(),
                None => app.path().app_data_dir()?,
            };
            let core = Arc::new(Core::open(root)?);
            if let Some(window) = app.get_webview_window("main") {
                let system = window.theme().unwrap_or(Theme::Light);
                let _ = window.set_background_color(Some(page_color(&core, system)));
            }
            app.manage(core.clone());
            app.manage(ai::start(core.clone()));
            app.manage(sync::start(core.clone()));
            update::start(app.handle())?;
            std::thread::spawn(move || {
                if let Err(e) = backup::run_daily(core.root()) {
                    eprintln!("The daily backup failed: {e}");
                }
            });
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("inkflow", |ctx, request, responder| {
            let core = ctx.app_handle().state::<SharedCore>().inner().clone();
            let sync = ctx.app_handle().state::<sync::SharedSync>().inner().clone();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(serve_asset(&core, &sync, &request));
            });
        })
        .invoke_handler(tauri::generate_handler![
            invoke_core,
            import_asset,
            ai::ai_ask,
            ai::ai_stop,
            ai::ai_make_cards,
            ai::ai_make_quiz,
            ai::ai_read_math,
            ai::ai_read_text,
            ai::ai_make_practice,
            ai::ai_check_work,
            ai::ai_tidy_work,
            ai::ai_has_key,
            ai::ai_set_key,
            claude_app::connect_claude_app,
            handwriting::handwriting_on,
            handwriting::handwriting_read,
            refresh::faster_screen,
            sync::sync_status,
            sync::sync_watch,
            sync::sync_send_mail,
            sync::sync_sign_in,
            sync::sync_sign_out,
            sync::sync_nudge,
            update::update_on,
            update::update_fetch,
            update::update_install
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("InkFlow couldn't start: {e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn file_names_survive_the_trip_through_a_header() {
        assert_eq!(percent_decode("Pr%C3%BCfung%201.pdf"), "Prüfung 1.pdf");
        assert_eq!(percent_decode("100% done%"), "100% done%");
    }
}
