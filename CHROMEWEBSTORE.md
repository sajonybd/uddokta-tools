# Chrome Web Store Listing — UddoktaBD Premium Tools

> Last Updated: 2026-12-06

## Store Listing

**Extension Name**  
UddoktaBD Premium Tools

**Short Description**  
Securely synchronizes ChatGPT session layers directly from the UddoktaBD user dashboard.

**Detailed Description**  
UddoktaBD Premium Tools is a secure helper extension built exclusively for active subscribers of tools.uddoktabd.com.

This extension enables one-click synchronization of your premium dashboard access tokens straight to chatgpt.com without manual logins. It operates strictly inside a closed-loop environment between our dashboard and designated premium destinations, prioritizing user account privacy and low permission footprints.

Features:
- Seamless session synchronization between your tools.uddoktabd.com dashboard and chatgpt.com.
- Eliminates manual typing or copy-pasting of access tokens.
- Secure, locally handled authentication cookie synchronization.
- Minimal permissions required.

How to use it:
1. Log in to your dashboard at tools.uddoktabd.com.
2. Ensure you have the UddoktaBD Premium Tools extension installed.
3. Click on the ChatGPT access button inside your dashboard page.
4. The extension automatically initializes your session on chatgpt.com.

**Category**  
Tools / Developer Tools

**Single Purpose**  
Securely synchronizes ChatGPT session layers directly from the UddoktaBD user dashboard.

**Primary Language**  
English


## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon | 128×128 PNG | ✅ Ready | `browser-extension/UddoktaBD/icons/128x128.png` |
| Screenshot 1 | 1280×800 or 640×400 | ✅ Ready | `browser-extension/UddoktaBD/screenshot.png` (or upload direct mockup) |
| Small Promo Tile | 440×280 Canvas | ⬜ Not created | |
| Marquee Promo Tile | 1400×560 Canvas | ⬜ Not created | |

### Screenshot Notes
- **Screenshot 1**: Showing the tools.uddoktabd.com dashboard interface with the "UddoktaBD Premium Tools" action button, showcasing the synchronization trigger.


## Permissions Justification

Every permission in `manifest.json` is justified below for CWS review:

| Permission | Type | Justification |
|------------|------|---------------|
| `tabs` | permissions | Used to query and verify active tab domains to ensure session sync actions are only performed on authorized UddoktaBD dashboards and supported tool pages. |
| `cookies` | permissions | Required to safely read and apply session authentication tokens from tools.uddoktabd.com onto authorized tool domains. |
| `scripting` | permissions | Used to inject helper scripts to verify page loads and handle secure communication between the dashboard and target pages. |
| `webNavigation` | permissions | Used to monitor and intercept navigation changes on supported tool pages to block access to logout flows and keep users inside their isolated workspace. |
| `storage` | permissions | Stores local device pairing ID, synced workspace configuration, and extension liveness state. |
| `alarms` | permissions | Runs periodic session verification and security sync checks with the UddoktaBD dashboard. |
| `management` | permissions | Detects and blocks incompatible cookie-exporting extensions to protect subscriber sessions. |
| `declarativeNetRequest` | permissions | Applies the configured unified User-Agent request headers across supported tool domains to prevent session mismatch logouts. |
| `browsingData` | permissions | Clears prior tool cookies and site storage before applying a fresh session or on user logout. |
| `proxy` | permissions | Configures a scoped PAC proxy exclusively for ChatGPT/OpenAI domains when enabled by the administrator to prevent session logouts. |
| `webRequest` | permissions | Supplies proxy authentication credentials when the ChatGPT proxy requests authentication. |
| `webRequestAuthProvider` | permissions | Enables asynchronous proxy credential handling in Manifest V3 for authenticated ChatGPT proxies. |
| `https://tools.uddoktabd.com/*` (`*://*.uddoktabd.com/*`) | host_permissions | Required to communicate with the dashboard and listen for synchronization events triggered by the user. |
| `*://*.chatgpt.com/*`, `*://*.openai.com/*`, `*://*.oaistatic.com/*`, `*://*.oaiusercontent.com/*` | host_permissions | Required to write synchronization cookies, enforce unified headers/proxy auth, isolate per-user projects, and prevent user logout/plan changes on ChatGPT. |
| `*://*.canva.com/*`, `*://*.grok.com/*`, `*://*.x.ai/*`, `*://*.grammarly.com/*`, `*://*.semrush.com/*`, `*://*.digitavision.com/*`, `*://*.toolsfrog.com/*`, `*://*.1clkaccess.store/*` | host_permissions | Required to apply dashboard-synced session layers, unified User-Agent headers, and logout protection on supported subscriber tools including Canva. |


## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes (Authentication info)

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Authentication info | Yes | No (Processed locally) | Read session keys from tools.uddoktabd.com to write them directly to chatgpt.com inside the browser runtime. | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes


## Privacy Policy

**Privacy Policy URL**  
`https://tools.uddoktabd.com/privacy-policy`

> [!IMPORTANT]
> When submitting the extension, you must fill in the Privacy Policy URL field in the Developer Dashboard exactly as:
> `https://tools.uddoktabd.com/privacy-policy`
> Do not use `https://tools.uddoktabd.com` or `https://uddoktabd.com` (as Google rejects owner homepages; the link must lead directly to a dedicated privacy policy page).


## Distribution

**Visibility**: Public  
**Regions**: All regions  
**Pricing**: Free (Requires subscription on dashboard to use)


## Developer Info

**Publisher Name**  
UddoktaBD

**Contact Email**  
(Your developer email)

**Support URL**  
`https://tools.uddoktabd.com`

**Homepage URL**  
`https://uddoktabd.com`


## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 2.1.7 | 2026-12-21 | Fixed `onAuthRequired` credential selection bug when multiple Webshare accounts share the same `host:port`, added expanded proxy error detection with soft-error verification, PAC reset/nonce + `handlerBehaviorChanged()`, always-notify server rotation, per-tool (`activeToolId`) unique proxy & User-Agent support, and server-side auto-heal on sync. | Ready |
| 2.1.6 | 2026-12-15 | Added automatic multi-proxy failover in `background.js` (`onErrorOccurred` + per-host `onAuthRequired` credential matching + `/api/extension/proxy-failover` server rotation) so when a free proxy hits HTTP 402 / quota exhaustion, traffic immediately switches to the next working proxy in the pool. | Ready |
| 2.1.5 | 2026-12-08 | Updated PAC proxy routing so only `chatgpt.com` and `openai.com` pass through the proxy while static assets (`oaistatic.com`) and file downloads/uploads (`oaiusercontent.com`) go `DIRECT` for faster loads and reliable downloads. | Submitted |
| 2.1.4 | 2026-12-08 | Fixed ChatGPT file downloads (`/backend-api/conversation/<id>/interpreter/download`, `/backend-api/estuary/`, `/backend-api/files/`, `blob:` / `<a download>`, and multi-hop `onAuthRequired` proxy redirects) so downloads are never intercepted or aborted. | Submitted |
| 2.1.3 | 2026-12-07 | 1. Fixed delayed `"Switching to your workspace"` overlay by unwrapping nested `item.gizmo.gizmo` sidebar responses and stabilizing `/api/auth/session` vs `/backend-api/me` account key matching. <br> 2. Allowed ChatGPT login screen to display cleanly when logged out (`UDDOKTABD_UNAUTHENTICATED` / `401` handling) instead of showing the workspace shield or setup error. | Submitted |
| 2.1.2 | 2026-12-07 | Fixed repeating ChatGPT workspace isolation shield loop by authenticating project verification against `/backend-api/gizmos/snorlax/sidebar`, removing transient `403`/`404` stale-project triggers, and dismissing the shield immediately on `UDDOKTABD_PROJECT_VERIFIED`. | Submitted |
| 2.1.1 | 2026-12-07 | 1. Added `externally_connectable` for direct verification with `tools.uddoktabd.com` to enforce the official Chrome Web Store extension ID. <br> 2. Added detection & user warnings for conflicting VPN/proxy browser extensions (`chrome.management` + proxy control check). <br> 3. Added multi-project and per-user chat history support + Admin Cookie Tools + project sync deduplication. | Published |
| 2.1.0 | 2026-12-06 | 1. Added `canva.com` host permission and session/logout protection. <br> 2. Added unified Chrome 158.0.0.0 User-Agent and Client Hints enforcement across ChatGPT and all tools. <br> 3. Added dedicated ChatGPT PAC proxy support with username/password authentication. <br> 4. Added ChatGPT account/chat/project hiding, automatic per-user isolated Project creation and locking, and automatic per-ChatGPT-account rotation (`oai_<hash>`). <br> 5. Enforced minimum required extension version (`2.1.0`) across dashboard launcher and sync APIs so older versions are disabled and purged. | Submitted |
| 1.0.0 | 2026-06-06 | Initial store resubmission draft. <br> 1. Updated all extension icons to valid PNG files to fix rendering issues. <br> 2. Configured website privacy policy URL. <br> 3. Implemented secure workspace UI controls (hiding settings, upgrades, and logout interfaces on target tool pages) and custom branding injection. | Draft |


## Review Notes

### Rejection History
| Date | Reason | Fix Applied | Resubmitted |
|------|--------|-------------|-------------|
| 2026-06-01 | **Violation: User Data Privacy (Purple Nickel)**. Privacy policy link did not lead to a valid privacy policy (owner sites are not considered valid privacy policies) and icons were not displaying. | 1. Updated website privacy policy at `/privacy-policy` to explicitly detail extension data handling. <br> 2. Converted all extension icons from `.jpg` to `.png` and updated `manifest.json`. <br> 3. Pointed CWS privacy policy URL to `https://tools.uddoktabd.com/privacy-policy`. | Pending |
