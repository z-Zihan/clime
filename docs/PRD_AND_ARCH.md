# Thermal Sentinel · PRD & Cross-Platform Architecture (v4 Final)

## 1. Product Philosophy

Thermal Sentinel is designed as a **calm, macro-first desktop health sentinel** for both **macOS** and **Windows**:

1. **Macro Perspective First**: Evaluates overall system pressure (`0–100`) and remaining headroom (`%`), not just disconnected raw tables.
2. **Application Family Aggregation**: Groups multi-process apps (Chromium renderers, Electron helpers, containers, CLI subtrees) into single readable identities.
3. **Strict Read-Only Minimal Mode**: The menu bar / system tray popover exposes **zero** destructive or mutating controls. It surfaces macro pressure + **Top 3** resource consumers immediately at the top for zero-risk glancing.
4. **Detail Mode Master-Detail Inspector**: Clicking any application family opens full 4-dimensional telemetry, 30-minute trend curves, child process trees with command lines, and explicit human-confirmed controls (gentle `SIGSTOP`/`SIGCONT` pause on macOS, graceful restart, or targeted child PID termination).
5. **100% Automatic Snapshots & Lifecycle Cleanup**: Eliminates manual snapshot buttons. Captures automatically at user-configured intervals (`5m / 15m / 30m / 1h`) plus thermal/marathon spike auto-framing, enforces a configurable **max retention window** (`3 / 7 / 15 / 30 days`), and provides explicit **Clean > 7 Days** and **Clear All** (2-step confirmation) controls.
6. **Privacy-Preserving AI Diagnostics**: Supports **DeepSeek**, **Zhipu GLM**, **OpenAI**, **Local Ollama**, and **Custom OpenAI-compatible endpoints** using OS-native Keychain / Credential Manager storage, strict payload redaction, and deterministic offline fallback.
7. **Polished UX Baseline**: Full Light / Dark / System themes, Chinese & English i18n, and bespoke SVG vector iconography throughout.

## 2. Cross-Platform Architecture (Tauri v2: Rust + React/TS)

| Layer | macOS Implementation | Windows Implementation |
| :--- | :--- | :--- |
| **Shell & Tray** | Tauri v2 + WKWebView + NSStatusBar (left-click read-only popover, right-click menu) | Tauri v2 + WebView2 + System Tray + Detail Cockpit Window |
| **Telemetry** | In-process `sysinfo` + Darwin `sysctl("vm.swapusage")` (zero subprocess forks) | In-process `sysinfo` + Win32 `GlobalMemoryStatusEx` / `GetSystemPowerStatus` |
| **Process Control** | POSIX `SIGSTOP` / `SIGCONT` / `SIGTERM` + macOS core whitelist | Process terminate with Windows core whitelist (`System`, `csrss`, `lsass`, `explorer`, etc.) |
| **Persistence** | Bundled SQLite (`rusqlite`) + macOS Keychain (`keyring`) | Bundled SQLite (`rusqlite`) + Windows Credential Manager (`keyring`) |
| **Sampling Policy** | Adaptive: `2s` when visible, `5s` idle in background | Adaptive: `2s` when visible, `5s` idle in background |

## 3. Macro Pressure Scoring Formula

$$\text{MacroScore}_{0..100} = \min\!\big(100,\; 0.34\,S_{\text{cpu}} + 0.28\,S_{\text{thermal}} + 0.26\,S_{\text{mem+swap}} + 0.12\,S_{\text{io}} + \Delta_{\text{thermal}}\big)$$

- `Headroom% = max(4, 100 - MacroScore)`
- Top 3 aggregated application families share the occupied budget alongside `System` and `Headroom` to form a closed `100%` resource allocation bar.
