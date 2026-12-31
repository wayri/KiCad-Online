# Store Privacy, Permissions & License Disclosures (`0.68.60`)

Prepared copy-paste disclosures for **Chrome Web Store**, **Firefox Add-ons (AMO)**, and **VS Code Marketplace**, aligned with `extension/manifest.json`, `vscode-extension/package.json`, `LICENSE` (**MPL-2.0**), and [Privacy & Permissions](../PRIVACY_AND_PERMISSIONS.md).

Canonical public audit URL:
`https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md`

---

## 1. Chrome Web Store (`klfdjlbngpoopegjmbajaidgodpmjaoc`)

- **Version:** `0.68.60`
- **License:** Mozilla Public License 2.0 (`MPL-2.0`) — `https://github.com/wayri/KiCad-Online/blob/main/LICENSE`
- **Privacy Policy URL:** `https://wayri.github.io/KiCad-Online/chrome-privacy.html`
- **Privacy & Permissions Audit:** `https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md`
- **Homepage / Support:** `https://github.com/wayri/KiCad-Online` · `https://github.com/wayri/KiCad-Online/issues` · `https://wayri.github.io/#contact`

### Single purpose

```text
Visually inspect and review saved KiCad, Altium, EAGLE, OrCAD/Allegro, Gerber, ODB++, and BoM engineering files locally in browser memory and on user-selected GitHub, GitLab, or Google Drive pages.
```

### Host & API permission justifications (`extension/manifest.json`)

- **Host permissions (`host_permissions: []`):**
  ```text
  Zero blanket host permissions are requested at install time ("host_permissions": []). Instead, the extension declares "optional_host_permissions": ["https://*/*"] and prompts at runtime via chrome.permissions.request() only when the user explicitly opens a repository or file from a specific HTTPS host (such as github.com, gitlab.com, a self-managed HTTPS GitLab server, or drive.google.com).
  ```
- **`storage`:**
  ```text
  Used by background.js, options.js, review-workspace.js, github-review-api.js, gitlab-review-api.js, gitlab-hosts.js, and managed-policy-options.js to save local UI preferences (theme, units, layer presets, interactive UI tour completion), configured self-managed GitLab host entries, and local review workspace state.
  ```
- **`activeTab`:**
  ```text
  Used by the toolbar action (Alt+Shift+K) to grant temporary, one-time access to the currently active tab only when the user clicks the extension icon or presses the shortcut to open a repository page.
  ```
- **`scripting`:**
  ```text
  Used by background.js and gitlab-hosts.js to inject a lightweight page bridge into a user-initiated GitHub or GitLab tab to read repository file links using the user's existing browser session (supporting private repositories and SAML SSO without uploading tokens).
  ```
- **`contextMenus`:**
  ```text
  Used by background.js to add a right-click context menu entry to open a KiCad file or repository link in the viewer.
  ```
- **`offscreen`:**
  ```text
  Used by credential-vault.js to run local WebCrypto operations inside an isolated offscreen document when the user optionally stores Personal Access Tokens in the encrypted credential vault.
  ```
- **`identity` (optional — `optional_permissions`):**
  ```text
  Requested via chrome.permissions.request({permissions: ['identity']}) in gitlab-options.js and used by gitlab-review-api.js ONLY if the user clicks Sign in with GitLab to use the optional GitLab OAuth PKCE flow (chrome.identity.launchWebAuthFlow). Not requested or used for local files, GitHub browser-session viewing, or token-based GitLab connections.
  ```
- **`downloads` (optional — `optional_permissions`):**
  ```text
  Used by native-kicad.js only if the user explicitly enables the optional local KiCad handoff workflow to save exported packages or hand off downloaded project files. Ordinary viewing does not request this permission.
  ```
- **`nativeMessaging` (optional — `optional_permissions`):**
  ```text
  Used by native-kicad.js only if the user explicitly enables the optional local KiCad handoff workflow to communicate with a separately user-installed local native-messaging helper (dev.pocketkivi.kicad). OAuth credentials are not sent to the helper.
  ```

### Privacy disclosure summary (copy/paste)

```text
KiCad Online parses KiCad, Altium, EAGLE, OrCAD/Allegro, Gerber, and ODB++ files locally in your browser memory. There is no KiCad Online backend server, no telemetry, and no cloud upload of your design files.

The extension declares zero blanket host_permissions ("host_permissions": []). Host access ("optional_host_permissions": ["https://*/*"]) is requested at runtime only when you explicitly open a file or repository on a specific HTTPS host (github.com, gitlab.com, a configured self-managed GitLab server, or drive.google.com). Required permissions are strictly limited to storage, activeTab, scripting, contextMenus, and offscreen; identity, downloads, and nativeMessaging are declared in optional_permissions and requested only when you explicitly click optional GitLab OAuth Sign-In or Open in KiCad. Issue and Discussion comments are published only when you explicitly click Publish / Comment.

Full source and permission audit (MPL-2.0): https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md
```

---

## 2. Firefox Add-ons / AMO (`kicad-visual-review@wayri.github.io`)

- **Version:** `0.68.60`
- **License:** `MPL-2.0` (Mozilla Public License 2.0) — must match `LICENSE` in the submitted readable-source archive.
- **Privacy Policy / Permissions Audit:** `https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md` (and `https://wayri.github.io/KiCad-Online/privacy.html`)
- **Support:** `https://github.com/wayri/KiCad-Online/issues` · `https://wayri.github.io/#contact`

### AMO Reviewer Notes & Privacy/Permissions Disclosure (copy/paste)

```text
KiCad Online is open-source under MPL-2.0 (https://github.com/wayri/KiCad-Online/blob/main/LICENSE).

Privacy & local processing:
All CAD/EDA parsing (KiCad, Altium, EAGLE, OrCAD/Allegro, Gerber, ODB++) runs locally in browser memory with no publisher backend, no analytics, and no telemetry. Local files and ZIP archives never leave the user's machine. Issue and Discussion comments are published only when the user explicitly clicks Publish / Comment.

Manifest permissions (zero blanket host permissions):
- host_permissions is empty ([]). optional_host_permissions (["https://*/*"]) is requested via permissions.request() only when the user explicitly opens a repository or file on a specific HTTPS host (github.com, gitlab.com, a user-configured self-managed GitLab HTTPS origin, or drive.google.com).
- storage: saves local UI preferences, configured self-managed GitLab host entries, and local review workspace state.
- activeTab: temporary access to the active tab only on user toolbar action (Alt+Shift+K).
- scripting: injects the bundled page bridge on a user-initiated GitHub or GitLab tab to read repository file links using the existing browser session.
- contextMenus: adds the right-click viewer entry.
- offscreen is omitted in the Firefox build.
- optional_permissions (downloads, identity, nativeMessaging): requested on demand only when the user explicitly clicks optional GitLab OAuth Sign-In (identity) or local desktop KiCad handoff (downloads, nativeMessaging).
- gecko.data_collection_permissions.required covers only user-initiated remote repository/provider transfers (authenticationInfo, browsingActivity, personalCommunications, personallyIdentifyingInfo, websiteActivity, websiteContent) — no telemetry or background collection.

Full source-verified permissions audit:
https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md
```

---

## 3. VS Code Marketplace (`wayri.kicad-visual-review`)

- **Version:** `0.68.60`
- **License:** `MPL-2.0` (confirmed in `vscode-extension/package.json` `"license": "MPL-2.0"`, packaged `extension/LICENSE.txt`, and Marketplace listing metadata).
- **Privacy & Permissions:** Linked from `vscode-extension/README.md` to `https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md`.
- **Pre-publish checklist:**
  1. Confirm `vscode-extension/package.json` `"version": "0.68.60"` (matching `extension/manifest.json` `"0.68.60"` + `docs/releases/v0.68.60.md`) and `## What's New in 0.68.60` in `vscode-extension/README.md`.
  2. Verify fresh VS Code `0.68.60` screenshots in `vscode-extension/images/` and run `py -3 scripts/package_vscode.py`, `py -3 -m unittest discover -s tests -p test_package_vscode.py -v`, and `node --test vscode-extension/tests/*.test.cjs`.
