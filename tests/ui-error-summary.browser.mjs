import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runErrorSummaryBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "err-summary-snap",
    pluginVersion: "0.9.48",
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
      { id: "other", name: "内容运营", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-other", face: "heart" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const baseLive = [
    { key: "s-err-arch", title: "已归档的报错任务", status: "error", updatedAt: now - 60000, model: "kimi/k3", assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-err-dev", title: "研发任务报错示例", status: "error", updatedAt: now - 2 * 60000, model: "kimi/k3", assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "kimi:err-unassigned", title: "↪ 数据库出图分析方案", status: "error", updatedAt: now - 10 * 60000, model: "kimi/k3" },
    { key: "s-run", title: "正常运行的内容任务", status: "running", activity: "thinking", updatedAt: now - 30000, model: "kimi/k3", assistant: { id: "ai-other", name: "内容运营" } },
  ];
  const baseBoard = {
    ok: true, items: [], kept: [], recent: [], p0: null, counts: { action: 0, fyi: 0 },
    sessionMeta: {
      "s-err-arch": { failureText: "已归档会话的旧报错", failedAt: now - 60000, archived: true, workdirShort: "arch-repo" },
      "s-err-dev": { failureText: "模型额度不足 (429)", failedAt: now - 2 * 60000, archived: false, workdirShort: "repo-a" },
      "kimi:err-unassigned": { failureText: "kimi exited 1073807364", failedAt: now - 10 * 60000, archived: false, workdirShort: "Archi_Assistant" },
      "s-run": { failureText: "", failedAt: 0, archived: false },
    },
    progressBySession: {},
    sessionQueues: {}, badgesBySession: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (initialStorage, board, live) => {
    const mock = `
      window.testState = {
        storage: ${JSON.stringify(initialStorage)},
        live: ${JSON.stringify(live)},
        board: ${JSON.stringify(board)},
        openedSessions: [], toasts: [], openChat: [], watchCb: null,
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: {
          title: () => {},
          toast: (t) => { window.testState.toasts.push(String(t || "")); },
          display: () => "phone",
          openSession: async (k) => { window.testState.openedSessions.push(k); },
        },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; },
          avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }),
        },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: [] };
            if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "open_chat") { window.testState.openChat.push(args); return { ok: true }; }
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  const mount = async (initialStorage = {}, board = baseBoard, live = baseLive, width = 360, coarse = true, expectedErrRows = 2) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(initialStorage, board, live),
    });
    await page.waitForFunction((expected) => {
      const rows = document.querySelectorAll("#live-error-panel .live-error-item").length;
      return document.querySelector("#bot-summary")?.textContent.includes("运行中会话 1") && rows === expected;
    }, expectedErrRows, { timeout: 10000 });
  };

  await mount({});

  // 1) 顶部报错计数与报错明细面板严格一致（归档报错被两边同时排除）
  const init = await page.evaluate(() => {
    const items = [...document.querySelectorAll("#live-error-panel .live-error-item")];
    return {
      summary: document.querySelector("#bot-summary")?.textContent || "",
      summaryHasErr: document.querySelector("#bot-summary")?.classList.contains("summary-has-error"),
      summaryRole: document.querySelector("#bot-summary")?.getAttribute("role"),
      panelHidden: document.querySelector("#live-error-panel")?.hidden,
      panelTitle: document.querySelector("#live-error-panel-title")?.textContent,
      items: items.map((el) => ({
        key: el.dataset.sessionKey,
        owner: el.querySelector(".live-error-owner")?.textContent,
        reason: el.querySelector(".live-error-reason")?.textContent,
      })),
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      btnHeights: [...document.querySelectorAll("#live-error-panel button")].map((b) => b.getBoundingClientRect().height),
      devCardHasErrPill: !!document.querySelector('.bot-card[data-bot-id="dev"] .run-pill.error'),
      devCardPillText: document.querySelector('.bot-card[data-bot-id="dev"] .run-pill .run-label')?.textContent || '',
      devRowAckText: document.querySelector('.run-sessions-row[data-session-key="s-err-dev"] .run-error-ack-btn')?.textContent || "",
    };
  });
  assert.ok(init.summary.includes("报错 2"), `summary should show 报错 2 (excluding archived): ${init.summary}`);
  assert.ok(!init.summary.includes("报错 3"), init.summary);
  assert.equal(init.summaryHasErr, true);
  assert.equal(init.summaryRole, "button");
  assert.equal(init.panelHidden, false);
  assert.equal(init.panelTitle, "报错明细 2");
  assert.equal(init.items.length, 2);
  assert.equal(init.scrollW <= init.innerW + 1, true, `360px overflow: ${JSON.stringify(init)}`);
  for (const h of init.btnHeights) assert.ok(h >= 18 && h <= 22, `面板按钮应为 20px 紧凑高度，实际 ${h}`);
  const unassignedItem = init.items.find((i) => i.key === "kimi:err-unassigned");
  assert.ok(unassignedItem, "unassigned error must be listed");
  assert.ok(unassignedItem.owner.includes("独立会话") && unassignedItem.owner.includes("Archi_Assistant"), unassignedItem.owner);
  assert.equal(unassignedItem.reason, "kimi exited 1073807364");
  assert.equal(init.devCardHasErrPill, true, "bot card with error shows error pill");
  assert.equal(init.devCardPillText, "报错 1", "卡片 pill 报错数与卡片报错行数一致（不计已归档）: " + init.devCardPillText);
  assert.equal(init.devRowAckText, "知道了");

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "error-panel-mobile-360.png") });
  }

  // 2) 收起明细后点顶部「报错」副标题可重新展开定位
  await page.click("#live-error-panel-toggle");
  await page.waitForFunction(() => document.querySelector("#live-error-panel-list").hidden);
  await page.click("#bot-summary");
  await page.waitForFunction(() => !document.querySelector("#live-error-panel-list").hidden);
  assert.equal(await page.evaluate(() => document.querySelector("#live-error-panel-toggle").getAttribute("aria-expanded")), "true");

  // 3) 单条「知道了」清除未归属报错：顶部数字同步变 1，明细同步剩 1 行，持久化保存，未调用 openSession
  await page.click('#live-error-panel .live-error-item[data-session-key="kimi:err-unassigned"] .live-error-btn.ack');
  await page.waitForFunction(() => document.querySelector("#live-error-panel-title")?.textContent === "报错明细 1");
  const afterOne = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    itemCount: document.querySelectorAll("#live-error-panel .live-error-item").length,
    saved: window.testState.storage["assistant-model-batch.dismissed-errors.v1"],
    opened: window.testState.openedSessions,
  }));
  assert.ok(afterOne.summary.includes("报错 1") && !afterOne.summary.includes("报错 2"), afterOne.summary);
  assert.equal(afterOne.itemCount, 1);
  assert.ok(Number(afterOne.saved?.items?.["kimi:err-unassigned"]) > 0, "dismiss persisted to storage");
  assert.deepEqual(afterOne.opened, []);

  // 4) 卡片行内「知道了」按钮消除第二条报错 → 报错面板自动隐藏、顶部不再报错
  await page.click('.run-sessions-row[data-session-key="s-err-dev"] .run-error-ack-btn');
  await page.waitForFunction(() => !document.querySelector("#bot-summary").textContent.includes("报错") && document.querySelector("#live-error-panel").hidden);
  const afterAllGone = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    summaryHasErr: document.querySelector("#bot-summary").classList.contains("summary-has-error"),
    saved: window.testState.storage["assistant-model-batch.dismissed-errors.v1"],
  }));
  assert.ok(afterAllGone.summary.includes("运行中会话 1"), afterAllGone.summary);
  assert.equal(afterAllGone.summaryHasErr, false);
  assert.ok(Number(afterAllGone.saved?.items?.["s-err-dev"]) > 0);

  // 5) 重新挂载模拟关闭重开插件：已读忽略的报错不复活
  const savedStorage = { "assistant-model-batch.dismissed-errors.v1": afterAllGone.saved };
  await mount(savedStorage, baseBoard, baseLive, 360, true, 0);
  assert.equal(await page.evaluate(() => document.querySelector("#live-error-panel").hidden), true);

  // 6) 再次报错（新 failedAt 晚于上次忽略时间）自动重新出现，不被永久吞掉
  const realClockNow = Date.now();
  const olderDismissedStorage = {
    "assistant-model-batch.dismissed-errors.v1": {
      version: 1,
      items: { "kimi:err-unassigned": realClockNow - 120000, "s-err-dev": realClockNow - 120000 },
    },
  };
  const newFailedAt = realClockNow - 5000;
  const board2 = structuredClone(baseBoard);
  board2.sessionMeta["kimi:err-unassigned"].failedAt = newFailedAt;
  board2.sessionMeta["kimi:err-unassigned"].failureText = "第二次新报错：进程退出码 1";
  await mount(olderDismissedStorage, board2, baseLive, 360, true, 1);
  const reappear = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    panelTitle: document.querySelector("#live-error-panel-title").textContent,
    reasons: [...document.querySelectorAll("#live-error-panel .live-error-reason")].map((el) => el.textContent),
  }));
  assert.ok(reappear.summary.includes("报错 1") && !reappear.summary.includes("报错 2"), reappear.summary);
  assert.equal(reappear.panelTitle, "报错明细 1");
  assert.ok(reappear.reasons.includes("第二次新报错：进程退出码 1"), JSON.stringify(reappear.reasons));

  // 7) 「全部知道了」一键清除全部报错
  await page.click("#live-error-ack-all");
  await page.waitForFunction(() => document.querySelector("#live-error-panel").hidden && !document.querySelector("#bot-summary").textContent.includes("报错"));
  assert.ok(await page.evaluate(() => document.querySelector("#bot-summary").textContent.includes("运行中会话 1")));

  // 8) 桌面 1280px 下回归：报错面板显示、「会话」按钮正确打开对应 sessionKey
  await mount({}, baseBoard, baseLive, 1280, false);
  await page.click('#live-error-panel .live-error-item[data-session-key="kimi:err-unassigned"] .live-error-btn.open');
  await page.waitForFunction(() => window.testState.openedSessions.includes("kimi:err-unassigned"));
  assert.deepEqual(await page.evaluate(() => window.testState.openedSessions), ["kimi:err-unassigned"]);
}
