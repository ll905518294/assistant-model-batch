import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runFlowViewBrowserTest(page) {
  let html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const mock = `
    window.testCalls = [];
    window.planeSeen = 0;
    window.testState = {
      storage: { "assistant-model-batch.bot-scope.v1": { mode: "all" } },
      watchSessions: null,
      live: [
        {
          key: "codex:flow-running", title: "接入真实任务流转", status: "running",
          activity: "thinking", assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
          updatedAt: ${now},
        },
      ],
      newFlows: {},
    };
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof HTMLElement && node.classList.contains("plane-token")) {
            window.planeSeen += 1;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = value; return true; },
        watch: () => {},
      },
      ui: {
        title: () => {},
        toast: (message) => window.testCalls.push({ tool: "toast", message }),
        openSession: (key) => {
          window.testCalls.push({ tool: "openSession", key });
          return Promise.resolve();
        },
      },
      sessions: {
        watch: (callback) => { window.testState.watchSessions = callback; },
        list: async () => ({ sessions: window.testState.live }),
      },
      service: { call: async (service, tool, args) => {
        window.testCalls.push({ service, tool, args });
        if (tool === "open_chat") return { ok: true };
        if (tool === "open_bot_chat") return { ok: true };
        if (tool === "get_session_targets") {
          const targets = {};
          const flows = {};
          for (const key of args.sessionKeys) {
            const flow = window.testState.newFlows[key] || null;
            flows[key] = flow;
            targets[key] = flow ? { room: flow.chatRoom, seq: flow.chatSeq } : null;
          }
          return { ok: true, targets, flows };
        }
        if (tool === "get_session_items") return { ok: true, items: {} };
        if (tool === "get_attention") return { ok: true, items: [] };
        if (tool !== "get_snapshot") throw new Error("Unexpected write: " + tool);
        return {
          ok: true, canEdit: true, snapshotId: "test-flow-only",
          pluginVersion: "0.9.17", pluginMode: "dev",
          assistants: [
            { id: "matrix", name: "Mira Bot", agent: "codex", model: "gpt-6.2-sol",
              effort: "high", runnable: true, credit: "account", uid: "ai-matrix" },
            { id: "developer-uvjoiv", name: "产品研发", agent: "codex", model: "group/mg-dgz",
              effort: "high", runnable: true, uid: "ai-developer-uvjoiv" },
            { id: "design-sr8rur", name: "设计", agent: "codex", model: "group/mg-dgz",
              effort: "high", runnable: true, uid: "ai-design-sr8rur" },
          ],
          agents: [{ id: "codex", label: "Codex" }],
          optionsByAgent: { codex: { models: [], effort: [], effortByModel: {} } },
          sessions: [
            { sessionKey: "codex:flow-running", botId: "developer-uvjoiv", botName: "产品研发",
              title: "接入真实任务流转", status: "running", updatedAt: ${now},
              dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv",
              chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1334,
              doerRoom: "dm-ai-developer-uvjoiv+usr_test", doerSeq: 46,
              taskAt: ${now}, phase: "streaming", returned: false },
            { sessionKey: "codex:flow-done", botId: "design-sr8rur", botName: "设计",
              title: "整理发布说明", status: "completed", updatedAt: ${now - 1000},
              dispatcher: "ai-matrix", executor: "ai-design-sr8rur",
              chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1336, taskAt: ${now - 2000} },
          ],
        };
      } },
    };
  `;
  html = html.replace("<script>", `<script>${mock}</script><script>`);
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html,
  });
  await page.evaluate(() => {
    const root = document.documentElement.style;
    root.setProperty("--font-sans", "sans-serif");
    root.setProperty("--radius", "8px");
  });
  await page.waitForSelector('[data-bot-id="developer-uvjoiv"]');
  await page.waitForFunction(
    () => document.querySelector("#bot-summary")?.textContent.includes("运行中会话 1"),
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => window.planeSeen >= 1,
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".plane-token").length === 0
      && document.querySelector("#flow-toast").hidden,
    undefined,
    { timeout: 5000 },
  );
  const initial = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    hasTabs: Boolean(document.querySelector('main [role="tablist"], #flow-view')),
    hasPersistentFlow: Boolean(document.querySelector(
      "#flow-ribbon, .card-flow, .flow-row",
    )),
    toastHidden: document.querySelector("#flow-toast").hidden,
    planes: document.querySelectorAll(".plane-token").length,
    planeSeen: window.planeSeen,
  }));
  assert.ok(!initial.summary.includes("个 Bot"), initial.summary);
  assert.ok(initial.summary.includes("运行中会话 1"), initial.summary);
  assert.equal(initial.hasTabs, false);
  assert.equal(initial.hasPersistentFlow, false);
  assert.equal(initial.toastHidden, true);
  assert.equal(initial.planes, 0);
  assert.equal(initial.planeSeen, 1);

  await page.click("#edit-mode-toggle");
  await page.waitForSelector('[data-bot-id="matrix"] .bot-line');
  await page.click('[data-bot-id="matrix"] .bot-line');
  await page.waitForSelector('[data-bot-id="matrix"] .card-quick');
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => !document.querySelector('[data-bot-id="matrix"] .card-quick'),
    undefined,
    { timeout: 5000 },
  );
  await page.dblclick('[data-bot-id="matrix"] .bot-line');
  await page.waitForFunction(
    () => window.testCalls.some((item) => item.tool === "open_bot_chat"),
    undefined,
    { timeout: 5000 },
  );
  const botChatCall = await page.evaluate(() =>
    window.testCalls.find((item) => item.tool === "open_bot_chat"));
  assert.deepEqual(botChatCall, {
    service: "mirasim",
    tool: "open_bot_chat",
    args: { id: "matrix", uid: "ai-matrix", userId: "usr_test" },
  });

  await page.evaluate(() => {
    const at = Date.now();
    window.testState.live = [
      ...window.testState.live,
      { key: "codex:flow-new-1", title: "新派发任务一", status: "running", activity: "thinking",
        assistant: { id: "ai-developer-uvjoiv", name: "产品研发" }, updatedAt: at },
    ];
    window.testState.newFlows = {
      "codex:flow-new-1": {
        sessionKey: "codex:flow-new-1", title: "新派发任务一",
        dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv", selfExecuted: false,
        chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1401,
        doerRoom: "dm-ai-developer-uvjoiv+usr_test", doerSeq: 47,
        status: "running", phase: "streaming", updatedAt: at, taskAt: at, returned: false,
      },
      "codex:self-new": {
        sessionKey: "codex:self-new", title: "自己处理的新任务",
        dispatcher: "ai-matrix", executor: "ai-matrix", selfExecuted: true,
        chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1402,
        status: "running", phase: "streaming", updatedAt: at, taskAt: at, returned: false,
      },
    };
    window.testState.watchSessions();
  });
  await page.waitForFunction(
    () => document.querySelectorAll(".plane-token").length === 1,
    undefined,
    { timeout: 5000 },
  );
  const dispatchToast = await page.evaluate(() => ({
    toastText: document.querySelector("#flow-toast").textContent,
    toastShown: !document.querySelector("#flow-toast").hidden,
    pulseCards: [...document.querySelectorAll(".bot-card.flow-pulse")]
      .map((card) => card.dataset.botId).sort(),
    hasPersistentFlow: Boolean(document.querySelector(
      "#flow-ribbon, .card-flow, .flow-row",
    )),
  }));
  assert.ok(dispatchToast.toastShown);
  assert.ok(dispatchToast.toastText.includes("Mira Bot → 产品研发"));
  assert.ok(dispatchToast.toastText.includes("新派发任务一"));
  assert.ok(dispatchToast.toastText.includes("任务话题 #1401"));
  assert.deepEqual(dispatchToast.pulseCards, ["developer-uvjoiv", "matrix"]);
  assert.equal(dispatchToast.hasPersistentFlow, false);
  assert.equal(
    await page.evaluate(() => [...document.querySelectorAll(".plane-token")].length),
    1,
  );
  assert.equal(await page.evaluate(() => window.planeSeen), 2);
  await page.waitForFunction(
    () => document.querySelectorAll(".plane-token").length === 0,
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => document.querySelector("#flow-toast").hidden,
    undefined,
    { timeout: 5000 },
  );

  const planesBeforeRepeat = await page.evaluate(() => window.planeSeen);
  await page.evaluate(() => window.testState.watchSessions());
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(await page.evaluate(() => window.planeSeen), planesBeforeRepeat);
  assert.equal(
    await page.evaluate(() => document.querySelector("#flow-toast").hidden),
    true,
  );

  await page.evaluate(() => {
    window.testState.live = window.testState.live.filter(
      (session) => session.key !== "codex:flow-new-1",
    );
    window.testState.newFlows["codex:flow-new-1"].status = "completed";
    window.testState.watchSessions();
  });
  await page.waitForFunction(
    () => document.querySelectorAll(".plane-token").length === 1,
    undefined,
    { timeout: 5000 },
  );
  const returnToast = await page.evaluate(() => ({
    text: document.querySelector("#flow-toast").textContent,
    planeCount: document.querySelectorAll(".plane-token").length,
    hasPersistentFlow: Boolean(document.querySelector(
      "#flow-ribbon, .card-flow, .flow-row",
    )),
  }));
  assert.ok(returnToast.text.includes("产品研发 → Mira Bot"));
  assert.ok(returnToast.text.includes("新派发任务一"));
  assert.ok(returnToast.text.includes("已完成"));
  assert.equal(returnToast.planeCount, 1);
  assert.equal(returnToast.hasPersistentFlow, false);
  assert.equal(await page.evaluate(() => window.planeSeen), 3);
  await page.waitForFunction(
    () => document.querySelectorAll(".plane-token").length === 0,
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => document.querySelector("#flow-toast").hidden,
    undefined,
    { timeout: 5000 },
  );

  await page.click("#sync-settings-toggle");
  await page.waitForFunction(
    () => document.querySelector("#plugin-version")?.textContent === "v0.9.17"
      && document.querySelector("#plugin-mode")?.textContent === "调试版 · 本地热更新",
    undefined,
    { timeout: 5000 },
  );
  await page.waitForSelector("#flow-animation-toggle");
  await page.click("#flow-animation-toggle");
  assert.equal(
    await page.evaluate(() => document.querySelector("#flow-animation-toggle").getAttribute("aria-checked")),
    "false",
  );
  await page.click("#sync-settings-close");
  const planesBeforeReduced = await page.evaluate(() => window.planeSeen);
  await page.evaluate(() => {
    const at = Date.now();
    const flow = {
      sessionKey: "codex:flow-new-2", title: "新派发任务二",
      dispatcher: "ai-matrix", executor: "ai-design-sr8rur", selfExecuted: false,
      chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1403,
      doerRoom: "dm-ai-design-sr8rur+usr_test", doerSeq: 31,
      status: "running", phase: "streaming", updatedAt: at, taskAt: at, returned: false,
    };
    window.testState.live = [
      ...window.testState.live,
      { key: flow.sessionKey, title: flow.title, status: "running", activity: "thinking",
        assistant: { id: "ai-design-sr8rur", name: "设计" }, updatedAt: at },
    ];
    window.testState.newFlows[flow.sessionKey] = flow;
    window.testState.watchSessions();
  });
  await page.waitForFunction(
    () => !document.querySelector("#flow-toast").hidden,
    undefined,
    { timeout: 5000 },
  );
  assert.equal(await page.evaluate(() => window.planeSeen), planesBeforeReduced);
  assert.equal(
    await page.evaluate(() => document.querySelectorAll(".plane-token").length),
    0,
  );
  assert.equal(
    await page.evaluate(() => window.testState.storage["assistant-model-batch.flow-animation.v1"]?.enabled),
    false,
  );

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const mobile = await page.evaluate(() => {
    const toast = document.querySelector("#flow-toast");
    const button = toast.querySelector(".flow-btn");
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      toastWidth: toast.getBoundingClientRect().width,
      toastRight: toast.getBoundingClientRect().right,
      buttonHeight: button?.getBoundingClientRect().height || 0,
      buttonHitArea: Boolean(button)
        && getComputedStyle(button, "::after").content !== "none",
      hasPersistentFlow: Boolean(document.querySelector(
        "#flow-ribbon, .card-flow, .flow-row",
      )),
    };
  });
  assert.ok(mobile.scrollWidth <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.toastRight <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.buttonHeight >= 20 && mobile.buttonHeight <= 28, JSON.stringify(mobile));
  assert.equal(mobile.buttonHitArea, true);
  assert.equal(mobile.hasPersistentFlow, false);
  await page.click("#flow-toast .flow-btn");
  const calls = await page.evaluate(() => window.testCalls);
  assert.deepEqual(calls.filter((item) => item.tool === "open_chat"), [{
    service: "mirasim", tool: "open_chat", args: { room: "dm-ai-matrix+usr_test", seq: 1403 },
  }]);

  const allCalls = await page.evaluate(() => window.testCalls);
  assert.ok(!allCalls.some((item) => item.tool === "apply_batch" || item.tool === "set_bot_enabled"));
  assert.ok(!allCalls.some((item) => item.tool === "toast"));
  console.log("flow view browser test passed");
}
