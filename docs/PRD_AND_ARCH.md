# Clime（机候）· PRD & Cross-Platform Architecture (v4 Final)

## 1. Product Philosophy

**Clime（机候）** is a calm, macro-first desktop health sentinel for both **macOS** and **Windows**:

1. **Macro Perspective First**: Evaluates overall system pressure (`0–100`) and remaining headroom (`%`) across CPU, thermal/GPU headroom, unified memory + Swap pressure, and disk I/O.
2. **Application Family Aggregation**: Groups multi-process apps (Chromium renderers, Electron helpers, containers, CLI subtrees) into single readable identities.
3. **Strict Read-Only Minimal Mode**: The menu bar / system tray popover exposes **zero** destructive or mutating controls. It surfaces macro pressure + **Top 3** resource consumers immediately at the top for zero-risk glancing.
4. **Detail Mode Master-Detail Inspector**: Clicking any application family opens full 4-dimensional telemetry, 30-minute trend curves, child process trees with command lines, and explicit human-confirmed controls (gentle `SIGSTOP`/`SIGCONT` pause on macOS, graceful restart, or targeted child PID termination).
5. **100% Automatic Snapshots & Lifecycle Cleanup**: Captures automatically at user-configured intervals (`5m / 15m / 30m / 1h`) plus thermal/marathon spike auto-framing, enforces a configurable **max retention window** (`3 / 7 / 15 / 30 days`), and provides explicit **Clean > 7 Days** and **Clear All** (2-step confirmation) controls.
6. **Privacy-Preserving AI Diagnostics**: Supports **DeepSeek**, **Zhipu GLM**, **OpenAI**, **Local Ollama**, and **Custom OpenAI-compatible endpoints** using OS-native Keychain / Credential Manager storage, strict payload redaction, and deterministic offline fallback.
7. **Polished UX Baseline**: Full Light / Dark / System themes, Chinese & English i18n, and crisp Retina vector icons (`icon.icns`, `icon.ico`, `favicon.svg`, tray icons).
