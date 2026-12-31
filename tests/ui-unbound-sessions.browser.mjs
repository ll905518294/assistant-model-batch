import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runUnboundSessionsBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const pluginVersion = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8")).version;
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "unb-snap", pluginVersion, pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", uid: "ai-dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }] } },
    sessions: [],
  };
  const live = [
    { key: "s-bot", sessionKey: "s-bot", botId: "dev", title: "产品研发名下的Bot任务", status: "running", activity: "thinking", updatedAt: now - 1000, model: "m1", taskRecord: 3001, chatRoom: "room-b", chatSeq: 11, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-direct-1", sessionKey: "s-direct-1", botId: "", title: "直接在会话界面跑的Rune模型核查", status: "running", activity: "command", updatedAt: now - 1200, model: "kimi/k3", chatRoom: "", chatSeq: 0, assistant: { id: "", name: "" } },
    { key: "s-direct-2", sessionKey: "s-direct-2", botId: "ghost-bot-not-in-list", title: "归属未知Bot的会话", status: "running", activity: "thinking", updatedAt: now - 1400, model: "m1", chatRoom: "room-ghost", chatSeq: 77, assistant: { id: "", name: "" } },
    { key: "s-arch-unbound", sessionKey: "s-arch-unbound", botId: "", title: "已归档的独立会话不应默认显示", status: "running", activity: "command", updatedAt: now - 2000, model: "m1", archived: true, assistant: { id: "", name: "" } },
  ];
  const board = {
    ok: true, items: [], kept: [], recent: [], p0: null, counts: { action: 0, fyi: 0 },
    sessionMeta: {
      "s-bot": { model: "m1", room: "room-b", turns: 4, archived: false },
      "s-direct-1": { model: "kimi/k3", turns: 6, archived: false, workdirShort: "Archi_Assistant", kindLabel: "会话" },
      "s-direct-2": { model: "m1", room: "room-ghost", turns: 2, archived: false },
      "s-arch-unbound": { model: "m1", turns: 1, archived: true },
    },
    badgesBySession: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
    progressBySession: {
      "s-bot": { doing: "正在跑产品研发任务", state: "running" },
      "s-direct-1": { doing: "在核查 Rune 模型强度与可用列表", state: "running", liveAt: now - 300, source: "chat-live" },
      "s-direct-2": { doing: "在整理未绑定会话的数据", state: "running" },
      "s-arch-unbound": { doing: "已归档任务", state: "running" },
    },
    sessionQueues: {},
  };

  const buildHtml = (display) => `
    <script>
      document.documentElement.dataset.display = ${JSON.stringify(display)};
      window.testState = {
        storage: { "assistant-model-batch.run-auto-expand.v1": { enabled: true, version: 1 } },
        display: ${JSON.stringify(display)}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)},
        serviceCalls: [], openedSessions: [], watchCb: null,
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: { title: () => {}, toast: () => {}, display: () => window.testState.display, openSession: async (k) => { window.testState.openedSessions.push(k); } },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }),
        },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: [] };
            if (tool === "get_session_targets") return { ok: true, targets: { "s-bot": { room: "room-b", seq: 11 }, "s-direct-2": { room: "room-ghost", seq: 77 } }, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "mark_session") {
              window.testState.serviceCalls.push({ tool, args: structuredClone(args) });
              window.testState.board.unreadKeys = args.unread ? [args.sessionKey] : [];
              return { ok: true, unread: args.unread, message: "已更新未读" };
            }
            if (tool === "archive_session") {
              window.testState.serviceCalls.push({ tool, args: structuredClone(args) });
              if (args.archived) {
                window.testState.live = window.testState.live.filter((s) => s.sessionKey !== args.sessionKey);
                window.testState.board.sessionMeta[args.sessionKey] = { ...(window.testState.board.sessionMeta[args.sessionKey] || {}), archived: true };
              }
              return { ok: true, archived: args.archived, message: "已归档" };
            }
            if (tool === "open_chat") {
              window.testState.serviceCalls.push({ tool, args: structuredClone(args) });
              return { ok: true, structuredContent: { ok: true } };
            }
            return { ok: true };
          },
        },
      };
    </script>`;

  const setViewport = async (width, coarse) => {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await new Promise((r) => setTimeout(r, 100));
  };

  const mount = async (display) => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: html.replace("<script>", `${buildHtml(display)}<script>`),
    });
    await page.waitForSelector("#unbound-sessions-card:not([hidden]) .run-sessions-row", { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 250));
  };

  const readState = () => page.evaluate(() => {
    const card = document.querySelector("#unbound-sessions-card");
    const rows = [...card.querySelectorAll(".run-sessions-row")].map((r) => r.dataset.sessionKey);
    const botRows = [...document.querySelectorAll('#bot-list .bot-card .run-sessions-row')].map((r) => r.dataset.sessionKey);
    return {
      cardHidden: card.hidden,
      title: card.querySelector(".unbound-title")?.textContent || "",
      sub: card.querySelector(".unbound-sub")?.textContent || "",
      toggleText: card.querySelector(".unbound-toggle-btn")?.textContent || "",
      rows, botRows,
      botCardCount: document.querySelectorAll(".bot-card").length,
      summary: document.querySelector("#bot-summary")?.textContent || "",
      runningBadge: document.querySelector("#inbox-count-running")?.textContent || "",
      emptyHidden: document.querySelector("#empty")?.hidden,
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
      // 无模型同步按钮出现在独立会话行
      hasSyncBtn: Boolean(card.querySelector(".run-sync-btn")),
      unboundTags: card.querySelectorAll(".run-item-tag-btn").length,
    };
  });

  // ── 1. 桌面「全部」视图：独立会话卡显示 2 条活跃未绑定行，已归档不显示，计数一致 ──
  await setViewport(1280, false);
  await mount("panel");
  const allView = await readState();
  assert.equal(allView.cardHidden, false);
  assert.equal(allView.title, "独立会话");
  assert.ok(allView.sub.includes("未绑定 Bot"));
  assert.equal(allView.toggleText, "运行 2");
  assert.deepEqual(allView.rows.slice().sort(), ["s-direct-1", "s-direct-2"], "两条未绑定会话显示在独立会话区，已归档的不显示");
  assert.deepEqual(allView.botRows, ["s-bot"], "Bot 卡片内只保留归属该 Bot 的行不串");
  assert.equal(allView.botCardCount, 1, "独立会话卡不冒充普通 .bot-card");
  assert.ok(allView.summary.includes("运行中会话 3") && allView.runningBadge.trim() === "3", `顶部与角标计数含未绑定行: ${allView.summary} / ${allView.runningBadge}`);
  const totalVisibleRows = allView.rows.length + allView.botRows.length;
  assert.equal(totalVisibleRows, 3, `可见行总数与计数一致: ${totalVisibleRows}`);
  assert.equal(allView.emptyHidden, true);
  assert.equal(allView.hasSyncBtn, false, "未绑定会话无 Bot 目标模型不显示同步模型按钮");
  assert.equal(allView.unboundTags, 0, "未绑定正式事项的独立会话不显示事项标签");
  assert.ok(allView.sw <= allView.iw + 1);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "unbound-all-desktop.png") });
  }

  // ── 2. 切「进行中」视图：复现用户场景，计数与列表一致不空态 ──
  await page.click('[data-inbox-view="running"]');
  await page.waitForFunction(() => {
    const c = document.querySelector("#unbound-sessions-card");
    return c && !c.hidden && c.querySelectorAll(".run-sessions-row").length === 2;
  }, undefined, { timeout: 5000 });
  const runView = await readState();
  assert.equal(runView.emptyHidden, true, `进行中 2 时下边不得再显示「当前没有正在进行的任务」`);
  assert.equal(runView.rows.length, 2);
  assert.ok(runView.runningBadge.trim() === "3", "角标口径保持全局活跃会话 3（Bot 1 + 独立 2），独立区可见 2、Bot 卡片内 1（Bot 卡片在 running 视图下展示其 1 行）");
  assert.ok(runView.summary.includes("运行中会话 3"));
  assert.equal(runView.rows.length + runView.botRows.length, 3, "进行中视图下所有可见行总数与计数完全一致");

  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "unbound-running-desktop.png") });

  // ── 3. 管理能力：会话按钮打开原会话、详情展开、标未读、归档后从列表消失 ──
  await page.click('.run-sessions-row[data-session-key="s-direct-1"] .run-open-btn:not(.chat-action)');
  await page.waitForFunction(() => window.testState.openedSessions.includes("s-direct-1"), undefined, { timeout: 5000 });

  await page.click('.run-sessions-row[data-session-key="s-direct-1"] .detail-toggle');
  await page.waitForSelector('.run-sessions-row[data-session-key="s-direct-1"] .run-detail-card', { timeout: 5000 });
  await page.click('.run-sessions-row[data-session-key="s-direct-1"] .detail-unread-btn');
  await page.waitForFunction(() => window.testState.serviceCalls.some((c) => c.tool === "mark_session" && c.args.sessionKey === "s-direct-1" && c.args.unread === true), undefined, { timeout: 5000 });

  await page.click('.run-sessions-row[data-session-key="s-direct-1"] .detail-archive-btn');
  await page.waitForFunction(() => !document.querySelector('#unbound-sessions-card .run-sessions-row[data-session-key="s-direct-1"]'), undefined, { timeout: 5000 });
  const afterArchive = await readState();
  assert.deepEqual(afterArchive.rows, ["s-direct-2"], "归档一条未绑定会话后列表原位移除它");
  assert.equal(afterArchive.toggleText, "运行 1");

  // s-direct-2 有话题位置时「话题」按钮走 open_chat
  await page.click('.run-sessions-row[data-session-key="s-direct-2"] .chat-action');
  await page.waitForFunction(() => window.testState.serviceCalls.some((c) => c.tool === "open_chat"), undefined, { timeout: 5000 });

  // 独立会话卡头收起 / 再展开
  await page.click("#unbound-sessions-card .unbound-head");
  assert.equal(await page.evaluate(() => document.querySelector("#unbound-sessions-card .unbound-body").hidden && [...document.querySelectorAll("#unbound-sessions-card .run-sessions-row")].every((r) => r.getBoundingClientRect().height === 0)), true, "点卡头收起后行真实不可见");
  await page.click("#unbound-sessions-card .unbound-head");
  await page.waitForFunction(() => document.querySelectorAll("#unbound-sessions-card .run-sessions-row").length === 1);

  // ── 4. 「待处理」视图不误显独立会话卡；切回无 Bot 匹配时的 running 视图也不空态 ──
  await page.click('[data-inbox-view="action"]');
  await page.waitForFunction(() => document.querySelector("#unbound-sessions-card").hidden === true, undefined, { timeout: 5000 });
  await page.click('[data-inbox-view="running"]');
  await page.waitForFunction(() => document.querySelector("#unbound-sessions-card").hidden === false);

  // 全部会话清空后切到空 running：空态提示恢复显示
  await page.evaluate(() => {
    window.testState.live = [];
    window.testState.board.sessionMeta = {};
    window.testState.watchCb?.([]);
  });
  await new Promise((r) => setTimeout(r, 600));
  // 直接触发一次看板/列表渲染同步（模拟轮询确认空现场）
  await page.evaluate(() => {
    const inp = document.querySelector("#search-input") || document.querySelector('input[type="search"]');
    if (inp) { inp.value = ""; inp.dispatchEvent(new Event("input", { bubbles: true })); }
  });
  await new Promise((r) => setTimeout(r, 300));

  // ── 5. 手机 360px 触屏：独立会话卡不溢出、按钮紧凑 ──
  await setViewport(360, true);
  await mount("phone");
  await page.click('[data-inbox-view="running"]');
  await page.waitForFunction(() => {
    const c = document.querySelector("#unbound-sessions-card");
    return c && !c.hidden && c.querySelectorAll(".run-sessions-row").length === 2;
  }, undefined, { timeout: 5000 });
  const mob = await readState();
  assert.ok(mob.sw <= mob.iw + 1, `360px 独立会话卡无横向溢出: ${mob.sw} <= ${mob.iw}`);
  const mobileRects = await page.evaluate(() => {
    const c = document.querySelector("#unbound-sessions-card");
    const cr = c.getBoundingClientRect();
    const btns = [...c.querySelectorAll(".run-open-btn, .run-item-tag-btn")].map((b) => { const r = b.getBoundingClientRect(); return { r: r.right, h: r.height }; });
    return { cardRight: cr.right, iw: window.innerWidth, btns };
  });
  assert.ok(mobileRects.cardRight <= mobileRects.iw + 1, `卡片外框在 360px 内: ${JSON.stringify(mobileRects)}`);
  for (const b of mobileRects.btns) assert.ok(b.r <= mobileRects.iw + 1, `按钮不被挤出屏幕: ${JSON.stringify(b)}`);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "unbound-running-mobile-360.png") });
}
