//! Development only. Never shipped: the desktop app talks to the core over Tauri IPC.
//!
//! Usage: `dev-bridge <library folder> [port]`

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use inkflow_core::{assets, Core, Error, Request};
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

async fn invoke(
    State(core): State<Arc<Core>>,
    Json(request): Json<Request>,
) -> Result<Json<serde_json::Value>, Failure> {
    Ok(Json(core.handle(request)?))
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
    Path(hash): Path<String>,
    headers: HeaderMap,
) -> Result<Response, Failure> {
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

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let root = args.next().unwrap_or_else(|| ".dev-data".into());
    let port: u16 = args.next().map_or(Ok(4317), |p| p.parse())?;
    let core = Arc::new(Core::open(&root)?);
    let app = Router::new()
        .route("/invoke", post(invoke))
        .route("/asset", post(upload))
        .route("/asset/{hash}", get(asset))
        .layer(DefaultBodyLimit::max(1 << 30))
        .layer(CorsLayer::permissive().expose_headers([
            header::CONTENT_RANGE,
            header::ACCEPT_RANGES,
            header::CONTENT_LENGTH,
        ]))
        .with_state(core);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    println!("Library {root} is served on http://127.0.0.1:{port}");
    axum::serve(listener, app).await?;
    Ok(())
}
