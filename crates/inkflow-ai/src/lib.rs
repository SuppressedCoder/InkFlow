//! Asking Claude about a page. The UI sends a question; this crate gathers the page's
//! text, talks to the Claude API, and reports the answer as it is written.

mod context;
mod error;
mod make;
mod models;
mod prompt;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anthropic::types::beta::messages::{
    BetaBase64ImageSourceMediaType, BetaCacheControl, BetaContentBlock, BetaContentBlockParam,
    BetaFallbacksParam, BetaImageBlockParam, BetaMessageParam, BetaOutputConfig, BetaStopReason,
    BetaTextBlockParam, BetaTool, BetaToolInputSchema, MessageCreateParams,
};
use anthropic::types::models::ModelListParams;
use anthropic::{Client, ClientBuilder};
use inkflow_core::chats::{self, Chat, Message};
use inkflow_core::{settings, Core};
use serde::{Deserialize, Serialize};
use tokio::sync::Notify;

pub use context::Item;
pub use error::Error;
pub use make::{CardDraft, Make, Question, QuizDraft};
pub use models::Tier;

type Result<T> = std::result::Result<T, Error>;

const DEFAULT_CAP_DOLLARS: f64 = 5.0;
/// Older messages are folded into a recap once a chat holds this much text.
const RECAP_AFTER_CHARS: usize = 24_000;
const RECAP_KEEPS: usize = 4;

/// Where the API key is kept. The desktop app uses the system's own credential store.
pub trait KeyStore: Send + Sync {
    fn load(&self) -> std::result::Result<Option<String>, String>;
    fn save(&self, key: Option<&str>) -> std::result::Result<(), String>;
}

#[derive(Debug, Deserialize)]
pub struct Ask {
    pub page_id: String,
    pub title: String,
    pub question: String,
    /// Everything on the page, in reading order.
    pub items: Vec<Item>,
    /// A JPEG of what is on screen, in base64.
    #[serde(default)]
    pub image: Option<String>,
    /// Text the student has selected. Empty when only ink or pictures are selected.
    #[serde(default)]
    pub selection: Option<String>,
    #[serde(default)]
    pub tier: Tier,
    /// When the current month began on this computer's clock, for the spending cap.
    pub month_start: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    Started {
        question: Message,
    },
    /// Another model has taken over; anything written so far is void.
    Model {
        model: &'static str,
    },
    Text {
        text: String,
    },
    Done {
        answer: Message,
        cost: i64,
    },
}

struct Answer {
    text: String,
    stop: Option<BetaStopReason>,
    hand_over: bool,
    cost: i64,
}

pub struct Ai {
    core: Arc<Core>,
    keys: Box<dyn KeyStore>,
    /// The key once read, so the system store is asked only once.
    key: Mutex<Option<String>>,
    base_url: Option<String>,
    http: Option<Client>,
    /// Answers being written, by page.
    running: Mutex<HashMap<String, Arc<Notify>>>,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Ai {
    pub fn new(core: Arc<Core>, keys: Box<dyn KeyStore>) -> Self {
        Self {
            core,
            keys,
            key: Mutex::new(None),
            base_url: None,
            http: None,
            running: Mutex::default(),
        }
    }

    /// Talks to another server, for UI tests.
    pub fn with_base_url(mut self, url: Option<String>) -> Self {
        self.base_url = url;
        self
    }

    /// Uses a ready-made client, for tests.
    pub fn with_client(mut self, client: Client) -> Self {
        self.http = Some(client);
        self
    }

    fn load_key(&self) -> Result<Option<String>> {
        let mut key = lock(&self.key);
        if key.is_none() {
            *key = self.keys.load().map_err(|e| {
                Error::new(
                    "ai_key",
                    format!("Your saved API key couldn't be read: {e}"),
                )
            })?;
        }
        Ok(key.clone())
    }

    /// Reads the credential store, which can block, so call it off the main thread.
    pub fn has_key(&self) -> Result<bool> {
        Ok(self.load_key()?.is_some())
    }

    fn client_for(&self, key: &str) -> Result<Client> {
        if let Some(client) = &self.http {
            return Ok(client.clone());
        }
        let mut builder = ClientBuilder::new()
            .api_key(key)
            .connect_timeout(Duration::from_secs(15))
            .max_retries(2);
        if let Some(url) = &self.base_url {
            builder = builder.base_url(url);
        }
        builder
            .build()
            .map_err(|e| Error::new("ai_key", format!("That key can't be used: {e}")))
    }

    /// Checks a key with Claude, then stores it. `None` forgets the stored one.
    pub async fn set_key(self: &Arc<Self>, key: Option<String>) -> Result<()> {
        let key = key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty());
        if let Some(key) = &key {
            self.client_for(key)?
                .models()
                .list(ModelListParams::new().limit(1))
                .await?;
        }
        let this = self.clone();
        let kept = key.clone();
        tokio::task::spawn_blocking(move || this.keys.save(kept.as_deref()))
            .await
            .map_err(|e| Error::new("ai_key", e.to_string()))?
            .map_err(|e| Error::new("ai_key", format!("The key couldn't be saved: {e}")))?;
        *lock(&self.key) = key;
        Ok(())
    }

    /// Ends the answer being written on a page. What has arrived is kept.
    pub fn stop(&self, page_id: &str) {
        if let Some(stop) = lock(&self.running).get(page_id) {
            stop.notify_one();
        }
    }

    fn check_allowed(&self, month_start: i64) -> Result<()> {
        let conn = self.core.conn();
        if settings::get(&conn, "ai.on")? == Some(false.into()) {
            return Err(Error::new("ai_off", "Claude is turned off in Settings."));
        }
        let cap = match settings::get(&conn, "ai.cap")? {
            None => DEFAULT_CAP_DOLLARS,
            Some(value) => value.as_f64().unwrap_or(f64::INFINITY),
        };
        let spent = chats::cost_since(&conn, month_start)? as f64 / 1e6;
        if spent >= cap {
            return Err(Error::new(
                "ai_cap",
                format!("You've reached your ${cap:.2} limit for this month. You can raise it in Settings."),
            ));
        }
        Ok(())
    }

    /// A client with the stored key, if Claude may be used right now.
    async fn ready_client(self: &Arc<Self>, month_start: i64) -> Result<Client> {
        self.check_allowed(month_start)?;
        let this = self.clone();
        let key = tokio::task::spawn_blocking(move || this.load_key())
            .await
            .map_err(|e| Error::new("ai_key", e.to_string()))??
            .ok_or_else(Error::no_key)?;
        self.client_for(&key)
    }

    /// Answers a question, calling `emit` as things happen. On failure nothing of the
    /// exchange is stored, so the question can simply be asked again.
    pub async fn ask(self: &Arc<Self>, ask: Ask, emit: impl Fn(Event) + Send + Sync) -> Result<()> {
        let question = ask.question.trim().to_string();
        if question.is_empty() {
            return Err(Error::new("invalid", "Type a question first."));
        }
        let client = self.ready_client(ask.month_start).await?;

        let stop = Arc::new(Notify::new());
        {
            let mut running = lock(&self.running);
            if running.contains_key(&ask.page_id) {
                return Err(Error::new(
                    "ai_busy",
                    "Claude is still answering your last question.",
                ));
            }
            running.insert(ask.page_id.clone(), stop.clone());
        }
        let result = self.exchange(&client, &ask, &question, &stop, &emit).await;
        lock(&self.running).remove(&ask.page_id);
        let chat = result?;
        // The answer is already on screen; a recap that fails is simply tried next time.
        if let Err(e) = self.recap(&client, chat).await {
            eprintln!("Shortening a chat failed: {e}");
        }
        Ok(())
    }

    async fn exchange(
        &self,
        client: &Client,
        ask: &Ask,
        question: &str,
        stop: &Notify,
        emit: &(impl Fn(Event) + Send + Sync),
    ) -> Result<Chat> {
        let context =
            context::page_context(&self.core, &ask.page_id, &ask.title, &ask.items, question)?;
        let (mut chat, asked) = {
            let conn = self.core.conn();
            let mut chat = chats::latest(&conn, &ask.page_id)?;
            if chat.id.is_empty() {
                chat = chats::create(&conn, &ask.page_id)?;
            }
            let asked = chats::add(&conn, &chat.id, "user", question, "")?;
            (chat, asked)
        };
        emit(Event::Started {
            question: asked.clone(),
        });
        let messages = conversation(&chat, question, ask);

        let mut tier = ask.tier;
        let mut cost = 0;
        let outcome = loop {
            emit(Event::Model {
                model: tier.model(),
            });
            let answer = self
                .stream(client, tier, &context, messages.clone(), stop, emit)
                .await;
            match answer {
                Ok(answer) if answer.hand_over => {
                    cost += answer.cost;
                    tier = Tier::Hard;
                }
                Ok(answer) => {
                    cost += answer.cost;
                    break finished(answer);
                }
                Err(e) => break Err(e),
            }
        };
        let conn = self.core.conn();
        match outcome {
            Ok(text) => {
                let answer = chats::add(&conn, &chat.id, "assistant", &text, tier.model())?;
                chat.messages.push(asked);
                chat.messages.push(answer.clone());
                emit(Event::Done { answer, cost });
                Ok(chat)
            }
            Err(e) => {
                chats::remove(&conn, &asked.id)?;
                Err(e)
            }
        }
    }

    async fn stream(
        &self,
        client: &Client,
        tier: Tier,
        context: &str,
        messages: Vec<BetaMessageParam>,
        stop: &Notify,
        emit: &(impl Fn(Event) + Send + Sync),
    ) -> Result<Answer> {
        // The page is the same from one question to the next, so it is cached.
        let system = [
            BetaTextBlockParam::new(prompt::SYSTEM),
            BetaTextBlockParam::new(context).cache_control(BetaCacheControl::ephemeral()),
        ];
        let mut params = MessageCreateParams::new(tier.model(), messages, tier.max_tokens())
            .system(system)
            .output_config(BetaOutputConfig::new().effort(tier.effort()));
        if tier == Tier::Everyday {
            params = params.add_tool(
                BetaTool::new(prompt::HAND_OVER, BetaToolInputSchema::new())
                    .description(prompt::HAND_OVER_DESCRIPTION.to_string()),
            );
        } else {
            // Another model takes over if this one's safety checks decline by mistake.
            params = params
                .add_beta("server-side-fallback-2026-07-01")
                .fallbacks(BetaFallbacksParam::Default);
        }
        let mut stream = client
            .beta()
            .messages()
            .create_stream(params)
            .accumulate()
            .await?;
        let mut written = String::new();
        let stopped = loop {
            tokio::select! {
                event = stream.try_next() => match event? {
                    Some(event) => if let Some(text) = event.text_delta() {
                        written.push_str(text);
                        emit(Event::Text { text: text.to_string() });
                    },
                    None => break false,
                },
                () = stop.notified() => break true,
            }
        };
        if stopped {
            // The final count never arrives, so the output is estimated from its length.
            let cost = stream.message_so_far().map_or(0, |m| {
                let mut usage = m.usage.clone();
                usage.output_tokens = usage.output_tokens.max(written.len() as i64 / 4);
                tier.cost(&usage)
            });
            self.record(tier, cost)?;
            return Ok(Answer {
                text: written,
                stop: Some(BetaStopReason::EndTurn),
                hand_over: false,
                cost,
            });
        }
        let message = stream.final_message().await?;
        let cost = tier.cost(&message.usage);
        self.record(tier, cost)?;
        // Text before a fallback came from the model that declined.
        let answer = message
            .content
            .rsplit(|b| matches!(b, BetaContentBlock::Fallback(_)))
            .next()
            .unwrap_or_default();
        let text = answer
            .iter()
            .filter_map(|b| match b {
                BetaContentBlock::Text(t) => Some(t.text.as_str()),
                _ => None,
            })
            .collect();
        let hand_over = message.tool_uses().any(|t| t.name == prompt::HAND_OVER);
        Ok(Answer {
            text,
            hand_over,
            stop: message.stop_reason,
            cost,
        })
    }

    fn record(&self, tier: Tier, cost: i64) -> Result<()> {
        chats::add_cost(&self.core.conn(), tier.model(), cost)?;
        Ok(())
    }

    /// Replaces the older part of a long chat with a summary, so requests stay small.
    async fn recap(&self, client: &Client, chat: Chat) -> Result<()> {
        let recent = since_recap(&chat);
        let length: usize = recent.iter().map(|m| m.content.len()).sum();
        if length < RECAP_AFTER_CHARS || recent.len() <= RECAP_KEEPS {
            return Ok(());
        }
        let old = &recent[..recent.len() - RECAP_KEEPS];
        let mut transcript = String::new();
        if !chat.recap.is_empty() {
            transcript = format!("Notes so far:\n{}\n\n", chat.recap);
        }
        for m in old {
            let who = if m.role == "user" {
                "Student"
            } else {
                "Helper"
            };
            transcript.push_str(&format!("{who}: {}\n\n", m.content));
        }
        let tier = Tier::Everyday;
        let params = MessageCreateParams::new(
            tier.model(),
            [BetaMessageParam::user(transcript)],
            tier.max_tokens(),
        )
        .system([BetaTextBlockParam::new(prompt::RECAP)])
        .output_config(BetaOutputConfig::new().effort(tier.effort()));
        let message = client.beta().messages().create(params).await?;
        self.record(tier, tier.cost(&message.usage))?;
        let text = message.text();
        if let (Some(last), Some(BetaStopReason::EndTurn), false) =
            (old.last(), &message.stop_reason, text.trim().is_empty())
        {
            chats::set_recap(&self.core.conn(), &chat.id, text.trim(), &last.id)?;
        }
        Ok(())
    }
}

fn since_recap(chat: &Chat) -> Vec<&Message> {
    // Ids sort by time, and an empty `recap_through` sorts before all of them.
    chat.messages
        .iter()
        .filter(|m| m.id > chat.recap_through)
        .collect()
}

fn conversation(chat: &Chat, question: &str, ask: &Ask) -> Vec<BetaMessageParam> {
    let mut messages = Vec::new();
    if !chat.recap.is_empty() {
        messages.push(BetaMessageParam::user(format!(
            "Notes on our conversation so far:\n{}",
            chat.recap
        )));
    }
    let earlier = since_recap(chat);
    for (i, m) in earlier.iter().enumerate() {
        messages.push(if m.role == "user" {
            BetaMessageParam::user(m.content.as_str())
        } else {
            let mut text = BetaTextBlockParam::new(m.content.as_str());
            if i + 1 == earlier.len() {
                text = text.cache_control(BetaCacheControl::ephemeral());
            }
            BetaMessageParam::assistant([BetaContentBlockParam::from(text)])
        });
    }
    let mut content: Vec<BetaContentBlockParam> = Vec::new();
    if let Some(image) = &ask.image {
        content.push(
            BetaImageBlockParam::from_base64(image, BetaBase64ImageSourceMediaType::Jpeg).into(),
        );
    }
    if let Some(selection) = &ask.selection {
        content.push(BetaContentBlockParam::text(format!(
            "The question is about what the student has selected. The image, if any, shows only \
             the selection.\n<selection>\n{selection}\n</selection>"
        )));
    }
    content.push(BetaContentBlockParam::text(question));
    messages.push(BetaMessageParam::user(content));
    messages
}

fn finished(answer: Answer) -> Result<String> {
    let text = answer.text.trim();
    match answer.stop {
        Some(BetaStopReason::Refusal) => Err(Error::new(
            "ai_refused",
            "Claude declined to answer this. Try asking in a different way.",
        )),
        Some(BetaStopReason::MaxTokens) if !text.is_empty() => Ok(format!(
            "{text}\n\n*The answer was cut off because it got too long. Ask Claude to continue.*"
        )),
        _ if text.is_empty() => Err(Error::new("ai_empty", "No answer came back. Try again.")),
        _ => Ok(text.to_string()),
    }
}

#[cfg(test)]
mod tests;
