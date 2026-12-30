import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runFlowViewBrowserTest(page) {
  let html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const mock = `
    window.testCalls = [];
    window.planeSeen = 0;
    window.testState = {
      storage: {},
      watchSessions: null,
      live: [
        {
          key: "codex:flow-running", title: "接入真实任务流转", status: "running",
          activity: "thinking", assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
          updatedAt: ${now},
        },
      ],
      newFlows: {},
      listCalls: 0,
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
      me: async () => ({ role: "owner", canWrite: true }),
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
        list: async () => {
          window.testState.listCalls += 1;
          return { sessions: window.testState.live };
        },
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
        if (tool !== "get_snapshot") throw new Error("Unexpected write: " + tool);
        return {
          ok: true, canEdit: true, snapshotId: "test-flow-only",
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
              taskAt: ${now}, phase: "streaming", return: false },
            { sessionKey: "codex:flow-done", botId: "design-sr8rur", botName: "设计",
              title: "整理发布说明", status: "completed", updatedAt: ${now - 1000},
              dispatcher: "ai-matrix", executor: "ai-design-sr8rur",
              chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1336, taskAt: ${now - 2000} },
            { sessionKey: "codex:flow-returned", botId: "design-sr8rur", botName: "设计",
              title: "确认回传证据", status: "completed", updatedAt: ${now - 1500},
              dispatcher: "ai-matrix", executor: "ai-design-sr8rur",
              chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1338, taskAt: ${now - 2500},
              returned: true, returnedAt: ${now - 1400}, completedAt: ${now - 1450} },
            { sessionKey: "codex:self-task", botId: "matrix", botName: "Mira Bot",
              title: "拆解发布要求", status: "completed", updatedAt: ${now - 3000},
              dispatcher: "ai-matrix", executor: "ai-matrix",
              chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1320, taskAt: ${now - 4000} },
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
    () => document.querySelectorAll(".flow-ribbon .flow-chip").length === 3,
    undefined,
    { timeout: 5000 },
  );
  assert.equal(await page.evaluate(() => window.planeSeen), 0);
  const initial = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    ribbon: document.querySelector("#flow-ribbon").textContent,
    matrixSelf: !!document.querySelector('[data-bot-id="matrix"] .flow-row.self-row'),
    developerIncoming: document.querySelector('[data-bot-id="developer-uvjoiv"] .flow-row.incoming-row')?.textContent,
    designIncoming: document.querySelector('[data-bot-id="design-sr8rur"] .flow-row.incoming-row')?.textContent,
    returnedSource: document.querySelector('.flow-row.source-row[data-flow-id="codex:flow-returned"]')?.textContent,
    returnedIncoming: document.querySelector('.flow-row.incoming-row[data-flow-id="codex:flow-returned"]')?.textContent,
  }));
  assert.ok(initial.summary.includes("3 个 Bot"));
  assert.ok(initial.summary.includes("运行中会话 1"));
  assert.ok(initial.ribbon.includes("Mira Bot → 产品研发"));
  assert.ok(initial.ribbon.includes("处理中"));
  assert.ok(initial.ribbon.includes("Mira Bot → 设计"));
  assert.ok(initial.ribbon.includes("已完成"));
  assert.equal(initial.matrixSelf, true);
  assert.ok(initial.developerIncoming.includes("来自 Mira Bot"));
  assert.ok(initial.developerIncoming.includes("思考中"));
  assert.ok(initial.designIncoming.includes("已完成"));
  assert.ok(initial.returnedSource.includes("已返回"));
  assert.ok(initial.returnedIncoming.includes("已回传"));
  assert.ok(!initial.developerIncoming.includes("已返回"));
  assert.ok(!initial.developerIncoming.includes("已回传"));

  await page.click('[data-bot-id="developer-uvjoiv"] .flow-row.incoming-row .flow-btn:first-child');
  await page.evaluate(() => {
    const row = document.querySelector('[data-bot-id="developer-uvjoiv"] .flow-row.incoming-row');
    const sessionButton = [...row.querySelectorAll(".flow-btn")].find((b) => b.textContent === "会话");
    sessionButton.click();
  });
  const calls = await page.evaluate(() => window.testCalls);
  assert.deepEqual(calls.filter((item) => item.tool === "open_chat"), [{
    service: "mirasim", tool: "open_chat", args: { room: "dm-ai-matrix+usr_test", seq: 1334 },
  }]);
  assert.deepEqual(calls.filter((item) => item.tool === "openSession"), [{
    tool: "openSession", key: "codex:flow-running",
  }]);

  await page.evaluate(() => {
    window.testState.live = [{
      key: "codex:flow-running", title: "接入真实任务流转", status: "running",
      activity: "command", assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
      updatedAt: Date.now(),
    }];
    const cardBefore = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    cardBefore.dataset.identity = "kept";
    window.testState.watchSessions();
  });
  await page.waitForFunction(
    () => document.querySelector('[data-bot-id="developer-uvjoiv"] .flow-row.incoming-row')
      ?.textContent.includes("执行命令"),
    undefined,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() => document.querySelector('[data-bot-id="developer-uvjoiv"]').dataset.identity),
    "kept",
  );

  await page.evaluate(() => {
    const chip = [...document.querySelectorAll("#flow-ribbon .flow-chip")]
      .find((item) => item.textContent.includes("产品研发"));
    chip.click();
  });
  const focused = await page.evaluate(() => ({
    pressed: [...document.querySelectorAll("#flow-ribbon .flow-chip")]
      .find((item) => item.textContent.includes("产品研发"))?.getAttribute("aria-pressed"),
    routes: document.querySelectorAll("#flow-overlay > path").length,
    cards: document.querySelectorAll(".bot-card.is-flow-focus").length,
    rows: document.querySelectorAll(".flow-row.is-focus").length,
  }));
  assert.deepEqual(focused, { pressed: "true", routes: 1, cards: 2, rows: 2 });
  await page.keyboard.press("Escape");
  const unfocused = await page.evaluate(() => ({
    routes: document.querySelectorAll("#flow-overlay > path").length,
    cards: document.querySelectorAll(".bot-card.is-flow-focus").length,
  }));
  assert.deepEqual(unfocused, { routes: 0, cards: 0 });

  await page.click("#tab-flow");
  await page.waitForSelector("#flow-view");
  const records = await page.evaluate(() => ({
    cards: document.querySelectorAll("#flow-view .flow-record-card").length,
    text: document.querySelector("#flow-view").textContent,
    cardsHidden: document.querySelector("#cards-view").hidden,
    ribbonHidden: document.querySelector("#flow-ribbon").hidden,
  }));
  assert.equal(records.cards, 4);
  assert.equal(records.cardsHidden, true);
  assert.equal(records.ribbonHidden, true);
  assert.ok(records.text.includes("最近 300 个任务会话"));
  assert.ok(records.text.includes("尚无回传确认"));
  assert.ok(records.text.includes("未转交"));
  assert.ok(records.text.includes("结果已回到 Mira Bot"));
  await page.click("#tab-cards");
  await page.waitForFunction(() => !document.querySelector("#flow-ribbon").hidden);

  await page.evaluate(() => {
    const at = Date.now();
    window.testState.live = [
      ...window.testState.live,
      { key: "codex:flow-new-1", title: "新派发任务一", status: "running", activity: "thinking",
        assistant: { id: "ai-design-sr8rur", name: "设计" }, updatedAt: at },
      { key: "codex:flow-new-2", title: "新派发任务二", status: "running", activity: "thinking",
        assistant: { id: "ai-developer-uvjoiv", name: "产品研发" }, updatedAt: at },
    ];
    window.testState.newFlows = {
      "codex:flow-new-1": {
        sessionKey: "codex:flow-new-1", title: "新派发任务一",
        dispatcher: "ai-matrix", executor: "ai-design-sr8rur", selfExecuted: false,
        chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1401,
        doerRoom: "dm-ai-design-sr8rur+usr_test", doerSeq: 30,
        status: "running", phase: "streaming", updatedAt: at, taskAt: at, returned: false,
      },
      "codex:flow-new-2": {
        sessionKey: "codex:flow-new-2", title: "新派发任务二",
        dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv", selfExecuted: false,
        chatRoom: "dm-ai-matrix+usr_test", chatSeq: 1402,
        doerRoom: "dm-ai-developer-uvjoiv+usr_test", doerSeq: 47,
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
  const handoff = await page.evaluate(() => ({
    planes: document.querySelectorAll(".plane-token").length,
    handoffRows: [...document.querySelectorAll(".flow-row.source-row")]
      .filter((row) => row.textContent.includes("交接中")).length,
    newIncoming: [...document.querySelectorAll(".flow-row.incoming-row")]
      .filter((row) => row.textContent.includes("新派发任务")).length,
  }));
  assert.equal(handoff.planes, 1);
  assert.ok(handoff.handoffRows >= 1);
  assert.equal(handoff.newIncoming, 0);
  await page.waitForFunction(
    () => [...document.querySelectorAll(".flow-row.incoming-row")]
      .filter((row) => row.textContent.includes("新派发任务")).length === 2
      && document.querySelectorAll(".plane-token").length === 0,
    undefined,
    { timeout: 8000 },
  );
  assert.equal(await page.evaluate(() => window.planeSeen), 2);
  const afterNew = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    ribbon: document.querySelector("#flow-ribbon").textContent,
    incomingRows: document.querySelectorAll('[data-bot-id="design-sr8rur"] .flow-row.incoming-row').length,
  }));
  assert.ok(afterNew.summary.includes("并行 3 项"));
  assert.ok(afterNew.ribbon.includes("并行 3 项"));
  assert.equal(afterNew.incomingRows, 3);

  const planesBeforeRepeat = await page.evaluate(() => window.planeSeen);
  await page.evaluate(() => window.testState.watchSessions());
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(await page.evaluate(() => window.planeSeen), planesBeforeRepeat);
  assert.equal(
    await page.evaluate(() => [...document.querySelectorAll(".flow-row.incoming-row")]
      .filter((row) => row.textContent.includes("新派发任务")).length),
    2,
  );

  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#flow-animation-toggle");
  await page.click("#flow-animation-toggle");
  assert.equal(
    await page.evaluate(() => document.querySelector("#flow-animation-toggle").getAttribute("aria-checked")),
    "false",
  );
  await page.click("#sync-settings-close");
  await new Promise((resolve) => setTimeout(resolve, 900));
  const planesBeforeReduced = await page.evaluate(() => window.planeSeen);
  await page.evaluate(() => {
    const at = Date.now();
    const flow = {
      sessionKey: "codex:flow-new-3", title: "新派发任务三",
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
    () => [...document.querySelectorAll(".flow-row.incoming-row")]
      .some((row) => row.textContent.includes("新派发任务三")),
    undefined,
    { timeout: 5000 },
  );
  assert.equal(await page.evaluate(() => window.planeSeen), planesBeforeReduced);
  assert.equal(
    await page.evaluate(() => window.testState.storage["assistant-model-batch.flow-animation.v1"]?.enabled),
    false,
  );

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const mobile = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll(".flow-btn, .view-tabs button")]
      .filter((button) => button.getClientRects().length > 0);
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      minButton: Math.min(...buttons.map((button) => button.getBoundingClientRect().height)),
      ribbonScrollWidth: document.querySelector("#flow-ribbon")?.scrollWidth,
      ribbonClientWidth: document.querySelector("#flow-ribbon")?.clientWidth,
    };
  });
  assert.ok(mobile.scrollWidth <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.minButton >= 44, JSON.stringify(mobile));
  assert.ok(mobile.ribbonScrollWidth <= mobile.ribbonClientWidth + 1, JSON.stringify(mobile));

  const allCalls = await page.evaluate(() => window.testCalls);
  assert.ok(!allCalls.some((item) => item.tool === "apply_batch" || item.tool === "set_bot_enabled"));
  assert.ok(!allCalls.some((item) => item.tool === "toast"));
  console.log("flow view browser test passed");
}
