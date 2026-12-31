# Chrome Web Store — copy/paste fields (0.68.60)

Upload only the extension ZIP as the package, not this folder or a VSIX. The uploaded title/summary come from the manifest. Use [CHROME-STORE-DESCRIPTION.txt](CHROME-STORE-DESCRIPTION.txt) for the Description field; the upload folder also includes it as description.txt. Its headings and bullet lists are plain text, without Markdown syntax.

License: **MPL-2.0** (`https://github.com/wayri/KiCad-Online/blob/main/LICENSE`).

## Store listing

- Category: Tools (the engineering viewer is a general tool, not a browser DevTools debugger).
- Language: English (United States).
- Store icon: store-icon-128.png.
- Global promo video: leave blank unless you have a real video URL.
- Official URL: None unless your account has verified a website you own.
- Homepage URL: https://github.com/wayri/KiCad-Online
- Support URL: https://github.com/wayri/KiCad-Online/issues
- Mature content: Off.
- Contact/support contact listed at https://wayri.github.io/#contact.
- Screenshots: genuine Chrome-extension captures, 1280×800 or 640×400, JPEG or 24-bit PNG without alpha. At least one is required; up to five.
- Small promo tile: small-promo-440x280.png. Marquee promo tile: marquee-promo-1400x560.png. Both are RGB PNGs without alpha; upload them to their separate promo fields.

## Privacy

Privacy policy URL: https://wayri.github.io/KiCad-Online/chrome-privacy.html
Privacy & permissions audit: https://github.com/wayri/KiCad-Online/blob/main/docs/PRIVACY_AND_PERMISSIONS.md

Single purpose:
Visually inspect and review saved KiCad and supported engineering project files locally in the browser and on user-selected GitHub, GitLab, or Google Drive pages.

Permission justifications (`extension/manifest.json`):

host_permissions:
Empty (`[]`). The extension requests zero blanket host permissions at install time. Instead, it declares `optional_host_permissions: ["https://*/*"]` and prompts via `chrome.permissions.request()` only when you explicitly open a repository or file from a specific HTTPS host (such as `github.com`, `gitlab.com`, a self-managed HTTPS GitLab server, or `drive.google.com`).

storage:
Used by `background.js`, `options.js`, `review-workspace.js`, `github-review-api.js`, `gitlab-review-api.js`, `gitlab-hosts.js`, and `managed-policy-options.js` to save local UI preferences (theme, units, layer presets), configured self-managed GitLab host entries, and local review workspace state.

activeTab:
Used by the toolbar action (`Alt+Shift+K`) to grant temporary, one-time access to the currently active tab only when you click the extension icon or press the shortcut to open a repository page.

scripting:
Used by `background.js` and `gitlab-hosts.js` to inject the lightweight page bridge on a user-initiated GitHub or GitLab tab to read repository file links using your existing browser session (supporting private repos and SAML SSO without uploading tokens).

contextMenus:
Used by `background.js` to add the right-click context menu entry to open a KiCad file or repository link in the viewer.

offscreen:
Used by `credential-vault.js` to provide an offscreen document context for local WebCrypto operations used by the encrypted credential vault when storing optional Personal Access Tokens.

identity:
Optional permission (`optional_permissions`, `gitlab-options.js` and `gitlab-review-api.js`) requested via `chrome.permissions.request({permissions: ['identity']})` **only** when you click Sign in with GitLab to run the optional GitLab OAuth PKCE flow (`chrome.identity.launchWebAuthFlow`). Not requested or used for local files, GitHub browser-session viewing, or token-based GitLab connections.

downloads:
Optional permission (`optional_permissions`, `native-kicad.js`) requested only if you explicitly enable the local KiCad handoff workflow to save exported packages or hand off downloaded project files. Ordinary viewing works without it.

nativeMessaging:
Optional permission (`optional_permissions`, `native-kicad.js`) requested only if you explicitly enable the local KiCad handoff workflow to communicate with a separately user-installed local native-messaging helper (`dev.pocketkivi.kicad`). OAuth credentials are not sent to the helper; ordinary viewing works without it.

Remote code:
Yes, I am using remote code. The optional project HTML preview displays user-selected local or repository HTML that may contain inline JavaScript. It runs inside a manifest-declared sandbox and nested sandboxed iframe, without extension API access or same-origin privileges. The preview CSP blocks network connections and external script sources. Viewer logic, libraries and Wasm decoders are bundled; project scripts do not execute in privileged extension contexts. Keep this disclosure aligned with the actual packaged sandbox behaviour rather than declaring all HTML previews static.

Data usage — disclose processing, including local processing. Based on the shipped feature set, the relevant categories are:
- Personally identifiable information: optional provider usernames/account metadata and user-entered author/review details.
- Authentication information: optional tokens and supported signed-in provider-session authorization.
- Personal communications: review notes/comments and explicitly selected provider discussions/captures.
- Website content: selected repository files, page content and source/review resources.
- Web history/browsing activity: supported page/resource URLs used for repository routing and review context, not general browsing-history scraping.
Do not declare that no user data is handled. Do not select health, payment/financial or precise-location categories as a normal feature of this engineering viewer. Arbitrary user files can contain sensitive content; avoid uploading such files in store/reviewer evidence. Review the actual labels shown by Google before certifying them.

Limited-use certifications: the extension is intended not to sell user data, use/transfer it for unrelated purposes, or use it for credit/lending decisions. Read Google's exact certification language and confirm only statements you can stand behind. These fields are publisher declarations, not a guarantee of acceptance or a full security/legal audit.

## Test instructions (no reviewer password required for basic review)

1. Install the package and click its toolbar icon to open the local workspace.
2. Select a non-sensitive KiCad schematic/PCB or project folder. No account sign-in is required for local files.
3. Inspect parts/nets/layers, pan/zoom, use 2D measurement and enable Layers → Net names when inspecting PCB copper.
4. Open BoM manager, choose grouping/columns and export the visible CSV.
5. Open a public supported drawing, for example https://github.com/BerkeleyLab/Marble/blob/a426777d92c0f22a546d4740b419a3937e0c1f90/design/Marble.kicad_pcb, and inspect the inline viewer and Show source action.
6. Account connection/private access/publication are optional. Do not publish test content to a third-party repository. Provide a separate least-privilege test account only if needed through Google's private reviewer fields; do not put passwords/tokens in this document.
7. Native KiCad checks/solvers are not run. Imported results are saved data, not fresh simulations.
8. During a repository read or drawing preparation, choose Stop loading. Check that the stopped view offers Retry and that late results do not reopen the drawing. Stop does not cancel publishing or other writes.
9. PCB layers use KiCad Default colours, including distinct internal copper layers and mask/paste opacity. Custom KiCad colour themes are not imported.

## Distribution and submission

Keep as draft until the genuine Chrome screenshots and remaining dashboard requirements are complete. Select Public distribution when ready for the intended public release. Trader/non-trader status must reflect your actual activity; it is not determined by the software license (MPL-2.0).

Google reference: https://developer.chrome.com/docs/webstore/cws-dashboard-privacy
Google local-data disclosure FAQ: https://developer.chrome.com/docs/webstore/program-policies/user-data-faq

## Version support and companion edition

Paste the updated description.txt, including its SUPPORTED KICAD VERSIONS and COMPANION VS CODE EDITION sections. Compatibility details: https://github.com/wayri/kiview-marketplace-assets/blob/main/COMPATIBILITY.md

Use only a live public Chrome Store URL for a direct store cross-link. Until then, the VS Code README links to the public Chrome companion guide and labels store publication pending.
