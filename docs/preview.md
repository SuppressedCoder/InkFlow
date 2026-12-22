# The preview in a browser

The preview is InkFlow without an install: the same interface, with the same Rust core
compiled to WebAssembly inside the page. It is for looking at the app, not for keeping notes.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked   # the version in Cargo.lock
node scripts/build-preview.mjs                              # needs clang, writes build-preview/
```

`build-preview/` holds plain files that work from any folder of a web server. Compiling SQLite
for the browser is what needs clang.

| Path | What it holds |
| --- | --- |
| `crates/web-preview/` | The core's functions, as JavaScript can call them |
| `src/lib/preview/in-tab.ts` | Answers the interface's requests, as `dev-bridge` does |
| `src/lib/preview/store.ts` | Keeps the library in the browser's own storage |
| `src/lib/preview/claude.ts` | Asks Claude through claude.ai when the page is shown there |
| `src/lib/preview/sample.ts` | The notes it starts with |

It has no sync, updates, connection to the Claude app, or notes as files, and a pen is slower
than in the desktop app because browsers add their own delay.
