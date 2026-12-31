import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runStatusLabelRightBrowserTest(page) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "status-right-snap", pluginVersion: "0.9.83", pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
      { id: "other", name: "内容运营", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-other", face: "heart" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const live = [
    { key: "s-run", title: "合并事项标题超长测试用于窄屏省略号验证整齐度", status: "running", activity: "thinking", updatedAt: now - 1000, model: "m1", taskRecord: 88, assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const items = [
    { id: "m-att", whoUid: "ai-dev", title: "合并事项标题超长测试用于窄屏省略号验证整齐度", oneLineSummary: "正在处理合并任务正文进展", sessionKey: "s-run", room: "r1", seq: 88, itemNo: 88, thread: 88, badge: { text: "T-88" }, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 500 },
    { id: "u-fyi", whoUid: "ai-other", title: "普通待办事项标题", oneLineSummary: "普通待办第二行正文摘要内容", sessionKey: "s-att-only", room: "r2", seq: 99, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 800 },
    { id: "u-ask", whoUid: "ai-other", title: "需要你确认的普通事项", oneLineSummary: "等你回复的第二行摘要", sessionKey: "s-ask-only", room: "r3", seq: 77, bucket: "must_decide", waitState: "asking", isAction: true, canReplyInline: true, priority: 1, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 900 },
  ];
  const board = {
    ok: true, items, kept: [], recent: [], p0: null, counts: { action: 1, fyi: 2 },
    sessionMeta: { "s-run": { model: "m1", room: "r1", turns: 4 } },
    progressBySession: { "s-run": { doing: "正在处理合并任务正文进展", state: "running" } },
    sessionQueues: {}, badgesBySession: {}, tasksBySession: { "s-run": { thread: 88, room: "r1" } }, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };
  const mock = `
    window.testState = { storage: {}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)}, opened: [], openBot: [], watchCb: null };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
      ui: { title: () => {}, toast: () => {}, display: () => "panel", openSession: async (k) => { window.testState.opened.push(k); } },
      sessions: { watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }) },
      service: {
        call: async (svc, tool, args) => {
          if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
          if (tool === "get_inbox_board") return structuredClone(window.testState.board);
          if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.board.items) };
          if (tool === "get_session_targets") return { ok: true, targets: { "s-run": { room: "r1", seq: 88 } }, flows: {}, models: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "open_bot_chat") { window.testState.openBot.push(args); return { ok: true }; }
          return { ok: true };
        },
      },
    };
  `;
  const buildHtml = () => html.replace("<script>", `<script>${mock}</script><script>`);

  const mount = async (width, coarse) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(),
    });
    await page.waitForFunction(() => {
      return document.querySelector('.run-sessions-row[data-session-key="s-run"] .merged-att-state')
        && document.querySelector('.attention-row[data-attention-id="u-fyi"] .attention-state')
        && document.querySelector('.attention-row[data-attention-id="u-ask"] .attention-row-toggle');
    }, undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 180));
  };

  const measure = () => page.evaluate(() => {
    const rect = (el) => el.getBoundingClientRect();
    const gap = (a, b) => Math.round((b.left - a.right) * 10) / 10;
    const run = document.querySelector('.run-sessions-row[data-session-key="s-run"]');
    const runTitle = run.querySelector(".run-sessions-title-text");
    const st = run.querySelector(".run-status");
    const at = run.querySelector(".merged-att-state");
    const runActions = run.querySelector(".run-actions");
    const runRight = rect(run).right;
    const fyi = document.querySelector('.attention-row[data-attention-id="u-fyi"]');
    const fyiState = fyi.querySelector(".attention-state");
    const fyiActions = fyi.querySelector(".run-actions");
    const toggle = fyi.querySelector(".attention-row-toggle");
    const fyiTitle = fyi.querySelector(".attention-title");
    const ask = document.querySelector('.attention-row[data-attention-id="u-ask"]');
    const askState = ask.querySelector(".attention-state");
    const askToggle = ask.querySelector(".attention-row-toggle");
    const askTitle = ask.querySelector(".attention-title");
    const rightSiblings = [run.querySelector(".run-plan-chip"), run.querySelector(".run-queue-chip"), run.querySelector(".row-turns-chip"), run.querySelector(".run-extra-actions"), runActions]
      .filter((el) => el && el.getBoundingClientRect().width > 0)
      .map((el) => el.getBoundingClientRect().left)
      .filter((left) => left >= rect(at).right - 1)
      .sort((a, b) => a - b);
    return {
      runTagNextGap: rightSiblings.length ? Math.round((rightSiblings[0] - rect(at).right) * 10) / 10 : Math.round((runRight - rect(at).right) * 10) / 10,
      stGapToAt: gap(st, at),
      runTitleEndsAtSt: Math.abs(rect(runTitle).right - rect(st).left) <= 8,
      fyiTitleEndsAtState: Math.abs(rect(fyiTitle).right - rect(fyiState).left) <= 8,
      runTitleRightOfTags: rect(runTitle).right <= rect(st).left + 1,
      runTitleClipped: runTitle.scrollWidth > runTitle.clientWidth + 1,
      runSameLine: Math.abs((rect(st).top + rect(st).height / 2) - (rect(runTitle).top + rect(runTitle).height / 2)) <= 2,
      fyiStateBeforeActions: !fyiActions || rect(fyiState).right <= rect(fyiActions).left + 1,
      fyiStateGap: fyiActions ? gap(fyiState, fyiActions) : 0,
      fyiActionsBeforeToggle: !fyiActions || rect(fyiActions).right <= rect(toggle).left + 1,
      fyiToggleRightGap: Math.abs(rect(toggle).right - rect(fyi).right),
      fyiTitleClipped: fyiTitle.scrollWidth > fyiTitle.clientWidth + 1,
      askStateBeforeToggle: rect(askState).right <= rect(askToggle).left + 1,
      askToggleRightGap: Math.abs(rect(askToggle).right - rect(ask).right),
      askTitleLeft: rect(askTitle).left - rect(ask).left,
      docSW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      bodyCompact: document.body.classList.contains("density-compact"),
    };
  });

  for (const [width, coarse, label] of [[1280, false, "desktop"], [360, true, "mobile-360"], [320, false, "mobile-320"]]) {
    await mount(width, coarse);
    const m = await measure();
    assert.ok(m.runTagNextGap >= 1 && m.runTagNextGap <= 18, `${label}: 运行行状态标签应右移靠近右侧操作组: ${JSON.stringify(m)}`);
    assert.equal(m.runTitleEndsAtSt, true, `${label}: 标题文字吃满剩余宽度并止于状态标签: ${JSON.stringify(m)}`);
    assert.equal(m.fyiTitleEndsAtState, true, `${label}: 待办标题文字止于状态标签: ${JSON.stringify(m)}`);
    assert.equal(m.runTitleRightOfTags, true, `${label}: 标题文字仍在状态标签左侧`);
    assert.equal(m.runSameLine, true, `${label}: 状态标签与标题同一行`);
    assert.ok(m.fyiStateBeforeActions, `${label}: 待办状态标签位于操作按钮左侧: ${JSON.stringify(m)}`);
    assert.ok(m.fyiToggleRightGap <= 1.5, `${label}: 待办展开箭头贴行最右: ${JSON.stringify(m)}`);
    assert.ok(m.askStateBeforeToggle, `${label}: 等你回复状态标签靠右且不越过箭头: ${JSON.stringify(m)}`);
    assert.ok(m.askToggleRightGap <= 1.5, `${label}: 等你回复箭头贴行最右: ${JSON.stringify(m)}`);
    assert.ok(m.docSW <= width + 1, `${label}: 不横向溢出 ${m.docSW} <= ${width}`);
    if (width <= 360) assert.equal(m.runTitleClipped, true, `${label}: 长标题应省略而不是把标签推走`);
  }

  await mount(360, true);
  await page.click("#sync-settings-toggle");
  await page.click("#density-compact-btn");
  await page.click("#sync-settings-close");
  await page.waitForFunction(() => document.body.classList.contains("density-compact"));
  await new Promise((r) => setTimeout(r, 160));
  const compact = await measure();
  assert.equal(compact.bodyCompact, true);
  assert.ok(compact.runTagNextGap >= 1 && compact.runTagNextGap <= 18, `精简模式运行状态标签应靠右: ${JSON.stringify(compact)}`);
  assert.equal(compact.runTitleEndsAtSt, true, `精简模式标题文字止于状态标签: ${JSON.stringify(compact)}`);
  assert.equal(compact.fyiStateBeforeActions, true);
  assert.ok(compact.fyiActionsBeforeToggle, `精简模式操作按钮在箭头左侧: ${JSON.stringify(compact)}`);
  assert.ok(compact.fyiToggleRightGap <= 1.5, `精简模式待办箭头贴最右: ${JSON.stringify(compact)}`);
  assert.ok(compact.askStateBeforeToggle, `精简模式等你回复标签在箭头左侧: ${JSON.stringify(compact)}`);
  assert.ok(compact.docSW <= 361, `精简模式不横向溢出: ${compact.docSW}`);

  await page.click('.attention-row[data-attention-id="u-ask"] .attention-row-toggle');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.attention-row[data-attention-id="u-ask"] .attention-handle')).display === "none");
  await new Promise((r) => setTimeout(r, 120));
  const compactClosed = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="u-ask"]');
    const state = row.querySelector(".attention-state").getBoundingClientRect();
    const toggle = row.querySelector(".attention-row-toggle").getBoundingClientRect();
    return { stateBeforeToggle: state.right <= toggle.left + 1, toggleRightGap: Math.abs(toggle.right - row.getBoundingClientRect().right) };
  });
  assert.equal(compactClosed.stateBeforeToggle, true, "精简模式收起后状态标签仍在箭头左侧");
  assert.ok(compactClosed.toggleRightGap <= 1.5, "精简模式收起后箭头仍在最右");

  console.log("status label right browser test passed");
}
