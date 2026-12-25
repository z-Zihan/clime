import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
    fireEvent.click(screen.getByText("自动快照"));

    const clean7d = await screen.findByTestId("cleanup-7d-btn");
    fireEvent.click(clean7d);

    // Two-step clear all
    const clearAllBtn = await screen.findByTestId("clear-all-btn");
    fireEvent.click(clearAllBtn);
    const confirmBtn = await screen.findByTestId("confirm-clear-all-btn");
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect((screen.getByTestId("clear-all-btn") as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it("switches AI presets (DeepSeek, GLM, OpenAI, Ollama, Custom) and manages App Diagnostics Logs", async () => {
    window.history.pushState({}, "", "/?window=main");
    render(<App />);

    await screen.findByTestId("detail-cockpit");
    fireEvent.click(screen.getByText("模型与设置"));

    fireEvent.click(await screen.findByTestId("provider-card-glm"));
    const urlInput = (await screen.findByTestId("settings-base-url")) as HTMLInputElement;
    expect(urlInput.value).toContain("bigmodel.cn");

    fireEvent.click(screen.getByTestId("provider-card-ollama"));
    expect(urlInput.value).toContain("127.0.0.1:11434");

    // App Logs viewer: filter issues, clean > 7d, and two-step clear all
    expect(await screen.findByTestId("app-logs-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("logs-cleanup-7d-btn"));
    fireEvent.click(screen.getByTestId("logs-clear-all-btn"));
    fireEvent.click(await screen.findByTestId("logs-confirm-clear-btn"));

    await waitFor(() => {
      expect((screen.getByTestId("logs-clear-all-btn") as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
