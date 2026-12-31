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
    pluginVersion: "0.9.59",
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

  const mount = async (initialStorage = {}, board = baseBoard, live = baseLive, width = 360, coarse = true, expectedErrRows = 2, expectedRun = 1) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(initialStorage, board, live),
    });
    await page.waitForFunction(({ rows: expRows, run: expRun }) => {
      const rows = document.querySelectorAll("#live-error-panel .live-error-item").length;
      return document.querySelector("#bot-summary")?.textContent.includes("运行中会话 " + expRun) && rows === expRows;
    }, { rows: expectedErrRows, run: expectedRun }, { timeout: 10000 });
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
      errTailOk: (() => {
        const row = document.querySelector('.run-sessions-row[data-session-key="s-err-dev"]');
        const det = row.querySelector(".detail-toggle");
        const detR = det.getBoundingClientRect();
        const ackR = row.querySelector(".run-error-ack-btn").getBoundingClientRect();
        return det.previousElementSibling?.classList.contains("run-error-ack-btn") && detR.left > ackR.right && Math.abs(detR.right - row.getBoundingClientRect().right) <= 2;
      })(),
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
  assert.equal(init.errTailOk, true, "报错行详情箭头应排在「知道了」文字按钮之后并贴行最右");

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

  // 2b) 轮询更新报错条目时重建列表后焦点留在原按钮，且相对时间同步刷新
  await page.evaluate(() => {
    const btn = document.querySelector('#live-error-panel .live-error-item[data-session-key="kimi:err-unassigned"] .live-error-btn.ack');
    btn.focus();
    const live = window.testState.live.find((s) => s.key === "kimi:err-unassigned");
    live.updatedAt = Date.now();
    window.testState.watchCb?.();
  });
  await new Promise((r) => setTimeout(r, 220));
  const errorFocus = await page.evaluate(() => ({
    act: document.activeElement?.dataset?.errorAct || "",
    key: document.activeElement?.dataset?.sessionKey || "",
    timeText: document.querySelector('#live-error-panel .live-error-item[data-session-key="kimi:err-unassigned"] .live-error-time')?.textContent || "",
  }));
  assert.equal(errorFocus.act, "dismiss", `轮询重建后焦点仍在本条「知道了」按钮: ${JSON.stringify(errorFocus)}`);
  assert.equal(errorFocus.key, "kimi:err-unassigned", `焦点对应会话未漂移: ${JSON.stringify(errorFocus)}`);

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

  // 9) 0.9.59 用户手动中断（hasFailure=false）不冒充红报错，真报错与字段缺失保守显示；元数据补齐后动态切换
  const now9 = Date.now();
  const liveInt = [
    { key: "s-int", title: "被手动中断的会话", status: "error", updatedAt: now9 - 30000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-real", title: "真实报错会话", status: "error", updatedAt: now9 - 40000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-unk", title: "字段未知报错会话", status: "error", updatedAt: now9 - 50000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const boardInt = structuredClone(baseBoard);
  boardInt.sessionMeta = {
    "s-int": { hasFailure: false, failedAt: 0, failureText: "", archived: false, workdirShort: "repo-int" },
    "s-real": { hasFailure: true, failedAt: now9 - 40000, failureText: "真实 500 服务错误", archived: false, workdirShort: "repo-r" },
    "s-unk": { failedAt: now9 - 50000, failureText: "未知来源失败", archived: false, workdirShort: "repo-u" },
  };
  await mount({}, boardInt, liveInt, 360, true, 2, 0);
  await page.waitForFunction(() => {
    const s = document.querySelector("#bot-summary")?.textContent || "";
    return s.includes("报错 2") && !s.includes("报错 3") && document.querySelectorAll("#live-error-panel .live-error-item").length === 2;
  }, undefined, { timeout: 6000 });
  const intCheck = await page.evaluate(() => {
    const row = document.querySelector('.run-sessions-row[data-session-key="s-int"]');
    const st = row?.querySelector(".run-status");
    const panelKeys = [...document.querySelectorAll("#live-error-panel .live-error-item")].map((el) => el.dataset.sessionKey);
    return {
      summary: document.querySelector("#bot-summary").textContent,
      panelKeys,
      intLabel: st?.textContent?.trim() || "",
      intIsRedError: st?.classList.contains("error") || false,
      devPillText: document.querySelector('.bot-card[data-bot-id="dev"] .run-pill .run-label')?.textContent || "",
    };
  });
  assert.ok(intCheck.panelKeys.includes("s-real") && intCheck.panelKeys.includes("s-unk") && !intCheck.panelKeys.includes("s-int"), JSON.stringify(intCheck.panelKeys));
  assert.equal(intCheck.intLabel, "已中断");
  assert.equal(intCheck.intIsRedError, false, "中断会话状态标签不标红报错");
  assert.ok(intCheck.devPillText.includes("报错 2") && !intCheck.devPillText.includes("报错 3"), `卡片 pill 与顶部同口径: ${intCheck.devPillText}`);

  // 下轮 board 数据补齐 hasFailure=true 后按真实报错处理（重挂载模拟下轮 board 到达）
  const boardInt2 = structuredClone(boardInt);
  boardInt2.sessionMeta["s-int"] = { hasFailure: true, failedAt: Date.now() - 10000, failureText: "确认的真实错误", archived: false };
  await mount({}, boardInt2, liveInt, 360, true, 3, 0);
  await page.waitForFunction(() => (document.querySelector("#bot-summary")?.textContent || "").includes("报错 3") && document.querySelectorAll("#live-error-panel .live-error-item").length === 3, undefined, { timeout: 5000 });
}
