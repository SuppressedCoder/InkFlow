use std::sync::{Arc, Mutex};

use anthropic::transport::mock::MockHttpClient;
use anthropic::types::beta::messages::{BetaMessage, BetaToolUseBlockParam};
use inkflow_core::{Core, Request};
use serde_json::{json, Value};

use super::*;

struct Memory(Mutex<Option<String>>);

impl KeyStore for Memory {
    fn load(&self) -> std::result::Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn save(&self, key: Option<&str>) -> std::result::Result<(), String> {
        *self.0.lock().unwrap() = key.map(Into::into);
        Ok(())
    }
}

struct Lab {
    _dir: tempfile::TempDir,
    core: Arc<Core>,
    api: MockHttpClient,
    ai: Arc<Ai>,
    page: String,
}

fn lab() -> Lab {
    let dir = tempfile::tempdir().unwrap();
    let core = Arc::new(Core::open(dir.path()).unwrap());
    let api = MockHttpClient::new();
    let keys = Memory(Mutex::new(Some("test-key".into())));
    let ai = Arc::new(Ai::new(core.clone(), Box::new(keys)).with_client(api.client()));
    let mut lab = Lab {
        _dir: dir,
        core,
        api,
        ai,
        page: String::new(),
    };
    let notebook = lab.create("notebook", json!({ "name": "N", "sort_key": "a0" }));
    let section = lab.create(
        "section",
        json!({ "name": "S", "notebook_id": notebook, "sort_key": "a0" }),
    );
    lab.page = lab.create(
        "page",
        json!({ "title": "Cells", "section_id": section, "sort_key": "a0" }),
    );
    lab
}

impl Lab {
    fn call(&self, cmd: &str, args: Value) -> Value {
        let request: Request = serde_json::from_value(json!({ "cmd": cmd, "args": args })).unwrap();
        self.core.handle(request).unwrap()
    }

    fn create(&self, table: &str, fields: Value) -> String {
        let row = self.call("node_create", json!({ "table": table, "fields": fields }));
        row["id"].as_str().unwrap().into()
    }

    fn write(&self, texts: &[(&str, &str)]) {
        let put: Vec<_> = texts
            .iter()
            .map(|(id, text)| json!({ "object_id": id, "kind": "text", "text": text }))
            .collect();
        self.call(
            "page_index",
            json!({ "id": self.page, "index": { "put": put, "remove": [] } }),
        );
    }

    fn question(&self, question: &str, ids: &[&str]) -> Ask {
        Ask {
            page_id: self.page.clone(),
            title: "Cells".into(),
            question: question.into(),
            items: ids
                .iter()
                .map(|id| Item {
                    id: (*id).into(),
                    label: "Note".into(),
                    visible: false,
                })
                .collect(),
            image: None,
            selection: None,
            tier: Tier::Everyday,
            month_start: 0,
        }
    }

    async fn ask(&self, ask: Ask) -> (Result<()>, Vec<Event>) {
        let events = Mutex::new(Vec::new());
        let result = self.ai.ask(ask, |e| events.lock().unwrap().push(e)).await;
        (result, events.into_inner().unwrap())
    }

    fn messages(&self) -> Vec<Value> {
        let chat = self.call("chat_load", json!({ "page_id": self.page }));
        chat["messages"].as_array().unwrap().clone()
    }

    fn sent(&self, index: usize) -> Value {
        self.api.requests()[index].json()
    }
}

#[tokio::test]
async fn an_answer_is_streamed_stored_and_counted() {
    let lab = lab();
    lab.write(&[("abcdefgh", "Mitosis has four phases.")]);
    lab.api
        .push_message_stream(BetaMessage::mock("Four phases [[abcde]]."));
    let (result, events) = lab
        .ask(lab.question("How many phases?", &["abcdefgh"]))
        .await;
    result.unwrap();

    let written: String = events
        .iter()
        .filter_map(|e| match e {
            Event::Text { text } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(written, "Four phases [[abcde]].");
    assert!(matches!(events.last(), Some(Event::Done { .. })));
    let messages = lab.messages();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[1]["model"], "claude-haiku-5-5");

    let sent = lab.sent(0);
    assert_eq!(sent["model"], "claude-haiku-5-5");
    let page = &sent["system"][1];
    let text = page["text"].as_str().unwrap();
    assert!(text.contains("<item id=\"abcde\" from=\"Note\">\nMitosis has four phases."));
    assert_eq!(page["cache_control"]["type"], "ephemeral");
}

#[tokio::test]
async fn hard_questions_move_to_the_stronger_model() {
    let lab = lab();
    let call = BetaToolUseBlockParam::builder()
        .id("toolu_1")
        .name(prompt::HAND_OVER)
        .input(json!({}))
        .build();
    lab.api
        .push_message_stream(BetaMessage::mock([BetaContentBlockParam::from(call)]))
        .push_message_stream(BetaMessage::mock("Proof."));
    let (result, events) = lab.ask(lab.question("Prove it", &[])).await;
    result.unwrap();
    let models: Vec<_> = events
        .iter()
        .filter_map(|e| match e {
            Event::Model { model } => Some(*model),
            _ => None,
        })
        .collect();
    assert_eq!(models, ["claude-haiku-5-5", "claude-sonnet-5-6"]);
    let sent = lab.sent(1);
    assert_eq!(sent["fallbacks"], "default");
    assert!(sent.get("tools").is_none());
    assert_eq!(lab.messages()[1]["model"], "claude-sonnet-5-6");
}

#[tokio::test]
async fn a_failed_question_leaves_nothing_behind() {
    let lab = lab();
    let error = json!({ "type": "authentication_error", "message": "invalid x-api-key" });
    lab.api
        .push_json(401, json!({ "type": "error", "error": error }).to_string());
    let (result, _) = lab.ask(lab.question("Hi?", &[])).await;
    assert_eq!(result.unwrap_err().kind, "ai_key");
    assert!(lab.messages().is_empty());
    // The page is free for another try.
    lab.api.push_message_stream(BetaMessage::mock("Hello."));
    lab.ask(lab.question("Hi?", &[])).await.0.unwrap();
}

#[tokio::test]
async fn the_monthly_cap_and_the_off_switch_stop_requests() {
    let lab = lab();
    chats::add_cost(&lab.core.conn(), "claude-haiku-5-5", 2_000_000).unwrap();
    lab.call("setting_set", json!({ "key": "ai.cap", "value": 1.5 }));
    let (result, _) = lab.ask(lab.question("Hi?", &[])).await;
    assert_eq!(result.unwrap_err().kind, "ai_cap");
    lab.call("setting_set", json!({ "key": "ai.on", "value": false }));
    let (result, _) = lab.ask(lab.question("Hi?", &[])).await;
    assert_eq!(result.unwrap_err().kind, "ai_off");
    assert!(lab.api.requests().is_empty());
}

#[tokio::test]
async fn long_chats_continue_from_a_recap() {
    let lab = lab();
    let long = "word ".repeat(1700);
    for i in 0..3 {
        lab.api
            .push_message_stream(BetaMessage::mock(format!("{i} {long}")));
        if i == 2 {
            lab.api
                .push_message(BetaMessage::mock("They studied words."));
        }
        lab.ask(lab.question(&format!("Question {i}"), &[]))
            .await
            .0
            .unwrap();
    }
    lab.api.push_message_stream(BetaMessage::mock("Fine."));
    lab.ask(lab.question("And now?", &[])).await.0.unwrap();
    let sent = lab.api.last_request().json();
    let messages = sent["messages"].as_array().unwrap();
    let first = messages[0].to_string();
    assert!(first.contains("They studied words."));
    // The recap, the four newest messages, and the new question.
    assert_eq!(messages.len(), 6);
    assert_eq!(lab.messages().len(), 8, "people still see the whole chat");
}

#[test]
fn a_long_page_is_cut_to_what_the_question_is_about() {
    let lab = lab();
    let filler = "lorem ipsum ".repeat(1000);
    let ids: Vec<String> = (0..100).map(|i| format!("{i:05}xyz")).collect();
    let texts: Vec<String> = (0..100)
        .map(|i| match i {
            80 => format!("Ribosomes build proteins. {filler}"),
            _ => filler.clone(),
        })
        .collect();
    let pairs: Vec<(&str, &str)> = ids
        .iter()
        .zip(&texts)
        .map(|(id, text)| (&**id, &**text))
        .collect();
    lab.write(&pairs);
    let mut ask = lab.question("What do ribosomes do?", &[]);
    ask.items = ids
        .iter()
        .enumerate()
        .map(|(i, id)| Item {
            id: id.clone(),
            label: format!("Page {i}"),
            visible: i == 50,
        })
        .collect();
    let text = context::page_context(&lab.core, &lab.page, "T", &ask.items, &ask.question).unwrap();
    assert!(text.len() < 260_000);
    for part in [
        "id=\"00080\"",
        "id=\"00081\"",
        "id=\"00050\"",
        "id=\"00000\"",
        "<note>",
    ] {
        assert!(text.contains(part), "{part} is missing");
    }
    assert!(!text.contains("id=\"00099\""));
}

#[test]
fn costs_follow_the_price_list() {
    let usage: anthropic::types::beta::messages::BetaUsage = serde_json::from_value(json!({
        "input_tokens": 1000, "output_tokens": 500,
        "cache_read_input_tokens": 10_000, "cache_creation_input_tokens": 0
    }))
    .unwrap();
    assert_eq!(Tier::Everyday.cost(&usage), 450);
    assert_eq!(Tier::Hard.cost(&usage), 8_000);
    assert_eq!(Tier::Best.cost(&usage), 16_000);
}

#[tokio::test]
async fn cards_and_quizzes_are_drafted_from_the_page() {
    let lab = lab();
    lab.write(&[("abcdefgh", "ATP stores energy.")]);
    let make = |existing: Vec<String>| Make {
        page_id: lab.page.clone(),
        title: "Cells".into(),
        items: vec![Item {
            id: "abcdefgh".into(),
            label: "Note".into(),
            visible: true,
        }],
        image: None,
        images: vec![],
        selection: None,
        existing,
        month_start: 0,
        tier: Tier::default(),
    };
    let reply = json!({ "cards": [
        { "front": "What stores energy?", "back": "ATP", "source": "abcde" },
        { "front": "Blank?", "back": " ", "source": "" },
        { "front": "Unknown source?", "back": "Fine", "source": "zzzzz" },
    ]});
    lab.api
        .push_message_stream(BetaMessage::mock(reply.to_string()));
    let cards = lab
        .ai
        .make_cards(make(vec!["What is ATP?".into()]))
        .await
        .unwrap();
    let sources: Vec<_> = cards.iter().map(|c| c.source.as_str()).collect();
    assert_eq!(sources, ["abcdefgh", ""]);
    let sent = lab.sent(0);
    assert_eq!(sent["output_config"]["format"]["type"], "json_schema");
    assert!(sent["messages"].to_string().contains("- What is ATP?"));
    assert!(sent["system"][1]["text"]
        .as_str()
        .unwrap()
        .contains("ATP stores energy."));

    lab.api
        .push_message_stream(BetaMessage::mock("{\"cards\":[]}"));
    let nothing = lab.ai.make_cards(make(vec![])).await;
    assert_eq!(nothing.unwrap_err().kind, "ai_empty");

    let question = |choices: Value, answer: &str| json!({ "question": "Q", "choices": choices, "answer": answer, "why": "w", "source": "abcde" });
    let reply = json!({ "title": "ATP", "questions": [
        question(json!(["a", "b"]), "b"),
        question(json!(["a", "b"]), "c"),
        question(json!([]), "free"),
    ]});
    lab.api
        .push_message_stream(BetaMessage::mock(reply.to_string()));
    let quiz = lab.ai.make_quiz(make(vec![])).await.unwrap();
    let answers: Vec<_> = quiz.questions.iter().map(|q| q.answer.as_str()).collect();
    assert_eq!(
        answers,
        ["b", "free"],
        "an unanswerable question is dropped"
    );
    assert_eq!(quiz.questions[0].source, "abcdefgh");
}

#[tokio::test]
async fn handwriting_is_read_as_latex_by_the_model_asked_for() {
    let lab = lab();
    let make = |tier| Make {
        page_id: lab.page.clone(),
        title: "Algebra".into(),
        items: vec![],
        image: Some("aW5r".into()),
        images: vec![],
        selection: None,
        existing: vec![],
        month_start: 0,
        tier,
    };
    // One backslash instead of two makes `\f` a form feed, as models sometimes do.
    lab.api.push_message_stream(BetaMessage::mock(
        r#"{"equations":["$\frac{1}{2}$"," "],"unsure":"2 or z"}"#,
    ));
    let math = lab.ai.read_math(make(Tier::Hard)).await.unwrap();
    assert_eq!(math.equations, ["\\frac{1}{2}"]);
    assert_eq!(math.unsure, "2 or z");
    let sent = lab.sent(0);
    assert_eq!(sent["model"], Tier::Hard.model());
    assert_eq!(sent["messages"][0]["content"][0]["type"], "image");

    lab.api
        .push_message_stream(BetaMessage::mock(r#"{"equations":[],"unsure":""}"#));
    let nothing = lab.ai.read_math(make(Tier::Everyday)).await;
    assert_eq!(nothing.unwrap_err().kind, "ai_empty");
}

#[tokio::test]
async fn handwriting_is_read_as_words() {
    let lab = lab();
    let make: Make = serde_json::from_value(json!({
        "page_id": lab.page, "title": "Cells", "items": [], "image": "aW5r", "month_start": 0
    }))
    .unwrap();
    lab.api.push_message_stream(BetaMessage::mock(
        r#"{"text":" Cells divide\nby $\frac{1}{2}$ ","unsure":"divide or decide"}"#,
    ));
    let read = lab.ai.read_text(make).await.unwrap();
    assert_eq!(read.text, "Cells divide\nby $\\frac{1}{2}$");
    assert_eq!(read.unsure, "divide or decide");
    assert!(lab.sent(0)["system"][0]["text"]
        .as_str()
        .unwrap()
        .contains("typed text"));
}

#[tokio::test]
async fn exam_questions_come_from_a_request_and_a_file() {
    let lab = lab();
    let ask: Practice = serde_json::from_value(json!({
        "page_id": lab.page, "title": "Cells", "items": [], "images": ["cGFnZQ==", "cGFnZQ=="],
        "month_start": 0, "tier": "hard",
        "wanted": {
            "request": "", "exam": "AP Biology", "kinds": "both", "count": 3, "keep": true,
            "file_name": "Set.pdf", "file_text": "1. Which organelle", "from_page": false
        }
    }))
    .unwrap();
    let question = |kind: &str, choices: Value, answer: &str, parts: Value| {
        json!({
            "kind": kind, "stem": "Rates: $\\frac{dV}{dt}$", "figure": "", "missing": "",
            "calculator": "no", "choices": choices, "answer": answer, "why": "", "sourced": false,
            "parts": parts
        })
    };
    let reply = json!({ "note": "", "questions": [
        question("mcq", json!(["(A) One", "(B) Two"]), "B", json!([])),
        question("frq", json!([]), "", json!([
            { "label": "(a)", "prompt": "Find it.", "rubric": ["Right value"], "solution": "2" }
        ])),
    ]});
    lab.api
        .push_message_stream(BetaMessage::mock(reply.to_string()));
    let set = lab.ai.make_practice(ask).await.unwrap();
    assert_eq!(set.questions[0].choices, ["One", "Two"]);
    assert_eq!(set.questions[1].parts[0].label, "a");
    let sent = lab.sent(0);
    assert_eq!(sent["model"], Tier::Hard.model());
    let content = sent["messages"][0]["content"].as_array().unwrap();
    assert_eq!(content.iter().filter(|c| c["type"] == "image").count(), 2);
    let asked = content.last().unwrap()["text"].as_str().unwrap();
    assert!(asked.contains("<file name=\"Set.pdf\">\n1. Which organelle"));
}
