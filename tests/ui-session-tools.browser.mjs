import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runSessionToolsBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "st-snap-1",
    pluginVersion: "0.9.32",
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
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
    sessions: [],
  };
  const live = [
    { key: "s-run", title: "整合收件箱能力优化工作台", status: "running", activity: "command", updatedAt: now - 10000, model: "kimi/k3", taskRecord: 1926, assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const meta = {
    "s-run": { kindLabel: "助手事项", turns: 6, workdir: "X:\\repos\\mira", workdirShort: "mira", branch: "feat/a", model: "kimi/k3", createdAt: now - 60000, lastAt: now - 10000, runStartedAt: now - 20000, preview: "已完成初稿，正在跑详情测试", creatorLabel: "ll905518294", dispatcher: "ai-matrix", taskExecutor: "ai-dev", archived: false, forked: false, failureText: "" },
    "s-today-done": { kindLabel: "助手对话", turns: 3, workdir: "X:\\repos\\other", workdirShort: "other", branch: "main", model: "codex/m1", createdAt: now - 3600000, lastAt: now - 1800000, preview: "早上报告的结论已就绪", creatorLabel: "ll905518294", dispatcher: "", taskExecutor: "ai-dev", archived: false, forked: false, failureText: "" },
    "s-arch": { kindLabel: "定时", turns: 2, workdir: "X:\\repos\\cron", workdirShort: "cron", branch: "", model: "m1", createdAt: now - 5000000, lastAt: now - 3000000, preview: "定时巡检正常", creatorLabel: "ll905518294", dispatcher: "", taskExecutor: "ai-dev", archived: true, forked: false, failureText: "" },
  };
  const baseBoard = {
    ok: true,
    items: [{
      id: "tr_att", title: "待处理一条", summary: "等你确认", oneLineSummary: "等你确认", whoUid: "ai-dev",
      sessionKey: "s-run", room: "room-dev", seq: 701, taskRecord: 1926, bucket: "must_decide", waitState: "asking",
      canReplyInline: true, isAction: true, updatedAt: now - 1000, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
    }],
    kept: [], recent: [], p0: null, counts: { action: 1, fyi: 0, snoozed: 0 },
    sessionMeta: meta,
    costsBySession: {
      "s-run": { usd: 1.23, floor: false, tokens: 125000, calls: 18, own: 12, platform: 6, usdText: "1.23 额度", tokensText: "125K", sourceText: "自有账号 12 次 · 额度 6 次", hasOwnRoute: true },
    },
    progressBySession: {
      "s-run": { state: "running", stage: "running", doing: "正在执行详情测试", planShort: "3/6 步", planFull: "第 3/6 步：写详情" },
    },
    supersededSessionKeys: [],
  };
  const todaySessions = [
    { sessionKey: "s-run", title: "整合收件箱能力优化工作台", botKey: "dev", botUid: "ai-dev", model: "kimi/k3", status: "running", updatedAt: now - 10000, archived: false, taskRecord: 1926 },
    { sessionKey: "s-today-done", title: "今天早上跑完的日报生成任务", botKey: "dev", botUid: "ai-dev", model: "codex/m1", status: "completed", updatedAt: now - 1800000, archived: false, taskRecord: 1900 },
    { sessionKey: "s-arch", title: "已归档的旧定时任务", botKey: "dev", botUid: "ai-dev", model: "m1", status: "completed", updatedAt: now - 3000000, archived: true, taskRecord: 1888 },
  ];

  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {},
      unreadSet: new Set(["s-run"]),
      meta: ${JSON.stringify(meta)},
      today: ${JSON.stringify(todaySessions)},
      snapshot: ${JSON.stringify(snapshot)},
      live: ${JSON.stringify(live)},
      board: ${JSON.stringify(baseBoard)},
    };
    window.testState.board.sessionMeta = window.testState.meta;
    window.testState.board.todaySessions = window.testState.today;
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
      ui: { title: () => {}, toast: () => {}, openSession: async (key) => { window.testCalls.push({ tool: "openSession", key }); } },
      sessions: { watch: () => {}, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: window.testState.live } }) },
      service: {
        call: async (service, tool, args) => {
          const st = window.testState;
          window.testCalls.push({ tool, args });
          if (tool === "get_snapshot") return structuredClone(st.snapshot);
          if (tool === "get_inbox_board") {
            const b = structuredClone(st.board);
            b.unreadKeys = [...st.unreadSet];
            for (const [k, m] of Object.entries(b.sessionMeta)) m.unread = st.unreadSet.has(k);
            return b;
          }
          if (tool === "mark_session") {
            if (args.unread) st.unreadSet.add(args.sessionKey);
            else st.unreadSet.delete(args.sessionKey);
            return { ok: true, sessionKey: args.sessionKey, unread: args.unread, message: args.unread ? "已标为未读" : "已标为已读" };
          }
          if (tool === "archive_session") {
            if (st.meta[args.sessionKey]) st.meta[args.sessionKey].archived = args.archived;
            const t = st.today.find((row) => row.sessionKey === args.sessionKey);
            if (t) t.archived = args.archived;
            return { ok: true, sessionKey: args.sessionKey, archived: args.archived, message: args.archived ? "已归档会话" : "已取消归档" };
          }
          if (tool === "get_session_targets") return { ok: true, targets: { "s-run": { room: "room-dev", seq: 1926 } }, flows: {}, models: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "open_chat") return { ok: true };
          return { ok: true };
        },
      },
    };
  `;
  let pageHtml = html.replace("<script>", `<script>${mock}</script><script>`);
  const mount = async () => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: pageHtml,
    });
  };
  const runRowSel = (key) => `.run-sessions-row[data-session-key="${key}"]`;

  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 900, deviceScaleFactor: 2, mobile: false });
  await mount();
  await page.waitForFunction(
    () => document.querySelectorAll('.run-sessions-row[data-session-key="s-run"]').length === 1,
    undefined,
    { timeout: 8000 },
  );

  const initial = await page.evaluate(() => ({
    runRowVisible: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-run"]')),
    doneTodayVisible: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-today-done"]')),
    archVisible: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-arch"]')),
    dotPresent: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-unread-dot')),
    barRemoved: !document.querySelector("#session-tools-bar"),
    oldBtnsGone: !document.querySelector("#range-today, #range-active, #include-archived-btn"),
    collapseBtnGone: !document.querySelector("#collapse-all-btn"),
    headerBtnCount: document.querySelectorAll(".pane-actions button:not([hidden])").length,
    headerHeights: [".pane-actions #search-toggle", ".pane-actions #guide-toggle", ".pane-actions #refresh", ".pane-actions #sync-settings-toggle"].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().height)),
    rowTailClutterGone: !document.querySelector(".run-sessions-row .unread-toggle, .run-sessions-row .archive-toggle"),
    headerOverlap: (() => {
      const head = document.querySelector(".pane-heading").getBoundingClientRect();
      const actions = document.querySelector(".pane-actions").getBoundingClientRect();
      return head.right > actions.left + 0.5;
    })(),
    docSW: document.documentElement.scrollWidth,
  }));
  assert.equal(initial.runRowVisible, true);
  assert.equal(initial.doneTodayVisible, false, "today completed sessions never mixed into active view");
  assert.equal(initial.archVisible, false);
  assert.equal(initial.dotPresent, true, "initial unread dot visible");
  assert.equal(initial.barRemoved, true, "second toolbar row #session-tools-bar removed from main UI");
  assert.equal(initial.oldBtnsGone, true, "active/today/include-archived-btn old controls removed");
  assert.equal(initial.collapseBtnGone, true, "header collapse-all button removed to free title width");
  assert.equal(initial.headerBtnCount, 4, "header back to 4 icons");
  assert.deepEqual(initial.headerHeights, [28, 28, 28, 28], "all 4 header icon buttons uniform 28px on 360px narrow screen");
  assert.equal(initial.rowTailClutterGone, true, "unread/archive cryptic icons removed from session row tail");
  assert.equal(initial.headerOverlap, false, "5 header icons do not overlap title on 360px");
  assert.ok(initial.docSW <= 360, `doc overflow: ${initial.docSW}`);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "compact-toolbar-360.png") });
  }

  // 3) 详情就地展开 + 轮询后保持
  await page.click(`${runRowSel("s-run")} .detail-toggle`);
  await page.waitForSelector(`${runRowSel("s-run")} .run-detail-card`);
  await new Promise((r) => setTimeout(r, 4300));
  const detail = await page.evaluate((sel) => {
    const row = document.querySelector(sel);
    const card = row.querySelector(".run-detail-card");
    const txt = card?.textContent || "";
    return {
      count: row.querySelectorAll(".run-detail-card").length,
      text: txt,
      factBtns: card ? card.querySelectorAll(".detail-facts button, .detail-tags button").length : -1,
      footerBtnHeights: card ? [...card.querySelectorAll(".detail-footer-actions button")].map((b) => Math.round(b.getBoundingClientRect().height)) : [],
      expandedAttr: row.querySelector(".detail-toggle")?.getAttribute("aria-expanded"),
      hasOwnTitle: Boolean(card?.querySelector(".detail-tag.own")),
      factsHeightSpread: (() => {
        const h = [...(card?.querySelectorAll(".detail-fact") || [])].map((el) => el.getBoundingClientRect().height);
        return h.length ? Math.max(...h) - Math.min(...h) : 0;
      })(),
    };
  }, runRowSel("s-run"));
  assert.equal(detail.count, 1, "poll must not duplicate detail card");
  assert.equal(detail.expandedAttr, "true", "poll must keep detail open");
  assert.equal(detail.factBtns, 0, "detail facts stay pure info without buttons");
  assert.ok(detail.footerBtnHeights.length >= 2 && detail.footerBtnHeights.every((h) => h === 20), `detail footer text buttons 20px: ${JSON.stringify(detail.footerBtnHeights)}`);
  for (const expectText of ["助手事项", "6 轮", "mira", "feat/a", "自有账号", "1.23 额度", "125K", "18 次", "Mira Bot", "已完成初稿"]) {
    assert.ok(detail.text.includes(expectText), `detail missing "${expectText}" in: ${detail.text}`);
  }
  assert.ok(detail.hasOwnTitle);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "session-detail-360.png") });
  }

  // 1) 标为未读 / 已读 + 圆点同步（详情卡内中文文字按钮）
  await page.waitForSelector(`${runRowSel("s-run")} .detail-unread-btn`);
  await page.click(`${runRowSel("s-run")} .detail-unread-btn`);
  await page.waitForFunction((sel) => !document.querySelector(`${sel} .run-unread-dot`), runRowSel("s-run"));
  await new Promise((r) => setTimeout(r, 4300));
  assert.equal(await page.evaluate((sel) => Boolean(document.querySelector(`${sel} .run-unread-dot`)), runRowSel("s-run")), false, "marked read stays read after poll");
  await page.waitForSelector(`${runRowSel("s-run")} .detail-unread-btn`);
  await page.click(`${runRowSel("s-run")} .detail-unread-btn`);
  await page.waitForFunction((sel) => Boolean(document.querySelector(`${sel} .run-unread-dot`)), runRowSel("s-run"));
  const markCalls = await page.evaluate(() => window.testCalls.filter((c) => c.tool === "mark_session").map((c) => c.args));
  assert.deepEqual(markCalls, [{ sessionKey: "s-run", unread: false }, { sessionKey: "s-run", unread: true }]);

  // 2) 归档（详情卡文字按钮）+ 设置里的「显示已归档会话」开关（含持久化）
  await page.click(`${runRowSel("s-run")} .detail-archive-btn`);
  await page.waitForFunction((sel) => !document.querySelector(sel), runRowSel("s-run"));
  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#include-archived-toggle");
  await page.click("#include-archived-toggle");
  assert.equal(await page.evaluate(() => document.querySelector("#include-archived-toggle").getAttribute("aria-checked")), "true");
  await page.click("#sync-settings-close");
  await page.waitForSelector(`${runRowSel("s-run")}`);
  await page.evaluate((sel) => {
    if (!document.querySelector(`${sel} .detail-archive-btn`)) document.querySelector(`${sel} .detail-toggle`)?.click();
  }, runRowSel("s-run"));
  await page.waitForSelector(`${runRowSel("s-run")} .detail-archive-btn`);
  assert.equal(await page.evaluate((sel) => {
    const b = document.querySelector(`${sel} .detail-archive-btn`);
    return b.classList.contains("active") && b.textContent === "取消归档";
  }, runRowSel("s-run")), true);
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.include-archived.v1"]?.enabled === true);
  await page.click(`${runRowSel("s-run")} .detail-archive-btn`);
  await page.waitForFunction((sel) => {
    const b = document.querySelector(`${sel} .detail-archive-btn`);
    return b && !b.classList.contains("active");
  }, runRowSel("s-run"));
  await page.click("#sync-settings-toggle");
  await page.click("#include-archived-toggle");
  assert.equal(await page.evaluate(() => document.querySelector("#include-archived-toggle").getAttribute("aria-checked")), "false");
  await page.click("#sync-settings-close");
  await page.waitForSelector(`${runRowSel("s-run")}`);
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.include-archived.v1"]?.enabled === false);
  const archCalls = await page.evaluate(() => window.testCalls.filter((c) => c.tool === "archive_session").map((c) => c.args));
  assert.deepEqual(archCalls, [{ sessionKey: "s-run", archived: true }, { sessionKey: "s-run", archived: false }]);

  // 4a) 「今天」入口移除后：今天已完成的会话即使随 board 下发也不混入活跃卡片
  assert.equal(await page.evaluate(() => Boolean(document.querySelector('.run-sessions-row[data-session-key="s-today-done"]'))), false);

  // 统一外框高度最终复检（非 coarse 模式）
  const finalHeights = await page.evaluate((sel) => {
    const row = document.querySelector(sel);
    const h = (q) => Math.round(row.querySelector(q)?.getBoundingClientRect().height * 10) / 10;
    return {
      badge: h(".run-id-slot"),
      openBtns: [...row.querySelectorAll(".run-open-btn")].map((b) => Math.round(b.getBoundingClientRect().height)),
      status: h(".run-status"),
      icons: [...row.querySelectorAll(".run-icon-btn")].map((b) => Math.round(b.getBoundingClientRect().height)),
    };
  }, runRowSel("s-run"));
  assert.equal(finalHeights.badge, 20);
  assert.ok(finalHeights.openBtns.every((v) => v === 20));
  assert.equal(finalHeights.status, 20);
  assert.ok(finalHeights.icons.every((v) => v === 20));

  // 触屏 coarse 模式 360px 复检：5 个顶栏图标 32px 等高、无重叠无横向溢出，测完复位环境
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }] });
  await new Promise((r) => setTimeout(r, 200));
  const coarseHead = await page.evaluate(() => {
    const head = document.querySelector(".pane-heading").getBoundingClientRect();
    const actions = document.querySelector(".pane-actions").getBoundingClientRect();
    const hs = [...document.querySelectorAll(".pane-actions .icon-btn:not([hidden]), .pane-actions .guide-btn:not([hidden])")].map((b) => Math.round(b.getBoundingClientRect().height));
    return { overlap: head.right > actions.left + 0.5, hs, sw: document.documentElement.scrollWidth };
  });
  assert.equal(coarseHead.overlap, false, "coarse header title/icon no overlap");
  assert.equal([...new Set(coarseHead.hs)].length, 1, `coarse header buttons uniform height: ${coarseHead.hs}`);
  assert.ok(coarseHead.hs[0] >= 28 && coarseHead.hs[0] <= 32, `coarse header button height in 28..32: ${coarseHead.hs}`);
  assert.ok(coarseHead.sw <= 360, `coarse doc overflow: ${coarseHead.sw}`);
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });

  console.log("session tools browser test passed");
}
