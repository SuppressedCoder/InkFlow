# The web app

InkFlow also runs in a browser on phones, tablets, and computers. It is the same interface
with the same Rust core, compiled to WebAssembly. The desktop app has smoother ink.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked   # the version in Cargo.lock
node scripts/build-web.mjs                                  # needs clang, writes build-web/
node scripts/serve-web.mjs                                  # http://localhost:1430
npm run test:web                                            # needs `npx playwright install` once
```

The sync tests also need `cargo build -p dev-cloud` and a Postgres server on which they may
make databases, named by `INKFLOW_TEST_POSTGRES`, such as `host=localhost user=postgres`.

Add `--same-core` to the build if only the interface changed.

`build-web/` holds plain files for any web host. They must be at the root of an address, over
HTTPS. `_headers` is in Cloudflare's format; another host needs the same headers set its own way.

| Path | What it holds |
| --- | --- |
| `web/` | The service worker, manifest, icons, and headers |
| `src/lib/web/` | Installing, updating, syncing, and keeping to one tab |
| `src/lib/preview/` | Runs the core in the page. The [preview](preview.md) uses it too |

## Publishing

Every push to `main` or `latest` publishes the web app to
[Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/) once its tests
pass. `main` goes to `https://inkflow.<your subdomain>.workers.dev` and `latest` to
`https://inkflow-latest.<your subdomain>.workers.dev`. Each address keeps its own notes in the
browser. Until the setup is done, the check only makes sure that publishing would work.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Workers & Pages** once.
   This gives the account its subdomain. The account ID is on the same page.
2. Under **Account API tokens**, create a token from **Edit Cloudflare Workers**, for this
   account only.
3. In the repository's **Settings → Secrets and variables → Actions**, save them as
   `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.

For sync, add both addresses to the project's redirect URLs, as [sync.md](sync.md) says.

## Where notes are

- The library is in memory and is written to IndexedDB after each pause in writing. Files are
  stored next to it.
- One tab at a time has the library. Opening InkFlow in another tab saves and closes it in the first.
- Safari deletes what a site stored after seven days of use without a visit to that site, unless
  InkFlow was added to the Home Screen. Settings says so on iPhones and iPads.

With [sync](sync.md) turned on, files from other devices are downloaded when a page shows them.

It does not ask Claude yet, because that needs an API key stored in the browser.
