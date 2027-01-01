//! Development only. Never shipped: the desktop app talks to the core over Tauri IPC.
//!
//! Usage: `dev-bridge <library folder> [port]`, or `dev-bridge mcp <library folder>` for the
//! connector to the Claude app.

use std::convert::Infallible;
use std::sync::{Arc, Mutex};

use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use inkflow_ai::{
    Ai, Ask, CardDraft, HandMath, HandText, KeyStore, Make, OnWork, Practice, QuizDraft,
};
use inkflow_core::{assets, exam, Core, Error, Request};
use inkflow_sync::{Project, Sync};
use serde_json::json;
use tokio_stream::wrappers::UnboundedReceiverStream;
use tower_http::cors::CorsLayer;

struct Failure(Error);

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        (StatusCode::UNPROCESSABLE_ENTITY, Json(self.0)).into_response()
    }
}

impl From<Error> for Failure {
    fn from(e: Error) -> Self {
        Failure(e)
    }
}

type SharedSync = Option<Arc<Sync>>;

async fn invoke(
    State(core): State<Arc<Core>>,
    Extension(sync): Extension<SharedSync>,
    Json(request): Json<Request>,
) -> Result<Json<serde_json::Value>, Failure> {
    let changes = request.is_change();
    let done = core.handle(request)?;
    if let Some(sync) = sync.filter(|_| changes) {
        sync.nudge();
    }
    Ok(Json(done))
}

/// The same commands as `src-tauri/src/sync.rs`, by name.
async fn sync_command(
    Extension(sync): Extension<SharedSync>,
    Path(name): Path<String>,
    Json(args): Json<serde_json::Value>,
) -> Response {
    let Some(sync) = sync else {
        return Json(json!(null)).into_response();
    };
    let text = |key: &str| args[key].as_str().unwrap_or_default().to_string();
    let done = match name.as_str() {
        "status" => return Json(json!(sync.status())).into_response(),
        "watch" => {
            let mut events = sync.events();
            let (send, receive) = tokio::sync::mpsc::unbounded_channel();
            tokio::spawn(async move {
                while let Ok(event) = events.recv().await {
                    let line = format!("{}\n", json!(event));
                    if send.send(Ok::<_, Infallible>(line)).is_err() {
                        break;
                    }
                }
            });
            return Body::from_stream(UnboundedReceiverStream::new(receive)).into_response();
        }
        "send_mail" => sync.send_mail(&text("email")).await,
        "sign_in" => sync.sign_in(&text("email"), &text("code")).await,
        "sign_out" => sync.sign_out().await,
        _ => {
            sync.nudge();
            Ok(())
        }
    };
    match done {
        Ok(()) => Json(json!(null)).into_response(),
        Err(e) => (StatusCode::UNPROCESSABLE_ENTITY, Json(e)).into_response(),
    }
}

#[derive(serde::Deserialize)]
struct Upload {
    name: String,
    mime: String,
}

async fn upload(
    State(core): State<Arc<Core>>,
    Query(meta): Query<Upload>,
    body: Bytes,
) -> Result<Json<assets::Asset>, Failure> {
    Ok(Json(core.import_asset(&meta.name, &meta.mime, &body)?))
}

async fn asset(
    State(core): State<Arc<Core>>,
    Extension(sync): Extension<SharedSync>,
    Path(hash): Path<String>,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    if let (Err(_), Some(sync)) = (core.locate_asset(&hash), sync) {
        let _ = sync.file(&hash).await;
    }
    let (asset, path) = core.locate_asset(&hash)?;
    let range = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    let slice = assets::read(&asset, &path, range)?;
    let mut response = slice.data.into_response();
    let out = response.headers_mut();
    if let Ok(mime) = HeaderValue::from_str(&slice.mime) {
        out.insert(header::CONTENT_TYPE, mime);
    }
    out.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    if let Some((first, last)) = slice.range {
        let value = format!("bytes {first}-{last}/{}", slice.total);
        if let Ok(value) = HeaderValue::from_str(&value) {
            out.insert(header::CONTENT_RANGE, value);
        }
        *response.status_mut() = StatusCode::PARTIAL_CONTENT;
    }
    Ok(response)
}

/// Forgets the key when the bridge stops, so development never touches a real one.
#[derive(Default)]
struct MemoryKeys(Mutex<Option<String>>);

impl KeyStore for MemoryKeys {
    fn load(&self) -> Result<Option<String>, String> {
        Ok(self.0.lock().map_err(|e| e.to_string())?.clone())
    }
    fn save(&self, key: Option<&str>) -> Result<(), String> {
        *self.0.lock().map_err(|e| e.to_string())? = key.map(Into::into);
        Ok(())
    }
}

struct AiFailure(inkflow_ai::Error);

impl IntoResponse for AiFailure {
    fn into_response(self) -> Response {
        (StatusCode::UNPROCESSABLE_ENTITY, Json(self.0)).into_response()
    }
}

/// One JSON event per line, then `{"error": …}` if the question failed.
async fn ai_ask(State(ai): State<Arc<Ai>>, Json(ask): Json<Ask>) -> Response {
    let (send, receive) = tokio::sync::mpsc::unbounded_channel::<Result<String, Infallible>>();
    tokio::spawn(async move {
        let line = |value: serde_json::Value| {
            let _ = send.send(Ok(format!("{value}\n")));
        };
        if let Err(error) = ai.ask(ask, |event| line(json!(event))).await {
            line(json!({ "error": error }));
        }
    });
    Body::from_stream(UnboundedReceiverStream::new(receive)).into_response()
}

async fn ai_make_cards(
    State(ai): State<Arc<Ai>>,
    Json(make): Json<Make>,
) -> Result<Json<Vec<CardDraft>>, AiFailure> {
    ai.make_cards(make).await.map(Json).map_err(AiFailure)
}

async fn ai_make_quiz(
    State(ai): State<Arc<Ai>>,
    Json(make): Json<Make>,
) -> Result<Json<QuizDraft>, AiFailure> {
    ai.make_quiz(make).await.map(Json).map_err(AiFailure)
}

async fn ai_read_math(
    State(ai): State<Arc<Ai>>,
    Json(make): Json<Make>,
) -> Result<Json<HandMath>, AiFailure> {
    ai.read_math(make).await.map(Json).map_err(AiFailure)
}

async fn ai_read_text(
    State(ai): State<Arc<Ai>>,
    Json(make): Json<Make>,
) -> Result<Json<HandText>, AiFailure> {
    ai.read_text(make).await.map(Json).map_err(AiFailure)
}

async fn ai_make_practice(
    State(ai): State<Arc<Ai>>,
    Json(make): Json<Practice>,
) -> Result<Json<exam::Set>, AiFailure> {
    ai.make_practice(make).await.map(Json).map_err(AiFailure)
}

async fn ai_check_work(
    State(ai): State<Arc<Ai>>,
    Json(make): Json<OnWork>,
) -> Result<Json<exam::Marks>, AiFailure> {
    ai.check_work(make).await.map(Json).map_err(AiFailure)
}

async fn ai_tidy_work(
    State(ai): State<Arc<Ai>>,
    Json(make): Json<OnWork>,
) -> Result<Json<exam::Tidied>, AiFailure> {
    ai.tidy_work(make).await.map(Json).map_err(AiFailure)
}

async fn ai_stop(State(ai): State<Arc<Ai>>, Json(page): Json<String>) -> Json<()> {
    ai.stop(&page);
    Json(())
}

async fn ai_has_key(State(ai): State<Arc<Ai>>) -> Result<Json<bool>, AiFailure> {
    ai.has_key().map(Json).map_err(AiFailure)
}

async fn ai_set_key(
    State(ai): State<Arc<Ai>>,
    Json(key): Json<Option<String>>,
) -> Result<Json<()>, AiFailure> {
    ai.set_key(key).await.map(Json).map_err(AiFailure)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let root = args.next().unwrap_or_else(|| ".dev-data".into());
    if root == "mcp" {
        return inkflow_mcp::run(args.next().unwrap_or_default().as_ref());
    }
    let port: u16 = args.next().map_or(Ok(4317), |p| p.parse())?;
    serve(root, port)
}

#[tokio::main]
async fn serve(root: String, port: u16) -> Result<(), Box<dyn std::error::Error>> {
    let core = Arc::new(Core::open(&root)?);
    let sync = Project::configured().map(|project| {
        Arc::new(Sync::new(
            core.clone(),
            project,
            Box::<MemoryKeys>::default(),
        ))
    });
    if let Some(sync) = sync.clone() {
        tokio::spawn(async move { sync.run().await });
    }
    let ai = Ai::new(core.clone(), Box::<MemoryKeys>::default())
        .with_base_url(std::env::var("INKFLOW_CLAUDE_URL").ok());
    let ai_routes = Router::new()
        .route("/ai/ask", post(ai_ask))
        .route("/ai/stop", post(ai_stop))
        .route("/ai/make_cards", post(ai_make_cards))
        .route("/ai/make_quiz", post(ai_make_quiz))
        .route("/ai/read_math", post(ai_read_math))
        .route("/ai/read_text", post(ai_read_text))
        .route("/ai/make_practice", post(ai_make_practice))
        .route("/ai/check_work", post(ai_check_work))
        .route("/ai/tidy_work", post(ai_tidy_work))
        .route("/ai/has_key", post(ai_has_key))
        .route("/ai/set_key", post(ai_set_key))
        .with_state(Arc::new(ai));
    let app = Router::new()
        .route("/invoke", post(invoke))
        .route("/asset", post(upload))
        .route("/asset/{hash}", get(asset))
        // Only the desktop app has a reader of its own. Tests put one here.
        .route("/handwriting/on", post(|| async { Json(false) }))
        .route("/sync/{name}", post(sync_command))
        .with_state(core)
        .merge(ai_routes)
        .layer(Extension(sync))
        .layer(DefaultBodyLimit::max(1 << 30))
        .layer(CorsLayer::permissive().expose_headers([
            header::CONTENT_RANGE,
            header::ACCEPT_RANGES,
            header::CONTENT_LENGTH,
        ]));
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    println!("Library {root} is served on http://127.0.0.1:{port}");
    axum::serve(listener, app).await?;
    Ok(())
}
