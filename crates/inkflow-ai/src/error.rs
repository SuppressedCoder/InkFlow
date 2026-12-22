use anthropic::{ApiErrorKind, CallError, StreamError};
use serde::ser::{Serialize, SerializeStruct, Serializer};

/// A failure the UI can act on. `kind` is stable; `message` is shown to people.
#[derive(Debug, Clone, PartialEq)]
pub struct Error {
    pub kind: &'static str,
    pub message: String,
}

impl Error {
    pub fn new(kind: &'static str, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }

    pub fn no_key() -> Self {
        Self::new("ai_key", "Add your Claude API key to ask about your notes.")
    }

    fn offline() -> Self {
        Self::new(
            "ai_offline",
            "Claude can't be reached. Check your internet connection, then try again.",
        )
    }

    fn from_api(kind: ApiErrorKind, detail: &str) -> Self {
        match kind {
            ApiErrorKind::Authentication => Self::new(
                "ai_key",
                "Claude didn't accept your API key. Check it in Settings.",
            ),
            ApiErrorKind::PermissionDenied => Self::new(
                "ai_key",
                "Your API key isn't allowed to use this model. Check its workspace in the Claude Console.",
            ),
            ApiErrorKind::PaymentRequired => Self::new(
                "ai_credit",
                "Your Claude account is out of credit. Add some in the Claude Console.",
            ),
            ApiErrorKind::RateLimit => Self::new(
                "ai_busy",
                "Your Claude account has reached its rate limit. Wait a minute, then try again.",
            ),
            ApiErrorKind::Overloaded
            | ApiErrorKind::ServiceUnavailable
            | ApiErrorKind::InternalServerError
            | ApiErrorKind::GatewayTimeout => Self::new(
                "ai_busy",
                "Claude is very busy right now. Try again in a moment.",
            ),
            _ if detail.contains("credit balance") => Self::new(
                "ai_credit",
                "Your Claude account is out of credit. Add some in the Claude Console.",
            ),
            _ => Self::new("ai", format!("Claude returned an error: {detail}")),
        }
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for Error {}

impl From<CallError> for Error {
    fn from(e: CallError) -> Self {
        match e {
            CallError::Api(e) => Self::from_api(e.kind(), &e.to_string()),
            CallError::Timeout(_) | CallError::Connection(_) => Self::offline(),
            e => Self::new("ai", format!("The question couldn't be sent: {e}")),
        }
    }
}

impl From<StreamError> for Error {
    fn from(e: StreamError) -> Self {
        match e {
            StreamError::Event(e) => Self::from_api(e.kind(), &e.to_string()),
            StreamError::Timeout(_) | StreamError::Connection(_) => Self::new(
                "ai_offline",
                "The connection to Claude was lost partway through the answer.",
            ),
            e => Self::new("ai", format!("The answer couldn't be read: {e}")),
        }
    }
}

impl From<inkflow_core::Error> for Error {
    fn from(e: inkflow_core::Error) -> Self {
        Self::new(e.kind(), e.to_string())
    }
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut out = s.serialize_struct("Error", 2)?;
        out.serialize_field("kind", self.kind)?;
        out.serialize_field("message", &self.message)?;
        out.end()
    }
}
