use serde::ser::{Serialize, SerializeStruct, Serializer};

pub type Result<T> = std::result::Result<T, Error>;

/// Every failure the UI can see. `kind` is stable; the message is shown to people.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("That item no longer exists.")]
    NotFound,
    #[error("{0}")]
    Invalid(String),
    #[error("The notebook database returned an error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("InkFlow couldn't read or write a file: {0}")]
    Io(#[from] std::io::Error),
    #[error("Stored data couldn't be read: {0}")]
    Corrupt(String),
}

impl Error {
    pub fn kind(&self) -> &'static str {
        match self {
            Error::NotFound => "not_found",
            Error::Invalid(_) => "invalid",
            Error::Database(_) => "database",
            Error::Io(_) => "io",
            Error::Corrupt(_) => "corrupt",
        }
    }
}

impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Error::Corrupt(e.to_string())
    }
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        let mut out = s.serialize_struct("Error", 2)?;
        out.serialize_field("kind", self.kind())?;
        out.serialize_field("message", &self.to_string())?;
        out.end()
    }
}
