<p align="center">
  <img src="./src-tauri/icons/icon.png" alt="Clime 应用图标" width="96" />
</p>

<h1 align="center">Clime（机候）</h1>

<p align="center">
  <strong>简体中文</strong> · <a href="./README.md">English</a>
</p>

一款克制、高性能、同时支持 **macOS 与 Windows** 的整机宏观资源监控助手。不堆砌原始进程表格，而是通过**应用家族聚合 + 0–100 整机宏观综合压力分 + 全自动快照时间轴与清理 + 脱敏 AI 根因排查**，让你 3 秒看懂电脑为什么卡和烫。

| 暗色模式（简体中文） | 亮色模式（English） |
| :---: | :---: |
| ![暗色模式](./docs/preview-dark.png) | ![亮色模式](./docs/preview-light.png) |

## 核心特性

- **100% 纯只读简洁模式（菜单栏 / 系统托盘）**
  - 弹窗内不放置任何杀进程、暂停等危险按钮，彻底防止误触。
  - 顶部一行看清整机综合压力分、剩余可用余量、温度/Swap/功耗，紧贴顶部直接置顶 **资源消耗 TOP 3 应用家族**，点击任意项即平滑跳转详细模式查看细节。
- **宽松详细模式与单应用深度剖析**
  - 点击左侧任意应用，右侧展开完整 4 维指标、30 分钟专属负荷走势、全部子进程树（含 PID 与命令行参数），并集中提供安全治理操作（macOS 支持无损 `SIGSTOP`/`SIGCONT` 温和暂停与恢复、优雅重启、单子进程精准结束）。
- **全自动快照时间轴、最大保存时长与一键清理**
  - 去掉繁琐的手动拍快照，全程后台按频率自动存档（支持 `每 5m / 15m / 30m / 1h` + 发烫/长时任务拐点自动加密）。
  - 支持设置**最大保存时长**（`3 / 7 / 15 / 30 天`，超期自动清理），并提供 **「清理 7 天前」** 与 **「一键清空全部」**（二次确认）按钮以及双快照 Diff 对比。
- **AI 大模型根因诊断（BYOK + 本地离线兜底）**
  - 开箱预设 **DeepSeek**、**智谱 GLM**、**OpenAI**、**本地 Ollama（100% 离线）** 及 **自定义 OpenAI 兼容接口**。
  - API Key 加密存入 **macOS 系统钥匙串（Keychain）** / **Windows 凭据管理器**。
  - 发送前自动脱敏命令行中的密钥、Token 与本机路径用户名，并支持预览完整脱敏报文；未配 Key 或离线时自动降级为本地规则引擎。
- **亮色 / 暗色模式 & 中英双语**
  - 支持跟随系统 / 亮色 / 暗色一键切换，以及 **简体中文 / English** 实时切换。
  - 配套全套 Retina 抗锯齿矢量图标（macOS `icon.icns`、Windows 多尺寸 `icon.ico`、菜单栏托盘标与零 Emoji 界面图标）。

## 快速开始

```bash
# 安装前端依赖
npm install

# 运行前端单元测试与构建
npm test
npm run build

# 运行 Rust 后端单元测试
cd src-tauri && cargo test --lib

# 启动桌面端开发调试（需 Rust 工具链）
npx tauri dev
```

## 跨平台构建（macOS & Windows）
仓库内置 `.github/workflows/ci-release.yml`，推送 `v*` Tag 时自动在 GitHub Actions 上并行构建 **macOS (Apple Silicon `.dmg`)** 与 **Windows (`.msi` / `.exe`)** 安装包。
