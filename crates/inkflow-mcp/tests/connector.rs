use std::sync::Arc;

use inkflow_core::{Core, Request};
use inkflow_mcp::Connector;
use rmcp::model::CallToolRequestParams;
use rmcp::service::RunningService;
use rmcp::{RoleClient, ServiceExt};
use serde_json::{json, Value};

struct Lib {
    core: Arc<Core>,
    client: RunningService<RoleClient, ()>,
    _dir: tempfile::TempDir,
}

impl Lib {
    async fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let core = Arc::new(Core::open(dir.path()).unwrap());
        let (ours, theirs) = tokio::io::duplex(1 << 16);
        let connector = Connector::new(core.clone());
        tokio::spawn(async move {
            connector
                .serve(theirs)
                .await
                .unwrap()
                .waiting()
                .await
                .unwrap();
        });
        let client = ().serve(ours).await.unwrap();
        Self {
            core,
            client,
            _dir: dir,
        }
    }

    fn create(&self, table: &str, fields: Value) -> String {
        let request = json!({ "cmd": "node_create", "args": { "table": table, "fields": fields } });
        let request: Request = serde_json::from_value(request).unwrap();
        let row = self.core.handle(request).unwrap();
        row["id"].as_str().unwrap().to_string()
    }

    /// The text a tool answers with, and whether it is an error.
    async fn tool(&self, name: &'static str, args: Value) -> (String, bool) {
        let request =
            CallToolRequestParams::new(name).with_arguments(args.as_object().cloned().unwrap());
        let answer = self.client.call_tool(request).await.unwrap();
        let text = answer.content[0].as_text().unwrap().text.clone();
        (text, answer.is_error == Some(true))
    }
}

#[tokio::test]
async fn claude_can_find_read_and_add_to_notes() {
    let lib = Lib::new().await;
    let notebook = lib.create("notebook", json!({ "name": "Biology", "sort_key": "a0" }));
    let section = lib.create(
        "section",
        json!({ "name": "Cells", "notebook_id": notebook, "sort_key": "a0" }),
    );

    let (made, failed) = lib
        .tool(
            "create_page",
            json!({ "section_id": section, "title": "Respiration", "markdown": "Glycolysis happens in the **cytoplasm**." }),
        )
        .await;
    assert!(!failed, "{made}");

    let (outline, _) = lib.tool("list_notebooks", json!({})).await;
    assert!(outline.contains("# Biology") && outline.contains("- Respiration (page_id "));
    let (hits, _) = lib
        .tool("search_notes", json!({ "query": "cytoplasm" }))
        .await;
    let id = hits
        .split("page_id ")
        .nth(1)
        .unwrap()
        .split(',')
        .next()
        .unwrap();
    let (page, _) = lib.tool("read_page", json!({ "page_id": id })).await;
    assert_eq!(
        page,
        "# Respiration\n\nGlycolysis happens in the cytoplasm."
    );

    let cards = json!([{ "front": "Where is glycolysis?", "back": "Cytoplasm" }]);
    let (added, failed) = lib
        .tool("add_flashcards", json!({ "page_id": id, "cards": cards }))
        .await;
    assert!(!failed, "{added}");
    let (listed, _) = lib.tool("list_flashcards", json!({ "page_id": id })).await;
    assert!(listed.contains("Where is glycolysis? → Cytoplasm"));
}

#[tokio::test]
async fn a_long_page_comes_in_parts() {
    let lib = Lib::new().await;
    let notebook = lib.create("notebook", json!({ "name": "N", "sort_key": "a0" }));
    let section = lib.create(
        "section",
        json!({ "name": "S", "notebook_id": notebook, "sort_key": "a0" }),
    );
    let long = format!("{}end", "é ".repeat(30_000));
    let id = lib.core.write_page(&section, "Long", &long).unwrap();
    let (first, _) = lib.tool("read_page", json!({ "page_id": id })).await;
    assert!(first.ends_with("[Part 1 of 2 of this page.]") && !first.contains("end"));
    let (second, _) = lib
        .tool("read_page", json!({ "page_id": id, "part": 2 }))
        .await;
    assert!(second.contains("end"));
}

#[tokio::test]
async fn an_unknown_id_is_explained_and_nothing_is_added() {
    let lib = Lib::new().await;
    let cards = json!([{ "front": "a", "back": "b" }]);
    for (tool, args) in [
        ("read_page", json!({ "page_id": "nope" })),
        (
            "add_flashcards",
            json!({ "page_id": "nope", "cards": cards }),
        ),
        (
            "create_page",
            json!({ "section_id": "nope", "title": "x", "markdown": "y" }),
        ),
    ] {
        let (text, failed) = lib.tool(tool, args).await;
        assert!(failed && text.contains("list_notebooks"), "{tool}: {text}");
    }
}
