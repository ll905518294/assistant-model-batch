import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runCardZonesBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "card-zones-snap", pluginVersion: "0.9.57", pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const live = [
    { key: "s1", title: "研发运行任务一", status: "running", activity: "thinking", updatedAt: now - 5000, model: "m1", botId: "dev", assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const board = {
    ok: true,
    items: [{ id: "att-dev", whoUid: "ai-dev", title: "研发待看事项", oneLineSummary: "待你看摘要", sessionKey: "s-att", room: "r1", seq: 5, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 1000 }],
    kept: [], recent: [], p0: null, counts: { action: 0, fyi: 1 },
    sessionMeta: { s1: { model: "m1", room: "r1" } },
    progressBySession: { s1: { doing: "正在思考", state: "running" } },
    sessionQueues: {}, badgesBySession: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (initialStorage) => {
    const mock = `
      window.testCalls = [];
      window.testState = {
        storage: ${JSON.stringify(initialStorage)}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)}, watchCb: null,
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: { title: () => {}, toast: () => {}, display: () => "panel", openSession: async () => {} },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }),
        },
        service: {
          call: async (svc, tool, args) => {
            window.testCalls.push({ service: svc, tool, args });
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.board.items) };
            if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "open_bot_chat") return { ok: true };
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  const mount = async (width, coarse) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    // 关闭「运行会话自动展开」，保证初始为收起态便于精确断言单击展开与双击不切换
    const initStorage = { "assistant-model-batch.run-auto-expand.v1": { enabled: false, version: 1 } };
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(initStorage),
    });
    await page.waitForFunction(() => {
      return document.querySelector('.bot-card[data-bot-id="dev"] .bot-title')
        && document.querySelector('.bot-card[data-bot-id="dev"] .run-pill');
    }, undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 250));
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const botChatCalls = () => page.evaluate(() =>
    window.testCalls.filter((c) => c.tool === "open_bot_chat").map((c) => c.args),
  );
  const devPanelOpen = () => page.evaluate(() => {
    const card = document.querySelector('.bot-card[data-bot-id="dev"]');
    return card.classList.contains("expanded") && !!card.querySelector(".run-sessions");
  });

  const blankPoint = async () => {
    const pt = await page.evaluate(() => {
      const head = document.querySelector('.bot-card[data-bot-id="dev"] .bot-head');
      const t = head.querySelector(".bot-title").getBoundingClientRect();
      const r = head.querySelector(".bot-head-right").getBoundingClientRect();
      const x = Math.round((t.right + r.left) / 2);
      const y = Math.round(t.top + t.height / 2);
      return { x, y, gap: r.left - t.right, isHead: document.elementFromPoint(x, y) === head };
    });
    assert.ok(pt.gap >= 40 && pt.isHead, `测试点必须落在标题右侧加宽的空白区: ${JSON.stringify(pt)}`);
    return pt;
  };

  const rawClick = async (x, y, clickCount = 1) => {
    await page.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount });
    await page.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount });
  };
  const singleClickAt = async (x, y) => rawClick(x, y, 1);
  const doubleClickAt = async (x, y) => {
    await rawClick(x, y, 1);
    await sleep(45);
    await rawClick(x, y, 2);
  };

  for (const [width, coarse, label] of [[1280, false, "desktop"], [360, true, "mobile-360"]]) {
    await mount(width, coarse);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `${label} 不横向溢出`);
    assert.equal(await devPanelOpen(), false, `${label} 初始收起`);

    // 1) 左侧标题区单击：立即打开对应 Bot 聊天，且不切换面板展开
    let before = (await botChatCalls()).length;
    await page.click('.bot-card[data-bot-id="dev"] .bot-title .bot-name');
    await page.waitForFunction((n) => window.testCalls.filter((c) => c.tool === "open_bot_chat").length >= n, before + 1, { timeout: 1500 });
    let callsNow = await botChatCalls();
    assert.equal(callsNow.length, before + 1, `${label} 左侧标题单击应调用一次 open_bot_chat`);
    assert.equal(callsNow.at(-1).id, "dev");
    assert.equal(await devPanelOpen(), false, `${label} 左侧标题单击不应展开面板`);

    // 双击左侧标题区：一次双击手势只打开一个窗口（增量 +1）
    before = (await botChatCalls()).length;
    await page.dblclick('.bot-card[data-bot-id="dev"] .bot-title');
    await page.waitForFunction((n) => window.testCalls.filter((c) => c.tool === "open_bot_chat").length >= n, before + 1, { timeout: 2000 });
    await sleep(200);
    assert.equal((await botChatCalls()).length, before + 1, `${label} 双击左侧标题一次手势只开一个窗口`);

    // 头像单击打开对应 Bot：matrix 头像开 matrix，不串到 dev
    before = (await botChatCalls()).length;
    await page.click('.bot-card[data-bot-id="matrix"] .bot-avatar');
    await page.waitForFunction((n) => window.testCalls.filter((c) => c.tool === "open_bot_chat").length >= n, before + 1, { timeout: 1500 });
    callsNow = await botChatCalls();
    assert.equal(callsNow.length, before + 1, `${label} 头像单击打开一次聊天`);
    assert.equal(callsNow.at(-1).id, "matrix");
    assert.equal(await devPanelOpen(), false);

    // 2) 右侧空白单击：零延时立即展开
    const p1 = await blankPoint();
    before = (await botChatCalls()).length;
    const t0 = Date.now();
    await singleClickAt(p1.x, p1.y);
    await page.waitForFunction(() => {
      const card = document.querySelector('.bot-card[data-bot-id="dev"]');
      return card.classList.contains("expanded") && !!card.querySelector(".run-sessions");
    }, undefined, { timeout: 1000 });
    const expandMs = Date.now() - t0;
    assert.ok(expandMs < 200, `${label} 右侧单击立即展开响应应远快于旧 250ms 延时: ${expandMs}ms`);
    assert.equal(await devPanelOpen(), true, `${label} 右侧单击应立即展开面板`);
    assert.equal((await botChatCalls()).length, before, `${label} 右侧单击只展开不打开聊天窗口`);

    // 3) 展开状态下双击右侧空白：打开聊天恰好一次，且面板不被单击误收起
    before = (await botChatCalls()).length;
    await doubleClickAt(p1.x, p1.y);
    await page.waitForFunction((n) => window.testCalls.filter((c) => c.tool === "open_bot_chat").length >= n, before + 1, { timeout: 2000 });
    await sleep(250);
    assert.equal(await devPanelOpen(), true, `${label} 展开态双击右侧不应误收起面板`);
    callsNow = await botChatCalls();
    assert.equal(callsNow.length, before + 1, `${label} 展开态双击右侧应只打开一次聊天`);
    assert.equal(callsNow.at(-1).id, "dev");

    // 4) 用 .run-pill 收起（验证原 pill 交互），再双击收起态右侧空白：打开聊天一次且不误展开
    await page.click('.bot-card[data-bot-id="dev"] .run-pill');
    await sleep(200);
    assert.equal(await devPanelOpen(), false, `${label} 卡片内 .run-pill 点击仍正常收起`);
    before = (await botChatCalls()).length;
    await doubleClickAt(p1.x, p1.y);
    await page.waitForFunction((n) => window.testCalls.filter((c) => c.tool === "open_bot_chat").length >= n, before + 1, { timeout: 2000 });
    await sleep(250);
    assert.equal(await devPanelOpen(), false, `${label} 收起态双击右侧不应被单击延时误展开`);
    assert.equal((await botChatCalls()).length, before + 1, `${label} 收起态双击右侧只打开一次聊天`);

    // 5) 0.9.57 移除了右上角重复打开聊天图标：DOM 中不存在 .bot-open-btn，且既定交互不受影响
    assert.equal(await page.evaluate(() => document.querySelectorAll(".bot-open-btn").length), 0, `${label} 右上角打开聊天小图标已清理`);
    assert.equal(await page.evaluate(() => !document.querySelector(".bot-head-right")?.querySelector("svg")?.closest(".bot-open-btn")), true);

    if (width === 360) {
      const beforeMobileOpen = (await botChatCalls()).length;
      await page.click('.bot-card[data-bot-id="dev"] .bot-title .bot-name');
      await page.waitForFunction((n) => window.testCalls.filter((c) => c.tool === "open_bot_chat").length >= n, beforeMobileOpen + 1, { timeout: 1500 });
      assert.equal(await devPanelOpen(), false, "手机左侧标题打开聊天不展开面板");
      const pm = await blankPoint();
      await singleClickAt(pm.x, pm.y);
      await sleep(320);
      assert.equal(await devPanelOpen(), true);
      if (screenshotDir) {
        await mkdir(screenshotDir, { recursive: true });
        await page.screenshot({ path: path.join(screenshotDir, "card-zones-mobile-360.png") });
      }
    }
  }

  // 编辑模式回归：模型行单击延时进入单卡编辑、双击模型行只开聊天不弹 .card-quick；左侧标题单击同样直接开聊天
  await mount(1280, false);
  await page.click("#edit-mode-toggle");
  await page.waitForSelector('[data-bot-id="matrix"] .bot-line');
  await page.click('[data-bot-id="matrix"] .bot-line');
  await page.waitForSelector('[data-bot-id="matrix"] .card-quick');
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector('[data-bot-id="matrix"] .card-quick'), undefined, { timeout: 5000 });

  const beforeEditDbl = (await botChatCalls()).length;
  await page.dblclick('[data-bot-id="matrix"] .bot-line');
  await page.waitForFunction((n) => window.testCalls.filter((c) => c.tool === "open_bot_chat").length >= n, beforeEditDbl + 1, { timeout: 2000 });
  await sleep(150);
  assert.equal((await botChatCalls()).length, beforeEditDbl + 1, "编辑模式双击模型行只打开一次聊天");
  assert.equal(await page.evaluate(() => !!document.querySelector('[data-bot-id="matrix"] .card-quick')), false, "编辑模式双击不误弹单卡编辑");

  await sleep(200);
  const beforeEditTitle = (await botChatCalls()).length;
  await page.click('[data-bot-id="matrix"] .bot-title .bot-name');
  await page.waitForSelector('[data-bot-id="matrix"] .card-quick');
  assert.equal((await botChatCalls()).length, beforeEditTitle, "编辑模式点 Bot 名称仍保持选中单卡编辑（不误开聊天）");
}
