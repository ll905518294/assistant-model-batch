import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

function makeSnapshot(now, matrixModel = "gpt-6.2-sol") {
  return {
    ok: true,
    canEdit: true,
    snapshotId: "test-refresh-cache",
    pluginVersion: "0.9.17",
    pluginMode: "dev",
    assistants: [
      {
        id: "matrix", name: "Mira Bot", agent: "codex", model: matrixModel,
        effort: "high", runnable: true, credit: "account", uid: "ai-matrix",
      },
      {
        id: "developer-uvjoiv", name: "产品研发", agent: "codex", model: "group/mg-dgz",
        effort: "high", runnable: true, uid: "ai-developer-uvjoiv",
      },
      {
        id: "design-sr8rur", name: "设计", agent: "codex", model: "group/mg-dgz",
        effort: "high", runnable: true, uid: "ai-design-sr8rur",
      },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [], effort: [], effortByModel: {} } },
    sessions: [
      {
        sessionKey: "codex:flow-running", botId: "developer-uvjoiv", botName: "产品研发",
        title: "接入真实任务流转", status: "running", updatedAt: now,
        dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv",
        chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1334,
        taskAt: now, phase: "streaming", returned: false,
      },
      {
        sessionKey: "codex:flow-done", botId: "design-sr8rur", botName: "设计",
        title: "整理发布说明", status: "completed", updatedAt: now - 1000,
        dispatcher: "ai-matrix", executor: "ai-design-sr8rur",
        chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1336, taskAt: now - 2000,
      },
    ],
  };
}

export async function runRefreshCacheBrowserTest(page) {
  let html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = makeSnapshot(now);
  const liveSessions = [{
    key: "codex:flow-running",
    title: "接入真实任务流转",
    status: "running",
    activity: "thinking",
    assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
    updatedAt: now,
  }];
  const cachedPayload = {
    version: 1,
    savedAt: now - 5000,
    pluginVersion: snapshot.pluginVersion,
    pluginMode: snapshot.pluginMode,
    assistants: snapshot.assistants,
    agents: snapshot.agents,
    optionsByAgent: snapshot.optionsByAgent,
    optionErrors: {},
    sessions: snapshot.sessions,
    sessionsWithoutTime: 0,
    sessionsError: "",
    liveSessions,
  };
  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {
        "assistant-model-batch.snapshot-cache.v1": ${JSON.stringify(cachedPayload)},
        "assistant-model-batch.bot-scope.v1": { mode: "all" },
      },
      snapshot: ${JSON.stringify(snapshot)},
      snapshotMode: "defer",
      live: ${JSON.stringify(liveSessions)},
    };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = value; return true; },
        watch: () => {},
      },
      ui: { title: () => {}, toast: () => {} },
      sessions: {
        watch: () => {},
        list: async () => ({ sessions: window.testState.live }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testCalls.push({ service, tool, args });
          if (tool === "get_snapshot") {
            const mode = window.testState.snapshotMode;
            if (mode === "defer") {
              return await new Promise((resolve, reject) => {
                window.testState.releaseSnapshot = (response) => resolve(response);
                window.testState.rejectSnapshot = (message) => reject(new Error(message || "后台刷新失败"));
              });
            }
            if (mode === "error") throw new Error("后台刷新失败");
            return window.testState.snapshot;
          }
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "get_attention") return { ok: true, items: [] };
          if (tool === "open_chat" || tool === "open_bot_chat") return { ok: true };
          throw new Error("Unexpected write: " + tool);
        },
      },
    };
  `;
  html = html.replace("<script>", `<script>${mock}</script><script>`);
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html,
  });
  await page.waitForSelector('[data-bot-id="matrix"]', { timeout: 5000 });

  const immediate = await page.evaluate(() => ({
    loadingHidden: document.querySelector("#loading").hidden,
    cards: document.querySelectorAll(".bot-card[data-bot-id]").length,
    summary: document.querySelector("#bot-summary").textContent,
    snapshotCalls: window.testCalls.filter((item) => item.tool === "get_snapshot").length,
  }));
  assert.equal(immediate.loadingHidden, true);
  assert.equal(immediate.cards, 3);
  assert.equal(immediate.snapshotCalls, 1);
  assert.ok(!immediate.summary.includes("个 Bot"), JSON.stringify(immediate));
  assert.ok(immediate.summary.includes("更新中…"), JSON.stringify(immediate));
  assert.ok(!immediate.summary.includes("正在读取运行状态"), JSON.stringify(immediate));
  await page.click("#edit-mode-toggle");
  await page.waitForSelector('[data-bot-id="matrix"] .bot-line');

  await page.evaluate(() => {
    window.testState.snapshotMode = "sync";
    window.testState.releaseSnapshot(window.testState.snapshot);
  });
  await page.waitForFunction(
    () => !document.querySelector("#bot-summary").textContent.includes("更新中…"),
    undefined,
    { timeout: 5000 },
  );
  await page.waitForSelector('[data-bot-id="developer-uvjoiv"] .run-pill', { timeout: 5000 });

  const prepared = await page.evaluate(() => {
    const scrollArea = document.querySelector(".scroll-area");
    scrollArea.style.flex = "none";
    scrollArea.style.height = "70px";
    scrollArea.style.overflowY = "auto";
    scrollArea.scrollTop = 40;
    window.__card = document.querySelector('[data-bot-id="matrix"]');
    window.__devCard = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    window.__scrollArea = scrollArea;
    window.__scrollTop = scrollArea.scrollTop;
    return { scrollTop: scrollArea.scrollTop };
  });
  assert.ok(prepared.scrollTop > 0, JSON.stringify(prepared));
  const alreadyExpanded = await page.evaluate(() =>
    document.querySelector('[data-bot-id="developer-uvjoiv"]')?.classList.contains("expanded"));
  if (!alreadyExpanded) await page.click('[data-bot-id="developer-uvjoiv"] .run-pill');
  await page.waitForSelector('[data-bot-id="developer-uvjoiv"] .run-sessions');
  await page.evaluate(() => {
    window.__panel = document.querySelector('[data-bot-id="developer-uvjoiv"] .run-sessions');
  });

  await page.evaluate(() => { window.testState.snapshotMode = "defer"; });
  await page.click("#refresh");
  await page.waitForFunction(
    () => document.querySelector("#bot-summary").textContent.includes("更新中…"),
    undefined,
    { timeout: 5000 },
  );
  const duringRefresh = await page.evaluate(() => ({
    cardSame: document.querySelector('[data-bot-id="matrix"]') === window.__card,
    cards: document.querySelectorAll(".bot-card[data-bot-id]").length,
    loadingHidden: document.querySelector("#loading").hidden,
    summary: document.querySelector("#bot-summary").textContent,
  }));
  assert.equal(duringRefresh.cardSame, true);
  assert.equal(duringRefresh.cards, 3);
  assert.equal(duringRefresh.loadingHidden, true);
  assert.ok(!duringRefresh.summary.includes("个 Bot"), JSON.stringify(duringRefresh));
  assert.ok(duringRefresh.summary.includes("运行中会话"), JSON.stringify(duringRefresh));

  const updatedSnapshot = makeSnapshot(now, "gpt-6.3");
  await page.evaluate((response) => {
    window.testState.snapshot = response;
    window.testState.snapshotMode = "sync";
    window.testState.releaseSnapshot(response);
  }, updatedSnapshot);
  await page.waitForFunction(
    () => document.querySelector('[data-bot-id="matrix"] .bot-line')?.textContent.includes("gpt-6.3"),
    undefined,
    { timeout: 5000 },
  );
  const afterRefresh = await page.evaluate(() => ({
    cardSame: document.querySelector('[data-bot-id="matrix"]') === window.__card,
    devCardSame: document.querySelector('[data-bot-id="developer-uvjoiv"]') === window.__devCard,
    panelSame: document.querySelector('[data-bot-id="developer-uvjoiv"] .run-sessions') === window.__panel,
    expanded: document.querySelector('[data-bot-id="developer-uvjoiv"]').classList.contains("expanded"),
    scrollTop: window.__scrollArea.scrollTop,
    savedScrollTop: window.__scrollTop,
    loadingHidden: document.querySelector("#loading").hidden,
    summary: document.querySelector("#bot-summary").textContent,
  }));
  assert.equal(afterRefresh.cardSame, true);
  assert.equal(afterRefresh.devCardSame, true);
  assert.equal(afterRefresh.panelSame, true);
  assert.equal(afterRefresh.expanded, true);
  assert.equal(afterRefresh.loadingHidden, true);
  assert.ok(!afterRefresh.summary.includes("个 Bot"), afterRefresh.summary);
  assert.ok(afterRefresh.summary.includes("运行中会话"), afterRefresh.summary);
  assert.ok(!afterRefresh.summary.includes("更新中…"));
  assert.ok(
    Math.abs(afterRefresh.scrollTop - afterRefresh.savedScrollTop) <= 1,
    JSON.stringify(afterRefresh),
  );

  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.snapshot-cache.v1"]
      ?.assistants?.find((assistant) => assistant.id === "matrix")?.model === "gpt-6.3",
    undefined,
    { timeout: 5000 },
  );

  await page.evaluate(() => { window.testState.snapshotMode = "error"; });
  await page.click("#refresh");
  await page.waitForFunction(
    () => !document.querySelector("#error-box").hidden,
    undefined,
    { timeout: 5000 },
  );
  const afterFailure = await page.evaluate(() => ({
    cardSame: document.querySelector('[data-bot-id="matrix"]') === window.__card,
    cards: document.querySelectorAll(".bot-card[data-bot-id]").length,
    loadingHidden: document.querySelector("#loading").hidden,
    expanded: document.querySelector('[data-bot-id="developer-uvjoiv"]').classList.contains("expanded"),
    summary: document.querySelector("#bot-summary").textContent,
  }));
  assert.equal(afterFailure.cardSame, true);
  assert.equal(afterFailure.cards, 3);
  assert.equal(afterFailure.loadingHidden, true);
  assert.equal(afterFailure.expanded, true);
  assert.ok(!afterFailure.summary.includes("更新中…"));
  console.log("refresh cache browser test passed");
}
