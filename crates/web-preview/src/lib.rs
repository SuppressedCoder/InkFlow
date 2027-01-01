//! The core in a browser tab. `src/lib/preview/in-tab.ts` calls it where the desktop app
//! would use Tauri's IPC. The library lives in memory; the browser keeps files and a copy.

#[cfg(target_family = "wasm")]
mod sync;

use std::sync::Arc;

use inkflow_core::{assets, chats, context, exam, latex, prompt, Core, Error, Request};
use serde_json::json;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Preview(Arc<Core>);

/// Errors cross as JSON, in the same shape as in the desktop app.
fn answer<T: serde::Serialize>(result: Result<T, Error>) -> Result<String, String> {
    match result {
        Ok(value) => Ok(json!(value).to_string()),
        Err(e) => Err(json!(e).to_string()),
    }
}

/// The host takes one text, without a separate place for instructions or a schema.
fn shaped(system: &str, request: &str, schema: &serde_json::Value) -> String {
    format!("{system}\n\n{request}\n\nAnswer only with JSON that follows this schema: {schema}")
}

#[wasm_bindgen]
impl Preview {
    /// Opens what `bytes` gave earlier, or a new library.
    #[wasm_bindgen(constructor)]
    pub fn new(saved: Option<Vec<u8>>) -> Result<Preview, String> {
        let core = Core::in_memory(saved.as_deref());
        core.map(|core| Self(Arc::new(core)))
            .map_err(|e| json!(e).to_string())
    }

    pub fn bytes(&self) -> Result<Vec<u8>, String> {
        self.0.bytes().map_err(|e| json!(e).to_string())
    }

    pub fn invoke(&self, request: &str) -> Result<String, String> {
        let request = serde_json::from_str::<Request>(request).map_err(Error::from);
        answer(request.and_then(|request| self.0.handle(request)))
    }

    /// Goes up with every row written, so that nothing is stored twice.
    pub fn changes(&self) -> f64 {
        self.0.conn().total_changes() as f64
    }

    /// Whether a request leaves something to send to other devices.
    pub fn is_change(request: &str) -> bool {
        serde_json::from_str::<Request>(request).is_ok_and(|request| request.is_change())
    }

    /// Remembers a file and gives its hash and details. The caller keeps the content.
    pub fn import(&self, name: &str, mime: &str, data: &[u8]) -> Result<String, String> {
        answer(assets::register(&self.0.conn(), name, mime, data))
    }

    /// Adds a page of typed text and gives its id.
    pub fn write_page(&self, section: &str, title: &str, text: &str) -> Result<String, String> {
        answer(self.0.write_page(section, title, text))
    }

    /// The page as text for Claude. `items` is a list of [`context::Item`].
    pub fn context(
        &self,
        page: &str,
        title: &str,
        items: &str,
        question: &str,
    ) -> Result<String, String> {
        let items = serde_json::from_str::<Vec<context::Item>>(items).map_err(Error::from);
        answer(items.and_then(|i| context::page_context(&self.0, page, title, &i, question)))
    }

    /// Stores a question and gives it with the messages before it.
    pub fn chat_ask(&self, page: &str, question: &str) -> Result<String, String> {
        let conn = self.0.conn();
        answer((|| {
            let mut chat = chats::latest(&conn, page)?;
            if chat.id.is_empty() {
                chat = chats::create(&conn, page)?;
            }
            let asked = chats::add(&conn, &chat.id, "user", question, "")?;
            Ok(json!({ "chat": chat.id, "before": chat.messages, "asked": asked }))
        })())
    }

    pub fn chat_answer(&self, chat: &str, text: &str, model: &str) -> Result<String, String> {
        let conn = self.0.conn();
        answer(chats::add(&conn, chat, "assistant", text, model))
    }

    /// Forgets a question that got no answer.
    pub fn chat_forget(&self, message: &str) -> Result<String, String> {
        answer(chats::remove(&self.0.conn(), message))
    }

    /// Mends the LaTeX in text that Claude returned as JSON.
    pub fn mend_latex(text: &str) -> String {
        latex::mend(text)
    }

    /// Everything to ask Claude for exam questions, with the shape of the answer.
    /// `wanted` is an [`exam::Wanted`].
    pub fn practice_prompt(wanted: &str) -> Result<String, String> {
        let wanted = serde_json::from_str::<exam::Wanted>(wanted).map_err(Error::from);
        answer(wanted.map(|w| shaped(exam::WRITER, &w.prompt(), &exam::set_schema())))
    }

    /// Checks the questions that Claude returned. Null if none can be used.
    pub fn practice_set(wanted: &str, reply: &str) -> Result<String, String> {
        answer((|| {
            let set = serde_json::from_str(reply)?;
            Ok(exam::clean_set(set, &serde_json::from_str(wanted)?))
        })())
    }

    /// Everything to ask Claude to score an answer. `work` is an [`exam::Work`].
    pub fn check_prompt(work: &str) -> Result<String, String> {
        let work = serde_json::from_str::<exam::Work>(work).map_err(Error::from);
        answer(work.map(|w| shaped(exam::GRADER, &w.check_prompt(), &exam::marks_schema())))
    }

    /// Checks the score that Claude returned. Null if it doesn't fit the rubric.
    pub fn check_marks(work: &str, reply: &str) -> Result<String, String> {
        answer((|| {
            let marks = serde_json::from_str(reply)?;
            Ok(exam::clean_marks(marks, &serde_json::from_str(work)?))
        })())
    }

    /// Everything to ask Claude for a clean copy of an answer. `work` is an [`exam::Work`].
    pub fn tidy_prompt(work: &str) -> Result<String, String> {
        let work = serde_json::from_str::<exam::Work>(work).map_err(Error::from);
        answer(work.map(|w| shaped(exam::TIDIER, &w.tidy_prompt(), &exam::tidy_schema())))
    }

    /// Checks the copy that Claude returned. Null if it can't be used.
    pub fn tidied(work: &str, reply: &str) -> Result<String, String> {
        answer((|| {
            let tidied = serde_json::from_str(reply)?;
            Ok(exam::clean_tidied(tidied, &serde_json::from_str(work)?))
        })())
    }

    /// What Claude is told when it answers questions, makes cards or a quiz, or reads handwriting.
    pub fn prompt(kind: &str) -> String {
        match kind {
            "cards" => format!("{}\n\n{}", prompt::MAKER, prompt::MAKE_CARDS),
            "quiz" => format!("{}\n\n{}", prompt::MAKER, prompt::MAKE_QUIZ),
            "math" => format!("{}\n\n{}", prompt::READER, prompt::READ_MATH),
            "text" => format!("{}\n\n{}", prompt::TEXT_READER, prompt::READ_TEXT),
            _ => prompt::SYSTEM.into(),
        }
    }
}
