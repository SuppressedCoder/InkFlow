# InkFlow

A local-first study notebook. Write and draw on an infinite canvas, on one long
page, or on sheets of paper, bring in PDFs and images, search everything, and ask Claude about the page you have open.

InkFlow is a [Tauri 2](https://v2.tauri.app) app: a Svelte interface on a Rust core.
Notes are stored on your computer and work without a network.

## Run it

You need [Node 22](https://nodejs.org), [Rust](https://rustup.rs) 1.95 or later, and
[Tauri's system packages](https://v2.tauri.app/start/prerequisites/).

```sh
npm install
npm run app            # the desktop app
```

To work on the interface in a browser, run these in two terminals and open
http://localhost:1420:

```sh
npm run bridge         # the Rust core over local HTTP, storing notes in .dev-data
npm run dev
```

## Check it

```sh
npm run check && npm test
cargo test -p inkflow-core
cargo build -p dev-bridge && npm run test:ui   # needs `npx playwright install chromium` once
```

## Where things are

| Path | What it holds |
| --- | --- |
| `src/` | The interface |
| `src/lib/ipc.ts` | Every call the interface can make into Rust |
| `crates/inkflow-core/` | Storage, search, and imports, with no window attached |
| `src-tauri/` | The desktop app around the core |
| `crates/dev-bridge/` | Serves the core to a browser during development |

## Sync

See [docs/sync.md](docs/sync.md). Its tests need Postgres; `.github/workflows/checks.yml` shows how.

## Use it on the web

See [docs/web.md](docs/web.md).

## Preview it in a browser

See [docs/preview.md](docs/preview.md).

## Release it

See [docs/releasing.md](docs/releasing.md).

## How changes land

Work goes into `latest` through small pull requests. `main` changes only through one
pull request from `latest`.
