# Installing permanently and publishing

## Building the packages

```bash
npm ci
```

```bash
npm run zip:firefox
```

```bash
npm run zip
```

Output in `dist/`:

| File | Use |
|---|---|
| `notes-transfert-<version>-firefox.zip` | Firefox extension, to upload to addons.mozilla.org |
| `notes-transfert-<version>-sources.zip` | Sources, required by Mozilla because the code is bundled (Vite) |
| `notes-transfert-<version>-chrome.zip` | Chrome / Edge extension |

To publish a new version, increase `version` in `package.json`: stores refuse a version number that was already used.

## Firefox: permanent installation

Release Firefox only keeps extensions **signed by Mozilla**. A temporary add-on loaded from `about:debugging` is removed when the browser closes.

### Recommended: self-distributed signing (free, unlisted)

1. Create a developer account at <https://addons.mozilla.org/developers/>.
2. Click "Submit a New Add-on", then choose **"On your own"**. The extension is not listed publicly.
3. Upload `notes-transfert-<version>-firefox.zip`. When asked for the source code, upload `notes-transfert-<version>-sources.zip` and give the build command: `npm ci && npm run zip:firefox`.
4. Validation is automatic, usually within minutes. Download the **signed `.xpi`**.
5. In Firefox, open `about:addons`, click the gear icon, then "Install Add-on From File…", and choose the `.xpi`.

The extension stays installed and keeps its data (transfers, remembered matches, settings) across restarts. To update, repeat with a higher version number.

Command-line equivalent, with the API keys from the developer account's "Manage API Keys" page:

```bash
npx web-ext sign --source-dir dist/firefox-mv3 --channel unlisted --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET"
```

### Without signing

Only **Firefox Developer Edition**, **Nightly** and **ESR** can install an unsigned extension: in `about:config`, set `xpinstall.signatures.required` to `false`, then install the `.zip` renamed to `.xpi`. Release Firefox ignores this setting.

> The extension's Firefox ID is final since version 1.0.0 (`{0ff0c5f4-4a4f-4db4-9b7a-9e3e4306817f}`). Changing it would lose the data of existing installations.

## Chrome / Edge

An extension loaded with "Load unpacked" (developer mode, `dist/chrome-mv3` folder) **stays installed** after a restart. Chrome only shows a reminder about developer mode at startup. Do not move the folder: the extension is read from it at every launch.

## Publishing

### Source code and releases

The code is public at <https://github.com/EtienneMarec/NoteTransfer> under the MIT license. GitHub releases carry the Chrome and Firefox packages; a signed `.xpi` can be attached too.

### addons.mozilla.org (public listing)

Same procedure as signing, choosing **"On this site"**. You will need:

- a description, a few screenshots and a category;
- a privacy policy: the extension collects and transmits no data, which the manifest already declares (`data_collection_permissions: none`);
- the sources archive (see above);
- possibly a human review, from a few days to a few weeks.

### Chrome Web Store (public listing)

- Developer account: one-time US$5 registration at <https://chrome.google.com/webstore/devconsole>.
- Upload `notes-transfert-<version>-chrome.zip`.
- Fill in the "Privacy" tab: single purpose (transferring your movie ratings), no data collected, and a justification for each permission:
  - `storage`: transfers and settings, stored locally;
  - `alarms`: resuming after the service worker is suspended;
  - `scripting`: sending requests from a tab of the site, with the user's session;
  - **optional** host permissions: requested only for the platform the user picks.
- Review usually takes a few days.

### Before publishing: things to weigh

- **The sites' terms of use.** AlloCiné (art. 7.5 and 8.1) and IMDb forbid automation, and automatic writing to SensCritique uses an undocumented API. The extension warns and offers a manual mode, but a store may refuse or remove an extension that automates sites against their terms, and a site may contact the publisher.
- **Trademarks.** The names AlloCiné, SensCritique, Letterboxd and IMDb are used descriptively. Do not use their logos in the icon, the screenshots or the store listing.
- **Fragility.** Internal APIs may change at any time. The extension then pauses with an "adapter outdated" message, but it will need an update.

The least exposed option is self-distributed signing for personal use, plus the code on GitHub. A store listing is possible, but these three points should be decided knowingly.
