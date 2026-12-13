# Unread Badge for Outlook

See your unread message count on the Outlook web app icon in the macOS Dock or Windows taskbar. You can also show the count in the browser tab title.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/unread-badge-for-outlook/fhihdgijeabahjcejipbolidghcckjop)** · **[Install from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/unread-badge-for-outlook/cdmjiaadlfcfhkldbjjoikeihgbmeffg)**

To see the badge, install Outlook on the web as an app (PWA) and keep it open. On Windows, turn on the app icon badge in the extension’s quick settings.

The extension supports `outlook.office.com`, `outlook.live.com` and `outlook.cloud.microsoft`. If your organization uses `outlook.cloud.microsoft.mcas.ms`, [enable proxy support](#work-accounts-behind-defender-for-cloud-apps-mcas).

This extension is not affiliated with or endorsed by Microsoft. Microsoft and Outlook are trademarks of the Microsoft group of companies.

![Outlook browser tab showing three unread messages](screenshots/tab-title.png)

## How it works

- `content.js` sums unread counts from folders listed under `Favorites`.
- Optional title counter (enabled by default): prepends unread count to the page title (for example `(2) Mail – ...`).
- Optional app icon badge counter: can be disabled in settings, and defaults to disabled on Windows when unset.
- It excludes common system folders by default using folder icon signatures (language-agnostic): `Drafts`, `Deleted`, `Junk`, `Sent`, `Archive`.
- In settings, you can disable any built-in exclusion with toggle switches.
- You can override folder handling with custom rules in extension settings (`Include` / `Exclude` by folder name; last matching rule wins), but these rules are applied only to folders currently present in `Favorites`.
- It posts unread count events into page context.
- `injected-bridge.js` runs in page context and calls:
  - `navigator.setAppBadge(count)`
  - `navigator.clearAppBadge()`

## Work accounts behind Defender for Cloud Apps (MCAS)

Some organizations route Outlook Web through a Microsoft Defender for Cloud Apps session proxy. You can recognize this by the address ending with `.mcas.ms` (for example `outlook.cloud.microsoft.mcas.ms`). On these domains the extension does not run by default.

To enable it:

- Open extension settings and turn on the toggle in the **Defender for Cloud Apps (MCAS) Support** section, or
- open the extension popup while on an MCAS-proxied Outlook tab — it detects the proxy and offers a one-click **Enable proxy support** button.

Either way, the browser asks for permission for `outlook.cloud.microsoft.mcas.ms` only (no wildcard access). The settings page also opens automatically once after installation, with a hint pointing to this option. Regional MCAS variants (for example `*.us2.mcas.ms`) are not covered yet — open an issue if you need one.

## Install locally (Edge/Chrome)

1. Open `edge://extensions` (or `chrome://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder.
5. Open Outlook PWA (`outlook.office.com`) in your installed app window.
6. Open extension settings and define custom folder rules if needed:
   - `edge://extensions` -> Unread Badge for Outlook -> **Extension options**
   - or `chrome://extensions` -> Unread Badge for Outlook -> **Extension options**

After updating an unpacked copy, click **Reload** on the **Unread Badge for Outlook** card in your browser's extensions page. Then refresh each open Outlook tab or reopen the installed web app. Keep only one copy of the extension enabled in the same profile.

## Notes

- This sets the **PWA app icon badge** (Dock/taskbar), not the extension toolbar badge.
- Badge behavior depends on browser + OS support for Badging API.
- Outlook UI changes may require selector/title parsing updates.
- If `Favorites` is unavailable, the extension falls back to unread count from window title if present.
- Settings disclaimer: only folders in `Favorites` are considered for counting.
- On MCAS-proxied domains, the proxy rewrites `event.origin` of window messages to the original (un-proxied) host; `injected-bridge.js` accounts for this when validating messages.

## Screenshots

| macOS Dock | Windows taskbar |
| --- | --- |
| ![Outlook web app with a badge showing three unread messages in the Dock](screenshots/macos-dock.png) | ![Outlook web app with a badge showing six unread messages on the taskbar](screenshots/windows-taskbar.png) |

![Quick settings for the tab title and app icon](screenshots/quick-settings.png)

<details>
<summary>Quick settings in Slovak (shown in version 0.2.2)</summary>

<img src="screenshots/quick-settings-sk.png" alt="Rýchle nastavenia počítadla v názve stránky a na ikone aplikácie" width="320">

</details>

![Built-in folder exclusions](screenshots/exclusions.png)

![Custom rule to exclude a folder](screenshots/folder-rules.png)

## Checking store access

Push a signed test tag such as `v0.2.2-store-check.1` as `holdenger` and review each environment in [Check store access](.github/workflows/check-stores.yml). The jobs load the respective 1Password Environment only after approval. They never upload packages or submit changes.

- Chrome uses GitHub OIDC and Google Workload Identity Federation to request a short-lived, read-only token and fetch the configured item's status.
- Edge checks the configured identifiers, key presence and expiry date. This alone cannot confirm the key works. To check authentication, manually run the workflow on a test tag with the operation ID from an earlier Edge API package upload.

Run `node --test scripts/*.test.mjs` and `bash scripts/test-release.sh` to test Favorites counting, the API clients and release rules offline. Run `python3 scripts/package-extension.py` to validate packaging in memory.

## Uploading and submitting store updates

[Extension stores](.github/workflows/stores.yml) runs as `holdenger` on a signed version tag. Both protected GitHub environments require approval by `holdenger`. Each uses its own `OP_SERVICE_ACCOUNT_TOKEN` secret and `OP_ENVIRONMENT_ID` variable. The workflow loads store values from the respective 1Password Environment only in the approved step.

1. Push a signed annotated tag such as `v0.2.2` on a signed main commit with the corresponding manifest version. The workflow checks both signatures against the [trusted public key](.github/allowed-signers), runs tests and packages only runtime files. It retains the package on GitHub for seven days.
2. Approve the **upload** jobs for the desired stores. This can replace an existing draft. Each job verifies the package digest and waits for processing. The upload stops before review. Record the numeric workflow run ID from the run URL or job summary.
3. Check the draft version, artwork, screenshots, localized descriptions and privacy settings in the store dashboard. The APIs act on the current draft. A previous successful upload cannot prove the dashboard still contains that version. Keep the draft unchanged between final inspection and approval.
4. For **submit**, start a fresh manual run on the same tag for one store. Enter the reviewed upload run ID. The workflow verifies a successful upload job for that store, tag and commit. Approve the new deployment only when ready for certification and publication. Approval by the store can make the update public automatically.

Example manual dispatches using GitHub CLI authenticated as `holdenger` follow. Run the first command only to upload a draft again. Run the second separately after inspecting that draft and replacing `UPLOAD_RUN_ID` with its run ID.

```sh
gh workflow run stores.yml --ref v0.2.2 -f operation=upload -f store=chrome
gh workflow run stores.yml --ref v0.2.2 -f operation=submit -f store=chrome -f reviewed_upload=UPLOAD_RUN_ID
```

Use `store=edge` for Edge. After a timeout or unexpected response, check the dashboard before starting another run. The workflow never retries a store write automatically.

## Extension artwork

The original icon source is [artwork/unread-badge.svg](artwork/unread-badge.svg). Run `./scripts/render-icons.sh` with `rsvg-convert` from librsvg installed to regenerate the PNGs.

Store listings use separate artwork. Update descriptions, logos and screenshots in both dashboards. Use [the 300 px logo](icons/unread-badge-300.png) for Edge Add-ons and [the 128 px icon](icons/unread-badge-128.png) for the Chrome Web Store. The legacy `submit-to-stores.sh` script is outside the GitHub Actions release process.

## GitHub Releases

[GitHub Release](.github/workflows/release.yml) runs separately from store deployments. Push a signed version tag on a signed commit from main to create a public release with the tested ZIP, its SHA-256 checksum and the signed tag message. Keep the tag message suitable for publication.

For an existing signed tag without a release, run **GitHub Release** manually from **main** and enter the tag name. This leaves store drafts untouched. The release job verifies the artifact and remote tag before publishing. It does not replace existing releases or use store credentials.
