//! Turns handwriting into text with the reader that comes with Windows. It is free and
//! works without a network. Other systems have none that InkFlow can use.

mod lines;
#[cfg(windows)]
mod windows_ink;

/// The places a pen went through, in units of 1/96 inch.
pub type Stroke = Vec<[f32; 2]>;

/// Whether this computer can read handwriting. Windows needs a language with handwriting.
pub fn can_read() -> bool {
    #[cfg(windows)]
    return windows_ink::can_read().unwrap_or(false);
    #[cfg(not(windows))]
    false
}

/// The text in the strokes, which may be empty. Blocks until it is read.
pub fn read(strokes: &[Stroke]) -> Result<String, String> {
    #[cfg(windows)]
    return windows_ink::read(strokes).map_err(|e| e.message());
    #[cfg(not(windows))]
    {
        let _ = strokes;
        Err("This computer can't read handwriting by itself.".into())
    }
}
