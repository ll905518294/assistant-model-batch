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
    pluginVersion: "0.9.30",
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
      storage: { get: async () => null, set: async () => true, watch: () => {} },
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
    barHeights: [...new Set([...document.querySelectorAll("#session-tools-bar button")].map((b) => Math.round(b.getBoundingClientRect().height)))],
    barOverflow: document.querySelector("#session-tools-bar").scrollWidth - document.querySelector("#session-tools-bar").clientWidth,
    docSW: document.documentElement.scrollWidth,
  }));
  assert.equal(initial.runRowVisible, true);
  assert.equal(initial.doneTodayVisible, false);
  assert.equal(initial.archVisible, false);
  assert.equal(initial.dotPresent, true, "initial unread dot visible");
  assert.deepEqual(initial.barHeights, [22], "session-tools-bar buttons uniform 22px");
  assert.ok(initial.barOverflow <= 1, `session-tools-bar overflow: ${initial.barOverflow}`);
  assert.ok(initial.docSW <= 360, `doc overflow: ${initial.docSW}`);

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
      buttonsInside: card ? card.querySelectorAll("button").length : -1,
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
  assert.ok(detail.buttonsInside === 0, "detail card is pure info without nested outer buttons");
  for (const expectText of ["助手事项", "6 轮", "mira", "feat/a", "自有账号", "1.23 额度", "125K", "18 次", "Mira Bot", "已完成初稿"]) {
    assert.ok(detail.text.includes(expectText), `detail missing "${expectText}" in: ${detail.text}`);
  }
  assert.ok(detail.hasOwnTitle);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "session-detail-360.png") });
  }

  // 1) 标为未读 / 已读 + 圆点同步
  await page.click(`${runRowSel("s-run")} .unread-toggle`);
  await page.waitForFunction((sel) => !document.querySelector(`${sel} .run-unread-dot`), runRowSel("s-run"));
  await new Promise((r) => setTimeout(r, 4300));
  assert.equal(await page.evaluate((sel) => Boolean(document.querySelector(`${sel} .run-unread-dot`)), runRowSel("s-run")), false, "marked read stays read after poll");
  await page.click(`${runRowSel("s-run")} .unread-toggle`);
  await page.waitForFunction((sel) => Boolean(document.querySelector(`${sel} .run-unread-dot`)), runRowSel("s-run"));
  const markCalls = await page.evaluate(() => window.testCalls.filter((c) => c.tool === "mark_session").map((c) => c.args));
  assert.deepEqual(markCalls, [{ sessionKey: "s-run", unread: false }, { sessionKey: "s-run", unread: true }]);

  // 2) 归档 + 含已归档 开关
  await page.click(`${runRowSel("s-run")} .archive-toggle`);
  await page.waitForFunction((sel) => !document.querySelector(sel), runRowSel("s-run"));
  await page.click("#include-archived-btn");
  await page.waitForSelector(`${runRowSel("s-run")}`);
  assert.equal(await page.evaluate(() => document.querySelector("#include-archived-btn").getAttribute("aria-pressed")), "true");
  assert.equal(await page.evaluate((sel) => document.querySelector(`${sel} .archive-toggle`).classList.contains("active"), runRowSel("s-run")), true);
  await page.click(`${runRowSel("s-run")} .archive-toggle`);
  await page.waitForFunction(() => !document.querySelector('.run-sessions-row[data-session-key="s-run"] .archive-toggle.active'));
  await page.click("#include-archived-btn");
  await page.waitForSelector(`${runRowSel("s-run")}`);
  assert.equal(await page.evaluate(() => document.querySelector("#include-archived-btn").getAttribute("aria-pressed")), "false");
  const archCalls = await page.evaluate(() => window.testCalls.filter((c) => c.tool === "archive_session").map((c) => c.args));
  assert.deepEqual(archCalls, [{ sessionKey: "s-run", archived: true }, { sessionKey: "s-run", archived: false }]);

  // 4a) 今天 时间档：显示今天已完成的会话（标 已完成），切回活跃隐藏
  await page.click("#range-today");
  await page.waitForSelector(`${runRowSel("s-today-done")}`);
  const todayInfo = await page.evaluate((sel) => ({
    status: document.querySelector(sel + " .run-status")?.textContent || "",
    activePressed: document.querySelector("#range-today").getAttribute("aria-pressed"),
    archShown: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-arch"]')),
    unarchivedShown: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-today-done"]')),
  }), runRowSel("s-today-done"));
  assert.equal(todayInfo.status, "已完成");
  assert.equal(todayInfo.activePressed, "true");
  assert.equal(todayInfo.archShown, false, "archived hidden when 含已归档 off");
  assert.equal(todayInfo.unarchivedShown, true);

  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "session-today-360.png") });

  await page.click("#range-active");
  await page.waitForFunction((sel) => !document.querySelector(sel), runRowSel("s-today-done"));

  // 4b) 全部收起 + 轮询不会重新自动展开，手动点 pill 恢复
  await page.click("#collapse-all-btn");
  assert.equal(await page.evaluate(() => document.querySelectorAll(".run-sessions, .attention-panel").length), 0, "collapse-all closes panels immediately");
  await new Promise((r) => setTimeout(r, 4500));
  assert.equal(await page.evaluate(() => document.querySelectorAll(".run-sessions, .attention-panel").length), 0, "poll must NOT re-expand after 全部收起");
  await page.click('.bot-card[data-bot-id="dev"] .run-pill');
  await page.waitForFunction(() => Boolean(document.querySelector('.run-sessions-row[data-session-key="s-run"]')));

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

  console.log("session tools browser test passed");
}
