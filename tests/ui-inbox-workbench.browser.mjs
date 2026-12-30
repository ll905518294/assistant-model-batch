import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { readFile } from "node:fs/promises";

export async function runInboxWorkbenchBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "ib-snap-1",
    pluginVersion: "0.9.23",
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
      { id: "idle", name: "空闲助手", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-idle", face: "cat" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: {
      codex: {
        models: [{ id: "m1" }],
        routeByModel: { m1: "direct" },
        effort: [{ id: "high", label: "high" }],
        effortByModel: { m1: [{ id: "high", label: "high" }] },
      },
    },
    sessions: [
      { sessionKey: "s-run", botId: "dev", title: "整合收件箱能力优化工作台", model: "m1", status: "running", updatedAt: now - 20000 },
      { sessionKey: "s-lookup", botId: "dev", title: "查询 Sigma Agent 密钥用量", model: "m1", status: "running", updatedAt: now - 60000 },
    ],
  };
  const live = [
    { key: "s-run", title: "整合收件箱能力优化工作台", status: "running", activity: "command", updatedAt: now - 20000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-lookup", title: "查询 Sigma Agent 密钥用量", status: "running", activity: "thinking", updatedAt: now - 60000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const replyItem = {
    id: "tr_reply",
    title: "等你回复：选择模型方案",
    summary: "方案 A 还是方案 B？倾向方案 B，改动更小。",
    lineSummary: "方案 A 还是方案 B？倾向方案 B，改动更小。",
    whoUid: "ai-dev",
    whoName: "产品研发",
    sessionKey: "s-run",
    room: "room-dev",
    seq: 501,
    bucket: "must_decide",
    waitState: "asking",
    priority: 2,
    isAction: true,
    canReplyInline: true,
    updatedAt: now - 5000,
    badge: { kind: "item", text: "T-57", no: 57, room: "room-dev", seq: 101 },
    actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    suggestedReplies: [{ id: "sg1", label: "方案 B", text: "请按方案 B 继续" }],
  };
  const fyiItem = {
    id: "tr_fyi",
    title: "今日构建已完成",
    summary: "构建产物已就绪，全量 58 项测试通过，可以直接归档。",
    lineSummary: "构建产物已就绪，全量 58 项测试通过，可以直接归档。",
    whoUid: "ai-dev",
    whoName: "产品研发",
    sessionKey: "s-lookup",
    room: "room-dev",
    seq: 502,
    bucket: "fyi",
    waitState: "done",
    priority: 3,
    isAction: false,
    updatedAt: now - 9000,
    badge: { kind: "task", text: "#1930", room: "room-dev", seq: 1930 },
    actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
  };
  const board = {
    ok: true,
    items: [replyItem, fyiItem],
    kept: [{ id: "tr_kept", title: "下周复盘一下预设规则", lineSummary: "延后事项摘要：复盘默认规则是否合适", room: "room-dev", thread: 1800, snoozeUntil: now + 3600_000 }],
    recent: [{ id: "tr_done", title: "已完成模型同步", lineSummary: "已完成 5 个会话的模型对齐", actedLabel: "知道了", actedAt: now - 60000, badge: { kind: "item", text: "T-55", no: 55, room: "room-dev", seq: 1500 } }],
    p0: { id: "tr_p0_demo", title: "额度即将耗尽示例横幅", lineSummary: "示例紧急事项", room: "room-dev", seq: 601 },
    boardLead: "有 1 件等你拍板",
    counts: { total: 2, action: 1, fyi: 1, snoozed: 1, recentToday: 1 },
    badgesBySession: {
      "s-run": { kind: "item", text: "T-57", no: 57, room: "room-dev", seq: 101 },
      "s-lookup": { kind: "task", text: "#1930", room: "room-dev", seq: 1930 },
    },
    tasksBySession: {
      "s-lookup": { room: "room-dev", thread: 1930, seq: 1931, state: "queued", note: "排队中", itemNo: 0 },
    },
    progressBySession: {
      "s-run": { state: "running", stage: "running", doing: "执行命令 · npm test", planShort: "2/5 步", planFull: "第 2/5 步：跑测试" },
      "s-lookup": { state: "queued", stage: "queued", doing: "排队等待执行，前面还有 1 个任务", planShort: "", planFull: "" },
    },
    targets: {
      "s-run": { room: "room-dev", seq: 1766 },
      "s-lookup": { room: "room-dev", seq: 1930 },
    },
  };

  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {},
      board: ${JSON.stringify(board)},
      removed: {},
      snapshot: ${JSON.stringify(snapshot)},
      live: ${JSON.stringify(live)},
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
        openSession: async (key) => { window.testCalls.push({ tool: "openSession", key }); },
      },
      sessions: {
        watch: () => {},
        avatar: async () => null,
        list: async () => ({ ok: true, data: { sessions: window.testState.live } }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testCalls.push({ service, tool, args });
          const st = window.testState;
          if (tool === "get_snapshot") return structuredClone(st.snapshot);
          if (tool === "get_inbox_board") return structuredClone(st.board);
          if (tool === "get_attention") return { ok: true, items: structuredClone(st.board.items), total: st.board.items.length };
          if (tool === "act_inbox") {
            if (args.action === "pin") {
              const item = st.board.items.find((entry) => entry.id === args.id);
              if (item) item.pinned = args.pinned !== false;
              return { ok: true, message: item?.pinned ? "已置顶" : "已取消置顶" };
            }
            if (args.action === "snooze") {
              const item = st.board.items.find((entry) => entry.id === args.id);
              if (item) {
                st.removed[item.id] = item;
                st.board.items = st.board.items.filter((entry) => entry.id !== item.id);
              }
              return { ok: true, message: "已延后 · 明早 09:00 回来" };
            }
            if (args.action === "reopen" || args.action === "reopen_many") {
              const ids = args.action === "reopen" ? [args.id] : args.ids;
              const list = ids.map((id) => st.removed[id]).filter(Boolean);
              for (const id of ids) {
                delete st.removed[id];
                st.board.recent = st.board.recent.filter((row) => row.id !== id);
                st.board.kept = st.board.kept.filter((row) => row.id !== id);
              }
              if (list.length) st.board.items = [...list, ...st.board.items.filter((entry) => !list.some((l) => l.id === entry.id))];
              return { ok: true, message: "已捞回" };
            }
            if (args.action === "ack_many") {
              const ids = args.ids.filter((id) => st.board.items.some((entry) => entry.id === id && entry.bucket === "fyi"));
              for (const id of ids) {
                const item = st.board.items.find((entry) => entry.id === id);
                st.removed[id] = item;
              }
              st.board.items = st.board.items.filter((entry) => !ids.includes(entry.id));
              return { ok: true, ids, message: "已知道了 " + ids.length + " 项" };
            }
          }
          if (tool === "open_chat") return { ok: true };
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          return { ok: true };
        },
      },
    };
  `;

  await page.goto("about:blank");
  const injected = `<script>window.__initialStorage = {};</script>`;
  let pageHtml = html.replace("<script>", `${injected}<script>${mock}</script><script>`);
  pageHtml = pageHtml.replace("storage: {},", "storage: { ...window.__initialStorage },");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: pageHtml,
  });

  await page.waitForFunction(
    () => document.querySelectorAll(".run-sessions-row").length === 2
      && document.querySelectorAll(".attention-row").length === 2,
    undefined,
    { timeout: 5000 },
  );

  const twoLine = await page.evaluate(() => {
    const runRow = (key) => document.querySelector(`.run-sessions-row[data-session-key="${key}"]`);
    const sRun = runRow("s-run");
    const sLookup = runRow("s-lookup");
    const trReply = document.querySelector('.attention-row[data-attention-id="tr_reply"]');
    const trFyi = document.querySelector('.attention-row[data-attention-id="tr_fyi"]');
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
    };
    return {
      sRunDoing: sRun.querySelector(".run-doing")?.textContent || "",
      sRunPlan: sRun.querySelector(".run-plan-chip")?.textContent || "",
      sRunPlanTitle: sRun.querySelector(".run-plan-chip")?.title || "",
      sRunBadge: sRun.querySelector(".row-ref")?.textContent || "",
      lookupBadge: sLookup.querySelector(".row-ref")?.textContent || "",
      lookupStatus: sLookup.querySelector(".run-status")?.textContent || "",
      lookupDoing: sLookup.querySelector(".run-doing")?.textContent || "",
      runTitleLefts: [sRun, sLookup].map((r) => rect(r.querySelector(".run-sessions-title")).left),
      refWidths: [sRun, sLookup].map((r) => rect(r.querySelector(".row-ref")).width),
      attTitleLeft: rect(trReply.querySelector(".attention-title")).left,
      runTitleLeft: rect(sRun.querySelector(".run-sessions-title")).left,
      attDoing: trReply.querySelector(".attention-doing")?.textContent || "",
      attState: trReply.querySelector(".attention-state")?.textContent || "",
      fyiDoing: trFyi.querySelector(".attention-doing")?.textContent || "",
      p0Visible: !document.querySelector("#inbox-p0-banner").hidden,
    };
  });

  assert.equal(twoLine.sRunDoing, "npm test");
  assert.equal(twoLine.sRunPlan, "2/5 步");
  assert.equal(twoLine.sRunPlanTitle, "第 2/5 步：跑测试");
  assert.equal(twoLine.sRunBadge, "T-57");
  assert.equal(twoLine.lookupBadge, "#1930");
  assert.equal(twoLine.lookupStatus, "排队中");
  assert.ok(twoLine.lookupDoing.includes("前面还有 1 个任务"));
  assert.ok(Math.abs(twoLine.runTitleLefts[0] - twoLine.runTitleLefts[1]) < 0.5, JSON.stringify(twoLine.runTitleLefts));
  assert.ok(Math.abs(twoLine.refWidths[0] - twoLine.refWidths[1]) < 0.5);
  assert.ok(Math.abs(twoLine.attTitleLeft - twoLine.runTitleLeft) < 1.5, `cross-panel title left diff: ${twoLine.attTitleLeft} vs ${twoLine.runTitleLeft}`);
  assert.equal(twoLine.attDoing, "方案 A 还是方案 B？倾向方案 B，改动更小。");
  assert.equal(twoLine.attState, "等你回复");
  assert.ok(twoLine.fyiDoing.includes("构建产物已就绪"));
  assert.equal(twoLine.p0Visible, true);

  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((resolve) => setTimeout(resolve, 200));
  const mobile = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    rows: [...document.querySelectorAll(".run-sessions-row")].map((row) => {
      const title = row.querySelector(".run-sessions-title").getBoundingClientRect();
      const meta = row.querySelector(".run-sessions-meta").getBoundingClientRect();
      const actions = row.querySelector(".run-actions").getBoundingClientRect();
      return {
        overflow: row.scrollWidth - row.clientWidth,
        metaBelowTitle: meta.top >= title.bottom - 1.5,
        noOverlap: title.right <= actions.left + 1,
      };
    }),
  }));
  const ackBtnRect = await page.evaluate(() => {
    const b = document.querySelector("#inbox-ack-all-btn");
    const bar = document.querySelector("#inbox-view-bar");
    if (!b || b.hidden || !bar) return null;
    const r = b.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    return { right: r.right, barRight: br.right, barScrollW: bar.scrollWidth, barClientW: bar.clientWidth, scrollAreaSw: document.querySelector(".bot-pane .scroll-area").scrollWidth, scrollAreaCw: document.querySelector(".bot-pane .scroll-area").clientWidth };
  });
  assert.ok(ackBtnRect && ackBtnRect.right <= ackBtnRect.barRight + 0.5 && ackBtnRect.barScrollW <= ackBtnRect.barClientW + 1, `ack-all button clipped: ${JSON.stringify(ackBtnRect)}`);
  assert.ok(ackBtnRect.scrollAreaSw <= ackBtnRect.scrollAreaCw + 1, `scroll-area x overflow: ${JSON.stringify(ackBtnRect)}`);
  assert.ok(mobile.pageWidth <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.rows.every((r) => r.overflow <= 1 && r.metaBelowTitle && r.noOverlap), JSON.stringify(mobile));

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "inbox-all-390.png") });
  }

  await page.click('[data-inbox-view="action"]');
  const actionView = await page.evaluate(() => ({
    active: document.querySelector('[data-inbox-view="action"]').getAttribute("aria-pressed"),
    runPanels: document.querySelectorAll(".run-sessions").length,
    attIds: [...document.querySelectorAll(".attention-row")].map((n) => n.dataset.attentionId),
  }));
  assert.equal(actionView.active, "true");
  assert.equal(actionView.runPanels, 0);
  assert.deepEqual(actionView.attIds, ["tr_reply"]);

  await page.click('[data-inbox-view="running"]');
  const runningView = await page.evaluate(() => ({
    runRows: document.querySelectorAll(".run-sessions-row").length,
    attRows: document.querySelectorAll(".attention-row").length,
  }));
  assert.equal(runningView.runRows, 2);
  assert.equal(runningView.attRows, 0);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "inbox-running-390.png") });

  await page.click('[data-inbox-view="snoozed"]');
  await page.waitForFunction(() => !document.querySelector("#inbox-kept-panel").hidden);
  assert.ok((await page.evaluate(() => document.querySelector("#inbox-kept-list").textContent)).includes("下周复盘一下预设规则"));
  await page.click('#inbox-kept-list .attention-btn');
  await page.waitForFunction(() => document.querySelectorAll("#inbox-kept-list .inbox-sub-row").length === 0);
  const reopenCalls = await page.evaluate(() =>
    window.testCalls.filter((c) => c.tool === "act_inbox" && c.args.action === "reopen").map((c) => c.args.id),
  );
  assert.ok(reopenCalls.includes("tr_kept"));

  await page.click('[data-inbox-view="recent"]');
  await page.waitForFunction(() => !document.querySelector("#inbox-recent-panel").hidden);
  assert.ok((await page.evaluate(() => document.querySelector("#inbox-recent-list").textContent)).includes("已完成模型同步"));
  await page.click('#inbox-recent-list .attention-btn');
  await page.waitForFunction(() => document.querySelectorAll("#inbox-recent-list .inbox-sub-row").length === 0);

  await page.click('[data-inbox-view="all"]');
  await page.waitForFunction(() => document.querySelectorAll(".attention-row").length >= 2);

  await page.click('.attention-row[data-attention-id="tr_reply"] [data-inbox-icon-act="pin"]');
  await page.waitForFunction(() =>
    document.querySelector('.attention-row[data-attention-id="tr_reply"] [data-inbox-icon-act="pin"]')?.classList.contains("active"),
  );

  await page.click('.attention-row[data-attention-id="tr_reply"] [data-inbox-icon-act="snooze"]');
  await page.waitForSelector('.inbox-snooze-menu [data-snooze-preset="tomorrow"]');
  await page.click('.inbox-snooze-menu [data-snooze-preset="tomorrow"]');
  await page.waitForFunction(() => !document.querySelector("#inbox-undo-bar").hidden);
  assert.equal(
    await page.evaluate(() => Boolean(document.querySelector('.attention-row[data-attention-id="tr_reply"]'))),
    false,
  );
  const snoozeArg = await page.evaluate(() =>
    window.testCalls.filter((c) => c.tool === "act_inbox" && c.args.action === "snooze").at(-1).args,
  );
  assert.deepEqual(snoozeArg, { action: "snooze", id: "tr_reply", preset: "tomorrow" });

  await page.click("#inbox-undo-btn");
  await page.waitForFunction(() => Boolean(document.querySelector('.attention-row[data-attention-id="tr_reply"]')));
  assert.equal(
    await page.evaluate(() => !document.querySelector("#inbox-undo-bar").hidden),
    false,
  );

  await page.click("#inbox-ack-all-btn");
  await page.waitForFunction(() => !document.querySelector('.attention-row[data-attention-id="tr_fyi"]'));
  const ackArg = await page.evaluate(() =>
    window.testCalls.filter((c) => c.tool === "act_inbox" && c.args.action === "ack_many").at(-1).args,
  );
  assert.deepEqual(ackArg, { action: "ack_many", ids: ["tr_fyi"] });
  await page.click("#inbox-undo-btn");
  await page.waitForFunction(() => Boolean(document.querySelector('.attention-row[data-attention-id="tr_fyi"]')));

  await page.click('.run-sessions-row[data-session-key="s-lookup"] .row-ref[data-ref-kind="task"]');
  await page.waitForFunction(() =>
    window.testCalls.some((c) => c.tool === "open_chat" && c.args.seq === 1930),
  );
  assert.ok(await page.evaluate(() => Boolean(document.querySelector("#bot-list")) && !document.querySelector("#bot-list").hidden));

  await page.click("#guide-toggle");
  await page.waitForFunction(() => !document.querySelector("#guide-overlay").hidden);
  const guideInit = await page.evaluate(() => ({
    conceptsHidden: document.querySelector("#guide-panel-concepts").hidden,
    usageHidden: document.querySelector("#guide-panel-usage").hidden,
    svgCount: document.querySelectorAll("#guide-panel-concepts svg").length,
    text: document.querySelector("#guide-panel-concepts").textContent,
    panelOverflow: document.querySelector("#guide-panel-concepts").scrollWidth - document.querySelector("#guide-panel-concepts").clientWidth,
    svgBoxHeight: document.querySelector("#guide-panel-concepts .concept-svg-box")?.getBoundingClientRect().height || 0,
  }));
  assert.ok(guideInit.panelOverflow <= 1, `guide panel x overflow: ${guideInit.panelOverflow}`);
  assert.ok(guideInit.svgBoxHeight >= 150, `svg box squeezed: ${guideInit.svgBoxHeight}`);
  assert.equal(guideInit.conceptsHidden, false);
  assert.equal(guideInit.usageHidden, true);
  assert.ok(guideInit.svgCount >= 2);
  assert.ok(guideInit.text.includes("任务 #1930") || guideInit.text.includes("#1930"));
  assert.ok(guideInit.text.includes("T-57"));
  if (screenshotDir) {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 520, height: 900, deviceScaleFactor: 1, mobile: false });
    await new Promise((resolve) => setTimeout(resolve, 150));
    await page.screenshot({ path: path.join(screenshotDir, "guide-concepts-520.png") });
  }
  await page.click("#guide-tab-usage");
  assert.equal(await page.evaluate(() => document.querySelector("#guide-panel-usage").hidden), false);
  assert.equal(await page.evaluate(() => document.querySelector("#guide-panel-concepts").hidden), true);
  await page.click("#guide-tab-concepts");
  assert.equal(await page.evaluate(() => document.querySelector("#guide-panel-concepts").hidden), false);

  console.log("inbox workbench browser test passed");
}
