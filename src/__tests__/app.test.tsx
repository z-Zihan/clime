import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import App from "../App";
import { api } from "../api/bridge";

beforeEach(() => {
  api._resetMockForTests();
});

afterEach(() => {
  cleanup();
});

describe("Clime UI Core Flows", () => {
  it("enforces strict read-only minimal mode with Top 3 focus and navigates to Detail inspector", async () => {
    window.history.pushState({}, "", "/?window=popover");
    render(<App />);

    const popover = await screen.findByTestId("minimal-popover");
    expect(popover).toBeTruthy();
    expect(screen.getByTestId("minimal-top-app-0")).toBeTruthy();
    expect(screen.getByTestId("minimal-top-app-1")).toBeTruthy();
    expect(screen.getByTestId("minimal-top-app-2")).toBeTruthy();
    expect(screen.queryByTestId("minimal-top-app-3")).toBeNull();

    // Minimal mode must NOT contain any kill/pause mutation buttons
    const allButtons = Array.from(popover.querySelectorAll("button"));
    for (const btn of allButtons) {
      const label = btn.textContent ?? "";
      expect(label).not.toMatch(/暂停|结束|终止|Pause|Terminate|Kill/i);
    }

    // Clicking Top 1 card jumps into Detail Mode focused on that app
    fireEvent.click(screen.getByTestId("minimal-top-app-0"));
    const inspectorName = await screen.findByTestId("inspector-app-name");
    expect(inspectorName.textContent).toContain("python3");
  });

  it("supports Light/Dark theme switching and Chinese/English i18n", async () => {
    window.history.pushState({}, "", "/?window=main");
    render(<App />);

    await screen.findByTestId("detail-cockpit");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    // Toggle to Light theme
    fireEvent.click(screen.getByTestId("toolbar-theme-btn"));
    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });

    // Switch language to English
    fireEvent.click(screen.getByTestId("toolbar-lang-btn"));
    await waitFor(() => {
      expect(screen.getByText("Macro & Apps")).toBeTruthy();
      expect(screen.getByText("Auto Snapshots")).toBeTruthy();
    });
  });

  it("supports automatic snapshot 7-day cleanup and one-click clear all", async () => {
    window.history.pushState({}, "", "/?window=main");
    render(<App />);

    await screen.findByTestId("detail-cockpit");
    fireEvent.click(screen.getByTestId("nav-tab-snapshots"));

    const clean7d = await screen.findByTestId("cleanup-7d-btn");
    fireEvent.click(clean7d);

    const clearAllBtn = await screen.findByTestId("clear-all-btn");
    fireEvent.click(clearAllBtn);
    const confirmBtn = await screen.findByRole("button", { name: /确认清空全部|Confirm Clear All/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect((screen.getByTestId("clear-all-btn") as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it("switches AI presets (DeepSeek, GLM, OpenAI, Ollama, Custom) and manages App Diagnostics Logs", async () => {
    window.history.pushState({}, "", "/?window=main");
    render(<App />);

    await screen.findByTestId("detail-cockpit");
    fireEvent.click(screen.getByTestId("nav-tab-settings"));

    fireEvent.click(await screen.findByTestId("provider-card-glm"));
    const urlInput = (await screen.findByTestId("settings-base-url")) as HTMLInputElement;
    expect(urlInput.value).toContain("bigmodel.cn");

    fireEvent.click(screen.getByTestId("provider-card-ollama"));
    expect(urlInput.value).toContain("127.0.0.1:11434");

    // App Logs viewer: clean > 7d and Popconfirm clear all
    expect(await screen.findByTestId("app-logs-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("logs-cleanup-7d-btn"));
    fireEvent.click(screen.getByTestId("logs-clear-all-btn"));
    const confirmBtn = await screen.findByRole("button", { name: /确认清空|Confirm Clear/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect((screen.getByTestId("logs-clear-all-btn") as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it("never auto-runs AI diagnosis when opening AI tab, and renders follow-up Markdown tables cleanly above Sender", async () => {
    const diagSpy = vi.spyOn(api, "runAiDiagnosis");
    vi.spyOn(api, "askAiFollowup").mockResolvedValueOnce({
      ok: true,
      modelUsed: "glm-5.4",
      errorDetail: null,
      reply: [
        "**accountsd** 是 macOS 系统账户守护进程。",
        "",
        "| 指标 | 当前值 | 判断 |",
        "| --- | --- | --- |",
        "| CPU | 280% | 严重失控 |",
        "| 运行时长 | 5089 分钟 | 疑似同步死循环 |",
      ].join("\n"),
    });

    window.history.pushState({}, "", "/?window=main");
    render(<App />);

    await screen.findByTestId("detail-cockpit");
    fireEvent.click(screen.getByTestId("nav-tab-ai"));

    // Must NEVER auto-fire LLM diagnosis on tab entry!
    expect(await screen.findByTestId("ai-idle-ready-card")).toBeTruthy();
    expect(diagSpy).not.toHaveBeenCalled();

    const chatBox = await screen.findByTestId("ai-followup-chat");
    const textarea = chatBox.querySelector("textarea")!;
    fireEvent.change(textarea, { target: { value: "accountsd 是干啥的？" } });
    fireEvent.keyDown(textarea, { key: "Enter", code: "Enter" });

    const table = await waitFor(() => {
      const el = chatBox.querySelector(".clime-md table");
      expect(el).toBeTruthy();
      return el!;
    });
    expect(table.querySelectorAll("th").length).toBe(3);
    expect(table.textContent).toContain("280%");

    // Ensure stream and composer are strictly separate sibling sections (non-overlapping layout)
    const stream = chatBox.querySelector(".clime-chat-stream");
    const composer = chatBox.querySelector(".clime-chat-composer");
    expect(stream).toBeTruthy();
    expect(composer).toBeTruthy();
    expect(stream!.nextElementSibling).toBe(composer);
    // Ensure Bubble.List does NOT enable column-reverse autoScroll overlap
    expect(chatBox.querySelector(".ant-bubble-list-autoscroll")).toBeNull();
    vi.restoreAllMocks();
  });
});
