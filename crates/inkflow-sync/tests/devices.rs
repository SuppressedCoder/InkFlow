//! Several devices syncing through the real migrations on a real Postgres.
//!
//! INKFLOW_TEST_POSTGRES="host=localhost user=postgres password=…" \
//!   cargo test -p inkflow-sync -- --ignored

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use dev_cloud::{Cloud, CODE};
use inkflow_core::{Core, KeyStore, Request};
use inkflow_sync::{Project, Sync};
use rusqlite::types::ValueRef;
use serde_json::{json, Value};
use yrs::types::ToJson;
use yrs::updates::decoder::Decode;
use yrs::{Doc, Map, ReadTxn, Transact, Update};

#[derive(Default)]
struct Memory(Mutex<Option<String>>);

impl KeyStore for Memory {
    fn load(&self) -> Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn save(&self, key: Option<&str>) -> Result<(), String> {
        *self.0.lock().unwrap() = key.map(String::from);
        Ok(())
    }
}

fn free_port() -> u16 {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
    listener.local_addr().unwrap().port()
}

async fn cloud() -> Cloud {
    let server = std::env::var("INKFLOW_TEST_POSTGRES").expect("INKFLOW_TEST_POSTGRES is not set");
    Cloud::start(&server, 0).await.unwrap()
}

struct Device {
    core: Arc<Core>,
    sync: Arc<Sync>,
    _dir: tempfile::TempDir,
}

impl Device {
    fn new(cloud: &Cloud) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let core = Arc::new(Core::open(dir.path()).unwrap());
        let project = Project {
            url: cloud.url.clone(),
            key: "publishable".into(),
        };
        let sync = Sync::new(core.clone(), project, Box::<Memory>::default());
        let sync = Arc::new(sync.with_link_port(free_port()));
        Self {
            core,
            sync,
            _dir: dir,
        }
    }

    async fn signed_in(cloud: &Cloud, email: &str) -> Self {
        let device = Self::new(cloud);
        device.sync.sign_in(email, CODE).await.unwrap();
        device
    }

    fn call(&self, cmd: &str, args: Value) -> Value {
        let request: Request = serde_json::from_value(json!({ "cmd": cmd, "args": args })).unwrap();
        self.core.handle(request).unwrap()
    }

    fn create(&self, table: &str, fields: Value) -> String {
        let row = self.call("node_create", json!({ "table": table, "fields": fields }));
        row["id"].as_str().unwrap().into()
    }

    fn patch(&self, table: &str, id: &str, fields: Value) {
        self.call(
            "node_patch",
            json!({ "table": table, "id": id, "fields": fields }),
        );
    }

    /// A notebook with a section and a page, as (section, page).
    fn notes(&self, notebook: &str, title: &str) -> (String, String) {
        let id = self.create("notebook", json!({ "name": notebook, "sort_key": "a0" }));
        let section = self.create(
            "section",
            json!({ "name": "S", "notebook_id": id, "sort_key": "a0" }),
        );
        let page = self.create(
            "page",
            json!({ "title": title, "section_id": section, "sort_key": "a0" }),
        );
        (section, page)
    }

    fn doc(&self, page: &str) -> Doc {
        let doc = Doc::new();
        doc.get_or_insert_map("objects");
        let content = self.call("page_load", json!({ "id": page }));
        for update in content["updates"].as_array().unwrap() {
            let bytes = B64.decode(update.as_str().unwrap()).unwrap();
            doc.transact_mut()
                .apply_update(Update::decode_v1(&bytes).unwrap())
                .unwrap();
        }
        doc
    }

    /// Sets one object of a page, or removes it.
    fn draw(&self, page: &str, key: &str, value: Option<i64>) {
        let doc = self.doc(page);
        let before = doc.transact().state_vector();
        let map = doc.get_or_insert_map("objects");
        match value {
            Some(value) => {
                map.insert(&mut doc.transact_mut(), key, value);
            }
            None => {
                map.remove(&mut doc.transact_mut(), key);
            }
        }
        let update = B64.encode(doc.transact().encode_state_as_update_v1(&before));
        self.call("page_append", json!({ "id": page, "update": update }));
    }

    fn objects(&self, page: &str) -> String {
        let doc = self.doc(page);
        let map = doc.get_or_insert_map("objects");
        let sorted: BTreeMap<String, String> = map
            .iter(&doc.transact())
            .map(|(k, v)| {
                (
                    k.to_string(),
                    in_order(&json!(v.to_json(&doc.transact())).to_string()),
                )
            })
            .collect();
        format!("{sorted:?}")
    }

    /// Everything that should be the same on each device.
    fn everything(&self) -> String {
        let mut out = String::new();
        let conn = self.core.conn();
        for sql in [
            "SELECT id, name, sort_key, deleted_at, clocks FROM notebook ORDER BY id",
            "SELECT id, name, notebook_id, deleted_at, clocks FROM section ORDER BY id",
            "SELECT id, title, section_id, parent_page_id, created_at, clocks FROM page ORDER BY id",
            "SELECT id, front, due, state, reps, clocks FROM card ORDER BY id",
            "SELECT id, card_id, rating, before, undone FROM review_log ORDER BY id",
            "SELECT day, page_id, device, ms, 0 FROM study_time ORDER BY day, page_id, device",
            "SELECT p.id, d.object_id, d.kind, i.text, 0 FROM search_doc d JOIN page p ON p.id = d.page_id
               JOIN search_index i ON i.rowid = d.id ORDER BY p.id, d.object_id",
        ] {
            let mut stmt = conn.prepare(sql).unwrap();
            let mut rows = stmt.query([]).unwrap();
            while let Some(row) = rows.next().unwrap() {
                for i in 0..5 {
                    let text = match row.get_ref(i).unwrap() {
                        ValueRef::Text(t) => in_order(&String::from_utf8_lossy(t)),
                        other => format!("{other:?}"),
                    };
                    out.push_str(&format!("{text}|"));
                }
                out.push('\n');
            }
        }
        drop(conn);
        let pages = self.call("tree_load", json!({}))["page"].clone();
        for page in pages.as_array().unwrap() {
            let id = page["id"].as_str().unwrap();
            out.push_str(&format!("{id} {}\n", self.objects(id)));
        }
        out
    }

    async fn sync(&self) {
        self.sync.sync_now().await.unwrap();
    }
}

/// Writes an object with its keys sorted, because their order means nothing.
fn in_order(text: &str) -> String {
    match serde_json::from_str::<BTreeMap<String, Value>>(text) {
        Ok(object) => format!("{object:?}"),
        Err(_) => text.into(),
    }
}

/// Compares two devices and shows only the lines that differ.
fn assert_same(left: &Device, right: &Device) {
    let (left, right) = (left.everything(), right.everything());
    let only = |a: &str, b: &str| -> Vec<String> {
        let lines = a
            .lines()
            .filter(|line| !b.lines().any(|other| other == *line));
        lines.map(String::from).collect()
    };
    let (extra, missing) = (only(&left, &right), only(&right, &left));
    assert!(
        left == right,
        "only left: {extra:#?}\nonly right: {missing:#?}"
    );
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Postgres"]
async fn everything_reaches_the_other_device() {
    let cloud = cloud().await;
    let laptop = Device::signed_in(&cloud, "a@example.com").await;
    let (section, page) = laptop.notes("Biology", "Cells");
    let summary = laptop
        .core
        .write_page(
            &section,
            "Summary",
            "The **mitochondrion** makes ATP.\n\n- one\n- two",
        )
        .unwrap();
    laptop.draw(&page, "stroke", Some(1));
    let card = laptop.create(
        "card",
        json!({ "page_id": page, "front": "ATP?", "back": "Energy" }),
    );
    laptop.call(
        "card_review",
        json!({ "id": card, "rating": 3, "elapsed_ms": 900 }),
    );
    laptop.call(
        "study_time",
        json!({ "page_id": page, "day": "2026-12-22", "ms": 5000 }),
    );
    let file = laptop
        .core
        .import_asset("book.pdf", "application/pdf", b"%PDF-1.7 pretend")
        .unwrap();
    laptop.call(
        "asset_set_text",
        json!({ "hash": file.hash, "pages": [[0, "photosynthesis"]] }),
    );
    laptop.sync().await;

    let tablet = Device::new(&cloud);
    tablet.notes("My notebook", "");
    tablet.sync.sign_in("a@example.com", CODE).await.unwrap();
    tablet.sync().await;
    // The empty notebook that every new library starts with is gone.
    let tree = tablet.call("tree_load", json!({}));
    assert_eq!(tree["notebook"].as_array().unwrap().len(), 1);
    assert_same(&tablet, &laptop);
    let hits = tablet.call("search", json!({ "query": "mitochond", "limit": 5 }));
    assert_eq!(hits[0]["page_id"], json!(summary));

    // The file comes only when it is asked for, even twice at once.
    assert!(tablet.core.locate_asset(&file.hash).is_err());
    let (one, two) = tokio::join!(tablet.sync.file(&file.hash), tablet.sync.file(&file.hash));
    assert_eq!(std::fs::read(one.unwrap()).unwrap(), b"%PDF-1.7 pretend");
    two.unwrap();
    assert!(tablet.core.locate_asset(&file.hash).is_ok());

    // Undoing a review travels too.
    tablet.call("card_unreview", json!({ "id": card }));
    tablet.sync().await;
    laptop.sync().await;
    assert_same(&tablet, &laptop);
    // Nothing is left to send, and nothing bounces back and forth.
    let top = cloud.count("select last_value from sync_seq").await;
    for device in [&laptop, &tablet, &laptop] {
        device.sync().await;
    }
    assert_eq!(cloud.count("select last_value from sync_seq").await, top);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Postgres"]
async fn text_that_arrives_after_its_page_becomes_searchable() {
    let cloud = cloud().await;
    let laptop = Device::signed_in(&cloud, "a@example.com").await;
    let tablet = Device::signed_in(&cloud, "a@example.com").await;
    let (_, page) = laptop.notes("Biology", "Reader");
    let file = laptop
        .core
        .import_asset("book.pdf", "application/pdf", b"%PDF-1.7 pretend")
        .unwrap();
    let doc = Doc::new();
    let object: yrs::Any = yrs::Any::from_json(
        &json!({ "t": "pdf", "asset": file.hash, "page": 1, "x": 0, "y": 0, "w": 1, "h": 1, "z": 1 })
            .to_string(),
    )
    .unwrap();
    let map = doc.get_or_insert_map("objects");
    map.insert(&mut doc.transact_mut(), "pdf-page", object);
    let update = doc
        .transact()
        .encode_state_as_update_v1(&yrs::StateVector::default());
    laptop.call(
        "page_append",
        json!({ "id": page, "update": B64.encode(update) }),
    );
    laptop.sync().await;
    tablet.sync().await;
    let find = json!({ "query": "chlorophyll", "limit": 5 });
    assert_eq!(tablet.call("search", find.clone()), json!([]));

    laptop.call(
        "asset_set_text",
        json!({ "hash": file.hash, "pages": [[0, "cover"], [1, "chlorophyll absorbs light"]] }),
    );
    laptop.sync().await;
    tablet.sync().await;
    assert_eq!(tablet.call("search", find)[0]["page_id"], json!(page));
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Postgres"]
async fn nobody_reaches_the_notes_of_someone_else() {
    let cloud = cloud().await;
    let mine = Device::signed_in(&cloud, "a@example.com").await;
    let (_, page) = mine.notes("Private", "Diary");
    mine.draw(&page, "stroke", Some(1));
    let file = mine
        .core
        .import_asset("a.png", "image/png", b"picture")
        .unwrap();
    mine.sync().await;

    let theirs = Device::signed_in(&cloud, "b@example.com").await;
    theirs.sync().await;
    assert_eq!(theirs.call("tree_load", json!({}))["notebook"], json!([]));
    assert!(theirs.sync.file(&file.hash).await.is_err());

    let other = Some(cloud.user("b@example.com").await);
    let owner = cloud.user("a@example.com").await;
    for sql in [
        "delete from page_update",
        "update item set fields = '{}'",
        "update item set seq = 0",
    ] {
        assert_eq!(cloud.run_as(other, sql).await, Ok(0), "{sql}");
    }
    let forge = format!(
        "insert into item (user_id, kind, id, fields, clocks, seq) values ('{owner}', 'page', 'x', '{{}}', '{{}}', 1)"
    );
    assert!(cloud.run_as(other, &forge).await.is_err());
    let forge = format!("insert into storage.objects values ('assets', '{owner}/x')");
    assert!(cloud.run_as(other, &forge).await.is_err());
    for sql in [
        "delete from page_update",
        "select sync_pull(0)",
        "select sync_push('[]', '[]')",
        "select nextval('sync_seq')",
    ] {
        assert!(cloud.run_as(None, sql).await.is_err(), "{sql}");
    }

    // A second account can't be mixed into the same library.
    mine.sync.sign_out().await.unwrap();
    let refused = mine.sync.sign_in("b@example.com", CODE).await;
    assert!(refused.unwrap_err().to_string().contains("another account"));
    assert_eq!(mine.sync.status().email, None);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Postgres"]
async fn work_done_offline_or_signed_out_is_sent_later() {
    let cloud = cloud().await;
    let laptop = Device::signed_in(&cloud, "a@example.com").await;
    let tablet = Device::signed_in(&cloud, "a@example.com").await;
    let (_, page) = laptop.notes("Biology", "Cells");
    laptop.sync().await;
    tablet.sync().await;

    cloud.set_offline(true);
    laptop.draw(&page, "offline", Some(1));
    assert!(laptop.sync.sync_now().await.is_err());
    assert!(laptop.sync.status().problem.unwrap().contains("connection"));
    cloud.set_offline(false);
    // The token ran out in the meantime, too.
    cloud.expire_tokens();
    laptop.sync().await;
    assert_eq!(laptop.sync.status().problem, None);

    laptop.sync.sign_out().await.unwrap();
    laptop.draw(&page, "signed out", Some(2));
    laptop.call("page_close", json!({ "id": page }));
    laptop.sync.sign_in("a@example.com", CODE).await.unwrap();
    laptop.sync().await;
    tablet.sync().await;
    assert_same(&tablet, &laptop);
    assert!(tablet.objects(&page).contains("signed out"));
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Postgres"]
async fn a_long_history_is_folded_without_losing_anything() {
    let cloud = cloud().await;
    let laptop = Device::signed_in(&cloud, "a@example.com").await;
    let tablet = Device::signed_in(&cloud, "a@example.com").await;
    let (_, page) = laptop.notes("Biology", "Cells");
    laptop.sync().await;
    tablet.sync().await;
    for i in 0..60 {
        laptop.draw(&page, &format!("o{i}"), Some(i));
        laptop.sync().await;
    }
    let changes = "select count(*) from page_update";
    assert_eq!(cloud.count(changes).await, 60);
    // A device tidies up on its first round after it starts.
    let phone = Device::signed_in(&cloud, "a@example.com").await;
    phone.sync().await;
    assert_eq!(cloud.count(changes).await, 1);
    let late = Device::signed_in(&cloud, "a@example.com").await;
    late.sync().await;
    tablet.sync().await;
    laptop.sync().await;
    for device in [&tablet, &phone, &late] {
        assert_same(device, &laptop);
    }
}

/// Opens an address as a browser would and gives the page.
async fn visit(address: &str) -> String {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let (host, path) = address
        .strip_prefix("http://")
        .and_then(|rest| rest.split_once('/'))
        .unwrap();
    let mut stream = tokio::net::TcpStream::connect(host).await.unwrap();
    let request = format!("GET /{path} HTTP/1.1\r\nHost: {host}\r\n\r\n");
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut page = String::new();
    stream.read_to_string(&mut page).await.unwrap();
    page
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Postgres"]
async fn the_link_in_the_mail_signs_in_only_the_device_that_asked() {
    let cloud = cloud().await;
    let laptop = Device::new(&cloud);
    let desktop = Device::new(&cloud);
    laptop.sync.send_mail("a@example.com").await.unwrap();
    desktop.sync.send_mail("b@example.com").await.unwrap();
    // A second mail replaces the first.
    laptop.sync.send_mail("a@example.com").await.unwrap();
    let link = cloud.link("a@example.com").unwrap();
    let (start, code) = link.split_once('?').unwrap();

    // Browsers ask for an icon, and other pages may try codes of their own.
    assert!(visit(&format!("{start}favicon.ico")).await.contains("404"));
    let other = cloud.link("b@example.com").unwrap();
    let page = visit(&format!("{}?{code}", other.split('?').next().unwrap())).await;
    assert!(page.contains("didn't work"), "{page}");
    assert_eq!(desktop.sync.status().email, None);

    let page = visit(&link).await;
    assert!(page.contains("signed in"), "{page}");
    assert_eq!(laptop.sync.status().email.as_deref(), Some("a@example.com"));
}

/// A small generator, so that a failure can be repeated from its seed.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % sides as u64) as usize
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs Postgres"]
async fn devices_agree_after_any_mix_of_edits() {
    let rounds = std::env::var("INKFLOW_FUZZ_ROUNDS").map_or(8, |n| n.parse().unwrap());
    let first: u64 = std::env::var("INKFLOW_FUZZ_SEED").map_or(1, |n| n.parse().unwrap());
    let cloud = cloud().await;
    for seed in first..first + rounds {
        let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
        let email = format!("fuzz{seed}@example.com");
        let mut devices = Vec::new();
        for _ in 0..3 {
            devices.push(Device::signed_in(&cloud, &email).await);
        }
        devices[0].notes("Shared", "First");
        for device in &devices {
            device.sync().await;
        }
        for step in 0..120 {
            let device = &devices[dice.roll(3)];
            let tree = device.call("tree_load", json!({}));
            let mut pick = |table: &str| -> Option<String> {
                let rows = tree[table].as_array().unwrap();
                (!rows.is_empty()).then(|| {
                    rows[dice.roll(rows.len())]["id"]
                        .as_str()
                        .unwrap()
                        .to_string()
                })
            };
            let (section, page, other) = (pick("section"), pick("page"), pick("page"));
            let (Some(section), Some(page), Some(other)) = (section, page, other) else {
                device.notes("Again", "Again");
                continue;
            };
            match dice.roll(12) {
                0 => {
                    device.create(
                        "page",
                        json!({ "title": format!("p{step}"), "section_id": section, "sort_key": "a1" }),
                    );
                }
                1 => device.patch("page", &page, json!({ "title": format!("t{step}") })),
                2 => device.patch("section", &section, json!({ "name": format!("s{step}") })),
                3 if page != other => {
                    // Refused if it makes a loop on this device; a loop made by two
                    // devices together is what this is after.
                    let request = json!({ "cmd": "node_patch", "args": {
                        "table": "page", "id": page, "fields": { "parent_page_id": other } } });
                    let _ = device.core.handle(serde_json::from_value(request).unwrap());
                }
                4 => device.patch("page", &page, json!({ "deleted_at": step })),
                5 => {
                    let card = device.create(
                        "card",
                        json!({ "page_id": page, "front": format!("f{step}"), "back": "b" }),
                    );
                    device.call(
                        "card_review",
                        json!({ "id": card, "rating": 1 + dice.roll(4), "elapsed_ms": 1 }),
                    );
                    if dice.roll(2) == 0 {
                        device.call("card_unreview", json!({ "id": card }));
                    }
                }
                6 => {
                    device.call("page_close", json!({ "id": page }));
                }
                7 => {
                    let args = json!({ "page_id": page, "day": "2026-12-22", "ms": 1000 });
                    device.call("study_time", args);
                }
                8 | 9 => {
                    let key = format!("o{}", dice.roll(6));
                    let value = (dice.roll(4) > 0).then_some(step);
                    device.draw(&page, &key, value);
                }
                _ => device.sync().await,
            }
        }
        // Twice around, so that what the last device sent reaches the first.
        for _ in 0..3 {
            for device in &devices {
                device.sync().await;
            }
        }
        println!("seed {seed}");
        let loops = "WITH RECURSIVE up (id, parent, depth) AS (
              SELECT id, parent_page_id, 0 FROM page
              UNION ALL SELECT up.id, p.parent_page_id, depth + 1 FROM up
                JOIN page p ON p.id = up.parent WHERE depth < 500)
            SELECT count(*) FROM up WHERE depth = 500";
        let conn = devices[0].core.conn();
        let found: i64 = conn.query_row(loops, [], |r| r.get(0)).unwrap();
        assert_eq!(found, 0, "a page is inside itself");
        drop(conn);
        for device in &devices[1..] {
            assert_same(device, &devices[0]);
        }
    }
}
