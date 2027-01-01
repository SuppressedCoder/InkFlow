use inkflow_core::Error;
use inkflow_handwriting::Stroke;

/// Whether this computer can read handwriting without Claude.
#[tauri::command]
pub async fn handwriting_on() -> Result<bool, Error> {
    crate::blocking(|| Ok(inkflow_handwriting::can_read())).await
}

#[tauri::command]
pub async fn handwriting_read(strokes: Vec<Stroke>) -> Result<String, Error> {
    crate::blocking(move || {
        inkflow_handwriting::read(&strokes)
            .map_err(|e| Error::Invalid(format!("Windows couldn't read this handwriting: {e}")))
    })
    .await
}
