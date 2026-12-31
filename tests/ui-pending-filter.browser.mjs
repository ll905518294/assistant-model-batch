import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runPendingFilterBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const pluginVersion = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8")).version;
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "pending-filter-snap",
    pluginVersion,
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "fyi-bot", uid: "ai-fyi-bot", name: "待看Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "star" },
      { id: "ask-bot", uid: "ai-ask-bot", name: "回复Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "bear" },
      { id: "mix-bot", uid: "ai-mix-bot", name: "混合Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "cat" },
      { id: "run-bot", uid: "ai-run-bot", name: "纯运行Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "dog" },
      { id: "idle-bot", uid: "ai-idle-bot", name: "空闲Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "fox" },
      { id: "disabled-bot", uid: "ai-disabled-bot", name: "停用Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", disabled: true, face: "owl" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };

  const live = [
    { key: "s-mix", sessionKey: "s-mix", botId: "mix-bot", title: "混合Bot正在跑的任务", status: "running", activity: "thinking", updatedAt: now - 4000, model: "m1", assistant: { id: "ai-mix-bot", name: "混合Bot" } },
    { key: "s-run", sessionKey: "s-run", botId: "run-bot", title: "纯运行Bot正在跑的任务", status: "running", activity: "command", updatedAt: now - 5000, model: "m1", assistant: { id: "ai-run-bot", name: "纯运行Bot" } },
  ];

  const makeFyi = (id, whoUid, title, priority = 2, extra = {}) => ({
    id, whoUid, title, oneLineSummary: `${title}摘要`, sessionKey: `s-${id}`, room: "room-1", seq: Number(id.replace(/\D/g, "")) || 10,
    bucket: "fyi", waitState: "fyi", isAction: false, priority,
    actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
    updatedAt: now - 3000,
    ...extra,
  });
  const makeAsk = (id, whoUid, title, extra = {}) => ({
    id, whoUid, title, oneLineSummary: `${title}请拍板`, sessionKey: `s-${id}`, room: "room-1", seq: Number(id.replace(/\D/g, "")) || 20,
    bucket: "must_decide", waitState: "asking", isAction: true, priority: 2, canReplyInline: true,
    actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
    updatedAt: now - 2000,
    ...extra,
  });

  const initialItems = [
    makeFyi("fyi-101", "ai-fyi-bot", "待看事项一", 2, { waitState: "done" }),
    makeFyi("fyi-102", "ai-fyi-bot", "待看事项二", 3),
    makeAsk("ask-201", "ai-ask-bot", "等你回复事项一"),
    makeFyi("fyi-301", "ai-mix-bot", "混合Bot的待看事项", 1),
    makeAsk("ask-302", "ai-mix-bot", "混合Bot的等你回复", { waitState: "asking" }),
    makeFyi("fyi-901", "ai-disabled-bot", "停用Bot的待看事项", 2),
  ];
  const initialKept = [
    { id: "kept-1", title: "已延后的复盘事项", lineSummary: "稍后回来处理", room: "room-1", thread: 700, snoozeUntil: now + 3600_000, keptAt: now - 60000 },
  ];
  const initialRecent = [
    { id: "done-0", title: "早上已完成的核对", lineSummary: "已完成核对", actedLabel: "知道了", actedAt: now - 120000 },
  ];

  const mock = `
    window.testState = {
      storage: {},
      live: ${JSON.stringify(live)},
      items: ${JSON.stringify(initialItems)},
      kept: ${JSON.stringify(initialKept)},
      recent: ${JSON.stringify(initialRecent)},
      removedItems: {},
      removedKept: {},
      toolCalls: [],
      watchCb: null,
    };
    const okWrap = (obj) => ({ isError: false, structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });
    const boardPayload = () => {
      const b = {
        ok: true,
        items: structuredClone(window.testState.items),
        kept: structuredClone(window.testState.kept),
        recent: structuredClone(window.testState.recent),
        p0: null,
        boardLead: "",
        counts: { total: window.testState.items.length, action: 0, fyi: 0, snoozed: window.testState.kept.length, recentToday: window.testState.recent.length },
        sessionMeta: {}, badgesBySession: {}, tasksBySession: {}, progressBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
        supersededSessionKeys: [],
      };
      return b;
    };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: {
        get: async (k) => window.testState.storage[k] ?? null,
        set: async (k, v) => { window.testState.storage[k] = v; return true; },
        watch: () => {},
      },
      ui: { title: () => {}, toast: () => {}, display: () => "desktop", openSession: async () => {} },
      sessions: {
        watch: (cb) => { window.testState.watchCb = cb; },
        avatar: async () => null,
        list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }),
      },
      service: {
        call: async (svc, tool, args) => {
          window.testState.toolCalls.push({ tool, args: structuredClone(args || {}) });
          if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
          if (tool === "get_inbox_board") return boardPayload();
          if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.items) };
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "act_attention" || tool === "reply_attention") {
            const idx = window.testState.items.findIndex((x) => x.id === args.id);
            if (idx < 0) return okWrap({ ok: true, message: "已处理" });
            const [item] = window.testState.items.splice(idx, 1);
            window.testState.removedItems[item.id] = item;
            const label = tool === "reply_attention" ? "已回复" : "知道了";
            window.testState.recent = [{ id: item.id, title: item.title, lineSummary: item.oneLineSummary, actedLabel: label, actedAt: Date.now() }, ...window.testState.recent];
            return okWrap({ ok: true, message: label });
          }
          if (tool === "act_inbox") {
            if (args.action === "reopen" || args.action === "reopen_many") {
              const ids = args.action === "reopen" ? [args.id] : args.ids;
              for (const id of ids) {
                const fromRecent = window.testState.recent.find((r) => r.id === id);
                const full = window.testState.removedItems[id];
                if (full) {
                  window.testState.items.push(full);
                  delete window.testState.removedItems[id];
                } else if (window.testState.kept.find((k) => k.id === id)) {
                  const k = window.testState.kept.find((k) => k.id === id);
                  window.testState.items.push({
                    id: k.id, title: k.title, oneLineSummary: k.lineSummary, whoUid: "ai-mix-bot", sessionKey: "s-reopen-kept",
                    room: k.room || "room-1", seq: k.seq || 1, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2,
                    actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }], updatedAt: Date.now(),
                  });
                } else if (fromRecent) {
                  window.testState.items.push({ ...fromRecent, whoUid: "ai-fyi-bot", bucket: "fyi", waitState: "fyi", isAction: false, priority: 2 });
                }
                window.testState.recent = window.testState.recent.filter((r) => r.id !== id);
                window.testState.kept = window.testState.kept.filter((k) => k.id !== id);
              }
              return okWrap({ ok: true, message: "已恢复待处理" });
            }
          }
          return { ok: true };
        },
      },
    };
  `;

  const buildHtml = () => html.replace("<script>", `<script>${mock}</script><script>`);
  const mountAt = async (width, height, { mobile = false, coarse = false } = {}) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(),
    });
    await page.waitForFunction(() => document.querySelectorAll(".bot-card[data-bot-id]").length >= 5, undefined, { timeout: 10000 });
  };

  const snapshotView = () => page.evaluate(() => {
    const cards = [...document.querySelectorAll("#bot-list .bot-card[data-bot-id]")];
    const badgeText = (id) => document.querySelector(id)?.textContent || "";
    const summary = document.querySelector("#bot-summary")?.textContent || "";
    return {
      botIds: cards.map((c) => c.dataset.botId).sort(),
      activeView: document.querySelector('#inbox-view-bar [data-inbox-view][aria-pressed="true"]')?.dataset.inboxView || "",
      badgeAction: badgeText("#inbox-count-action"),
      badgeRunning: badgeText("#inbox-count-running"),
      badgeSnoozed: badgeText("#inbox-count-snoozed"),
      summary,
      totalAttRows: document.querySelectorAll(".attention-row").length,
      runPanels: document.querySelectorAll(".run-sessions").length,
      runRows: document.querySelectorAll(".run-sessions-row").length,
      emptyHidden: document.querySelector("#empty")?.hidden,
      emptyText: document.querySelector("#empty")?.textContent || "",
      keptHidden: document.querySelector("#inbox-kept-panel")?.hidden,
      keptRows: document.querySelectorAll("#inbox-kept-list .inbox-sub-row").length,
      keptTitle: document.querySelector("#inbox-kept-title")?.textContent || "",
      recentHidden: document.querySelector("#inbox-recent-panel")?.hidden,
      recentRows: document.querySelectorAll("#inbox-recent-list .inbox-sub-row").length,
      recentTitle: document.querySelector("#inbox-recent-title")?.textContent || "",
      docWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      toolbarOverflow: (() => {
        const bar = document.querySelector("#inbox-view-bar");
        return bar.scrollWidth - bar.clientWidth;
      })(),
      chipHeights: [...document.querySelectorAll("#inbox-view-bar .inbox-view-chip")].map((el) => Math.round(el.getBoundingClientRect().height)),
    };
  });

  const clickView = async (view) => {
    await page.evaluate((v) => document.querySelector(`[data-inbox-view="${v}"]`)?.click(), view);
    await page.waitForFunction(
      (v) => document.querySelector(`[data-inbox-view="${v}"]`)?.getAttribute("aria-pressed") === "true",
      view,
      { timeout: 5000 },
    );
  };

  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

  // ── A. 桌面纯净模式：全部 / 待处理口径与计数一致 ──
  await mountAt(1100, 900);
  const allInit = await snapshotView();
  assert.equal(allInit.botIds.join(","), "ask-bot,disabled-bot,fyi-bot,idle-bot,mix-bot,run-bot".split(",").filter((x) => x !== "disabled-bot").sort().join(","), `全部视图显示 5 个未停用 Bot: ${allInit.botIds}`);
  assert.equal(allInit.badgeAction, " 5", `纯净模式角标不含停用 Bot 事项，应为 5: ${JSON.stringify(allInit)}`);
  assert.equal(allInit.badgeRunning, " 2");
  assert.equal(allInit.badgeSnoozed, " 1");
  assert.ok(allInit.summary.includes("等你处理 2") && allInit.summary.includes("待你看 3"), `摘要与角标同源: ${allInit.summary}`);
  assert.ok(allInit.badgeAction.trim() === "5" && allInit.summary.includes("待你看 3") && allInit.summary.includes("等你处理 2"), "角标 = 待你看3 + 等你处理2");

  await clickView("action");
  await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length === 3, undefined, { timeout: 5000 });
  const actionInit = await snapshotView();
  assert.equal(actionInit.botIds.join(","), "ask-bot,fyi-bot,mix-bot", `待处理只显示有待看或等你回复的 Bot，隐藏仅运行中/无事项/停用 Bot: ${actionInit.botIds}`);
  assert.equal(actionInit.runPanels, 0, "待处理视图不混入运行面板");
  assert.equal(actionInit.badgeAction, " 5");
  assert.equal(actionInit.totalAttRows, 5, `角标 5 与实际渲染 5 条待办一致: ${JSON.stringify(actionInit)}`);
  assert.equal(actionInit.toolbarOverflow <= 1, true, "桌面筛选条不横向溢出");
  assert.deepEqual(actionInit.chipHeights, [24, 24, 24, 24, 24]);

  const perBot = await page.evaluate(() => {
    const out = {};
    for (const card of document.querySelectorAll("#bot-list .bot-card")) {
      const rows = [...card.querySelectorAll(".attention-row")];
      out[card.dataset.botId] = {
        rows: rows.length,
        labels: rows.map((r) => r.querySelector(".attention-state")?.textContent || "").sort(),
        pill: card.querySelector(".attention-label")?.textContent || "",
      };
    }
    return out;
  });
  assert.deepEqual(perBot["fyi-bot"], { rows: 2, labels: ["待你看", "待你看"], pill: "待你看 2" });
  assert.deepEqual(perBot["ask-bot"], { rows: 1, labels: ["等你回复"], pill: "等你处理 1" });
  assert.equal(perBot["mix-bot"].rows, 2);
  assert.deepEqual(perBot["mix-bot"].labels, ["待你看", "等你回复"]);
  assert.ok(perBot["mix-bot"].pill.includes("2"), `混合卡 pill 与条数一致: ${perBot["mix-bot"].pill}`);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "pending-action-desktop.png") });

  // ── B. 处理完成：回复一条、知道一条 → 角标递减、清空后 Bot 从待处理消失 → 全部处理完出现空态 ──
  await page.evaluate(() => {
    const input = document.querySelector('.bot-card[data-bot-id="ask-bot"] .attention-reply-input');
    input.value = "请按方案 A 继续";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.evaluate(() => {
    [...document.querySelectorAll('.bot-card[data-bot-id="ask-bot"] .attention-btn.primary')]
      .find((b) => b.textContent.includes("发送"))?.click();
  });
  await page.waitForFunction(() => document.querySelector("#inbox-count-action")?.textContent === " 4" && !document.querySelector('.bot-card[data-bot-id="ask-bot"]'), undefined, { timeout: 6000 });
  const afterReply = await snapshotView();
  assert.equal(afterReply.totalAttRows, 4, "回复完成后角标与实际行数同步减 1");
  assert.ok(afterReply.summary.includes("等你处理 1") && afterReply.summary.includes("待你看 3"), `回复后摘要同步更新: ${afterReply.summary}`);

  await page.evaluate(() => {
    document.querySelector('.bot-card[data-bot-id="fyi-bot"] .attention-row[data-attention-id="fyi-101"] .attention-inline-ack, .bot-card[data-bot-id="fyi-bot"] .attention-inline-ack')?.click();
  });
  await page.waitForFunction(() => document.querySelector("#inbox-count-action")?.textContent === " 3" && document.querySelectorAll('.bot-card[data-bot-id="fyi-bot"] .attention-row').length === 1, undefined, { timeout: 6000 });

  // 处理完 fyi-bot 最后一条（它是普通待看 isAction:false，也必须能处理掉并让该 Bot 离开待处理）
  await page.evaluate(() => document.querySelector('.bot-card[data-bot-id="fyi-bot"] .attention-inline-ack')?.click());
  await page.waitForFunction(() => !document.querySelector('.bot-card[data-bot-id="fyi-bot"]') && document.querySelector("#inbox-count-action")?.textContent === " 2", undefined, { timeout: 6000 });

  // 处理完 mix-bot 剩余两条
  await page.evaluate(() => document.querySelector('.bot-card[data-bot-id="mix-bot"] .attention-inline-ack')?.click());
  await page.waitForFunction(() => document.querySelector("#inbox-count-action")?.textContent === " 1", undefined, { timeout: 6000 });
  await page.evaluate(() => {
    [...document.querySelectorAll('.bot-card[data-bot-id="mix-bot"] .attention-btn')]
      .find((b) => b.textContent.trim() === "知道了" && b.closest(".attention-extra-line"))?.click();
  });
  await page.waitForFunction(
    () => document.querySelector("#inbox-count-action")?.textContent === ""
      && document.querySelectorAll("#bot-list .bot-card").length === 0
      && document.querySelector("#empty")?.hidden === false,
    undefined,
    { timeout: 6000 },
  );
  const emptyAction = await snapshotView();
  assert.equal(emptyAction.emptyText, "当前没有待你处理的事项。", `无事项空态文案: ${emptyAction.emptyText}`);

  // ── C. 已处理列表与捞回闭环 ──
  await clickView("recent");
  await page.waitForFunction(() => document.querySelector("#inbox-recent-panel")?.hidden === false && document.querySelectorAll("#inbox-recent-list .inbox-sub-row").length >= 6, undefined, { timeout: 5000 });
  const recentState = await snapshotView();
  assert.equal(recentState.botIds.length, 0, "已处理视图不显示 Bot 卡");
  assert.equal(recentState.recentHidden, false);
  assert.ok(recentState.recentTitle.includes("今日已处理"), recentState.recentTitle);
  assert.equal(recentState.recentRows, 6, `初始 1 条 + 本次处理 5 条 = 6 条已处理: ${recentState.recentRows}`);

  await page.evaluate(() => {
    [...document.querySelectorAll("#inbox-recent-list .inbox-sub-row")]
      .find((r) => r.textContent.includes("待看事项一"))?.querySelector(".attention-btn")?.click();
  });
  await page.waitForFunction(() => window.testState.items.some((i) => i.id === "fyi-101") && document.querySelector("#inbox-count-action")?.textContent === " 1", undefined, { timeout: 6000 });

  await clickView("action");
  await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length === 1 && Boolean(document.querySelector('.bot-card[data-bot-id="fyi-bot"]')), undefined, { timeout: 5000 });
  const reopened = await snapshotView();
  assert.equal(reopened.totalAttRows, 1, "从已处理捞回后重新出现在待处理且只显示对应 Bot");
  assert.equal(reopened.badgeAction, " 1");

  // ── D. 进行中 / 已延后 / 恢复 / 全部回归 ──
  await clickView("running");
  await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length === 2, undefined, { timeout: 5000 });
  const runningState = await snapshotView();
  assert.deepEqual(runningState.botIds, ["mix-bot", "run-bot"], `进行中只显示有运行会话的 Bot: ${runningState.botIds}`);
  assert.equal(runningState.badgeRunning, " 2");
  assert.equal(runningState.runRows, 2, "进行中视图显示运行行");

  await clickView("snoozed");
  await page.waitForFunction(() => document.querySelector("#inbox-kept-panel")?.hidden === false, undefined, { timeout: 5000 });
  const snoozedState = await snapshotView();
  assert.equal(snoozedState.botIds.length, 0);
  assert.equal(snoozedState.keptRows, 1);
  assert.equal(snoozedState.badgeSnoozed, " 1");
  assert.equal(snoozedState.keptTitle, "已延后 · 1");

  await page.evaluate(() => document.querySelector("#inbox-kept-list .inbox-sub-row .attention-btn")?.click());
  await page.waitForFunction(() => window.testState.kept.length === 0 && document.querySelector("#inbox-count-snoozed")?.textContent === "", undefined, { timeout: 6000 });
  await clickView("action");
  await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length === 2, undefined, { timeout: 5000 });

  await clickView("all");
  await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length === 5, undefined, { timeout: 5000 });

  // ── E. 360px 手机端（含 coarse 触屏）布局与筛选一致 ──
  for (const opts of [{ mobile: true, coarse: false }, { mobile: true, coarse: true }]) {
    await mountAt(360, 900, opts);
    const mobileAll = await snapshotView();
    assert.ok(mobileAll.docWidth <= mobileAll.innerWidth + 1 && mobileAll.toolbarOverflow <= 1, `360 全部视图无横向溢出: ${JSON.stringify(mobileAll)}`);
    assert.deepEqual(mobileAll.chipHeights, [24, 24, 24, 24, 24], `360 筛选 chip 等高 24: ${opts.coarse}`);
    assert.equal(mobileAll.badgeAction, " 5");

    await clickView("action");
    await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length === 3, undefined, { timeout: 5000 });
    const mobileAction = await snapshotView();
    assert.equal(mobileAction.totalAttRows, 5);
    assert.equal(mobileAction.badgeAction, " 5");
    assert.ok(mobileAction.docWidth <= mobileAction.innerWidth + 1, `360 待处理视图无横向溢出: ${JSON.stringify(mobileAction)}`);
    assert.equal(mobileAction.toolbarOverflow <= 1, true, `360 筛选条内部不溢出: ${JSON.stringify(mobileAction)}`);
    if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, `pending-action-360-${opts.coarse ? "coarse" : "fine"}.png`) });
  }

  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });
  console.log("pending filter browser test passed");
}
