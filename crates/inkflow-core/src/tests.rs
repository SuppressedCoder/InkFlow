use super::*;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use yrs::updates::decoder::Decode;
use yrs::{Doc, Map, ReadTxn, StateVector, Transact, Update};

struct Lib {
    core: Core,
    dir: tempfile::TempDir,
}

fn lib() -> Lib {
    let dir = tempfile::tempdir().unwrap();
    Lib {
        core: Core::open(dir.path()).unwrap(),
        dir,
    }
}

impl Lib {
    fn call(&self, cmd: &str, args: Value) -> Result<Value> {
        let request = serde_json::from_value(json!({ "cmd": cmd, "args": args })).unwrap();
        self.core.handle(request)
    }
    fn ok(&self, cmd: &str, args: Value) -> Value {
        self.call(cmd, args).unwrap()
    }
    fn create(&self, table: &str, fields: Value) -> String {
        self.ok("node_create", json!({ "table": table, "fields": fields }))["id"]
            .as_str()
            .unwrap()
            .to_string()
    }
    fn page(&self, title: &str) -> (String, String, String) {
        let nb = self.create("notebook", json!({ "name": "Biology", "sort_key": "a0" }));
        let sec = self.create(
            "section",
            json!({ "name": "Cells", "notebook_id": nb, "sort_key": "a0" }),
        );
        let page = self.create(
            "page",
            json!({ "title": title, "section_id": sec, "sort_key": "a0" }),
        );
        (nb, sec, page)
    }
}

fn update_setting(key: &str) -> String {
    let doc = Doc::new();
    let map = doc.get_or_insert_map("objects");
    map.insert(&mut doc.transact_mut(), key, "value");
    let bytes = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    B64.encode(bytes)
}

fn keys(content: &Value) -> Vec<String> {
    let doc = Doc::new();
    let map = doc.get_or_insert_map("objects");
    for u in content["updates"].as_array().unwrap() {
        let bytes = B64.decode(u.as_str().unwrap()).unwrap();
        doc.transact_mut()
            .apply_update(Update::decode_v1(&bytes).unwrap())
            .unwrap();
    }
    let txn = doc.transact();
    let mut keys = map.keys(&txn).map(|k| k.to_string()).collect::<Vec<_>>();
    keys.sort();
    keys
}

#[test]
fn tree_survives_reopening() {
    let lib = lib();
    let (nb, _, page) = lib.page("Mitosis");
    let Lib { core, dir } = lib;
    drop(core);
    let core = Core::open(dir.path()).unwrap();
    let tree = core.handle(Request::TreeLoad {}).unwrap();
    assert_eq!(tree["notebook"][0]["id"], json!(nb));
    assert_eq!(tree["page"][0]["id"], json!(page));
    assert_eq!(tree["page"][0]["title"], json!("Mitosis"));
}

#[test]
fn deleted_items_leave_the_tree_and_can_be_restored() {
    let lib = lib();
    let (_, sec, _) = lib.page("Mitosis");
    lib.ok(
        "node_patch",
        json!({ "table": "section", "id": sec, "fields": { "deleted_at": 5 } }),
    );
    assert_eq!(lib.ok("tree_load", json!({}))["section"], json!([]));
    assert_eq!(
        lib.ok("search", json!({ "query": "mitosis", "limit": 5 })),
        json!([])
    );
    assert_eq!(
        lib.ok("tree_trash", json!({}))[0]["table"],
        json!("section")
    );
    lib.ok(
        "node_patch",
        json!({ "table": "section", "id": sec, "fields": { "deleted_at": null } }),
    );
    assert_eq!(
        lib.ok("search", json!({ "query": "mitosis", "limit": 5 }))
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn unknown_and_missing_fields_are_rejected() {
    let lib = lib();
    let bad = json!({ "table": "notebook", "fields": { "sort_key": "a0", "id = '' --": 1 } });
    assert!(matches!(
        lib.call("node_create", bad),
        Err(Error::Invalid(_))
    ));
    assert!(lib
        .call(
            "node_create",
            json!({ "table": "page", "fields": { "sort_key": "a0" } })
        )
        .is_err());
    let missing = json!({ "table": "page", "id": "nope", "fields": { "title": "x" } });
    assert!(matches!(
        lib.call("node_patch", missing),
        Err(Error::NotFound)
    ));
}

#[test]
fn a_page_cannot_move_inside_its_own_subpage() {
    let lib = lib();
    let (_, sec, parent) = lib.page("Parent");
    let child = lib.create(
        "page",
        json!({ "section_id": sec, "parent_page_id": parent, "sort_key": "a1" }),
    );
    let result = lib.call(
        "node_patch",
        json!({ "table": "page", "id": parent, "fields": { "parent_page_id": child } }),
    );
    assert!(matches!(result, Err(Error::Invalid(_))));
}

#[test]
fn page_content_round_trips_and_survives_compaction() {
    let lib = lib();
    let (_, _, page) = lib.page("Mitosis");
    for i in 0..COMPACT_TEST_UPDATES {
        lib.ok(
            "page_append",
            json!({ "id": page, "update": update_setting(&format!("k{i:03}")) }),
        );
    }
    assert_eq!(
        keys(&lib.ok("page_load", json!({ "id": page }))).len(),
        COMPACT_TEST_UPDATES
    );
    lib.ok("page_close", json!({ "id": page }));
    let content = lib.ok("page_load", json!({ "id": page }));
    assert_eq!(content["updates"].as_array().unwrap().len(), 1);
    assert_eq!(keys(&content).len(), COMPACT_TEST_UPDATES);
}
const COMPACT_TEST_UPDATES: usize = 205;

#[test]
fn a_damaged_page_change_is_refused() {
    let lib = lib();
    let (_, _, page) = lib.page("Mitosis");
    let bad = json!({ "id": page, "update": B64.encode([255u8, 255, 255, 1, 2]) });
    assert!(lib.call("page_append", bad).is_err());
    assert_eq!(
        lib.ok("page_load", json!({ "id": page }))["updates"],
        json!([])
    );
}

#[test]
fn search_finds_titles_and_text_and_forgets_removed_text() {
    let lib = lib();
    let (_, _, page) = lib.page("Cell division");
    let put = json!({ "put": [{ "object_id": "o1", "kind": "text", "text": "Chromosomes line up during métaphase" }] });
    lib.ok(
        "page_append",
        json!({ "id": page, "update": update_setting("o1"), "index": put }),
    );
    let hits = lib.ok("search", json!({ "query": "metaph", "limit": 5 }));
    assert_eq!(hits[0]["object_id"], json!("o1"));
    assert!(hits[0]["snippet"]
        .as_str()
        .unwrap()
        .contains("\u{2}métaphase\u{3}"));
    assert_eq!(
        lib.ok("search", json!({ "query": "divis", "limit": 5 }))[0]["kind"],
        json!("title")
    );
    for odd in ["\"", "AND", "* (", "", "cell\" OR"] {
        lib.ok("search", json!({ "query": odd, "limit": 5 }));
    }
    lib.ok(
        "page_append",
        json!({ "id": page, "update": update_setting("o2"), "index": { "remove": ["o1"] } }),
    );
    assert_eq!(
        lib.ok("search", json!({ "query": "metaphase", "limit": 5 })),
        json!([])
    );
}

#[test]
fn identical_files_are_stored_once_and_unknown_hashes_are_refused() {
    let lib = lib();
    let a = lib
        .core
        .import_asset("a.png", "image/png", b"same bytes")
        .unwrap();
    let b = lib
        .core
        .import_asset("b.png", "image/png", b"same bytes")
        .unwrap();
    assert_eq!(a.hash, b.hash);
    let (_, path) = lib.core.locate_asset(&a.hash).unwrap();
    assert_eq!(std::fs::read(path).unwrap(), b"same bytes");
    assert!(lib.core.locate_asset("../../inkflow.db").is_err());
    assert!(lib
        .core
        .import_asset("a.exe", "application/x-msdownload", b"MZ")
        .is_err());
}

#[test]
fn a_library_from_a_newer_version_is_left_alone() {
    let Lib { core, dir } = lib();
    core.conn()
        .pragma_update(None, "user_version", 999)
        .unwrap();
    drop(core);
    assert!(Core::open(dir.path()).is_err());
}

#[test]
fn cards_come_back_when_they_are_about_to_be_forgotten() {
    let lib = lib();
    let (nb, _, page) = lib.page("Cells");
    let card = |front: &str| {
        lib.create(
            "card",
            json!({ "page_id": page, "front": front, "back": "b" }),
        )
    };
    let (a, b) = (card("a"), card("b"));
    let day = 24 * 60 * 60 * 1000;
    let tomorrow = clock::now_ms() + day;
    let due = |until: i64| -> Vec<String> {
        let cards = lib.ok("card_due", json!({ "until": until, "notebook_id": nb }));
        let ids = cards.as_array().unwrap().iter();
        ids.map(|c| c["id"].as_str().unwrap().into()).collect()
    };
    assert_eq!(due(tomorrow), [a.clone(), b.clone()]);

    let rate = |id: &str, rating: u8| {
        lib.ok(
            "card_review",
            json!({ "id": id, "rating": rating, "elapsed_ms": 900 }),
        )
    };
    // A new card is shown again within minutes, then leaves for days.
    let first = rate(&a, 3);
    assert_eq!(first["state"], 1);
    assert!(first["due"].as_i64().unwrap() < tomorrow);
    assert_eq!(due(tomorrow)[0], a);
    let promised = first["next"][2].as_i64().unwrap();
    let second = rate(&a, 3);
    assert_eq!(second["state"], 2);
    let wait = second["due"].as_i64().unwrap() - clock::now_ms();
    assert!(wait >= 2 * day - 1000 && (wait - promised).abs() < 1000);
    assert_eq!(due(tomorrow), std::slice::from_ref(&b));
    let next = second["next"].as_array().unwrap();
    let next: Vec<i64> = next.iter().map(|v| v.as_i64().unwrap()).collect();
    assert!(next.is_sorted());

    // Undo brings back both the card and its place in the queue.
    let undone = lib.ok("card_unreview", json!({ "id": a }));
    assert_eq!(undone["due"], first["due"]);
    assert_eq!(undone["state"], 1);

    // Cards in the trash, or on a page there, are never asked.
    lib.ok(
        "node_patch",
        json!({ "table": "card", "id": b, "fields": { "deleted_at": 1 } }),
    );
    assert_eq!(due(tomorrow), [a]);
    lib.ok(
        "node_patch",
        json!({ "table": "page", "id": page, "fields": { "deleted_at": 1 } }),
    );
    assert_eq!(due(tomorrow), Vec::<String>::new());
    assert_eq!(lib.ok("card_due_count", json!({ "until": tomorrow })), 0);
    assert_eq!(lib.ok("tree_trash", json!({})).as_array().unwrap().len(), 1);
}

#[test]
fn quizzes_and_time_reach_the_dashboard() {
    let lib = lib();
    let (nb, _, page) = lib.page("Cells");
    let quiz = lib.create(
        "quiz",
        json!({ "page_id": page, "title": "Cells", "questions": "[{\"question\":\"Q\"}]" }),
    );
    let card = lib.create(
        "card",
        json!({ "page_id": page, "front": "a", "back": "b" }),
    );
    lib.create(
        "card",
        json!({ "page_id": page, "front": "c", "back": "d" }),
    );
    let list = lib.ok("quiz_list", json!({ "page_id": page }));
    assert_eq!(list[0]["questions"][0]["question"], "Q");
    assert_eq!(list[0]["last"], Value::Null);
    for answers in [[false, false, true], [true, false, true]] {
        lib.ok("quiz_finish", json!({ "id": quiz, "answers": answers }));
    }
    assert_eq!(
        lib.ok("quiz_list", json!({}))[0]["last"],
        json!([2, 3]),
        "the newest result counts"
    );
    lib.ok(
        "card_review",
        json!({ "id": card, "rating": 4, "elapsed_ms": 5 }),
    );
    for (day, ms) in [
        ("2026-01-01", 700),
        ("2026-01-08", 1000),
        ("2026-01-08", 500),
    ] {
        lib.ok(
            "study_time",
            json!({ "page_id": page, "day": day, "ms": ms }),
        );
    }

    let day = 24 * 60 * 60 * 1000;
    let today = clock::now_ms() - day / 2;
    let days = |from: i64, to: i64| (from..=to).map(|i| today + i * day).collect::<Vec<_>>();
    let stats = lib.ok(
        "study_stats",
        json!({ "past": days(-3, 1), "ahead": days(0, 20), "since_day": "2026-01-02" }),
    );
    assert_eq!(stats["answers"], json!([0, 0, 0, 7]));
    let ahead = stats["ahead"].as_array().unwrap();
    assert_eq!(ahead[0], 1, "a new card is due today");
    let total: i64 = ahead.iter().map(|n| n.as_i64().unwrap()).sum();
    assert_eq!(total, 2, "the reviewed card comes back within weeks");
    let notebook = &stats["notebooks"][0];
    assert_eq!(notebook["id"], nb.as_str());
    assert_eq!(
        (&notebook["due"], &notebook["cards"]),
        (&json!(1), &json!(2))
    );
    assert_eq!(notebook["ms"], 1500);
}

#[test]
fn a_page_written_in_markdown_lands_last_and_can_be_searched() {
    let lib = lib();
    let (_, section, first) = lib.page("Cells");
    let id = lib
        .core
        .write_page(
            &section,
            "Summary",
            "# Energy\n\nThe **mitochondrion** makes ATP.\n\n1. Glycolysis\n2. Krebs\n   - in the matrix\n\n| a | b |\n|---|---|\n| 1 | 2 |\n",
        )
        .unwrap();
    let text = search::page_text(&lib.core.conn(), &id).unwrap();
    let body = &text.iter().find(|(_, kind, _)| kind == "text").unwrap().2;
    assert!(body.starts_with(
        "Energy\nThe mitochondrion makes ATP.\nGlycolysis\nKrebs\nin the matrix\na   b"
    ));
    let pages = lib.ok("tree_load", json!({}))["page"].clone();
    let key = |id: &str| {
        let all = pages.as_array().unwrap();
        let page = all.iter().find(|p| p["id"] == id).unwrap();
        page["sort_key"].as_str().unwrap().to_string()
    };
    assert!(key(&id) > key(&first));
    assert!(lib.core.write_page("missing", "x", "y").is_err());
}

#[test]
fn a_deleted_group_takes_its_pages_along() {
    let lib = lib();
    let (notebook, section, page) = lib.page("Mitosis");
    let group = lib.ok(
        "node_create",
        json!({ "table": "section_group", "fields": { "notebook_id": notebook, "name": "Old", "sort_key": "a0" } }),
    )["id"]
        .clone();
    let patch = |table: &str, id: &Value, fields: Value| {
        lib.ok(
            "node_patch",
            json!({ "table": table, "id": id, "fields": fields }),
        );
    };
    patch("section", &json!(section), json!({ "group_id": group }));
    lib.ok(
        "node_create",
        json!({ "table": "card", "fields": { "page_id": page, "front": "a", "back": "b" } }),
    );
    let seen = || {
        (
            lib.ok("tree_load", json!({}))["section"]
                .as_array()
                .unwrap()
                .len(),
            lib.ok("search", json!({ "query": "mitosis", "limit": 5 }))
                .as_array()
                .unwrap()
                .len(),
            lib.ok("card_due", json!({ "until": i64::MAX }))
                .as_array()
                .unwrap()
                .len(),
        )
    };
    assert_eq!(seen(), (1, 1, 1));
    patch("section_group", &group, json!({ "deleted_at": 1 }));
    assert_eq!(seen(), (0, 0, 0));
    assert!(lib.core.write_page(&section, "x", "y").is_err());
    patch("section_group", &group, json!({ "deleted_at": null }));
    assert_eq!(seen(), (1, 1, 1));
}

#[test]
fn the_unneeded_notebook_is_remembered_until_the_first_look_is_complete() {
    let lib = lib();
    let fields = json!({ "name": "My notebook", "sort_key": "a0" });
    let notebook = lib.ok(
        "node_create",
        json!({ "table": "notebook", "fields": fields }),
    )["id"]
        .clone();
    let fields = json!({ "notebook_id": notebook, "name": "Notes", "sort_key": "a0" });
    let section = lib.ok(
        "node_create",
        json!({ "table": "section", "fields": fields }),
    )["id"]
        .clone();
    let fields = json!({ "section_id": section, "sort_key": "a0" });
    lib.ok("node_create", json!({ "table": "page", "fields": fields }));

    let mut conn = lib.core.conn();
    let id = sync::starter(&conn).unwrap().unwrap();
    settings::set(&conn, sync::CURSOR, &json!(7)).unwrap();
    conn.execute(
        "INSERT INTO notebook (id, sort_key, created_at, updated_at) VALUES ('other', 'a1', 1, 1)",
        [],
    )
    .unwrap();
    assert_eq!(sync::starter(&conn).unwrap(), Some(id.clone()));
    assert!(sync::drop_starter(&mut conn, &id).unwrap());
    assert_eq!(sync::starter(&conn).unwrap(), None);
}
