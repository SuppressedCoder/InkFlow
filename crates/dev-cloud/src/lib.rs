//! Stands in for a Supabase project in tests. The database is a real Postgres with the
//! real migrations, so the rules about who may read what are tested as they will run.
//! Only sign-in and file storage are imitated.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio_postgres::{Client, NoTls};
use uuid::Uuid;

/// The code that signs anyone in.
pub const CODE: &str = "123456";
const SUPABASE: &str = include_str!("supabase.sql");
const MIGRATIONS: [&str; 1] = [include_str!(
    "../../../supabase/migrations/20261222000000_sync.sql"
)];

type Answer = Result<Json<Value>, (StatusCode, Json<Value>)>;

struct Inner {
    db: tokio::sync::Mutex<Client>,
    /// Who each token belongs to. A refresh token works once.
    access: Mutex<HashMap<String, Uuid>>,
    refresh: Mutex<HashMap<String, Uuid>>,
    files: Mutex<HashMap<String, Bytes>>,
    /// Mails sent, by address: the challenge and where the link leads.
    mails: Mutex<HashMap<String, (String, String)>>,
    offline: AtomicBool,
}

#[derive(Clone)]
pub struct Cloud {
    pub url: String,
    inner: Arc<Inner>,
}

fn refuse(status: StatusCode, message: impl ToString) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "message": message.to_string() })))
}

impl Cloud {
    /// Makes a new, empty project on the Postgres server at `server`, such as
    /// `host=/var/run/postgresql user=postgres`.
    pub async fn start(server: &str, port: u16) -> Result<Self, Box<dyn std::error::Error>> {
        let name = format!("inkflow_{}", Uuid::new_v4().simple());
        let (admin, connection) = tokio_postgres::connect(server, NoTls).await?;
        tokio::spawn(connection);
        admin
            .batch_execute(&format!("create database {name}"))
            .await?;
        let (db, connection) =
            tokio_postgres::connect(&format!("{server} dbname={name}"), NoTls).await?;
        tokio::spawn(connection);
        // Projects starting at the same time would create the shared roles twice.
        admin.batch_execute("select pg_advisory_lock(7)").await?;
        db.batch_execute(SUPABASE).await?;
        admin.batch_execute("select pg_advisory_unlock(7)").await?;
        for migration in MIGRATIONS {
            db.batch_execute(migration).await?;
        }
        let inner = Arc::new(Inner {
            db: tokio::sync::Mutex::new(db),
            access: Mutex::default(),
            refresh: Mutex::default(),
            files: Mutex::default(),
            mails: Mutex::default(),
            offline: AtomicBool::new(false),
        });
        let app = Router::new()
            .route("/auth/v1/otp", post(send_mail))
            .route("/auth/v1/verify", post(verify))
            .route("/auth/v1/token", post(token))
            .route("/auth/v1/logout", post(|| async { StatusCode::NO_CONTENT }))
            .route("/rest/v1/rpc/{name}", post(rpc))
            .route("/storage/v1/object/assets/{*path}", post(upload))
            .route(
                "/storage/v1/object/authenticated/assets/{*path}",
                get(download),
            )
            .layer(DefaultBodyLimit::max(1 << 30))
            .layer(axum::middleware::from_fn_with_state(inner.clone(), gate))
            // Pages of the web app come from another address, as with the real server.
            .layer(tower_http::cors::CorsLayer::very_permissive())
            .with_state(inner.clone());
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
        let url = format!("http://{}", listener.local_addr()?);
        tokio::spawn(async move { axum::serve(listener, app).await });
        Ok(Self { url, inner })
    }

    /// While offline, every request fails.
    pub fn set_offline(&self, offline: bool) {
        self.inner.offline.store(offline, Ordering::Relaxed);
    }

    /// Makes every access token expire, as each does after an hour.
    pub fn expire_tokens(&self) {
        lock(&self.inner.access).clear();
    }

    /// Where the link in the last mail to this address ends up.
    pub fn link(&self, email: &str) -> Option<String> {
        let mails = lock(&self.inner.mails);
        let (_, back) = mails.get(email)?;
        Some(format!("{back}?code={}", email.replace('@', "-")))
    }

    /// Runs a query as the owner of the project and gives the first value of the first row.
    pub async fn count(&self, sql: &str) -> i64 {
        let db = self.inner.db.lock().await;
        db.query_one(sql, &[]).await.map_or(-1, |row| row.get(0))
    }

    /// The id of the person with this email.
    pub async fn user(&self, email: &str) -> Uuid {
        let db = self.inner.db.lock().await;
        let sql = "select id from auth.users where email = $1";
        db.query_one(sql, &[&email])
            .await
            .map_or(Uuid::nil(), |row| row.get(0))
    }

    /// Runs a statement as one person would, and says whether it was allowed.
    pub async fn run_as(&self, user: Option<Uuid>, sql: &str) -> Result<u64, String> {
        let mut db = self.inner.db.lock().await;
        let tx = act_as(&mut db, user).await.map_err(|e| e.to_string())?;
        let done = tx.execute(sql, &[]).await.map_err(|e| describe(&e))?;
        tx.commit().await.map_err(|e| e.to_string())?;
        Ok(done)
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

fn describe(e: &tokio_postgres::Error) -> String {
    e.as_db_error()
        .map_or_else(|| e.to_string(), |db| db.message().to_string())
}

async fn gate(
    State(cloud): State<Arc<Inner>>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    if cloud.offline.load(Ordering::Relaxed) {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    next.run(request).await
}

/// Starts a transaction with the rights that a request from `user` has.
async fn act_as(
    db: &mut Client,
    user: Option<Uuid>,
) -> Result<tokio_postgres::Transaction<'_>, tokio_postgres::Error> {
    let tx = db.transaction().await?;
    let (role, claims) = match user {
        Some(id) => ("authenticated", json!({ "sub": id }).to_string()),
        None => ("anon", String::new()),
    };
    tx.execute(
        "select set_config('request.jwt.claims', $1, true)",
        &[&claims],
    )
    .await?;
    tx.batch_execute(&format!("set local role {role}")).await?;
    Ok(tx)
}

fn session(cloud: &Inner, user: Uuid, email: &str) -> Json<Value> {
    let (access, refresh) = (Uuid::new_v4().to_string(), Uuid::new_v4().to_string());
    lock(&cloud.access).insert(access.clone(), user);
    lock(&cloud.refresh).insert(refresh.clone(), user);
    Json(json!({
        "access_token": access,
        "refresh_token": refresh,
        "expires_in": 3600,
        "user": { "id": user, "email": email },
    }))
}

async fn send_mail(
    State(cloud): State<Arc<Inner>>,
    Query(query): Query<HashMap<String, String>>,
    Json(body): Json<Value>,
) -> Json<Value> {
    let text = |key: &str| body[key].as_str().unwrap_or_default().to_string();
    let back = query.get("redirect_to").cloned().unwrap_or_default();
    lock(&cloud.mails).insert(text("email"), (text("code_challenge"), back));
    Json(json!({}))
}

async fn verify(State(cloud): State<Arc<Inner>>, Json(body): Json<Value>) -> Answer {
    if body["token"] != CODE {
        return Err(refuse(
            StatusCode::FORBIDDEN,
            "Token has expired or is invalid",
        ));
    }
    sign_in(&cloud, body["email"].as_str().unwrap_or_default()).await
}

/// Whose mail the link came from, if the caller knows the secret behind its challenge.
fn follow_link(cloud: &Inner, body: &Value) -> Option<String> {
    let secret = body["code_verifier"].as_str()?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(secret));
    let mails = lock(&cloud.mails);
    let mut sent = mails.iter();
    let (email, _) = sent.find(|(email, (wanted, _))| {
        body["auth_code"] == email.replace('@', "-") && *wanted == challenge
    })?;
    Some(email.clone())
}

async fn sign_in(cloud: &Inner, email: &str) -> Answer {
    let row = cloud
        .db
        .lock()
        .await
        .query_one(
            "insert into auth.users (email) values ($1)
             on conflict (email) do update set email = excluded.email returning id",
            &[&email],
        )
        .await
        .map_err(|e| refuse(StatusCode::INTERNAL_SERVER_ERROR, describe(&e)))?;
    Ok(session(cloud, row.get(0), email))
}

async fn token(
    State(cloud): State<Arc<Inner>>,
    Query(query): Query<HashMap<String, String>>,
    Json(body): Json<Value>,
) -> Answer {
    if query.get("grant_type").is_some_and(|kind| kind == "pkce") {
        let email = follow_link(&cloud, &body)
            .ok_or_else(|| refuse(StatusCode::BAD_REQUEST, "The link is too old."))?;
        return sign_in(&cloud, &email).await;
    }
    let token = body["refresh_token"].as_str().unwrap_or_default();
    let user = lock(&cloud.refresh).remove(token);
    let user = user.ok_or_else(|| refuse(StatusCode::BAD_REQUEST, "Invalid Refresh Token"))?;
    Ok(session(&cloud, user, ""))
}

fn person(cloud: &Inner, headers: &HeaderMap) -> Result<Uuid, (StatusCode, Json<Value>)> {
    headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .and_then(|token| lock(&cloud.access).get(token).copied())
        .ok_or_else(|| refuse(StatusCode::UNAUTHORIZED, "JWT expired"))
}

async fn rpc(
    State(cloud): State<Arc<Inner>>,
    Path(name): Path<String>,
    headers: HeaderMap,
    Json(args): Json<Value>,
) -> Answer {
    let user = person(&cloud, &headers)?;
    let bad = |e: tokio_postgres::Error| refuse(StatusCode::BAD_REQUEST, describe(&e));
    // Like PostgREST, pass arguments by name and give a set back as a list.
    let call = match name.as_str() {
        "sync_push" => "select to_jsonb(sync_push(items => $1::jsonb -> 'items', updates => $1::jsonb -> 'updates')::text)",
        "sync_pull" => "select sync_pull(after => ($1::jsonb ->> 'after')::bigint)",
        "sync_crowded" => "select coalesce(jsonb_agg(p), '[]') from sync_crowded() p where $1::jsonb is not null",
        "sync_compact" => "select to_jsonb(sync_compact(page => $1::jsonb ->> 'page', through => ($1::jsonb ->> 'through')::bigint, replacement => $1::jsonb -> 'replacement')::text)",
        _ => return Err(refuse(StatusCode::NOT_FOUND, "No such function")),
    };
    let mut db = cloud.db.lock().await;
    let tx = act_as(&mut db, Some(user)).await.map_err(bad)?;
    let row = tx.query_one(call, &[&args]).await.map_err(bad)?;
    let value: Option<Value> = row.get(0);
    tx.commit().await.map_err(bad)?;
    Ok(Json(value.unwrap_or(Value::Null)))
}

async fn upload(
    State(cloud): State<Arc<Inner>>,
    Path(path): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Answer {
    let user = person(&cloud, &headers)?;
    let mut db = cloud.db.lock().await;
    let bad = |e: tokio_postgres::Error| refuse(StatusCode::BAD_REQUEST, describe(&e));
    let tx = act_as(&mut db, Some(user)).await.map_err(bad)?;
    let sql = "insert into storage.objects (bucket_id, name) values ('assets', $1)";
    if let Err(e) = tx.execute(sql, &[&path]).await {
        // Storage answers 400 with the real status inside.
        let twice = e.code() == Some(&tokio_postgres::error::SqlState::UNIQUE_VIOLATION);
        let (code, error) = if twice {
            ("409", "Duplicate")
        } else {
            ("403", "Unauthorized")
        };
        let body = json!({ "statusCode": code, "error": error, "message": describe(&e) });
        return Err((StatusCode::BAD_REQUEST, Json(body)));
    }
    tx.commit().await.map_err(bad)?;
    lock(&cloud.files).insert(path.clone(), body);
    Ok(Json(json!({ "Key": path })))
}

async fn download(
    State(cloud): State<Arc<Inner>>,
    Path(path): Path<String>,
    headers: HeaderMap,
) -> Result<Bytes, (StatusCode, Json<Value>)> {
    let user = person(&cloud, &headers)?;
    let mut db = cloud.db.lock().await;
    let bad = |e: tokio_postgres::Error| refuse(StatusCode::BAD_REQUEST, describe(&e));
    let tx = act_as(&mut db, Some(user)).await.map_err(bad)?;
    let sql = "select 1 from storage.objects where bucket_id = 'assets' and name = $1";
    let seen = tx.query_opt(sql, &[&path]).await.map_err(bad)?;
    let file = seen.and_then(|_| lock(&cloud.files).get(&path).cloned());
    file.ok_or_else(|| refuse(StatusCode::BAD_REQUEST, "Object not found"))
}
