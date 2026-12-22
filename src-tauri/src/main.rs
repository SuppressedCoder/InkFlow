// Stops Windows from opening a console next to the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::Path;

fn main() {
    // The Claude app starts InkFlow this way to read the library; see `inkflow-mcp`.
    let mut args = std::env::args_os().skip(1);
    if args.next().is_some_and(|first| first == "mcp") {
        let library = args.next().unwrap_or_default();
        if let Err(e) = inkflow_mcp::run(Path::new(&library)) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    inkflow::run()
}
