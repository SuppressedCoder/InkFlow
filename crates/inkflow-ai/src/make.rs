//! Study material made from a page. Claude returns JSON that follows a schema.

use anthropic::types::beta::messages::{
    BetaBase64ImageSourceMediaType, BetaCacheControl, BetaContentBlockParam, BetaEffortLevel,
    BetaImageBlockParam, BetaJsonOutputFormat, BetaMessageParam, BetaOutputConfig, BetaStopReason,
    BetaTextBlockParam, MessageCreateParams,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use inkflow_core::{context, exam, latex, prompt};

use crate::{Ai, Error, Item, Result, Tier};

const MAX_TOKENS: i64 = 16_000;

#[derive(Debug, Deserialize)]
pub struct Make {
    pub page_id: String,
    pub title: String,
    /// Everything on the page, in reading order.
    pub items: Vec<Item>,
    /// A JPEG of what is on screen, in base64.
    #[serde(default)]
    pub image: Option<String>,
    /// More JPEGs, such as the pages of an attached file.
    #[serde(default)]
    pub images: Vec<String>,
    /// Text the student has selected, to make material from that alone.
    #[serde(default)]
    pub selection: Option<String>,
    /// Fronts of the cards the page already has.
    #[serde(default)]
    pub existing: Vec<String>,
    pub month_start: i64,
    /// Which model reads or writes. Study material always comes from the everyday one.
    #[serde(default)]
    pub tier: Tier,
}

/// A request for questions laid out like an AP exam.
#[derive(Debug, Deserialize)]
pub struct Practice {
    #[serde(flatten)]
    pub make: Make,
    pub wanted: exam::Wanted,
}

/// A student's work on an exam question, with a picture for each part written by hand.
#[derive(Debug, Deserialize)]
pub struct OnWork {
    #[serde(flatten)]
    pub make: Make,
    pub work: exam::Work,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CardDraft {
    pub front: String,
    pub back: String,
    /// The id of the item it came from, or empty.
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Question {
    pub question: String,
    /// Four choices, or none for a question answered in the student's own words.
    pub choices: Vec<String>,
    /// The right choice word for word, or a model answer.
    pub answer: String,
    pub why: String,
    /// The id of the item it came from, or empty.
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QuizDraft {
    pub title: String,
    pub questions: Vec<Question>,
}

/// Handwritten math as LaTeX, for the student to check.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HandMath {
    /// One for each line, without dollar signs.
    pub equations: Vec<String>,
    /// What could not be read for certain, or empty.
    pub unsure: String,
}

/// Handwriting as typed text, for the student to check.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HandText {
    /// Plain text, with math between dollar signs.
    pub text: String,
    /// What could not be read for certain, or empty.
    pub unsure: String,
}

#[derive(Deserialize)]
struct Cards {
    cards: Vec<CardDraft>,
}

fn cards_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["cards"],
        "properties": {
            "cards": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["front", "back", "source"],
                    "properties": {
                        "front": { "type": "string" },
                        "back": { "type": "string" },
                        "source": { "type": "string" }
                    }
                }
            }
        }
    })
}

fn quiz_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["title", "questions"],
        "properties": {
            "title": { "type": "string" },
            "questions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["question", "choices", "answer", "why", "source"],
                    "properties": {
                        "question": { "type": "string" },
                        "choices": { "type": "array", "items": { "type": "string" } },
                        "answer": { "type": "string" },
                        "why": { "type": "string" },
                        "source": { "type": "string" }
                    }
                }
            }
        }
    })
}

fn math_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["equations", "unsure"],
        "properties": {
            "equations": { "type": "array", "items": { "type": "string" } },
            "unsure": { "type": "string" }
        }
    })
}

fn text_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["text", "unsure"],
        "properties": {
            "text": { "type": "string" },
            "unsure": { "type": "string" }
        }
    })
}

/// What Claude is told and what it has to return.
struct Job {
    system: &'static str,
    request: String,
    schema: Value,
    tier: Tier,
}

fn study_job(request: String, schema: Value) -> Job {
    Job {
        system: prompt::MAKER,
        request,
        schema,
        tier: Tier::Everyday,
    }
}

impl Make {
    /// The whole id of the object Claude cites, because the UI knows no short ones.
    fn source(&self, short: &str) -> String {
        let short = short.trim_matches(['[', ']']);
        let item = self.items.iter().find(|i| context::cite_id(&i.id) == short);
        item.map(|i| i.id.clone()).unwrap_or_default()
    }
}

impl Ai {
    /// Drafts flashcards for the student to look over. Nothing is stored.
    pub async fn make_cards(self: &std::sync::Arc<Self>, make: Make) -> Result<Vec<CardDraft>> {
        let mut request = String::from(prompt::MAKE_CARDS);
        if !make.existing.is_empty() {
            request.push_str("\n\nThe page already has these cards, so make others:\n");
            for front in &make.existing {
                request.push_str(&format!("- {front}\n"));
            }
        }
        let made: Cards = self.make(&make, study_job(request, cards_schema())).await?;
        let mut cards = made.cards;
        cards.retain(|c| !c.front.trim().is_empty() && !c.back.trim().is_empty());
        for card in &mut cards {
            card.front = latex::mend(&card.front);
            card.back = latex::mend(&card.back);
            card.source = make.source(&card.source);
        }
        if cards.is_empty() {
            return Err(Error::new(
                "ai_empty",
                "Claude found nothing on this page to make cards from.",
            ));
        }
        Ok(cards)
    }

    /// Writes a quiz. Nothing is stored.
    pub async fn make_quiz(self: &std::sync::Arc<Self>, make: Make) -> Result<QuizDraft> {
        let mut quiz: QuizDraft = self
            .make(&make, study_job(prompt::MAKE_QUIZ.into(), quiz_schema()))
            .await?;
        quiz.title = latex::mend(&quiz.title);
        for question in &mut quiz.questions {
            for text in [
                &mut question.question,
                &mut question.answer,
                &mut question.why,
            ] {
                *text = latex::mend(text);
            }
            for choice in &mut question.choices {
                *choice = latex::mend(choice);
            }
        }
        // A question whose answer isn't among its choices can't be answered right.
        quiz.questions
            .retain(|q| q.choices.is_empty() || q.choices.iter().any(|c| c == &q.answer));
        for question in &mut quiz.questions {
            question.source = make.source(&question.source);
        }
        if quiz.questions.is_empty() {
            return Err(Error::new(
                "ai_empty",
                "Claude found nothing on this page to ask about.",
            ));
        }
        Ok(quiz)
    }

    /// Reads the handwriting in the image. Nothing is stored.
    pub async fn read_math(self: &std::sync::Arc<Self>, make: Make) -> Result<HandMath> {
        let job = Job {
            system: prompt::READER,
            request: prompt::READ_MATH.into(),
            schema: math_schema(),
            tier: make.tier,
        };
        let mut math: HandMath = self.make(&make, job).await?;
        for tex in &mut math.equations {
            *tex = latex::mend(tex).trim().trim_matches('$').trim().into();
        }
        math.equations.retain(|tex| !tex.is_empty());
        if math.equations.is_empty() {
            return Err(Error::new(
                "ai_empty",
                "Claude found no math in this handwriting.",
            ));
        }
        Ok(math)
    }

    /// Reads the handwriting in the image as words. Nothing is stored.
    pub async fn read_text(self: &std::sync::Arc<Self>, make: Make) -> Result<HandText> {
        let job = Job {
            system: prompt::TEXT_READER,
            request: prompt::READ_TEXT.into(),
            schema: text_schema(),
            tier: make.tier,
        };
        let mut read: HandText = self.make(&make, job).await?;
        read.text = latex::mend(&read.text).trim().into();
        if read.text.is_empty() {
            return Err(Error::new(
                "ai_empty",
                "Claude found no words in this handwriting.",
            ));
        }
        Ok(read)
    }

    /// Writes exam questions, or lays out the ones given. Nothing is stored.
    pub async fn make_practice(self: &std::sync::Arc<Self>, ask: Practice) -> Result<exam::Set> {
        let job = Job {
            system: exam::WRITER,
            request: ask.wanted.prompt(),
            schema: exam::set_schema(),
            tier: ask.make.tier,
        };
        let set: exam::Set = self.make(&ask.make, job).await?;
        exam::clean_set(set, &ask.wanted).ok_or_else(|| {
            Error::new(
                "ai_empty",
                "Claude found no question there. Say what it should be about, or paste the \
                 whole question.",
            )
        })
    }

    /// Scores the work against the rubric. Nothing is stored.
    pub async fn check_work(self: &std::sync::Arc<Self>, ask: OnWork) -> Result<exam::Marks> {
        let job = Job {
            system: exam::GRADER,
            request: ask.work.check_prompt(),
            schema: exam::marks_schema(),
            tier: ask.make.tier,
        };
        let marks: exam::Marks = self.make(&ask.make, job).await?;
        exam::clean_marks(marks, &ask.work).ok_or_else(|| {
            Error::new(
                "ai_empty",
                "Claude's score didn't fit the rubric. Try once more.",
            )
        })
    }

    /// Copies messy work as clean text, mistakes and all. Nothing is stored.
    pub async fn tidy_work(self: &std::sync::Arc<Self>, ask: OnWork) -> Result<exam::Tidied> {
        let job = Job {
            system: exam::TIDIER,
            request: ask.work.tidy_prompt(),
            schema: exam::tidy_schema(),
            tier: ask.make.tier,
        };
        let tidied: exam::Tidied = self.make(&ask.make, job).await?;
        exam::clean_tidied(tidied, &ask.work)
            .ok_or_else(|| Error::new("ai_empty", "Claude couldn't read this work. Try once more."))
    }

    async fn make<T: serde::de::DeserializeOwned>(
        self: &std::sync::Arc<Self>,
        make: &Make,
        job: Job,
    ) -> Result<T> {
        let client = self.ready_client(make.month_start).await?;
        let page = context::page_context(
            &self.core,
            &make.page_id,
            &make.title,
            &make.items,
            make.selection.as_deref().unwrap_or(&make.title),
        )?;
        let mut content: Vec<BetaContentBlockParam> = Vec::new();
        for image in make.image.iter().chain(&make.images) {
            content.push(
                BetaImageBlockParam::from_base64(image, BetaBase64ImageSourceMediaType::Jpeg)
                    .into(),
            );
        }
        if let Some(selection) = &make.selection {
            content.push(BetaContentBlockParam::text(format!(
                "Use only what the student has selected. The image, if any, shows only the \
                 selection.\n<selection>\n{selection}\n</selection>"
            )));
        }
        content.push(BetaContentBlockParam::text(job.request));
        let tier = job.tier;
        let most = MAX_TOKENS.max(tier.max_tokens());
        let params =
            MessageCreateParams::new(tier.model(), [BetaMessageParam::user(content)], most)
                .system([
                    BetaTextBlockParam::new(job.system),
                    BetaTextBlockParam::new(page).cache_control(BetaCacheControl::ephemeral()),
                ])
                .output_config(
                    BetaOutputConfig::new()
                        .effort(BetaEffortLevel::Medium)
                        .format(BetaJsonOutputFormat::new(job.schema)),
                );
        // Streamed only so that a long answer can't time out.
        let mut stream = client
            .beta()
            .messages()
            .create_stream(params)
            .accumulate()
            .await?;
        while stream.try_next().await?.is_some() {}
        let message = stream.final_message().await?;
        self.record(tier, tier.cost(&message.usage))?;
        match message.stop_reason {
            Some(BetaStopReason::Refusal) => {
                return Err(Error::new(
                    "ai_refused",
                    "Claude declined to work with this page.",
                ))
            }
            Some(BetaStopReason::MaxTokens) => {
                return Err(Error::new(
                    "ai_empty",
                    "This is too much for one go. Try again with less of it.",
                ))
            }
            _ => {}
        }
        serde_json::from_str(&message.text()).map_err(|_| {
            Error::new(
                "ai_empty",
                "Claude's answer couldn't be read. Try once more.",
            )
        })
    }
}
