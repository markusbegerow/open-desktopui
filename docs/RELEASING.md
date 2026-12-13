# Building cross-platform releases with GitHub Actions

This project ships a GitHub Actions workflow (`.github/workflows/release.yml`) that builds the Tauri desktop app for **Windows, macOS, and Linux** in parallel and attaches the installers to a GitHub Release. This is the step-by-step guide to setting it up and using it.

## What the pipeline produces

One job per OS, using GitHub's own hosted runners (no self-hosted infrastructure needed):

| Runner | Installers produced |
|---|---|
| `windows-latest` | `.msi`, `.exe` (NSIS) |
| `macos-latest` | `.dmg`, `.app` |
| `ubuntu-latest` | `.deb`, `.rpm`, `.AppImage` |

Each job builds independently (`fail-fast: false`, so one platform failing doesn't cancel the others), using the official [`tauri-apps/tauri-action`](https://github.com/tauri-apps/tauri-action) to run `tauri build` and collect the resulting bundles.

**Builds are unsigned.** No code-signing certificates or secrets are required to get this working, but that means:
- **Windows**: SmartScreen will show an "unrecognized app" warning on first run (users click "More info" → "Run anyway").
- **macOS**: Gatekeeper will refuse to open it normally; users right-click the app → **Open** once to bypass it. If macOS says the app is "damaged and can't be opened" (quarantine flag on an unnotarized download, not a corrupt file), move it to /Applications and run `xattr -cr "/Applications/Open DesktopUI.app"`. The build is ad-hoc signed (`bundle.macOS.signingIdentity: "-"` in `tauri.conf.json`) so Apple Silicon accepts the binary; real Developer ID signing replaces this once the Apple secrets are set.
- **Linux**: no equivalent warning.

Setting up real code signing later (a paid Windows/Apple Developer certificate) is a separate, optional step — see [Adding code signing later](#adding-code-signing-later).

## One-time setup

1. **Create the GitHub repository** (if it doesn't exist yet) at `github.com/markusbegerow/open-desktopui`, via the GitHub website or `gh repo create markusbegerow/open-desktopui --public --source=. `.
2. **Connect this local repo to it** and push:
   ```bash
   git remote add origin https://github.com/markusbegerow/open-desktopui.git
   git push -u origin master
   ```
3. Nothing else to configure — the workflow uses the automatically-provided `GITHUB_TOKEN`, no secrets need to be added manually.

## Cutting a real release

1. Bump the version number in **all three** places Tauri expects it to match (a normal Tauri release convention):
   - `apps/desktop/package.json` → `"version"`
   - `apps/desktop/src-tauri/tauri.conf.json` → `"version"`
   - `apps/desktop/src-tauri/Cargo.toml` → `[package] version`
2. Commit that version bump:
   ```bash
   git add apps/desktop/package.json apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/Cargo.toml
   git commit -m "Bump version to vX.Y.Z"
   git push
   ```
3. Tag and push the tag — this is what actually triggers the pipeline:
   ```bash
   git tag vX.Y.Z
   git push --tags
   ```
4. Watch it run under the repo's **Actions** tab. When all three platform jobs finish, a **draft** release named `Open DesktopUI vX.Y.Z` appears under **Releases**, with all the installers attached.
5. Open the draft, add release notes if you want, and click **Publish release** when you're happy with it. Nothing is public until you publish — the workflow deliberately only ever creates a *draft*.

## Testing the pipeline without cutting a release

Go to **Actions → Release → Run workflow** (the `workflow_dispatch` trigger) and run it on any branch. This builds all three platforms exactly the same way, but **does not** create or touch a GitHub Release — instead, each platform's installers are uploaded as a downloadable **workflow artifact** (visible at the bottom of that run's summary page) so you can sanity-check a build without publishing anything.

## Unsigned by design (for now)

This project isn't pursuing a Windows/Apple code-signing certificate at the moment — that's a deliberate call, not a stopgap blocking release. Unsigned installers work fine; users just click through one OS warning on first launch (see the README's Installation section and `release.yml`'s release-body text for the exact steps). If that changes later, see below.

## Release notes standard

All release notes are written in **English**, for users (not developers). Use the v0.1.6 release as the model. The release title is set by the workflow (`Open DesktopUI vX.Y.Z`), so the body starts directly with the first section.

**Structure** - use `###` headings, only the sections that apply, always in this order:

1. `### Important` - only when users must act (e.g. a manual reinstall). Put it first so it is not missed.
2. `### New` - new features.
3. `### Improved` - changes to existing features.
4. `### Fixed` - bug fixes; reference the issue as `(#123)`.
5. `### Under the hood` - tests, refactors, build and docs changes. Keep it to one or two lines, or leave it out.

**Style**
- One bullet per change: `- **Short title:** one or two sentences saying what the user sees or can now do.` Past tense for fixes ("Images were only attached as search references"), present tense for features.
- Describe the user-visible effect, not the code. No file names, function names or internal jargon.
- Use a nested list only when one feature has several parts (like the attach menu in v0.1.6).
- No emojis, no "Thank you" block, no "version bumped" lines. Credit issue reporters in a single closing sentence only when they helped test.
- Finish with `**Full Changelog:** https://github.com/markusbegerow/open-desktopui/compare/vPREVIOUS...vNEW`.
- The "Installers aren't code-signed" text is added by `release.yml`; do not repeat it in the notes.

**Template**

```markdown
### Important
- **Action needed:** what users must do, and why.

### New
- **Feature name:** what it does and how to use it.

### Improved
- **Area:** what is better now.

### Fixed
- **What was broken:** what happened before and what happens now (#123).

### Under the hood
- Added unit tests for ...

**Full Changelog:** https://github.com/markusbegerow/open-desktopui/compare/vPREVIOUS...vNEW
```

## Adding code signing later

This repo doesn't have the certificates today, and there's no current plan to get them — but if that changes:

- **Windows**: needs a code-signing certificate; `tauri-action` supports it via the `TAURI_SIGNING_PRIVATE_KEY`/related secrets, or a traditional Authenticode cert passed through `signtool` — see [Tauri's Windows signing docs](https://tauri.app/distribute/sign/windows/).
- **macOS**: needs an Apple Developer ID certificate + notarization; `tauri-action` accepts `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` as repo secrets — see [Tauri's macOS signing docs](https://tauri.app/distribute/sign/macos/).
- Linux `.deb`/`.rpm`/`.AppImage` don't have an equivalent OS-level signing/notarization step.

Both are added purely as extra `env:`/`with:` entries on the existing `tauri-apps/tauri-action` step in `release.yml` — no structural change to the workflow needed.

## Known limitations

Honest, current-state list — update this as items get closed out, don't let it drift.

- **Installers are unsigned** (see above) until real certificates are added.
- **Credential storage is only partially encrypted.** The app's own copy of the Open WebUI API key and the oikb daemon API key (`settingsStore.ts`) are encrypted at rest via `tauri-plugin-stronghold` (Argon2-derived key, `lib.rs`). However:
  - The vault's own unlock passphrase is itself a random value stored in the plain (unencrypted) `settings.json` — see the threat-model note at the top of `src/lib/secureStore.ts`. This protects against casual exposure (a synced backup, a support screenshot, a naive credential-grep) but not against an attacker with full read access to the app's data directory.
  - oikb's own default connection token (`~/.config/oikb/config.yaml`, written by `oikb_config.rs`) remains plaintext YAML — oikb itself (vendored, unmodified) re-reads this file directly on every sync call, so a Stronghold detour there would only protect a copy oikb never actually consults. This is an accepted residual risk, not an oversight.
- **4 Open WebUI API integrations are unverified against a live server**: file upload, audio transcription, chat sharing, and message voting. Their request/response shapes were captured from a single instance and never confirmed against another. See the "unverified" comments in `openwebui_client.rs`.
- **The oikb daemon sidecar is built only in CI.** `release.yml` freezes oikb with PyInstaller on each runner and merges `src-tauri/tauri.sidecar.conf.json` (`externalBin`) via `--config`, so release builds need no Python/`uv`. Local `tauri dev` still falls back to `uv run` (`oikbMainPath`). The frozen binary has only been smoke-tested (`--help`) in CI; verify a real `daemon` run per platform after the first release build.

## Auto-updates

`tauri-plugin-updater` is wired in (`tauri.conf.json`'s `plugins.updater`, checked from Settings > About's "Check for updates" button). It checks `https://github.com/markusbegerow/open-desktopui/releases/latest/download/latest.json`, a manifest `tauri-action` generates automatically (`includeUpdaterJson: true` in `release.yml`) and signs with a keypair.

**Key rotation (0.1.7).** Releases 0.1.4-0.1.6 were signed with a key that did not match the public key embedded in the app, so "Install update" failed with *"The signature was created with a different key than the one provided"* (issue #15). The original private key was lost, so a new keypair was generated and its public half is now in `plugins.updater.pubkey`. Consequence: installs of 0.1.6 and older trust only the old key and **cannot auto-update** - they need to install 0.1.7 manually once. From 0.1.7 on, auto-update works.

The **private** key is never committed. It must exist in two places:

1. The repo's GitHub Actions secrets `TAURI_SIGNING_PRIVATE_KEY` (full contents of the key file) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (the key is password protected).
2. A backup outside GitHub (password manager / offline vault). If it is lost again, every installed copy has the public key baked in and will refuse updates signed by a new keypair until reinstalled.

**Sanity check after every release:** the key ID inside each `signature` of `latest.json` must equal the key ID of `plugins.updater.pubkey` (both are minisign key IDs; base64-decode the pubkey/signature, the second line is the key). A mismatch means the secret and the embedded pubkey are out of step.

Also required: `bundle.createUpdaterArtifacts: true` in `tauri.conf.json`. Without it no `.sig` files or `latest.json` are produced, even with the secrets set (v0.1.3 shipped this way, so "Check for updates" failed).


## Dependency audits

`npm audit` (from `apps/desktop/`) is clean. `cargo audit` (from `apps/desktop/src-tauri/`, needs `cargo install cargo-audit` once) is clean of blocking vulnerabilities as of this writing, with two explicitly ignored findings documented in `src-tauri/.cargo/audit.toml` (both unreachable given how this app actually uses their crates — see the comments there) plus four informational "unmaintained/unsound" warnings that don't fail the audit. Re-run both periodically and re-evaluate the ignores if the underlying crates change.
