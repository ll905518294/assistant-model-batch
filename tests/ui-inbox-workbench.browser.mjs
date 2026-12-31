import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runInboxWorkbenchBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "ib-snap-1",
    pluginVersion: "0.9.29",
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
    { key: "s-run", title: "整合收件箱能力优化工作台", status: "running", activity: "command", updatedAt: now - 20000, model: "m1", taskRecord: 1926, chatRoom: "room-dev", chatSeq: 1925, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-lookup", title: "↪ 查询 Sigma Agent 密钥用量", status: "running", activity: "thinking", updatedAt: now - 60000, model: "m1", taskRecord: 1930, chatRoom: "room-dev", chatSeq: 1930, assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const replyItem = {
    id: "tr_reply",
    title: "等你回复：选择模型方案",
    summary: "方案 A 还是方案 B？倾向方案 B，改动更小。",
    oneLineSummary: "方案 A 还是方案 B？倾向方案 B，改动更小。",
    whoUid: "ai-dev",
    whoName: "产品研发",
    sessionKey: "s-run",
    room: "room-dev",
    seq: 501,
    bucket: "must_decide",
    waitState: "asking",
    priority: 2,
    isAction: true,
    taskRecord: 1926,
    canReplyInline: true,
    updatedAt: now - 5000,
    actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    suggestedReplies: [{ id: "sg1", label: "方案 B", text: "请按方案 B 继续" }],
  };
  const fyiItem = {
    id: "tr_fyi",
    title: "今日构建已完成",
    summary: "构建产物已就绪，全量 58 项测试通过，可以直接归档。",
    oneLineSummary: "构建产物已就绪，全量 58 项测试通过，可以直接归档。",
    whoUid: "ai-dev",
    whoName: "产品研发",
    sessionKey: "s-lookup",
    room: "room-dev",
    seq: 502,
    bucket: "fyi",
    waitState: "done",
    priority: 3,
    isAction: false,
    taskRecord: 1930,
    updatedAt: now - 9000,
    actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
  };
  const board = {
    ok: true,
    items: [replyItem, fyiItem],
    kept: [{ id: "tr_kept", title: "下周复盘一下预设规则", lineSummary: "延后事项摘要：复盘默认规则是否合适", room: "room-dev", thread: 1800, snoozeUntil: now + 3600_000 }],
    recent: [{ id: "tr_done", title: "已完成模型同步", lineSummary: "已完成 5 个会话的模型对齐", actedLabel: "知道了", actedAt: now - 60000 }],
    p0: { id: "tr_p0_demo", title: "额度即将耗尽示例横幅", lineSummary: "示例紧急事项", room: "room-dev", seq: 601 },
    boardLead: "有 1 件等你拍板",
    supersededSessionKeys: [],
    sessionQueues: { "s-run": { count: 2, previews: ["排队甲", "排队乙"] } },
    counts: { total: 2, action: 1, fyi: 1, snoozed: 1, recentToday: 1 },
    progressBySession: {
      "s-run": { state: "running", stage: "running", doing: "执行命令 · npm test", planShort: "2/5 步", planFull: "第 2/5 步：跑测试", liveAt: 1798698000000, source: "chat-live" },
      "s-lookup": { state: "queued", stage: "queued", doing: "排队等待执行，前面还有 1 个任务", planShort: "", planFull: "" },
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
          if (tool === "get_attention") {
            return {
              ok: true,
              items: structuredClone(st.board.items),
              total: st.board.items.length,
              sessionQueues: {},
            };
          }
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
          if (tool === "reply_attention") {
            const found = st.board.items.find((entry) => entry.id === args.id);
            if (found) st.removed[found.id] = found;
            st.board.items = st.board.items.filter((entry) => entry.id !== args.id);
            return { ok: true, message: "已送达原话题" };
          }
          if (tool === "open_chat") return { ok: true };
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
          if (tool === "get_session_items") {
            return {
              ok: true,
              items: args.sessionKeys?.includes("s-run")
                ? { "s-run": { no: 57, title: "整合收件箱能力优化工作台", room: "room-dev", seq: 101 } }
                : {},
            };
          }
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
      && document.querySelectorAll(".attention-row").length === 2
      && Boolean(document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-item-chip')),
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
      sRunDoing: sRun.querySelector(".run-doing-text")?.textContent || "",
      sRunDoingTitle: sRun.querySelector(".run-doing-text")?.title || "",
      sRunPlan: sRun.querySelector(".run-plan-chip")?.textContent || "",
      sRunPlanTitle: sRun.querySelector(".run-plan-chip")?.title || "",
      sRunBadge: sRun.querySelector(".run-id-slot")?.textContent || "",
      sRunRef: sRun.querySelector(".run-id-slot")?.dataset.ref || "",
      barWidths: [sRun, sLookup].map((r) => Math.round(rect(r.querySelector(".run-id-slot")).width)),
      lookupBadge: sLookup.querySelector(".run-id-slot")?.textContent || "",
      lookupRef: sLookup.querySelector(".run-id-slot")?.dataset.ref || "",
      lookupStatus: sLookup.querySelector(".run-status")?.textContent || "",
      lookupDoing: sLookup.querySelector(".run-doing-text")?.textContent || "",
      runTitleLefts: [sRun, sLookup].map((r) => rect(r.querySelector(".run-sessions-title-text")).left),
      refLefts: [sRun, sLookup].map((r) => rect(r.querySelector(".run-id-slot")).left),
      attTitleLeft: rect(trReply.querySelector(".attention-title")).left,
      runTitleLeft: rect(sRun.querySelector(".run-sessions-title-text")).left,
      attDoing: trReply.querySelector(".attention-doing-text")?.textContent || "",
      fyiDoing: trFyi.querySelector(".attention-doing-text")?.textContent || "",
      p0Visible: !document.querySelector("#inbox-p0-banner").hidden,
    };
  });

  assert.equal(twoLine.sRunDoing, "执行命令 · npm test", "第二行原样显示桥接同源进展，不再剥掉前缀露出裸脚本");
  assert.ok(twoLine.sRunDoingTitle.includes("进展更新于") && twoLine.sRunDoingTitle.includes("第 2/5 步"), `doing title 带进展更新时间与计划: ${twoLine.sRunDoingTitle}`);
  assert.equal(twoLine.sRunPlan, "2/5 步");
  assert.equal(twoLine.sRunPlanTitle, "第 2/5 步：跑测试");
  assert.equal(twoLine.sRunBadge, "", "no number text shown in row bar");
  assert.equal(twoLine.sRunRef, "T-57");
  assert.equal(twoLine.lookupBadge, "");
  assert.equal(twoLine.lookupRef, "#1930");
  assert.deepEqual(twoLine.barWidths, [12, 12], `tree bar button width 12px (net layout 8px via margin): ${twoLine.barWidths}`);
  assert.equal(twoLine.lookupStatus, "排队中");
  assert.ok(twoLine.lookupDoing.includes("前面还有 1 个任务"));
  assert.ok(Math.abs(twoLine.refLefts[0] - twoLine.refLefts[1]) < 0.5, "run badges left aligned");
  assert.ok(Math.abs(twoLine.runTitleLefts[0] - twoLine.runTitleLefts[1]) < 0.5, `title lefts equal: ${twoLine.runTitleLefts}`);
  assert.ok(Math.abs(twoLine.attTitleLeft - twoLine.runTitleLeft) <= 2, `cross-panel title left diff: ${twoLine.attTitleLeft} vs ${twoLine.runTitleLeft}`);
  assert.ok(twoLine.attDoing.includes("方案 A 还是方案 B"));
  assert.ok(twoLine.fyiDoing.includes("构建产物已就绪"));
  assert.equal(twoLine.p0Visible, true);

  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((resolve) => setTimeout(resolve, 250));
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
    const bar = document.querySelector("#inbox-view-bar");
    const br = bar.getBoundingClientRect();
    return {
      barScrollW: bar.scrollWidth, barClientW: bar.clientWidth,
      chipCount: bar.querySelectorAll("[data-inbox-view]").length,
      allInsideBar: [...bar.querySelectorAll("[data-inbox-view]")].every((el) => el.getBoundingClientRect().right <= br.right + 1),
      ackInHeader: Boolean(document.querySelector(".pane-actions > #inbox-ack-all-btn")),
    };
  });
  assert.ok(ackBtnRect.barScrollW <= ackBtnRect.barClientW + 1 && ackBtnRect.allInsideBar && ackBtnRect.chipCount === 5 && ackBtnRect.ackInHeader, `merged filter group clean: ${JSON.stringify(ackBtnRect)}`);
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
  assert.deepEqual([...actionView.attIds].sort(), ["tr_fyi", "tr_reply"]);
  assert.equal(await page.evaluate(() => document.querySelector("#inbox-count-action")?.textContent), " 2");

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
  assert.equal(await page.evaluate(() => !document.querySelector("#inbox-undo-bar").hidden), false);

  await page.click("#inbox-ack-all-btn");
  await page.waitForFunction(() => !document.querySelector('.attention-row[data-attention-id="tr_fyi"]'));
  const ackArg = await page.evaluate(() =>
    window.testCalls.filter((c) => c.tool === "act_inbox" && c.args.action === "ack_many").at(-1).args,
  );
  assert.deepEqual(ackArg, { action: "ack_many", ids: ["tr_fyi"] });
  await page.click("#inbox-undo-btn");
  await page.waitForFunction(() => Boolean(document.querySelector('.attention-row[data-attention-id="tr_fyi"]')));

  const replySel = '.attention-row[data-attention-id="tr_reply"] .attention-reply-input';
  await page.evaluate((sel) => {
    const input = document.querySelector(sel);
    input.value = "按方案 B 继续";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, replySel);
  await page.click('.attention-row[data-attention-id="tr_reply"] .attention-reply-line .attention-btn.primary');
  await page.waitForFunction(() => !document.querySelector("#inbox-undo-bar").hidden);
  await page.click("#inbox-undo-btn");
  await page.waitForFunction(() => Boolean(document.querySelector('.attention-row[data-attention-id="tr_reply"]')));

  await page.click("#guide-toggle");
  await page.waitForFunction(() => !document.querySelector("#guide-overlay").hidden);
  const guideInit = await page.evaluate(() => ({
    conceptsHidden: document.querySelector("#guide-pane-concepts").hidden,
    modelHidden: document.querySelector("#guide-pane-model").hidden,
    hasCompareNote: document.querySelector("#guide-pane-concepts").textContent.includes("收件箱 vs Bot工作台"),
    panelOverflow: document.querySelector("#guide-pane-concepts").scrollWidth - document.querySelector("#guide-pane-concepts").clientWidth,
  }));
  assert.equal(guideInit.conceptsHidden, false);
  assert.equal(guideInit.modelHidden, true);
  assert.equal(guideInit.hasCompareNote, true);
  assert.ok(guideInit.panelOverflow <= 1, `guide panel x overflow: ${guideInit.panelOverflow}`);
  if (screenshotDir) {
    await page.evaluate(() => {
      const panel = document.querySelector("#guide-pane-concepts");
      const cards = panel.querySelectorAll(".concept-card");
      cards[cards.length - 1]?.scrollIntoView();
    });
    await new Promise((resolve) => setTimeout(resolve, 120));
    await page.screenshot({ path: path.join(screenshotDir, "guide-inbox-compare.png") });
  }
  await page.click("#guide-tab-model");
  assert.equal(await page.evaluate(() => document.querySelector("#guide-pane-model").hidden), false);
  assert.equal(await page.evaluate(() => document.querySelector("#guide-pane-concepts").hidden), true);

  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 844, deviceScaleFactor: 2, mobile: true });
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }, { name: "hover", value: "none" }] });
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: pageHtml,
  });
  await page.waitForFunction(
    () => document.querySelectorAll(".run-sessions-row").length === 2
      && document.querySelectorAll(".run-open-btn.chat-action").length >= 2,
    undefined,
    { timeout: 8000 },
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  const touch = await page.evaluate(() => {
    const rows = [...document.querySelectorAll(".run-sessions-row")];
    const heights = (els) => els.map((el) => Math.round(el.getBoundingClientRect().height));
    const replyLine = document.querySelector(".attention-reply-line");
    const inputRect = replyLine.querySelector(".attention-reply-input").getBoundingClientRect();
    const btnRect = replyLine.querySelector(".attention-btn.primary").getBoundingClientRect();
    return {
      coarse: matchMedia("(pointer: coarse)").matches,
      docSW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      iconHeights: heights([...document.querySelectorAll(".pane-actions button:not([hidden])")]),
      badgeSizes: rows.map((r) => {
        const b = r.querySelector(".run-id-slot").getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height) };
      }),
      runBtnHeights: [...new Set(heights(rows.flatMap((r) => [...r.querySelectorAll(".run-actions button")])))],
      titleInfo: rows.map((r) => ({
        text: r.querySelector(".run-sessions-title-text").textContent,
        w: r.querySelector(".run-sessions-title-text").getBoundingClientRect().width,
      })),
      queueInMeta: Boolean(document.querySelector(".run-sessions-meta .run-queue-chip")),
      toolbarSameRow: Math.abs(
        document.querySelector("#mode-switch").getBoundingClientRect().top
        - document.querySelector("#inbox-view-bar").getBoundingClientRect().top,
      ) <= 2,
      toolbarNoOverflow: document.querySelector(".list-toolbar").scrollWidth <= document.querySelector(".list-toolbar").clientWidth + 1,
      replySameRow: Math.abs(inputRect.top - btnRect.top) <= 2,
      replyBtnHeight: Math.round(btnRect.height),
      iconBorderWidths: [...new Set([...document.querySelectorAll(".pane-actions button:not([hidden])")].map((el) => getComputedStyle(el).borderTopWidth))],
    };
  });
  assert.equal(touch.coarse, true);
  assert.ok(touch.docSW <= touch.innerW, JSON.stringify(touch));
  assert.ok(touch.iconHeights.length >= 4 && touch.iconHeights.length <= 5 && touch.iconHeights.every((h) => Math.abs(h - touch.iconHeights[0]) <= 1 && h <= 32), `icon heights not uniform: ${JSON.stringify(touch.iconHeights)}`);
  assert.ok(touch.badgeSizes.every((b) => b.w === 12 && b.h <= 20), `badges stretched: ${JSON.stringify(touch.badgeSizes)}`);
  assert.ok(touch.runBtnHeights.every((h) => h <= 23), `run buttons too tall on touch: ${touch.runBtnHeights}`);
  assert.ok(touch.titleInfo.every((t) => !t.text.startsWith("↪") && t.w >= 70), `titles crushed: ${JSON.stringify(touch.titleInfo)}`);
  assert.equal(touch.queueInMeta, true);
  assert.equal(touch.toolbarSameRow, true);
  assert.equal(touch.toolbarNoOverflow, true);
  assert.equal(touch.replySameRow, true);
  assert.ok(touch.replyBtnHeight <= 27, `reply button tall: ${touch.replyBtnHeight}`);
  assert.deepEqual(touch.iconBorderWidths, ["1px"]);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "mobile-touch-360.png") });

  for (const coarse of [false, true]) {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse, maxTouchPoints: 5 });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }, { name: "hover", value: coarse ? "none" : "hover" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 900, deviceScaleFactor: 2, mobile: coarse });
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: pageHtml,
    });
    await page.waitForFunction(() => document.querySelectorAll(".attention-row").length >= 2, undefined, { timeout: 8000 });
    await page.click("#edit-mode-toggle");
    await page.waitForFunction(() => document.querySelectorAll(".combo-button").length >= 3, undefined, { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const frames = await page.evaluate(() => {
      const hs = (els) => els.map((el) => Math.round(el.getBoundingClientRect().height * 10) / 10);
      const spread = (arr) => (arr.length ? Math.max(...arr) - Math.min(...arr) : 0);
      const attL1 = [...document.querySelectorAll(".attention-row")].map((row) =>
        spread(hs([...row.querySelectorAll(".attention-row-top .id-chip-fixed, .attention-row-top .run-open-btn")])),
      );
      const attL2 = [...document.querySelectorAll(".attention-row")].map((row) =>
        spread(hs([...row.querySelectorAll(".attention-doing .attention-state, .attention-doing .attention-btn, .attention-doing .attention-icon-btn")])),
      );
      const runL1 = [...document.querySelectorAll(".run-sessions-row")].map((row) =>
        spread(hs([...row.querySelectorAll(".run-sessions-title .run-id-slot, .run-actions .run-open-btn")])),
      );
      const runL2 = [...document.querySelectorAll(".run-sessions-row")].map((row) =>
        spread(hs([...row.querySelectorAll(".run-sessions-meta .run-status, .run-sessions-meta .run-queue-chip")])),
      );
      const chipHs = hs([...document.querySelectorAll(".inbox-view-chip")]);
      const segHs = hs([...document.querySelectorAll(".list-toolbar .segmented-group button")]);
      const comboHs = hs([...document.querySelectorAll(".action-pane .combo-button")]);
      const bottomHs = hs([...document.querySelectorAll(".selection-actions button, #apply")]);
      const manageBtn = document.querySelector("#preset-manage-toggle");
      return {
        maxSpread: Math.max(...attL1, ...attL2, ...runL1, ...runL2, ...chipHs.map((v) => v - 24), ...segHs.map((v) => v - 24)),
        attL1, attL2, runL1, runL2, chipHs, segHs, comboHs, bottomHs,
        presetRadius: manageBtn ? getComputedStyle(manageBtn).borderRadius : "4px",
        comboHeight: comboHs[0] || 0,
        bottomHeight: bottomHs[0] || 0,
      };
    });
    assert.ok(Math.max(...frames.attL1) <= 0.5, `pointer=${coarse} attention line1 frame mismatch: ${JSON.stringify(frames)}`);
    assert.ok(Math.max(...frames.attL2) <= 0.5, `pointer=${coarse} attention line2 frame mismatch: ${JSON.stringify(frames)}`);
    assert.ok(Math.max(...frames.runL1) <= 0.5, `pointer=${coarse} run line1 frame mismatch: ${JSON.stringify(frames)}`);
    assert.ok(Math.max(...frames.runL2) <= 0.5, `pointer=${coarse} run line2 frame mismatch: ${JSON.stringify(frames)}`);
    assert.ok(Math.max(...frames.chipHs.map((v) => Math.abs(v - 24))) <= 0.5, `view chips mismatch: ${frames.chipHs}`);
    assert.ok(Math.max(...frames.segHs.map((v) => Math.abs(v - 24))) <= 0.5, `seg buttons mismatch: ${frames.segHs}`);
    assert.ok(Math.max(...frames.comboHs.map((v) => Math.abs(v - 32))) <= 0.5, `combo mismatch: ${frames.comboHs}`);
    assert.ok(Math.max(...frames.bottomHs.map((v) => Math.abs(v - 30))) <= 0.5, `bottom buttons mismatch: ${frames.bottomHs}`);
    assert.equal(frames.presetRadius, "4px");
    const leftAlign = await page.evaluate(() => [...document.querySelectorAll('.bot-card')].filter((c) => c.querySelector('.run-id-slot')).map((card) => {
      const avatarLeft = card.querySelector(':scope > .bot-avatar')?.getBoundingClientRect().left || 0;
      const badges = [...card.querySelectorAll('.run-id-slot')].filter((el) => getComputedStyle(el).visibility !== "hidden" || el.getBoundingClientRect().width > 1).map((el) => Math.abs(el.getBoundingClientRect().left - avatarLeft));
      return badges;
    }).flat());
    assert.ok(leftAlign.length > 0 && leftAlign.every((d) => d <= 1), `pointer=${coarse} left blank gutter still present: ${JSON.stringify(leftAlign)}`);
    if (screenshotDir && !coarse) await page.screenshot({ path: path.join(screenshotDir, "mobile-edit-uniform-360.png") });
  }

  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [] });
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  console.log("inbox workbench browser test passed");
}
