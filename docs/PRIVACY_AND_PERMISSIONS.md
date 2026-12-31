# Privacy & Browser Extension Permissions

KiCad Online parses KiCad, Altium, EAGLE, OrCAD/Allegro, Gerber, and ODB++ files **locally in your browser memory**. There is no KiCad Online backend server, no telemetry, and no cloud upload of your design files.

## Host Permissions (`host_permissions: []`)

The browser extension requests **zero blanket host permissions** at install time (`"host_permissions": []` in `extension/manifest.json`).

Instead, it declares `"optional_host_permissions": ["https://*/*"]` and prompts you at runtime via `chrome.permissions.request()` **only** when you explicitly open a repository or file from a specific HTTPS host (such as `github.com`, `gitlab.com`, a self-managed HTTPS GitLab server, or `drive.google.com`).

## Required Permissions (`extension/manifest.json`)

| Permission | Used by | Why it is needed |
| --- | --- | --- |
| `storage` | `background.js`, `options.js`, `review-workspace.js`, `github-review-api.js`, `gitlab-review-api.js`, `gitlab-hosts.js`, `managed-policy-options.js` | Saves local UI preferences (theme, units, layer presets), configured self-managed GitLab host entries, and local review workspace state. |
| `activeTab` | Toolbar action (`Alt+Shift+K`) | Grants temporary, one-time access to the currently active tab only when you click the extension icon or press the shortcut to open a repository page. |
| `scripting` | `background.js`, `gitlab-hosts.js` | Injects the lightweight page bridge on a user-initiated GitHub or GitLab tab to read repository file links using your existing browser session (supporting private repos and SAML SSO without uploading tokens). |
| `contextMenus` | `background.js` | Adds the right-click context menu entry to open a KiCad file or repository link in the viewer. |
| `offscreen` | `credential-vault.js` | Provides an offscreen document context for local WebCrypto operations used by the encrypted credential vault when storing optional Personal Access Tokens. |

## Optional Permissions (`optional_permissions`)

Requested at runtime via `chrome.permissions.request()` only if you explicitly enable the corresponding feature:

| Optional permission | Used by | Why it is needed |
| --- | --- | --- |
| `identity` | `gitlab-options.js`, `gitlab-review-api.js` | Requested **only** when you click **Sign in with GitLab** to run the optional GitLab OAuth PKCE flow (`chrome.identity.launchWebAuthFlow`). Not requested for local files, GitHub browser-session viewing, or token-based GitLab connections. |
| `downloads` | `native-kicad.js` | Saves exported packages or hands off downloaded project files when using the optional local KiCad handoff workflow. |
| `nativeMessaging` | `native-kicad.js` | Communicates with an optional user-installed local native-messaging helper to open a project directly in desktop KiCad. |

## Data Handling Summary

- **Local files & ZIP archives:** Read via browser file APIs; never leave your machine.
- **GitHub / GitLab / Google Drive:** Fetched directly from the provider to your browser tab using your existing signed-in session or an optional token stored locally in the extension vault.
- **Issue/Discussion comments:** Published **only** when you explicitly click **Publish** / **Comment** on a review draft.
- **Source & license:** Full source is auditable under [MPL-2.0](../LICENSE). See [SECURITY.md](../SECURITY.md) for vulnerability reporting.
