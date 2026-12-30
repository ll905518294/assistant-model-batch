import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runRunStatusSyncBrowserTest(page) {
  let html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "status-sync-test",
    pluginVersion: "0.9.17",
    pluginMode: "dev",
    assistants: [
      {
        id: "developer-uvjoiv", name: "产品研发", agent: "codex",
        model: "gpt-6.2-sol", effort: "high", runnable: true,
        credit: "account", uid: "ai-developer-uvjoiv",
      },
      {
        id: "design-sr8rur", name: "设计", agent: "codex",
        model: "group/mg-dgz", effort: "high", runnable: true,
        credit: "account", uid: "ai-design-sr8rur",
      },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: {
      codex: {
        models: [
          { id: "gpt-6.1-sol" },
          { id: "gpt-6.2-sol" },
          { id: "group/mg-dgz" },
        ],
        routeByModel: {
          "gpt-6.1-sol": "direct",
          "gpt-6.2-sol": "direct",
          "group/mg-dgz": "direct",
        },
        effort: [{ id: "high", label: "high" }],
        effortByModel: {
          "gpt-6.1-sol": [{ id: "high", label: "high" }],
          "gpt-6.2-sol": [{ id: "high", label: "high" }],
          "group/mg-dgz": [{ id: "high", label: "high" }],
        },
      },
    },
    sessions: [
      {
        sessionKey: "codex:run-old", botId: "developer-uvjoiv", botName: "产品研发",
        title: "运行中的旧模型任务", model: "gpt-6.1-sol", effort: "high",
        status: "running", updatedAt: now, lastActivityAt: now,
        dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv",
        chatRoom: "room-test", chatSeq: 10, taskAt: now, returned: false,
      },
      {
        sessionKey: "codex:run-fail", botId: "developer-uvjoiv", botName: "产品研发",
        title: "同步失败后重试", model: "gpt-6.1-sol", effort: "high",
        status: "running", updatedAt: now, lastActivityAt: now,
        dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv",
        chatRoom: "room-test", chatSeq: 11, taskAt: now, returned: false,
      },
      {
        sessionKey: "codex:wait-1", botId: "developer-uvjoiv", botName: "产品研发",
        title: "等你确认的任务", model: "gpt-6.2-sol", effort: "high",
        status: "running", updatedAt: now, lastActivityAt: now,
        dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv",
        chatRoom: "room-test", chatSeq: 12, taskAt: now, returned: false,
      },
      {
        sessionKey: "codex:err-1", botId: "design-sr8rur", botName: "设计",
        title: "已经报错的任务", model: "group/mg-dgz", effort: "high",
        status: "incomplete", updatedAt: now, lastActivityAt: now,
        dispatcher: "ai-matrix", executor: "ai-design-sr8rur",
        chatRoom: "room-test", chatSeq: 13, taskAt: now, returned: false,
      },
    ],
  };
  const live = [
    {
      key: "codex:run-old", title: "运行中的旧模型任务", status: "running",
      activity: "thinking", updatedAt: now,
      assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
    },
    {
      key: "codex:run-fail", title: "同步失败后重试", status: "running",
      activity: "command", updatedAt: now,
      assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
    },
    {
      key: "codex:wait-1", title: "等你确认的任务", status: "waiting",
      updatedAt: now,
      assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
    },
    {
      key: "codex:err-1", title: "已经报错的任务", status: "error",
      updatedAt: now,
      assistant: { id: "ai-design-sr8rur", name: "设计" },
    },
    {
      key: "codex:dm-chat", title: "主 Bot 私聊", status: "running",
      activity: "thinking", updatedAt: now,
      assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
    },
  ];
  const flows = {
    "codex:run-old": {
      sessionKey: "codex:run-old", title: "运行中的旧模型任务",
      dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv", selfExecuted: false,
      chatRoom: "room-test", chatSeq: 10, status: "running", updatedAt: now,
    },
    "codex:run-fail": {
      sessionKey: "codex:run-fail", title: "同步失败后重试",
      dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv", selfExecuted: false,
      chatRoom: "room-test", chatSeq: 11, status: "running", updatedAt: now,
    },
  };
  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {
        "assistant-model-batch.bot-scope.v1": { mode: "all" },
        "assistant-model-batch.attention-auto-expand.v1": { enabled: false },
      },
      watchSessions: null,
      snapshot: ${JSON.stringify(snapshot)},
      live: ${JSON.stringify(live)},
      flows: ${JSON.stringify(flows)},
      items: {
        "codex:run-old": {
          no: 50, key: "T-50", title: "运行中的旧模型任务",
          room: "room-test", seq: 9,
        },
        "codex:wait-1": {
          no: 51, key: "T-51", title: "等你确认的任务",
          room: "room-test", seq: 12,
        },
      },
      attention: [
        {
          id: "tr_wait_1", title: "等你确认的发布", summary: "确认这次发布要不要带上新封面",
          whoUid: "ai-developer-uvjoiv", whoName: "产品研发",
          sessionKey: "codex:wait-1", room: "room-test", seq: 12,
          bucket: "must_decide", waitState: "asking",
          waitingSince: 1798600000000, updatedAt: 1798600000000,
        },
      ],
      syncCalls: [],
      models: {
        "codex:run-old": { model: "gpt-6.1-sol", effort: "high" },
        "codex:run-fail": { model: "gpt-6.1-sol", effort: "high" },
        "codex:wait-1": { model: "gpt-6.2-sol", effort: "high" },
        "codex:err-1": { model: "group/mg-dgz", effort: "high" },
        "codex:dm-chat": { model: "gpt-6.2-sol", effort: "high" },
      },
      openSessions: [],
      deferSync: false,
      syncFailure: false,
      releaseSync: null,
    };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = value; return true; },
        watch: () => {},
      },
      ui: {
        title: () => {},
        toast: () => {},
        openSession: async (key) => { window.testState.openSessions.push(key); },
      },
      sessions: {
        watch: (callback) => { window.testState.watchSessions = callback; },
        list: async () => ({ sessions: window.testState.live }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testCalls.push({ service, tool, args });
          if (tool === "get_snapshot") return window.testState.snapshot;
          if (tool === "get_session_targets") {
            const targets = {};
            const flows = {};
            const models = {};
            for (const key of args.sessionKeys) {
              const flow = window.testState.flows[key] || null;
              flows[key] = flow;
              targets[key] = flow ? { room: flow.chatRoom, seq: flow.chatSeq } : null;
              models[key] = window.testState.models[key] || null;
            }
            return { ok: true, targets, flows, models };
          }
          if (tool === "get_session_items") {
            const items = {};
            for (const key of args.sessionKeys) {
              if (window.testState.items[key]) items[key] = window.testState.items[key];
            }
            return { ok: true, items };
          }
          if (tool === "get_attention") return { ok: true, items: window.testState.attention || [] };
          if (tool === "sync_session_model") {
            window.testState.syncCalls.push({ service, tool, args });
            if (window.testState.deferSync) {
              await new Promise((resolve) => { window.testState.releaseSync = resolve; });
            }
            if (window.testState.syncFailure) {
              return {
                ok: false,
                code: "session-model-not-on-menu",
                message: "目标模型不在执行 Bot 的模型菜单中",
              };
            }
            return {
              ok: true,
              sessionKey: args.sessionKey,
              model: args.model,
              effortCleared: true,
            };
          }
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
  await page.waitForSelector('[data-bot-id="developer-uvjoiv"]', { timeout: 5000 });
  const clickSync = (title) => page.evaluate((rowTitle) => {
    const row = [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
    )].find((item) => item.textContent.includes(rowTitle));
    row?.querySelector(".run-sync-btn")?.click();
  }, title);
  await page.waitForFunction(
    () => {
      const text = document.querySelector("#bot-summary")?.textContent || "";
      return text.includes("运行中会话 3")
        && text.includes("等待 1")
        && text.includes("报错 1");
    },
    undefined,
    { timeout: 5000 },
  );

  const cardState = await page.evaluate(() => ({
    developerPill: document.querySelector('[data-bot-id="developer-uvjoiv"] .run-pill')?.textContent,
    developerTone: document.querySelector('[data-bot-id="developer-uvjoiv"] .run-pill')?.className,
    designPill: document.querySelector('[data-bot-id="design-sr8rur"] .run-pill')?.textContent,
    designTone: document.querySelector('[data-bot-id="design-sr8rur"] .run-pill')?.className,
    designCardTone: document.querySelector('[data-bot-id="design-sr8rur"]')?.className,
  }));
  assert.ok(cardState.developerPill.includes("运行 3"), JSON.stringify(cardState));
  assert.ok(cardState.developerPill.includes("等待 1"), JSON.stringify(cardState));
  assert.ok(cardState.developerTone.includes("waiting"), JSON.stringify(cardState));
  assert.ok(cardState.designPill.includes("报错 1"), JSON.stringify(cardState));
  assert.ok(cardState.designTone.includes("error"), JSON.stringify(cardState));
  assert.ok(cardState.designCardTone.includes("status-error"), JSON.stringify(cardState));

  const attentionState = await page.evaluate(() => ({
    pill: document.querySelector('[data-bot-id="developer-uvjoiv"] .attention-pill')?.textContent || "",
    summary: document.querySelector("#bot-summary")?.textContent || "",
    designPill: Boolean(document.querySelector('[data-bot-id="design-sr8rur"] .attention-pill')),
    rows: document.querySelectorAll(".attention-row").length,
  }));
  assert.ok(attentionState.pill.includes("等你处理 1"), JSON.stringify(attentionState));
  assert.ok(attentionState.summary.includes("等你处理 1"), JSON.stringify(attentionState));
  assert.equal(attentionState.designPill, false);
  assert.equal(attentionState.rows, 0);
  await page.click('[data-bot-id="developer-uvjoiv"] .attention-pill');
  await page.waitForSelector('[data-bot-id="developer-uvjoiv"] .attention-row', { timeout: 5000 });
  const attentionRow = await page.evaluate(() => {
    const row = document.querySelector('[data-bot-id="developer-uvjoiv"] .attention-row');
    return {
      text: row?.textContent || "",
      buttons: [...(row?.querySelectorAll("button") || [])].map((node) => node.textContent),
    };
  });
  assert.ok(attentionRow.text.includes("等你确认的发布"), JSON.stringify(attentionRow));
  assert.ok(attentionRow.text.includes("等你回复"), JSON.stringify(attentionRow));
  assert.ok(attentionRow.buttons.includes("话题"), JSON.stringify(attentionRow.buttons));
  assert.ok(attentionRow.buttons.includes("会话"), JSON.stringify(attentionRow.buttons));
  await page.click("#edit-mode-toggle");
  await page.waitForSelector('[data-bot-id="developer-uvjoiv"] .run-sync-btn');
  await page.evaluate(() => {
    document.querySelector('[data-bot-id="developer-uvjoiv"] .attention-row .chat-action')?.click();
  });
  await page.waitForFunction(
    () => window.testCalls.some((item) => item.tool === "open_chat"
      && item.args.room === "room-test" && item.args.seq === 12),
    undefined,
    { timeout: 5000 },
  );

  await page.waitForSelector('[data-bot-id="developer-uvjoiv"] .run-sessions', { timeout: 5000 });
  const statusRows = await page.evaluate(() => ({
    waiting: document.querySelector(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row.status-waiting .run-status.waiting',
    )?.textContent,
    running: [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row.status-running .run-status.running',
    )].map((node) => node.textContent),
  }));
  assert.equal(statusRows.waiting, "等待你处理");
  assert.ok(statusRows.running.some((text) => text === "思考中"), JSON.stringify(statusRows));
  await page.waitForFunction(
    () => window.testCalls.some((item) => item.tool === "get_session_targets"
      && Array.isArray(item.args.sessionKeys)
      && item.args.sessionKeys.includes("codex:dm-chat")),
    undefined,
    { timeout: 5000 },
  );
  const runRowsInitially = await page.evaluate(() => {
    const row = (title) => [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
    )].find((item) => item.textContent.includes(title));
    const describe = (title) => {
      const node = row(title);
      return {
        model: node?.querySelector(".run-model")?.textContent || "",
        sync: Boolean(node?.querySelector(".run-sync-btn")),
      };
    };
    return {
      old: describe("运行中的旧模型任务"),
      fail: describe("同步失败后重试"),
      same: describe("等你确认的任务"),
      dm: describe("主 Bot 私聊"),
    };
  });
  assert.deepEqual(runRowsInitially.old, { model: "当前 gpt-6.1-sol", sync: true });
  assert.deepEqual(runRowsInitially.fail, { model: "当前 gpt-6.1-sol", sync: true });
  assert.deepEqual(runRowsInitially.same, { model: "", sync: false });
  assert.deepEqual(runRowsInitially.dm, { model: "", sync: false });
  const readJumpStyle = () => page.evaluate(() => {
    const card = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    const pick = (node) => {
      const style = getComputedStyle(node);
      return {
        background: style.backgroundColor,
        border: style.borderTopColor,
        color: style.color,
        radius: style.borderRadius,
        fontSize: style.fontSize,
      };
    };
    return {
      chat: pick(card.querySelector(".run-open-btn.chat-action")),
      session: pick(card.querySelector(".run-open-btn:not(.chat-action)")),
    };
  });
  const jumpStyles = await readJumpStyle();
  assert.deepEqual(jumpStyles.chat, jumpStyles.session);
  await page.evaluate(() => {
    document.querySelector('[data-bot-id="developer-uvjoiv"] .run-open-btn.chat-action')?.click();
  });
  const jumpStylesAfterClick = await readJumpStyle();
  assert.deepEqual(jumpStylesAfterClick.chat, jumpStylesAfterClick.session);
  await page.click('[data-bot-id="developer-uvjoiv"] .run-status.waiting');
  const designExpanded = await page.evaluate(() =>
    document.querySelector('[data-bot-id="design-sr8rur"]')?.classList.contains("expanded"));
  if (!designExpanded) await page.click('[data-bot-id="design-sr8rur"] .run-pill');
  await page.waitForSelector('[data-bot-id="design-sr8rur"] .run-status.error', { timeout: 5000 });
  const errorStatus = await page.evaluate(() =>
    document.querySelector('[data-bot-id="design-sr8rur"] .run-status.error')?.textContent);
  assert.equal(errorStatus, "报错");
  await page.click('[data-bot-id="design-sr8rur"] .run-status.error');
  assert.deepEqual(
    await page.evaluate(() => window.testState.openSessions),
    ["codex:wait-1", "codex:err-1"],
  );

  // 真实鼠标单击「话题」「会话」时，按住期间可能刚好发生运行状态刷新；
  // 原位更新不能销毁按钮节点，否则 mousedown/mouseup 落在不同节点上，click 会丢失。
  const holdButtonAcrossLiveRefresh = async (kind, activity) => {
    const point = await page.evaluate((buttonKind) => {
      const row = [...document.querySelectorAll(
        '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
      )].find((item) => item.textContent.includes("运行中的旧模型任务"));
      const selector = buttonKind === "chat"
        ? ".run-open-btn.chat-action"
        : ".run-open-btn:not(.chat-action)";
      const button = row?.querySelector(selector);
      if (!button) return null;
      button.scrollIntoView({ block: "center" });
      const rect = button.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }, kind);
    assert.ok(point, `missing ${kind} button on running row`);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    const activityText = { files: "读文件", command: "执行命令", thinking: "思考中" }[activity];
    await page.evaluate((nextActivity) => {
      const session = window.testState.live.find((item) => item.key === "codex:run-old");
      if (session) session.activity = nextActivity;
      window.testState.watchSessions?.();
    }, activity);
    await page.waitForFunction(
      (text) => [...document.querySelectorAll(
        '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
      )].some((row) => row.textContent.includes("运行中的旧模型任务")
        && row.textContent.includes(text)),
      activityText,
      { timeout: 5000 },
    );
    await page.mouse.up();
  };
  await holdButtonAcrossLiveRefresh("chat", "command");
  await holdButtonAcrossLiveRefresh("session", "files");
  await page.waitForFunction(
    () => window.testState.openSessions.length === 3
      && window.testCalls.some((item) => item.tool === "open_chat"
        && item.args?.seq === 10),
    undefined,
    { timeout: 5000 },
  );
  const clickAcrossLiveRefresh = await page.evaluate(() => ({
    chatCalls: window.testCalls.filter((item) => item.tool === "open_chat"),
    sessions: window.testState.openSessions.slice(),
    expanded: document.querySelector('[data-bot-id="developer-uvjoiv"]')
      ?.classList.contains("expanded"),
    editing: Boolean(document.querySelector('[data-bot-id="developer-uvjoiv"] .card-quick')),
  }));
  assert.deepEqual(clickAcrossLiveRefresh.chatCalls.at(-1), {
    service: "mirasim",
    tool: "open_chat",
    args: { room: "room-test", seq: 10 },
  });
  assert.deepEqual(clickAcrossLiveRefresh.sessions, [
    "codex:wait-1",
    "codex:err-1",
    "codex:run-old",
  ]);
  assert.equal(clickAcrossLiveRefresh.expanded, true);
  assert.equal(clickAcrossLiveRefresh.editing, false);

  const buttons = await page.evaluate(() => {
    const row = (key) => [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
    )].find((item) => item.textContent.includes(
      key === "codex:run-old" ? "运行中的旧模型任务" : key === "codex:run-fail"
        ? "同步失败后重试" : "等你确认的任务",
    ));
    return {
      oldSync: Boolean(row("codex:run-old")?.querySelector(".run-sync-btn")),
      failSync: Boolean(row("codex:run-fail")?.querySelector(".run-sync-btn")),
      sameSync: Boolean(row("codex:wait-1")?.querySelector(".run-sync-btn")),
      chipHeight: document.querySelector('[data-bot-id="developer-uvjoiv"] .run-item-chip')
        ?.getBoundingClientRect().height || 0,
      rowHeight: document.querySelector('[data-bot-id="developer-uvjoiv"] .run-sessions-row')
        ?.getBoundingClientRect().height || 0,
    };
  });
  assert.equal(buttons.oldSync, true);
  assert.equal(buttons.failSync, true);
  assert.equal(buttons.sameSync, false);
  assert.ok(buttons.chipHeight > 0 && buttons.chipHeight <= 20, JSON.stringify(buttons));
  assert.ok(buttons.rowHeight >= 34 && buttons.rowHeight <= 68, JSON.stringify(buttons));

  const cardBefore = await page.evaluate(() => {
    window.__developerCard = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    return true;
  });
  assert.equal(cardBefore, true);
  const snapshotCallsBeforeSync = await page.evaluate(() =>
    window.testCalls.filter((item) => item.tool === "get_snapshot").length);
  await page.evaluate(() => { window.testState.deferSync = true; });
  await clickSync("运行中的旧模型任务");
  await page.waitForFunction(
    () => window.testState.syncCalls.length === 1,
    undefined,
    { timeout: 5000 },
  );
  const syncing = await page.evaluate(() => {
    const button = [...document.querySelectorAll(".run-sync-btn")].find(
      (item) => item.textContent.includes("同步中"),
    );
    return {
      disabled: button?.disabled === true,
      calls: window.testState.syncCalls.slice(),
    };
  });
  assert.equal(syncing.disabled, true);
  assert.deepEqual(syncing.calls[0].args, {
    sessionKey: "codex:run-old",
    model: "gpt-6.2-sol",
    agent: "codex",
    snapshotId: "status-sync-test",
  });
  await page.evaluate(() => {
    window.testState.deferSync = false;
    window.testState.releaseSync();
  });
  await page.waitForFunction(
    () => {
      const row = [...document.querySelectorAll(
        '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
      )].find((item) => item.textContent.includes("运行中的旧模型任务"));
      return !row?.querySelector(".run-model")
        && !row?.querySelector(".run-sync-btn")
        && row?.querySelector(".run-sync-msg.ok")?.textContent.includes("已同步");
    },
    undefined,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() =>
      document.querySelector('[data-bot-id="developer-uvjoiv"]') === window.__developerCard),
    true,
  );
  assert.equal(
    await page.evaluate(() =>
      window.testState.syncCalls.filter((item) => item.tool === "sync_session_model").length),
    1,
  );

  await page.waitForFunction(
    () => !document.querySelector(".run-sync-msg.ok"),
    undefined,
    { timeout: 6000 },
  );
  await page.evaluate(() => { window.testState.syncFailure = true; });
  await clickSync("同步失败后重试");
  await page.waitForFunction(
    () => [...document.querySelectorAll(".run-sync-msg.error")].some(
      (node) => node.textContent.includes("目标模型不在执行 Bot 的模型菜单中"),
    ),
    undefined,
    { timeout: 5000 },
  );
  const retryState = await page.evaluate(() => ({
    errorText: [...document.querySelectorAll(".run-sync-msg.error")]
      .map((node) => node.textContent),
    retry: [...document.querySelectorAll(".run-sync-btn")]
      .some((node) => node.textContent.includes("重试同步")),
    snapshotCalls: window.testCalls.filter((item) => item.tool === "get_snapshot").length,
  }));
  assert.ok(retryState.errorText.some((text) => text.includes("同步失败")), JSON.stringify(retryState));
  assert.equal(retryState.retry, true);
  assert.equal(retryState.snapshotCalls, snapshotCallsBeforeSync);

  await page.evaluate(() => { window.testState.syncFailure = false; });
  await clickSync("同步失败后重试");
  await page.waitForFunction(
    () => [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
    )].every((row) => !row.querySelector(".run-sync-btn")
      || !row.textContent.includes("同步失败后重试")),
    undefined,
    { timeout: 5000 },
  );
  const retryRowState = await page.evaluate(() => {
    const row = [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
    )].find((item) => item.textContent.includes("同步失败后重试"));
    return {
      model: Boolean(row?.querySelector(".run-model")),
      sync: Boolean(row?.querySelector(".run-sync-btn")),
      message: row?.querySelector(".run-sync-msg.ok")?.textContent || "",
    };
  });
  assert.equal(retryRowState.model, false);
  assert.equal(retryRowState.sync, false);
  assert.ok(retryRowState.message.includes("已同步"), JSON.stringify(retryRowState));

  await page.click('[data-bot-id="developer-uvjoiv"] .bot-name');
  await page.waitForSelector('[data-bot-id="developer-uvjoiv"] .card-quick', {
    timeout: 5000,
  });
  const pickCardModel = async (modelId) => {
    await page.evaluate(() => {
      const card = document.querySelector('[data-bot-id="developer-uvjoiv"]');
      card.querySelectorAll(".quick-trigger")[1].click();
    });
    await page.waitForSelector('[data-bot-id="developer-uvjoiv"] .card-options', {
      timeout: 5000,
    });
    await page.evaluate((target) => {
      const option = [...document.querySelectorAll(
        '[data-bot-id="developer-uvjoiv"] .card-options .model-option',
      )].find((item) => item.textContent.includes(target));
      option.click();
    }, modelId);
  };
  await pickCardModel("gpt-6.1-sol");
  await page.waitForFunction(
    () => {
      const byTitle = (title) => [...document.querySelectorAll(
        '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
      )].find((item) => item.textContent.includes(title));
      const dm = byTitle("主 Bot 私聊");
      const same = byTitle("等你确认的任务");
      return dm?.querySelector(".run-model")?.textContent === "当前 gpt-6.2-sol"
        && Boolean(dm?.querySelector(".run-sync-btn"))
        && same?.querySelector(".run-model")?.textContent === "当前 gpt-6.2-sol"
        && Boolean(same?.querySelector(".run-sync-btn"));
    },
    undefined,
    { timeout: 5000 },
  );
  await pickCardModel("gpt-6.2-sol");
  await page.waitForFunction(
    () => {
      const byTitle = (title) => [...document.querySelectorAll(
        '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
      )].find((item) => item.textContent.includes(title));
      const dm = byTitle("主 Bot 私聊");
      const same = byTitle("等你确认的任务");
      return !dm?.querySelector(".run-model")
        && !dm?.querySelector(".run-sync-btn")
        && !same?.querySelector(".run-model")
        && !same?.querySelector(".run-sync-btn");
    },
    undefined,
    { timeout: 5000 },
  );

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const mobile = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    rows: [...document.querySelectorAll(".run-sessions-row")].map((row) => ({
      scrollWidth: row.scrollWidth,
      clientWidth: row.clientWidth,
      height: row.getBoundingClientRect().height,
      buttonsVisible: [...row.querySelectorAll(".run-actions button")].every((node) =>
        node.getBoundingClientRect().width > 0),
    })),
  }));
  assert.ok(mobile.pageWidth <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.rows.every((row) => row.scrollWidth <= row.clientWidth + 1), JSON.stringify(mobile));
  assert.ok(mobile.rows.every((row) => row.height >= 34 && row.height <= 68), JSON.stringify(mobile));
  assert.ok(mobile.rows.every((row) => row.buttonsVisible), JSON.stringify(mobile));

  // 同款模型走 profile（个人/Magpie 通道）时，不能把它当成已与本机账号一致；
  // 应显示“当前 …”和“同步此模型”，单击后写回 Bot 的本机账号模型。
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await pickCardModel("group/mg-dgz");
  await page.waitForFunction(
    () => {
      const card = document.querySelector('[data-bot-id="developer-uvjoiv"]');
      return card?.querySelectorAll(".quick-trigger")[1]?.textContent.includes("group/mg-dgz");
    },
    undefined,
    { timeout: 5000 },
  );
  await page.evaluate(() => {
    window.testState.live.push({
      key: "codex:profile-chat",
      title: "走 profile 的同款模型",
      status: "running",
      activity: "thinking",
      updatedAt: Date.now(),
      model: "profile:magpie~group/mg-dgz",
      assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
    });
    window.testState.watchSessions?.();
  });
  await page.waitForFunction(
    () => [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
    )].some((row) => row.textContent.includes("走 profile 的同款模型")
      && row.querySelector(".run-sync-btn")),
    undefined,
    { timeout: 5000 },
  );
  const profileRow = await page.evaluate(() => {
    const row = [...document.querySelectorAll(
      '[data-bot-id="developer-uvjoiv"] .run-sessions-row',
    )].find((item) => item.textContent.includes("走 profile 的同款模型"));
    return {
      model: row?.querySelector(".run-model")?.textContent || "",
      sync: row?.querySelector(".run-sync-btn")?.textContent || "",
    };
  });
  assert.equal(profileRow.model, "当前 profile:magpie~group/mg-dgz");
  assert.equal(profileRow.sync, "同步此模型");
  const syncCallsBeforeProfile = await page.evaluate(() =>
    window.testState.syncCalls.filter((item) => item.tool === "sync_session_model").length);
  await page.click('[data-bot-id="developer-uvjoiv"] .run-sessions-row:has-text("走 profile 的同款模型") .run-sync-btn');
  await page.waitForFunction(
    (before) => window.testState.syncCalls
      .filter((item) => item.tool === "sync_session_model").length === before + 1,
    syncCallsBeforeProfile,
    { timeout: 5000 },
  );
  const profileSync = await page.evaluate(() => window.testState.syncCalls
    .filter((item) => item.tool === "sync_session_model").at(-1));
  assert.deepEqual(profileSync.args, {
    sessionKey: "codex:profile-chat",
    model: "group/mg-dgz",
    agent: "codex",
    snapshotId: "status-sync-test",
  });

  // 本机账号 Bot 的模型列表不再同时列出 profile 通道的同名模型。
  const modelOptions = await page.evaluate(() => {
    const before = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    const trigger = before?.querySelectorAll(".quick-trigger")[1];
    trigger?.click();
    const after = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    return [...(after?.querySelectorAll(".card-options .model-option") || [])]
      .map((item) => item.textContent.replace("✓", "").trim());
  });
  assert.ok(modelOptions.includes("group/mg-dgz"), JSON.stringify(modelOptions));
  assert.ok(
    !modelOptions.some((id) => id.startsWith("profile:")),
    JSON.stringify(modelOptions),
  );
  console.log("run status sync browser test passed");
}
