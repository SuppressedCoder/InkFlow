use anthropic::types::beta::messages::{BetaEffortLevel, BetaUsage};
use serde::Deserialize;

/// Which model answers. Every question starts at the bottom; the first model can pass a
/// hard one up, and only the person can choose the top.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tier {
    #[default]
    Everyday,
    Hard,
    Best,
}

/// Dollars per million tokens, which is also millionths of a dollar per token.
struct Price {
    input: f64,
    cache_read: f64,
    output: f64,
}

impl Tier {
    pub fn model(self) -> &'static str {
        match self {
            Tier::Everyday => "claude-haiku-5-5",
            Tier::Hard => "claude-sonnet-5-6",
            Tier::Best => "claude-opus-5-6",
        }
    }

    pub fn effort(self) -> BetaEffortLevel {
        match self {
            Tier::Everyday => BetaEffortLevel::Low,
            Tier::Hard => BetaEffortLevel::Medium,
            Tier::Best => BetaEffortLevel::High,
        }
    }

    /// Room for thinking and the answer together.
    pub fn max_tokens(self) -> i64 {
        match self {
            Tier::Everyday => 8_000,
            Tier::Hard => 24_000,
            Tier::Best => 48_000,
        }
    }

    fn price(self, prompt_tokens: i64) -> Price {
        let (input, cache_read, output) = match self {
            Tier::Everyday if prompt_tokens <= 100_000 => (0.10, 0.01, 0.50),
            Tier::Everyday => (0.50, 0.05, 2.50),
            Tier::Hard => (2.0, 0.10, 10.0),
            Tier::Best => (4.0, 0.20, 20.0),
        };
        Price {
            input,
            cache_read,
            output,
        }
    }

    /// An estimate from list prices, in millionths of a dollar.
    pub fn cost(self, usage: &BetaUsage) -> i64 {
        let read = usage.cache_read_input_tokens.unwrap_or(0);
        let written = usage.cache_creation_input_tokens.unwrap_or(0);
        let price = self.price(usage.input_tokens + read + written);
        // Writing to the five-minute cache costs a quarter more than plain input.
        let cost = usage.input_tokens as f64 * price.input
            + written as f64 * price.input * 1.25
            + read as f64 * price.cache_read
            + usage.output_tokens as f64 * price.output;
        cost.ceil() as i64
    }
}
