<p align="center">
  <img src="./src-tauri/icons/icon.png" alt="Clime App Icon" width="96" />
</p>

<h1 align="center">Clime（机候）</h1>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> · <strong>English</strong>
</p>

A calm, ultra-lightweight **cross-platform (macOS + Windows)** macro system pressure monitor, automatic snapshot timeline, and AI diagnostics assistant.

Instead of burying you in hundreds of raw PID rows like a traditional task manager, Clime aggregates processes into **logical Application Families**, computes a **0–100 Macro Pressure Score & System Headroom**, automatically records resource snapshots with retention cleanup, and lets you send redacted telemetry to your own AI model (**DeepSeek**, **Zhipu GLM**, **OpenAI**, **Local Ollama**, or **Custom OpenAI-compatible endpoints**) for actionable root-cause diagnosis.

| Dark Mode (简体中文) | Light Mode (English) |
| :---: | :---: |
| ![Dark Mode](./docs/preview-dark.png) | ![Light Mode](./docs/preview-light.png) |

## Key Features

- **100% Read-Only Minimal Mode (Menu Bar / System Tray)**
  - Zero destructive actions inside the compact popover to prevent accidental terminations.
  - Displays macro composite score, available headroom %, thermal/memory/power strip, and pins the **Top 3 resource-consuming App Families** right at the top. Clicking any card opens Detail Mode focused on that app.
- **Spacious Detail Mode & Per-App Deep Inspector**
  - Click **any** aggregated application family to inspect its 4-dimensional telemetry, 30-minute trend curve, full child process tree (with PIDs & command lines), and execute targeted actions (gentle POSIX `SIGSTOP`/`SIGCONT` pause/resume on macOS, graceful restart, or single rogue child PID termination).
- **Automatic Snapshots, Retention TTL & One-Click Cleanup**
  - 100% automatic scheduled capture (`5m / 15m / 30m / 1h`) plus automatic extra framing on thermal or long-running marathon spikes — zero manual capture clutter.
  - Configurable **max retention window** (`3 / 7 / 15 / 30 days`) with automatic background purging, plus explicit **Clean > 7 Days** and **Clear All** (with 2-step confirmation) controls and **dual-snapshot Diff** comparison.
- **AI Diagnostics (BYOK + Local Offline Fallback)**
  - Built-in one-click presets for **DeepSeek**, **Zhipu GLM**, **OpenAI**, **Local Ollama (100% offline)**, and **Custom OpenAI-compatible endpoints**.
  - API keys are stored securely in native **macOS Keychain** / **Windows Credential Manager**.
  - Automatic redaction strips Bearer tokens, API keys, secrets, and local `/Users/<USER>` / `C:\Users\<USER>` paths before transmission, with full redacted payload preview.
- **Light & Dark Modes + Bilingual i18n**
  - Instant switching between **Dark**, **Light**, and **System** themes, and between **简体中文** and **English**.
  - Crisp Retina vector icons (`icon.icns` for macOS, multi-size `icon.ico` for Windows, monochrome tray template icons, and zero-emoji UI iconography).

## Architecture & Performance

Built with **Tauri v2 (Rust backend + React / TypeScript / Vite frontend)**:

- **Zero Chromium / Electron bloat**: Uses native OS WebViews (`WKWebView` on macOS, `WebView2` on Windows) with low memory footprint and adaptive polling (`2s` when visible, `5s` in background).
- **Cross-Platform Native Telemetry**:
  - **macOS**: In-process `sysinfo` + Darwin `sysctl("vm.swapusage")` (zero subprocess forks) + safe POSIX signal control with core OS protection whitelist.
  - **Windows**: In-process `sysinfo` + Win32 `GlobalMemoryStatusEx` / `GetSystemPowerStatus` + Windows core process whitelist (`System`, `csrss.exe`, `lsass.exe`, `explorer.exe`, etc.).
- **Local Persistence**: Bundled SQLite (`rusqlite`) for zero-config snapshot storage, retention auto-purge, and structured Diff analysis.

## Quick Start

### Prerequisites
- Node.js 20+
- Rust stable (`rustup`)
- macOS: Xcode Command Line Tools (`xcode-select --install`)
- Windows: WebView2 (preinstalled on Windows 11) + Visual Studio C++ Build Tools

### Run & Test
```bash
# Install frontend dependencies
npm install

# Run frontend unit tests & production build
npm test
npm run build

# Run Rust backend unit tests
cd src-tauri && cargo test --lib

# Preview web UI (with built-in mock telemetry)
npm run dev

# Launch native macOS / Windows desktop app
npx tauri dev
```

## License
MIT
