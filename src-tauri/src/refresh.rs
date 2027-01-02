//! Screens that change their speed idle at 60 pictures a second. Windows raises that for apps
//! that ask for it, which is meant for writing with a pen.

use std::sync::Mutex;

/// Whether the faster rate has been asked for. Windows counts the calls, so each one that asks
/// needs exactly one that ends it.
static FASTER: Mutex<bool> = Mutex::new(false);

/// Asks for the screen's fastest rate, or lets Windows slow it down again. Tells whether
/// Windows took it. Other systems and Windows 10 don't know this.
#[tauri::command]
pub fn faster_screen(on: bool) -> bool {
    let mut faster = FASTER.lock().unwrap_or_else(|e| e.into_inner());
    if *faster == on {
        return true;
    }
    let taken = ask(on);
    if taken {
        *faster = on;
    }
    taken
}

#[cfg(windows)]
fn ask(on: bool) -> bool {
    use windows::core::{s, w, BOOL, HRESULT};
    use windows::Win32::System::LibraryLoader::{
        GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32,
    };

    type Boost = unsafe extern "system" fn(BOOL) -> HRESULT;
    // Looked up while running, as the app wouldn't start on Windows 10 otherwise.
    // SAFETY: the library comes with Windows and stays loaded, and `Boost` is the signature in
    // dcomp.h of `DCompositionBoostCompositorClock`.
    unsafe {
        let Ok(library) = LoadLibraryExW(w!("dcomp.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32)
        else {
            return false;
        };
        let Some(found) = GetProcAddress(library, s!("DCompositionBoostCompositorClock")) else {
            return false;
        };
        let boost: Boost = std::mem::transmute(found);
        boost(on.into()).is_ok()
    }
}

#[cfg(not(windows))]
fn ask(_on: bool) -> bool {
    false
}

#[cfg(all(test, windows))]
mod tests {
    use super::faster_screen;

    #[test]
    fn windows_11_takes_it_as_often_as_it_is_asked() {
        for on in [true, true, false, false, true, false] {
            assert!(faster_screen(on));
        }
    }
}
