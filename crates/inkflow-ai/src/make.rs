//! Study material made from a page. Claude returns JSON that follows a schema.

use anthropic::types::beta::messages::{
    BetaBase64ImageSourceMediaType, BetaCacheControl, BetaContentBlockParam, BetaEffortLevel,
    BetaImageBlockParam, BetaJsonOutputFormat, BetaMessageParam, BetaOutputConfig, BetaStopReason,
    BetaTextBlockParam, MessageCreateParams,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{context, prompt, Ai, Error, Item, Result, Tier};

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
    /// Text the student has selected, to make material from that alone.
    #[serde(default)]
    pub selection: Option<String>,
    /// Fronts of the cards the page already has.
    #[serde(default)]
    pub existing: Vec<String>,
    pub month_start: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CardDraft {
    pub front: String,
    pub back: String,
    /// The id of the item it came from, or empty.
    pub source: String,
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
        let made: Cards = self.make(&make, request, cards_schema()).await?;
        let mut cards = made.cards;
        cards.retain(|c| !c.front.trim().is_empty() && !c.back.trim().is_empty());
        for card in &mut cards {
            // The UI knows objects by their whole id.
            let source = std::mem::take(&mut card.source);
            let source = source.trim_matches(['[', ']']);
            if let Some(item) = make
                .items
                .iter()
                .find(|i| context::cite_id(&i.id) == source)
            {
                card.source = item.id.clone();
            }
        }
        if cards.is_empty() {
            return Err(Error::new(
                "ai_empty",
                "Claude found nothing on this page to make cards from.",
            ));
        }
        Ok(cards)
    }

    async fn make<T: serde::de::DeserializeOwned>(
        self: &std::sync::Arc<Self>,
        make: &Make,
        request: String,
        schema: Value,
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
        if let Some(image) = &make.image {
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
        content.push(BetaContentBlockParam::text(request));
        let tier = Tier::Everyday;
        let params =
            MessageCreateParams::new(tier.model(), [BetaMessageParam::user(content)], MAX_TOKENS)
                .system([
                    BetaTextBlockParam::new(prompt::MAKER),
                    BetaTextBlockParam::new(page).cache_control(BetaCacheControl::ephemeral()),
                ])
                .output_config(
                    BetaOutputConfig::new()
                        .effort(BetaEffortLevel::Medium)
                        .format(BetaJsonOutputFormat::new(schema)),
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
                    "Claude declined to make study material from this page.",
                ))
            }
            Some(BetaStopReason::MaxTokens) => {
                return Err(Error::new(
                    "ai_empty",
                    "This page is too much for one go. Select part of it and try again.",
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
