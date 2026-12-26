# Releasing InkFlow

Pushing a version tag builds InkFlow for Windows, macOS, and Linux and publishes it.
Installed copies look for a new version when they start and every four hours, download
it in the background, and offer **Restart to update**.

Updates have to be downloadable without signing in, and this repository is private. So
they are published in a second, public repository, `inkflow-releases`, which holds
installers and no code.

## Set up once

1. Create a **public** GitHub repository called `inkflow-releases`, with a README so that
   it has a first commit.
2. On your own computer, make the key that proves an update came from you. Choose a
   password when it asks.

   ```sh
   npx @tauri-apps/cli signer generate -w inkflow-update.key
   ```

   Keep `inkflow-update.key` and its password in your password manager. If either is
   lost, installed copies can't be updated any more and have to be reinstalled by hand.
   Never commit it or paste it into a chat.
3. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new)
   with access to `inkflow-releases` only and the permission **Contents: Read and write**.
4. In this repository, open **Settings → Secrets and variables → Actions** and add:

   | Kind | Name | Value |
   | --- | --- | --- |
   | Secret | `UPDATE_SIGNING_KEY` | The content of `inkflow-update.key` |
   | Secret | `UPDATE_SIGNING_PASSWORD` | Its password |
   | Secret | `RELEASES_TOKEN` | The token from step 3 |
   | Variable | `UPDATE_PUBLIC_KEY` | The content of `inkflow-update.key.pub` |

## Release

1. Raise `version` in `Cargo.toml`, run `cargo check` so that `Cargo.lock` follows, and
   merge both.
2. Tag that commit and push the tag:

   ```sh
   git tag v0.2.0 && git push origin v0.2.0
   ```

## What people see the first time

InkFlow isn't signed with a paid Windows or Apple certificate. Windows shows a blue
SmartScreen notice, where **More info → Run anyway** continues. macOS refuses the first
start until **System Settings → Privacy & Security → Open Anyway**. Updates after that
install without a notice on Windows.
