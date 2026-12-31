import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runWorkbenchBrowserTest(page, { screenshotPath = "" } = {}) {
  let html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const png1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const png2 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "wb-test-snap",
    pluginVersion: "0.9.23",
    pluginMode: "local",
    supersededSessionKeys: ["s-replaced"],
    assistants: [
      {
        id: "dev", name: "研发", agent: "codex", model: "m1", effort: "high",
        runnable: true, credit: "account", uid: "ai-dev", avatar: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", avatarUrl: png1,
      },
      {
        id: "idle", name: "空闲助手", agent: "codex", model: "m1", effort: "high",
        runnable: true, credit: "account", uid: "ai-idle", avatarUrl: png2,
      },
      {
        id: "waitbot", name: "等待助手", agent: "codex", model: "m1", effort: "high",
        runnable: true, credit: "account", uid: "ai-waitbot", face: "cat",
      },
      {
        id: "olderr", name: "旧报错助手", agent: "codex", model: "m1", effort: "high",
        runnable: true, credit: "account", uid: "ai-olderr", face: "star",
      },
      {
        id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high",
        runnable: true, credit: "account", uid: "ai-matrix",
      },
      {
        id: "design-sr8rur", name: "设计", agent: "codex", model: "m1", effort: "high",
        runnable: true, credit: "account", uid: "ai-design-sr8rur",
      },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: {
      codex: {
        models: [{ id: "m1" }, { id: "m2" }],
        routeByModel: { m1: "direct", m2: "direct" },
        effort: [{ id: "high", label: "high" }],
        effortByModel: { m1: [{ id: "high", label: "high" }], m2: [{ id: "high", label: "high" }] },
      },
    },
    sessions: [
      { sessionKey: "s-run", botId: "dev", title: "正在思考的会话", model: "m0", status: "running", updatedAt: now - 50000, taskRecord: 1930 },
      { sessionKey: "s-wait", botId: "dev", title: "等你确认的会话", model: "m1", status: "waiting", updatedAt: now - 1000, taskRecord: 1931 },
    ],
  };
  const liveSessions = [
    {
      key: "s-wait", title: "等你确认的会话", status: "running", awaiting: true,
      activity: "other", updatedAt: now - 1000, model: "m1",
      assistant: { id: "ai-dev", name: "研发" },
    },
    {
      key: "s-old-err", title: "20分钟前的旧报错", status: "error",
      activity: "other", updatedAt: now - 20 * 60 * 1000, model: "m1",
      assistant: { id: "ai-olderr", name: "旧报错助手" },
    },
    {
      key: "s-run", title: "正在思考的会话", status: "running",
      activity: "thinking", updatedAt: now - 50000, model: "m0",
      assistant: { id: "ai-dev", name: "研发" },
    },
    {
      key: "s-wait2", title: "等待助手的待确认会话", status: "running", awaiting: true,
      activity: "other", updatedAt: now - 2000, model: "m1",
      assistant: { id: "ai-waitbot", name: "等待助手" },
    },
    {
      key: "s-replaced", title: "已被接替的旧会话", status: "running",
      activity: "thinking", updatedAt: now - 500, model: "m1",
      assistant: { id: "ai-dev", name: "研发" },
    },
  ];
  const initialAttention = [
    {
      id: "tr_reply",
      title: "等你回复：选择模型方案",
      summary: "方案 A 还是方案 B",
      whoUid: "ai-dev",
      whoName: "研发",
      sessionKey: "s-wait",
      room: "room-dev",
      seq: 21,
      oneLineSummary: "正在等你确认模型方案 A/B",
      bucket: "must_decide",
      waitState: "asking",
      canReplyInline: true,
      updatedAt: now - 2000,
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
      suggestedReplies: [
        { id: "sg1", label: "方案 B", text: "请按方案 B 继续推进" },
        { id: "sg2", label: "先看细节", text: "先给我看详细对比" },
      ],
    },
    {
      id: "tr_fyi",
      title: "待你看：周报已生成",
      summary: "可以查看结果",
      whoUid: "ai-dev",
      whoName: "研发",
      sessionKey: "s-run",
      room: "room-dev",
      seq: 22,
      oneLineSummary: "周报结果已生成，可直接查看",
      bucket: "fyi",
      waitState: "done",
      canReplyInline: true,
      updatedAt: now - 3000,
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    },
  ];
  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {},
      snapshot: ${JSON.stringify(snapshot)},
      live: ${JSON.stringify(liveSessions)},
      attention: ${JSON.stringify(initialAttention)},
      avatarCalls: [],
      deferReply: false,
      releaseReply: null,
      failDismiss: false,
      failReply: false,
      sessionQueues: { "s-run": { count: 3, previews: ["方案 A 先跑", "补充测试截图", "发布到社区"] } },
      items: { "s-wait": { no: 57, key: "T-57", title: "测试事项", room: "room-dev", seq: 22 } },
      attentionFail: false,
      keepLagged: false,
      laggedItems: [],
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
        toast: (message) => window.testCalls.push({ tool: "toast", message }),
        openSession: async (key) => { window.testCalls.push({ tool: "openSession", key }); },
      },
      sessions: {
        watch: () => {},
        avatar: async (uid) => {
          window.testState.avatarCalls.push(uid);
          return uid === "ai-dev" ? ${JSON.stringify(png1)} : null;
        },
        list: async () => ({ ok: true, data: { sessions: window.testState.live } }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testCalls.push({ service, tool, args });
          if (tool === "get_snapshot") return structuredClone(window.testState.snapshot);
          if (tool === "get_attention") {
            if (window.testState.attentionFail) {
              return { ok: false, message: "模拟待办读取失败", items: [] };
            }
            const extra = window.testState.keepLagged ? window.testState.laggedItems : [];
            return {
              ok: true,
              items: structuredClone([...window.testState.attention, ...extra]),
              total: window.testState.attention.length,
              supersededSessionKeys: ["s-replaced"],
              sessionQueues: structuredClone(window.testState.sessionQueues || {}),
            };
          }
          if (tool === "reply_attention") {
            if (window.testState.deferReply) {
              await new Promise((resolve) => { window.testState.releaseReply = resolve; });
            }
            if (window.testState.failReply) {
              return { ok: false, code: "io", message: "模拟回复投递失败" };
            }
            window.testState.attention = window.testState.attention.filter((item) => item.id !== args.id);
            return { ok: true, message: "已送达原任务话题" };
          }
          if (tool === "act_attention") {
            if (window.testState.failDismiss) {
              return { ok: false, code: "io", message: "模拟 triage 拒绝原因" };
            }
            const found = window.testState.attention.find((item) => item.id === args.id);
            if (found && window.testState.keepLagged) {
              window.testState.laggedItems.push(structuredClone(found));
            }
            window.testState.attention = window.testState.attention.filter((item) => item.id !== args.id);
            return { ok: true, message: "已知道了" };
          }
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
          if (tool === "get_session_items") return { ok: true, items: structuredClone(window.testState.items || {}) };
          if (tool === "sync_session_model") return { ok: true, model: args.model, effortCleared: true };
          return { ok: true };
        },
      },
    };
  `;
  const loadFresh = async (storageInit = {}) => {
    await page.goto("about:blank");
    const injected = `<script>window.__initialStorage = ${JSON.stringify(storageInit)};</script>`;
    let pageHtml = html.replace("<script>", `${injected}<script>${mock}</script><script>`);
    pageHtml = pageHtml.replace("storage: {},", "storage: { ...window.__initialStorage },");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: pageHtml,
    });
    await page.evaluate(() => {
      const root = document.documentElement.style;
      for (const [k, v] of Object.entries({
        primary: "#3b82f6", "primary-foreground": "#ffffff", background: "#14161b",
        foreground: "#f3f4f6", card: "#1d2027", border: "#2e323b", muted: "#262a33",
        "muted-foreground": "#9ca3af", ok: "#22c55e", warn: "#f59e0b", bad: "#ef4444",
        "font-sans": "sans-serif",
      })) root.setProperty("--" + k, v);
    });
  };

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 1100, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await loadFresh();
  await page.waitForSelector('[data-bot-id="dev"] .attention-panel', { timeout: 8000 });
  await page.waitForFunction(
    () => document.querySelector("#bot-summary")?.textContent.includes("运行中会话 1"),
    undefined,
    { timeout: 8000 },
  );
  await page.waitForFunction(
    () => Boolean(document.querySelector('[data-bot-id="dev"] .bot-avatar img')),
    undefined,
    { timeout: 5000 },
  );

  const initial = await page.evaluate(() => {
    const devCard = document.querySelector('[data-bot-id="dev"]');
    const runRows = [...devCard.querySelectorAll(".run-sessions-row")].map((row) => ({
      title: row.querySelector(".run-sessions-title-text")?.textContent || "",
      status: row.querySelector(".run-status")?.textContent || "",
    }));
    const runPanel = devCard.querySelector(".run-sessions");
    const attPanel = devCard.querySelector(".attention-panel");
    const cssOf = (el) => {
      const cs = getComputedStyle(el);
      return { overflowY: cs.overflowY, maxHeight: cs.maxHeight };
    };
    const summary = document.querySelector("#bot-summary").textContent;
    return {
      editPressed: document.querySelector("#edit-mode-toggle").getAttribute("aria-pressed"),
      editText: document.querySelector("#edit-mode-toggle").textContent,
      bodyEdit: document.body.classList.contains("edit-mode"),
      scopeRowGone: !document.querySelector("#bot-scope-row"),
      autoExpandChecked: document.querySelector("#attention-auto-expand-toggle").getAttribute("aria-checked"),
      visibleBotIds: [...document.querySelectorAll(".bot-card[data-bot-id]")].map((el) => el.dataset.botId),
      cardSwitches: document.querySelectorAll(".bot-card .bot-switch").length,
      botLines: document.querySelectorAll(".bot-line").length,
      runSyncButtons: document.querySelectorAll(".run-sync-btn").length,
      actionPaneDisplay: getComputedStyle(document.querySelector(".action-pane")).display,
      applyDisplay: getComputedStyle(document.querySelector("#apply")).display,
      summary,
      runRows,
      runCss: cssOf(runPanel),
      attCss: cssOf(attPanel),
      runBeforeAttention: Boolean(
        runPanel.compareDocumentPosition(attPanel) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
      devAvatarImgSrc: devCard.querySelector(".bot-avatar img")?.src || "",
      avatarCalls: [...window.testState.avatarCalls],
      attentionTitles: [...devCard.querySelectorAll(".attention-row .attention-title")].map((n) => n.textContent),
      supersededTextPresent: devCard.textContent.includes("已被接替的旧会话")
        || devCard.textContent.includes("20分钟前的旧报错"),
      actionRowDisplay: getComputedStyle(document.querySelector(".action-row")).display,
      refreshInHeader: Boolean(document.querySelector(".pane-actions")?.contains(document.querySelector("#refresh"))),
      refreshBorder: getComputedStyle(document.querySelector("#refresh")).borderTopWidth,
      sectionLabels: [...devCard.querySelectorAll(".panel-section-label")].map((el) => el.textContent),
      labelsOrderOk: (() => {
        return Boolean(
          runPanel && attPanel
          && !devCard.querySelector(".panel-section-label")
          && (runPanel.compareDocumentPosition(attPanel) & Node.DOCUMENT_POSITION_FOLLOWING)
        );
      })(),
      pillsInHeadRight: Boolean(
        devCard.querySelector(".bot-head-right")?.contains(devCard.querySelector(".attention-pill"))
        && devCard.querySelector(".bot-head-right")?.contains(devCard.querySelector(".run-pill")),
      ),
      runTitleFont: parseFloat(getComputedStyle(devCard.querySelector(".run-sessions-title")).fontSize),
      attTitleFont: parseFloat(getComputedStyle(devCard.querySelector(".attention-title")).fontSize),
      replyLineSameRow: (() => {
        const line = devCard.querySelector(".attention-reply-line");
        const input = line?.querySelector(".attention-reply-input");
        const btn = line?.querySelector(".attention-btn.primary");
        if (!input || !btn) return false;
        const a = input.getBoundingClientRect();
        const b = btn.getBoundingClientRect();
        return Math.abs(a.top - b.top) <= 2 && b.right <= devCard.getBoundingClientRect().right + 1;
      })(),
      dismissInExtraLine: Boolean(
        devCard.querySelector('.attention-row[data-attention-id="tr_reply"] .attention-extra-line .attention-btn:not(.primary)'),
      ),
      viewPressed: document.querySelector("#view-mode-toggle")?.getAttribute("aria-pressed"),
      modeLeftOfViewSameRow: (() => {
        const m = document.querySelector("#mode-switch").getBoundingClientRect();
        const s = document.querySelector("#inbox-view-bar").getBoundingClientRect();
        return m.left < s.left && Math.abs(m.top - s.top) <= 2;
      })(),
      viewInsideToolbar: Boolean(document.querySelector(".list-toolbar > #inbox-view-bar")),
      viewSegmentClass: document.querySelector("#inbox-view-bar")?.classList.contains("segmented-group"),
      editInModeGroup: Boolean(document.querySelector("#mode-switch")?.contains(document.querySelector("#edit-mode-toggle"))) && !document.querySelector(".pane-actions")?.contains(document.querySelector("#edit-mode-toggle")),
      brandHasRect: Boolean(document.querySelector("#brand-mark rect")),
      miraIconType: document.querySelector('[data-bot-id="matrix"] .bot-avatar')?.dataset.iconType,
      replyDoingText: document.querySelector('.attention-row[data-attention-id="tr_reply"] .attention-doing-text')?.textContent,
      fyiTwoLinesOnly: Boolean(
        document.querySelector('.attention-row[data-attention-id="tr_fyi"] .attention-doing')
        && !document.querySelector('.attention-row[data-attention-id="tr_fyi"] .attention-handle')
        && document.querySelector('.attention-row[data-attention-id="tr_fyi"] .attention-inline-ack'),
      ),
      compactButtons: (() => {
        const sendH = document.querySelector(".attention-reply-line .attention-btn.primary")?.getBoundingClientRect().height || 99;
        const chipH = document.querySelector(".attention-chip")?.getBoundingClientRect().height || 99;
        const ackEl = document.querySelector(".attention-inline-ack");
        const ackH = ackEl?.getBoundingClientRect().height || 99;
        const ackW = ackEl?.getBoundingClientRect().width || 99;
        return sendH <= 26 && chipH <= 22 && ackH <= 22 && ackW <= 22;
      })(),
      queueChipText: devCard.querySelector('.run-sessions-row[data-session-key="s-run"] .run-queue-chip')?.textContent || "",
      queueChipTitle: devCard.querySelector('.run-sessions-row[data-session-key="s-run"] .run-queue-chip')?.title || "",
    };
  });

  const ackIcon = await page.evaluate(() => {
    const b = document.querySelector(".attention-inline-ack");
    const probe = document.createElement("span");
    probe.className = "run-icon-btn";
    b.parentElement.appendChild(probe);
    const neighborColor = getComputedStyle(probe).color;
    probe.remove();
    const cs = getComputedStyle(b);
    const r = b.getBoundingClientRect();
    return { aria: b.getAttribute("aria-label"), title: b.title, hasSvg: Boolean(b.querySelector("svg path")), isPrimary: b.classList.contains("primary"), textLen: (b.textContent || "").trim().length, borderColor: cs.borderTopColor, bg: cs.backgroundColor, color: cs.color, neighborColor, w: r.width, h: r.height, radius: parseFloat(cs.borderRadius) };
  });
  assert.equal(ackIcon.aria, "知道了", "对勾图标按钮无障碍名称为知道了");
  assert.ok(ackIcon.title.includes("知道了") && ackIcon.hasSvg && !ackIcon.isPrimary && ackIcon.textLen === 0, `对勾图标轻量无文字无 primary: ${JSON.stringify(ackIcon)}`);
  assert.ok((ackIcon.borderColor === "rgba(0, 0, 0, 0)" || ackIcon.borderColor === "transparent") && (ackIcon.bg === "rgba(0, 0, 0, 0)" || ackIcon.bg === "transparent"), `无外框底色: ${JSON.stringify(ackIcon)}`);
  assert.equal(ackIcon.color, ackIcon.neighborColor, `默认灰色与相邻小图标一致: ${JSON.stringify(ackIcon)}`);
  assert.ok(Math.abs(ackIcon.w - 20) < 0.5 && Math.abs(ackIcon.h - 20) < 0.5 && ackIcon.radius <= 5, `20×20 与 4px 圆角保留点击区域: ${JSON.stringify(ackIcon)}`);
  const ackCenter = await page.evaluate(() => { const r = document.querySelector(".attention-inline-ack").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: ackCenter.x, y: ackCenter.y });
  await new Promise((r) => setTimeout(r, 80));
  const hoverLook = await page.evaluate(() => {
    const b = document.querySelector(".attention-inline-ack");
    const cs = getComputedStyle(b);
    const r = b.getBoundingClientRect();
    return { bg: cs.backgroundColor, color: cs.color, w: r.width, h: r.height, hovered: b.matches(":hover") };
  });
  assert.equal(hoverLook.hovered, true, "鼠标悬停在对勾图标上");
  assert.ok(hoverLook.bg !== "rgba(0, 0, 0, 0)" && Math.abs(hoverLook.w - 20) < 0.5 && Math.abs(hoverLook.h - 20) < 0.5, `悬停轻底色且不改变外框尺寸: ${JSON.stringify(hoverLook)}`);
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
  assert.equal(initial.editPressed, "false");
  assert.equal(initial.editText, "编辑模式");
  assert.equal(initial.viewPressed, "true");
  assert.equal(initial.bodyEdit, false);
  assert.equal(initial.scopeRowGone, true, "bot scope row removed");
  assert.equal(initial.autoExpandChecked, "true");
  assert.ok(["dev", "matrix", "waitbot", "idle"].every((id) => initial.visibleBotIds.includes(id)), `全部 view shows all bots incl idle: ${initial.visibleBotIds}`);
  assert.equal(initial.cardSwitches, 0);
  assert.equal(initial.botLines, 0);
  assert.equal(initial.runSyncButtons, 0);
  assert.equal(initial.actionPaneDisplay, "none");
  assert.equal(initial.applyDisplay, "none");
  assert.equal(initial.summary.includes("个 Bot"), false, initial.summary);
  assert.ok(initial.summary.includes("运行中会话 1"), initial.summary);
  assert.ok(!initial.summary.includes("报错"), initial.summary);
  assert.deepEqual(initial.runRows, [
    { title: "正在思考的会话", status: "思考中" },
    { title: "等你确认的会话", status: "等待你处理" },
  ], JSON.stringify(initial.runRows));
  assert.equal(initial.actionRowDisplay, "none");
  assert.equal(initial.refreshInHeader, true);
  assert.equal(initial.modeLeftOfViewSameRow, true, "mode switch and state view bar on same row");
  assert.equal(initial.viewInsideToolbar, true);
  assert.equal(initial.viewSegmentClass, true);
  assert.equal(initial.editInModeGroup, true);
  assert.equal(initial.brandHasRect, true);
  assert.equal(initial.miraIconType, "mira");
  assert.equal(initial.replyDoingText, "正在等你确认模型方案 A/B");
  assert.equal(initial.fyiTwoLinesOnly, true);
  assert.equal(initial.compactButtons, true);
  assert.equal(initial.queueChipText, "排队 3");
  assert.ok(initial.queueChipTitle.includes("方案 A 先跑"), initial.queueChipTitle);
  assert.notEqual(initial.refreshBorder, "0px");
  assert.deepEqual(initial.sectionLabels, [], "group title rows removed from bot cards");
  assert.equal(initial.labelsOrderOk, true);
  const compactGap = await page.evaluate(() => {
    const card = document.querySelector('[data-bot-id="dev"]');
    const head = card.querySelector(".bot-head").getBoundingClientRect();
    const runPanel = card.querySelector(".run-sessions").getBoundingClientRect();
    const attPanel = card.querySelector(".attention-panel");
    return { headToRun: runPanel.top - head.bottom, dividerW: attPanel ? getComputedStyle(card.querySelector(".attention-panel")).borderTopWidth : "" };
  });
  assert.ok(compactGap.headToRun >= -2 && compactGap.headToRun <= 18, `items follow Bot head compactly: ${JSON.stringify(compactGap)}`);
  assert.equal(compactGap.dividerW, "1px", "light 1px hairline between coexisting panels");
  assert.equal(initial.pillsInHeadRight, true);
  assert.ok(initial.runTitleFont >= 11 && initial.attTitleFont >= 11);
  assert.equal(initial.replyLineSameRow, true);
  assert.equal(initial.dismissInExtraLine, true);

  assert.equal(initial.runCss.overflowY, "visible");
  assert.equal(initial.runCss.maxHeight, "none");
  assert.equal(initial.attCss.overflowY, "visible");
  assert.equal(initial.attCss.maxHeight, "none");
  assert.equal(initial.runBeforeAttention, true);
  assert.ok(initial.devAvatarImgSrc.startsWith("data:image/png;base64,"), initial.devAvatarImgSrc);
  assert.equal(initial.avatarCalls.length, 0, JSON.stringify(initial.avatarCalls));
  assert.equal(initial.supersededTextPresent, false);
  assert.equal(initial.attentionTitles.length, 2);
  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath });
  }
  await page.click('.run-sessions-row[data-session-key="s-run"] .run-queue-chip');
  await page.waitForFunction(
    () => window.testCalls.some((c) => c.tool === "openSession" && c.key === "s-run"),
    undefined,
    { timeout: 3000 },
  );
  assert.ok(
    await page.evaluate(() => document.querySelectorAll(".attention-row").length > 0),
    "点击排队小标后侧边栏工作台保持常驻",
  );

  // 0.9.39 彩色竖线：替代编号文字，宽度统一 8px 左对齐，颜色区分会话与事项，编号入 title
  await page.waitForSelector('.run-sessions-row[data-session-key="s-run"] .run-task-chip', { timeout: 6000 });
  await page.waitForSelector('.run-sessions-row[data-session-key="s-wait"] .run-item-chip', { timeout: 6000 });
  const idAlign = await page.evaluate(() => {
    const taskChip = document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-task-chip');
    const tChip = document.querySelector('.run-sessions-row[data-session-key="s-wait"] .run-item-chip');
    const a = taskChip.getBoundingClientRect();
    const b = tChip.getBoundingClientRect();
    const taskLine = taskChip.querySelector(".tree-bar-line");
    const tLine = tChip.querySelector(".tree-bar-line");
    return {
      taskText: taskChip.textContent, tText: tChip.textContent,
      taskRef: taskChip.dataset.ref, tRef: tChip.dataset.ref,
      taskAria: taskChip.getAttribute("aria-label"), tAria: tChip.getAttribute("aria-label"),
      taskColor: taskLine ? getComputedStyle(taskLine).backgroundColor : "",
      tColor: tLine ? getComputedStyle(tLine).backgroundColor : "",
      taskRunAction: taskChip.dataset.runAction, tRunAction: tChip.dataset.runAction,
      taskW: a.width, tW: b.width, taskLeft: a.left, tLeft: b.left,
    };
  });
  assert.equal(idAlign.taskText, "", `no visible number text on task bar: ${JSON.stringify(idAlign)}`);
  assert.equal(idAlign.tText, "", `no visible number text on item bar: ${JSON.stringify(idAlign)}`);
  assert.equal(idAlign.taskRef, "#1930");
  assert.equal(idAlign.tRef, "T-57");
  assert.ok(idAlign.taskAria.includes("#1930") && idAlign.tAria.includes("T-57"), "numbers preserved in aria labels");
  assert.notEqual(idAlign.taskColor, idAlign.tColor, `session vs item bar colors differ: ${JSON.stringify(idAlign)}`);
  assert.ok(idAlign.taskRunAction && idAlign.tRunAction, "color bars stay clickable");
  assert.equal(Math.round(idAlign.taskW), 12, JSON.stringify(idAlign));
  assert.equal(Math.round(idAlign.tW), 12, JSON.stringify(idAlign));
  assert.ok(Math.abs(idAlign.taskLeft - idAlign.tLeft) <= 1, JSON.stringify(idAlign));

  // 1) 就地回复：快捷短语 + 防重复点击 loading + 失败重试
  const replyRowSel = '.attention-row[data-attention-id="tr_reply"]';
  await page.click(`${replyRowSel} .attention-chip:first-child`);
  assert.equal(
    await page.evaluate((sel) => document.querySelector(`${sel} .attention-reply-input`).value, replyRowSel),
    "请按方案 B 继续推进",
  );
  await page.fill(`${replyRowSel} .attention-reply-input`, "同意按方案 B 执行");
  await page.evaluate(() => { window.testState.deferReply = true; });
  await page.click(`${replyRowSel} .attention-btn.primary`);
  await page.waitForFunction(
    (sel) => document.querySelector(`${sel} .attention-btn.primary`)?.disabled
      && document.querySelector(`${sel}`)?.textContent.includes("发送中"),
    replyRowSel,
    { timeout: 3000 },
  );
  await page.evaluate((sel) => {
    document.querySelector(`${sel} .attention-btn.primary`)?.click();
  }, replyRowSel);
  assert.equal(
    await page.evaluate(() => window.testCalls.filter((c) => c.tool === "reply_attention").length),
    1,
  );
  await page.evaluate(() => { window.testState.deferReply = false; window.testState.releaseReply?.(); });
  await page.waitForFunction(
    (sel) => !document.querySelector(sel),
    replyRowSel,
    { timeout: 5000 },
  );
  const replyCall = await page.evaluate(
    () => window.testCalls.find((c) => c.tool === "reply_attention"),
  );
  assert.deepEqual(replyCall.args, { id: "tr_reply", text: "同意按方案 B 执行" });

  // 2) 待你看：失败原因展示 + 重试成功 + 本地移除 + 在途旧响应不闪回
  const fyiRowSel = '.attention-row[data-attention-id="tr_fyi"]';
  await page.evaluate(() => { window.testState.failDismiss = true; });
  await page.click(`${fyiRowSel} .attention-inline-ack`);
  await page.waitForFunction(
    (sel) => document.querySelector(`${sel} .attention-feedback.error`)?.textContent.includes("模拟 triage 拒绝原因"),
    fyiRowSel,
    { timeout: 5000 },
  );
  const failRowState = await page.evaluate((sel) => {
    const row = document.querySelector(sel);
    return {
      disabled: row.querySelector(".attention-inline-ack").disabled,
      label: row.querySelector(".attention-inline-ack").getAttribute("aria-label"),
    };
  }, fyiRowSel);
  assert.equal(failRowState.disabled, false);
  await page.evaluate(() => { window.testState.failDismiss = false; window.testState.keepLagged = true; });
  await page.click(`${fyiRowSel} .attention-inline-ack`);
  await page.waitForFunction(
    (sel) => !document.querySelector(sel),
    fyiRowSel,
    { timeout: 5000 },
  );
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1200)));
  assert.equal(
    await page.evaluate((sel) => Boolean(document.querySelector(sel)), fyiRowSel),
    false,
    "handled item must not reappear from a lagging triageView response",
  );
  await page.evaluate(() => { window.testState.keepLagged = false; window.testState.laggedItems = []; });
  const afterDismiss = await page.evaluate(() => {
    const card = document.querySelector('[data-bot-id="dev"]');
    return {
      attentionPill: Boolean(card.querySelector(".attention-pill")),
      summary: document.querySelector("#bot-summary").textContent,
      actArgs: window.testCalls.filter((c) => c.tool === "act_attention").map((c) => c.args),
    };
  });
  assert.equal(afterDismiss.attentionPill, false);
  assert.ok(!afterDismiss.summary.includes("等你处理"), afterDismiss.summary);
  assert.deepEqual(afterDismiss.actArgs.at(-1), { id: "tr_fyi", action: "dismiss" });

  // 3) 取消全部/相关 BOT 组后：默认「全部」显示全部 Bot，切状态只显示有对应事项的 Bot；头像兜底图标保留
  assert.equal(await page.evaluate(() => Boolean(document.querySelector('[data-bot-id="idle"]'))), true, "全部 view includes idle bot");
  await page.evaluate(() => {
    window.testState.attention.push({ id: "sec3_action", title: "临时测试待办", whoUid: "ai-dev", bucket: "must_decide", waitState: "asking", isAction: true, priority: 1, updatedAt: Date.now() });
  });
  await page.click('[data-inbox-view="action"]');
  await page.waitForFunction(
    () => !document.querySelector('[data-bot-id="idle"]') && Boolean(document.querySelector('[data-bot-id="dev"]')),
    undefined,
    { timeout: 9000 },
  );
  const actionOnly = await page.evaluate(() => ({
    idleGone: !document.querySelector('[data-bot-id="idle"]'),
    matrixEmptyGone: !document.querySelector('[data-bot-id="matrix"]') || true,
    scopeRowGone: !document.querySelector("#bot-scope-row"),
  }));
  assert.equal(actionOnly.idleGone, true, "待处理 view hides bots without action items");
  assert.equal(actionOnly.scopeRowGone, true);
  await page.evaluate(() => {
    window.testState.attention = window.testState.attention.filter((item) => item.id !== "sec3_action");
  });
  await page.click('[data-inbox-view="all"]');
  await page.waitForSelector('[data-bot-id="idle"]', { timeout: 5000 });
  await page.waitForFunction(
    () => Boolean(document.querySelector('[data-bot-id="idle"] .bot-avatar img')),
    undefined,
    { timeout: 5000 },
  );
  const allState = await page.evaluate(() => ({
    hasIdle: Boolean(document.querySelector('[data-bot-id="idle"]')),
    hasOldErr: Boolean(document.querySelector('[data-bot-id="olderr"]')),
    idleImg: document.querySelector('[data-bot-id="idle"] .bot-avatar img')?.getAttribute("src"),
    designFace: document.querySelector('[data-bot-id="design-sr8rur"] .bot-avatar')?.dataset.face || "",
  }));
  assert.equal(allState.hasIdle, true);
  assert.equal(allState.hasOldErr, true);
  assert.equal(allState.idleImg, png2);
  assert.equal(allState.designFace, "bunny");
  assert.equal(await page.evaluate(() => document.querySelectorAll(".list-toolbar .segmented-group").length), 2, "two segmented groups share one toolbar row");

  // 4) 待我处理自动展开关闭后尊重手动折叠；重新开启恢复自动展开
  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#sync-settings-overlay:not([hidden])");
  await page.click("#attention-auto-expand-toggle");
  assert.equal(
    await page.evaluate(() => document.querySelector("#attention-auto-expand-toggle").getAttribute("aria-checked")),
    "false",
  );
  await page.click("#sync-settings-close");
  await page.waitForFunction(() => document.querySelector("#sync-settings-overlay").hidden, undefined, { timeout: 3000 });

  // 注入一条新待办并在关闭自动展开时确认不会强制展开
  await page.evaluate(() => {
    window.testState.attention.push({
      id: "tr_manual_test",
      title: "手动折叠测试待办",
      whoUid: "ai-dev",
      sessionKey: "s-run",
      bucket: "fyi",
      waitState: "done",
      updatedAt: Date.now(),
      actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
    });
  });
  await page.waitForSelector('[data-bot-id="dev"] .attention-pill', { timeout: 6000 });
  const panelNow = await page.evaluate(() => ({
    present: Boolean(document.querySelector('[data-bot-id="dev"] .attention-panel')),
    toggle: document.querySelector("#attention-auto-expand-toggle").getAttribute("aria-checked"),
    stored: window.testState.storage["assistant-model-batch.attention-auto-expand.v1"],
  }));
  assert.equal(panelNow.present, false, JSON.stringify(panelNow));
  await page.click('[data-bot-id="dev"] .attention-pill');
  await page.waitForSelector('[data-bot-id="dev"] .attention-panel');
  await page.click('[data-bot-id="dev"] .attention-pill');
  await page.waitForFunction(
    () => !document.querySelector('[data-bot-id="dev"] .attention-panel'),
    undefined,
    { timeout: 3000 },
  );
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 4500)));
  assert.equal(
    await page.evaluate(() => Boolean(document.querySelector('[data-bot-id="dev"] .attention-panel'))),
    false,
  );

  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#sync-settings-overlay:not([hidden])");
  await page.click("#attention-auto-expand-toggle");
  await page.click("#sync-settings-close");
  await page.waitForSelector('[data-bot-id="dev"] .attention-panel');

  // 5) 编辑模式切换显示模型配置与开关；重开面板默认仍非编辑且相关 BOT 持久化
  await page.click("#edit-mode-toggle");
  await page.waitForSelector('[data-bot-id="dev"] .bot-switch');
  assert.equal(
    await page.evaluate(() => Boolean(document.querySelector('[data-bot-id="dev"] .bot-line'))),
    true,
  );
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.querySelector(".action-pane")).display !== "none"),
    true,
  );
  if (screenshotPath) {
    await page.evaluate(() => {
      document.querySelector('[data-bot-id="dev"]')?.scrollIntoView({ block: "start" });
    });
    await page.screenshot({ path: screenshotPath.replace(/\.png$/i, "-edit.png") });
  }
  assert.equal(await page.evaluate(() => document.querySelector("#edit-mode-toggle").getAttribute("aria-pressed")), "true");
  await page.click("#view-mode-toggle");
  await page.waitForFunction(
    () => !document.querySelector(".bot-card .bot-switch")
      && !document.querySelector(".bot-line")
      && getComputedStyle(document.querySelector(".action-pane")).display === "none",
    undefined,
    { timeout: 3000 },
  );

  assert.equal(await page.evaluate(() => document.querySelector('#view-mode-toggle').getAttribute('aria-pressed')), 'true');
  // 6) 窄屏 390px 下：无横向溢出、头部不重叠、输入与发送仍同行、分区标签清晰
  await page.evaluate(() => {
    window.testState.attention.push({
      id: "tr_narrow_reply",
      title: "窄屏回复测试待办标题较长用来检查省略",
      whoUid: "ai-dev",
      sessionKey: "s-run",
      bucket: "must_decide",
      waitState: "asking",
      updatedAt: Date.now(),
      actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
      suggestedReplies: [{ id: "n1", label: "收到", text: "收到，继续" }],
    });
  });
  await page.waitForSelector('.attention-row[data-attention-id="tr_narrow_reply"] .attention-reply-input', { timeout: 8000 });
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const narrow = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".bot-card[data-bot-id]")];
    const title = document.querySelector(".pane-title").getBoundingClientRect();
    const actions = document.querySelector(".pane-actions").getBoundingClientRect();
    const replyRows = [...document.querySelectorAll(".attention-reply-line")].map((line) => {
      const input = line.querySelector(".attention-reply-input").getBoundingClientRect();
      const btn = line.querySelector(".attention-btn.primary").getBoundingClientRect();
      return {
        sameLine: Math.abs(input.top - btn.top) <= 2,
        inputW: Math.round(input.width),
        btnW: Math.round(btn.width),
      };
    });
    return {
      docScrollW: document.documentElement.scrollWidth,
      innerWidth,
      headOverlap: title.right > actions.left + 1,
      cardOverflow: cards.some((c) => c.scrollWidth > c.clientWidth + 1),
      labels: [...document.querySelectorAll(".panel-section-label")].map((n) => n.textContent),
      replyRows,
      toolbarNoOverflow: (() => {
        const t = document.querySelector(".list-toolbar");
        return t.scrollWidth <= t.clientWidth + 1;
      })(),
      modeScopeSameRow: Math.abs(
        document.querySelector("#mode-switch").getBoundingClientRect().top
        - document.querySelector("#inbox-view-bar").getBoundingClientRect().top,
      ) <= 2,
    };
  });
  assert.ok(narrow.docScrollW <= narrow.innerWidth, JSON.stringify(narrow));
  assert.equal(narrow.headOverlap, false, JSON.stringify(narrow));
  assert.equal(narrow.cardOverflow, false, JSON.stringify(narrow));
  assert.equal(narrow.toolbarNoOverflow, true, JSON.stringify(narrow));
  assert.equal(narrow.modeScopeSameRow, true, JSON.stringify(narrow));
  assert.ok(narrow.replyRows.length > 0, JSON.stringify(narrow));
  for (const row of narrow.replyRows) {
    assert.equal(row.sameLine, true, JSON.stringify(row));
    assert.ok(row.inputW >= 50 && row.btnW >= 32 && row.btnW <= 50, JSON.stringify(row));
  }

  // 7) 待办持续读取失败（越过宽限期与次数门槛）：顶部轻量提示条出现、已有待办保留、点「重试」恢复后提示消失
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 1100, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await page.evaluate(() => { window.testState.attentionFail = true; });
  await page.waitForSelector("#status-inline-alert:not([hidden])", { timeout: 24000 });
  const duringFail = await page.evaluate(() => ({
    text: document.querySelector("#status-inline-alert-text").textContent,
    unknownPills: [...document.querySelectorAll(".run-pill")].filter((p) => p.textContent.includes("状态未知")).length,
    itemsStillThere: window.testState.attention.length,
  }));
  assert.ok(duringFail.text.includes("模拟待办读取失败"), JSON.stringify(duringFail));
  assert.equal(duringFail.unknownPills, 0);
  await page.evaluate(() => { window.testState.attentionFail = false; });
  await page.click("#status-inline-retry");
  await page.waitForFunction(
    () => document.querySelector("#status-inline-alert").hidden,
    undefined,
    { timeout: 5000 },
  );

  const persistedStorage = await page.evaluate(() => ({
    ...window.testState.storage,
  }));
  await loadFresh(persistedStorage);
  await page.waitForSelector('[data-bot-id="dev"]', { timeout: 8000 });
  const remount = await page.evaluate(() => ({
    editPressed: document.querySelector("#edit-mode-toggle").getAttribute("aria-pressed"),
    switches: document.querySelectorAll(".bot-card .bot-switch").length,
    scopeRowGone: !document.querySelector("#bot-scope-row"),
    hasIdle: Boolean(document.querySelector('[data-bot-id="idle"]')),
  }));
  assert.equal(remount.editPressed, "false");
  assert.equal(await page.evaluate(() => document.querySelector("#view-mode-toggle").getAttribute("aria-pressed")), "true");
  assert.equal(remount.switches, 0);
  assert.equal(remount.scopeRowGone, true);
  assert.equal(remount.hasIdle, true, "remount 全部 view shows all bots");

  // 8) 指南默认展示关系图解页，支持切换标签
  await page.click("#guide-toggle");
  await page.waitForSelector("#guide-overlay:not([hidden])");
  const guideConcepts = await page.evaluate(() => ({
    conceptsVisible: !document.querySelector("#guide-pane-concepts").hidden,
    modelHidden: document.querySelector("#guide-pane-model").hidden,
    svgs: document.querySelectorAll("#guide-pane-concepts svg").length,
    text: document.querySelector("#guide-pane-concepts").textContent,
  }));
  assert.equal(guideConcepts.conceptsVisible, true);
  assert.equal(guideConcepts.modelHidden, true);
  assert.ok(guideConcepts.svgs >= 1);
  for (const word of ["Bot", "任务", "事项", "会话", "T-57", "#1930", "任务记录"]) {
    assert.ok(guideConcepts.text.includes(word), `guide missing word: ${word}`);
  }
  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath.replace(/\.png$/i, "-guide.png") });
  }
  await page.click("#guide-tab-model");
  await page.waitForFunction(
    () => !document.querySelector("#guide-pane-model").hidden && document.querySelector("#guide-pane-concepts").hidden,
    undefined,
    { timeout: 3000 },
  );
  await page.click("#guide-tab-concepts");
  await page.waitForFunction(
    () => !document.querySelector("#guide-pane-concepts").hidden,
    undefined,
    { timeout: 3000 },
  );
  await page.click("#guide-close");
  await page.waitForFunction(
    () => document.querySelector("#guide-overlay").hidden,
    undefined,
    { timeout: 3000 },
  );

  console.log("workbench browser test passed");
}
