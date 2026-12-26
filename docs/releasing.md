# Releasing InkFlow

Every merge into `main` builds InkFlow for Windows, macOS, and Linux and publishes it on
the [releases page](https://github.com/SuppressedCoder/InkFlow/releases). Installed
copies look for a new version when they start and every four hours, download it in the
background, and offer **Restart to update**.

The version number goes up by itself: 0.1.0, 0.1.1, 0.1.2. For a bigger step, raise
`version` in `Cargo.toml` first, for example to 0.2.0.

The installers that the "Windows installer" workflow builds from `latest` are for trying
changes. They never update themselves.

## Set up once

A signing key proves that an update came from you, so installed copies refuse anything
else. Until it is set up, merges publish nothing.

1. On your own computer, make the key. This needs [Node.js](https://nodejs.org). Choose a
   password when it asks.

   ```sh
   npx @tauri-apps/cli signer generate -w inkflow-update.key
   ```

2. Keep `inkflow-update.key` and its password in your password manager. If either is
   lost, installed copies can't be updated any more and have to be reinstalled by hand.
   Never commit it or paste it into a chat.
3. In this repository, open **Settings → Secrets and variables → Actions** and add:

   | Kind | Name | Value |
   | --- | --- | --- |
   | Secret | `UPDATE_SIGNING_KEY` | The content of `inkflow-update.key` |
   | Secret | `UPDATE_SIGNING_PASSWORD` | Its password |
   | Variable | `UPDATE_PUBLIC_KEY` | The content of `inkflow-update.key.pub` |

4. Merge into `main`, or press **Run workflow** on the
   [Release workflow](https://github.com/SuppressedCoder/InkFlow/actions/workflows/release.yml).
   Then install that first release by hand.

## What people see the first time

InkFlow isn't signed with a paid Windows or Apple certificate. Windows shows a blue
SmartScreen notice, where **More info → Run anyway** continues. macOS refuses the first
start until **System Settings → Privacy & Security → Open Anyway**. Updates after that
install without a notice on Windows.
