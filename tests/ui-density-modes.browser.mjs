import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runDensityModesBrowserTest(page) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "density-snap", pluginVersion: "0.9.44", pluginMode: "local", supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const baseLive = [
    { key: "s1", title: "整合收件箱能力优化工作台长标题一", status: "running", activity: "command", updatedAt: now - 5000, model: "kimi/k3", taskRecord: 57, botId: "dev", assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s2", title: "普通第二条运行任务标题", status: "running", activity: "thinking", updatedAt: now - 8000, model: "kimi/k3", taskRecord: 58, botId: "dev", assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const baseItems = [
    { id: "m-att", title: "同一事项合并待办提醒", oneLineSummary: "待你看合并说明", whoUid: "ai-dev", sessionKey: "s1", room: "r1", thread: 57, seq: 57, itemNo: 57, badge: { text: "T-57" }, bucket: "fyi", waitState: "fyi", priority: 2, isAction: false, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 1000 },
    { id: "solo-att", title: "未合并独立待办事项标题很长也需要单行", oneLineSummary: "需要单独处理这条", whoUid: "ai-dev", sessionKey: "other-s", room: "r2", thread: 99, seq: 99, bucket: "must_decide", waitState: "asking", priority: 1, isAction: true, canReplyInline: true, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 2000 },
  ];
  const board = {
    ok: true, items: baseItems, kept: [], recent: [], p0: null, counts: { action: 1, fyi: 1 },
    sessionMeta: { s1: { room: "r1", model: "kimi/k3", turns: 12, taskRecord: 57 }, s2: { room: "r2", model: "kimi/k3", turns: 4, taskRecord: 58 } },
    progressBySession: { s1: { doing: "正在写密度切换实现与测试", state: "running", planShort: "3/5 步" }, s2: { doing: "正在执行常规命令任务", state: "running" } },
    sessionQueues: { s1: { count: 2, previews: ["排队消息甲", "排队消息乙"] } },
    badgesBySession: { s1: { kind: "item", no: 57, text: "T-57" } }, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (initialStorage = {}) => {
    const mock = `
      window.testState = {
        storage: ${JSON.stringify(initialStorage)},
        live: ${JSON.stringify(baseLive)},
        board: ${JSON.stringify(board)},
        items: ${JSON.stringify(baseItems)},
        opened: [], openedChat: [], watchCb: null,
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: { title: () => {}, toast: () => {}, openSession: async (k) => { window.testState.opened.push(k); } },
        sessions: { watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }) },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "open_chat") { window.testState.openedChat.push(args); return { ok: true }; }
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") { const b = structuredClone(window.testState.board); b.items = structuredClone(window.testState.items); return b; }
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.items) };
            if (tool === "get_session_targets") return { ok: true, targets: { s1: { room: "r1", seq: 57 }, s2: { room: "r2", seq: 58 } }, flows: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  const mount = async (storage) => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(storage),
    });
    await page.waitForFunction(() => document.querySelectorAll(".run-sessions-row").length >= 2 && document.querySelectorAll(".attention-row").length >= 1, undefined, { timeout: 8000 });
  };

  const setViewport = async (coarse) => {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 900, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 150));
  };

  // 1) 默认详细模式：无 compact class，两行布局，进展文字可见
  await setViewport(false);
  await mount({});
  const detailInit = await page.evaluate(() => ({
    compactClass: document.body.classList.contains("density-compact"),
    metaBelowTitle: (() => {
      const r = document.querySelector('.run-sessions-row[data-session-key="s1"]');
      return r.querySelector(".run-sessions-meta").getBoundingClientRect().top > r.querySelector(".run-sessions-title").getBoundingClientRect().bottom - 2;
    })(),
    doingVisible: getComputedStyle(document.querySelector('.run-sessions-row[data-session-key="s1"] .run-doing-text')).display !== "none",
  }));
  assert.equal(detailInit.compactClass, false, "default density is detail (no compact class)");
  assert.equal(detailInit.metaBelowTitle, true, "default detail shows 2-line rows");
  assert.equal(detailInit.doingVisible, true, "detail shows doing text");

  // 2) 设置里切到精简模式并持久化
  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#density-mode-group");
  assert.equal(await page.evaluate(() => document.querySelector("#density-detail-btn").getAttribute("aria-pressed")), "true");
  await page.click("#density-compact-btn");
  await page.waitForFunction(() => document.body.classList.contains("density-compact"));
  await page.click("#sync-settings-close");
  await page.waitForFunction(() => document.querySelector("#sync-settings-overlay").hidden);
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.display-density.v1"]?.density === "compact");
  const compactBtnState = await page.evaluate(() => ({
    dPressed: document.querySelector("#density-detail-btn").getAttribute("aria-pressed"),
    cPressed: document.querySelector("#density-compact-btn").getAttribute("aria-pressed"),
  }));
  assert.equal(compactBtnState.dPressed, "false");
  assert.equal(compactBtnState.cPressed, "true");

  // 3) 精简模式 360px fine & coarse：每行一行（状态/标题/详情箭头同顶边）、次要信息收起、无溢出
  for (const coarse of [false, true]) {
    await setViewport(coarse);
    const layout = await page.evaluate(() => {
      const rowInfo = (r) => {
        const parts = [r.querySelector(".tree-bar-chip"), r.querySelector(".run-status"), r.querySelector(".run-sessions-title-text"), r.querySelector(".detail-toggle")]
          .filter(Boolean).map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
        const h = r.getBoundingClientRect().height;
        return {
          spread: Math.max(...parts) - Math.min(...parts),
          height: h,
          doingHidden: getComputedStyle(r.querySelector(".run-doing-text")).display === "none",
          replyHidden: !r.querySelector(".merged-reply-handle") || getComputedStyle(r.querySelector(".merged-reply-handle")).display === "none",
        };
      };
      const attRow = [...document.querySelectorAll(".attention-row")].find((el) => el.dataset.attentionId === "solo-att");
      const attTops = [attRow.querySelector(".tree-bar-chip"), attRow.querySelector(".attention-state"), attRow.querySelector(".attention-title"), attRow.querySelector(".run-actions button")]
        .filter(Boolean).map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
      const attBtn = attRow.querySelector(".attention-row-toggle");
      return {
        rows: [...document.querySelectorAll(".run-sessions-row")].map(rowInfo),
        attSpread: Math.max(...attTops) - Math.min(...attTops),
        attHandleHidden: getComputedStyle(attRow.querySelector(".attention-handle")).display === "none",
        attExpanded: attBtn?.getAttribute("aria-expanded"),
        attBtnVisible: attBtn ? getComputedStyle(attBtn).display !== "none" && attBtn.getBoundingClientRect().width >= 19.5 : false,
        attBtnRightGap: attBtn ? Math.abs(attBtn.getBoundingClientRect().right - attRow.getBoundingClientRect().right) : 99,
        docSW: document.documentElement.scrollWidth,
      };
    });
    assert.ok(layout.rows.length >= 2, `compact rows present coarse=${coarse}`);
    for (const r of layout.rows) {
      assert.ok(r.spread <= 2, `compact run row all on one line coarse=${coarse}: ${JSON.stringify(r)}`);
      assert.ok(r.height < 40, `compact run row stays compact height: ${JSON.stringify(r)}`);
      assert.equal(r.doingHidden, true);
      assert.equal(r.replyHidden, true);
    }
    assert.ok(layout.attSpread <= 2, `compact attention row first line intact coarse=${coarse}: ${layout.attSpread}`);
    assert.equal(layout.attExpanded, "true", "0.9.81 起等你回复在精简模式也默认展开操作区 coarse=" + coarse);
    assert.equal(layout.attHandleHidden, false, "默认展开时精简模式操作区可见 coarse=" + coarse);
    assert.equal(layout.attBtnVisible, true, "精简模式展开箭头可见 coarse=" + coarse);
    assert.ok(layout.attBtnRightGap <= 1.5, "精简模式箭头贴行最右 coarse=" + coarse);
    assert.ok(layout.docSW <= 360, `compact 360 no horizontal overflow coarse=${coarse}: ${layout.docSW}`);
    await page.click('.attention-row[data-attention-id="solo-att"] .attention-row-toggle');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.attention-row[data-attention-id="solo-att"] .attention-handle')).display === "none");
    const collapsedSpread = await page.evaluate(() => {
      const attRow = document.querySelector('.attention-row[data-attention-id="solo-att"]');
      const tops = [attRow.querySelector(".tree-bar-chip"), attRow.querySelector(".attention-state"), attRow.querySelector(".attention-title"), attRow.querySelector(".attention-row-toggle")]
        .map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
      return Math.max(...tops) - Math.min(...tops);
    });
    assert.ok(collapsedSpread <= 2, `精简模式手动收起后恢复单行紧凑 coarse=${coarse}: ${collapsedSpread}`);
    await page.click('.attention-row[data-attention-id="solo-att"] .attention-row-toggle');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.attention-row[data-attention-id="solo-att"] .attention-handle')).display !== "none");
  }

  // 3b) 精简模式下右侧统计分组（进度/排队/轮次）靠右挨在一起
  await setViewport(false);
  const compactRightGroup = await page.evaluate(() => {
    const r = document.querySelector('.run-sessions-row[data-session-key="s1"]');
    const meta = r.querySelector(".run-sessions-meta");
    void meta;
    const q = r.querySelector(".run-queue-chip")?.getBoundingClientRect();
    const tn = r.querySelector(".row-turns-chip")?.getBoundingClientRect();
    const title = r.querySelector(".run-sessions-title-text").getBoundingClientRect();
    return q && tn ? { queueVisible: true, turnsVisible: tn.width > 0, orderOK: title.right <= q.left + 1 && q.right <= tn.left + 6, centerAligned: Math.abs((q.top + q.height / 2) - (tn.top + tn.height / 2)) <= 1.5 } : { queueVisible: Boolean(q), turnsVisible: Boolean(tn && tn.width > 0) };
  });
  assert.equal(compactRightGroup.queueVisible, true, "queue chip present in compact");
  assert.equal(compactRightGroup.turnsVisible, true, "turns chip also grouped on right in compact");
  assert.equal(compactRightGroup.orderOK, true, `right stats grouped after title: ${JSON.stringify(compactRightGroup)}`);
  assert.equal(compactRightGroup.centerAligned, true, "queue & turns on same line in compact");

  // 4) 点任务名打开会话、点详情箭头就地展开详情卡（下方展开不影响第一行位置）
  await setViewport(false);
  await page.click('.run-sessions-row[data-session-key="s1"] .run-sessions-title-text');
  await page.waitForFunction(() => window.testState.opened.includes("s1"), undefined, { timeout: 5000 });
  await page.click('.run-sessions-row[data-session-key="s1"] .detail-toggle');
  await page.waitForSelector('.run-sessions-row[data-session-key="s1"] .run-detail-card');
  const detailOpenLayout = await page.evaluate(() => {
    const r = document.querySelector('.run-sessions-row[data-session-key="s1"]');
    const st = r.querySelector(".run-status").getBoundingClientRect();
    const ti = r.querySelector(".run-sessions-title-text").getBoundingClientRect();
    void ti;
    const card = r.querySelector(".run-detail-card").getBoundingClientRect();
    return { sameLineTop: Math.abs((st.top + st.height / 2) - (ti.top + ti.height / 2)) <= 2, cardBelow: card.top >= st.bottom - 1, cardTextLen: r.querySelector(".run-detail-card").textContent.length };
  });
  assert.equal(detailOpenLayout.sameLineTop, true, "detail card open keeps compact line 1 intact");
  assert.equal(detailOpenLayout.cardBelow, true, "detail card expands below compact row");
  assert.ok(detailOpenLayout.cardTextLen > 20);
  await page.click('.run-sessions-row[data-session-key="s1"] .detail-toggle');

  // 5) 精简模式不影响筛选与轮询：切「进行中」筛选仍生效且仍是精简模式，轮询更新任务标题
  await page.click('[data-inbox-view="running"]');
  await page.waitForFunction(() => document.querySelector('[data-inbox-view="running"]').getAttribute("aria-pressed") === "true");
  assert.equal(await page.evaluate(() => document.body.classList.contains("density-compact")), true, "filter switch keeps compact density");
  await page.evaluate(() => {
    window.testState.live[0].title = "轮询更新后的任务标题";
    window.testState.watchCb?.();
  });
  await page.waitForFunction(() => [...document.querySelectorAll(".run-sessions-title-text")].some((el) => el.textContent === "轮询更新后的任务标题"), undefined, { timeout: 6000 });
  await page.click('[data-inbox-view="all"]');

  // 6) 重新打开面板持久恢复精简模式，再切回详细模式恢复两行
  const savedStorage = await page.evaluate(() => structuredClone(window.testState.storage));
  assert.equal(savedStorage["assistant-model-batch.display-density.v1"]?.density, "compact");
  await setViewport(false);
  await mount(savedStorage);
  await page.waitForFunction(() => document.body.classList.contains("density-compact"), undefined, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.querySelector("#density-compact-btn").getAttribute("aria-pressed")), "true");

  await page.click("#sync-settings-toggle");
  await page.click("#density-detail-btn");
  await page.waitForFunction(() => !document.body.classList.contains("density-compact"));
  await page.click("#sync-settings-close");
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.display-density.v1"]?.density === "detail");
  const backToDetail = await page.evaluate(() => {
    const r = document.querySelector('.run-sessions-row[data-session-key="s2"]');
    return {
      metaBelow: r.querySelector(".run-sessions-meta").getBoundingClientRect().top > r.querySelector(".run-sessions-title").getBoundingClientRect().bottom - 2,
      doingVisible: getComputedStyle(r.querySelector(".run-doing-text")).display !== "none",
    };
  });
  assert.equal(backToDetail.metaBelow, true, "switch back to detail restores 2-line rows");
  assert.equal(backToDetail.doingVisible, true);

  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });
  // 7) 详细模式第二行左右分区：状态+进展在左，「排队」和「轮次」成组靠右
  await setViewport(false);
  const detailGroup = await page.evaluate(() => {
    const r = document.querySelector('.run-sessions-row[data-session-key="s2"]');
    void r;
    const row1 = document.querySelector('.run-sessions-row[data-session-key="s1"]');
    const st = row1.querySelector(".run-status").getBoundingClientRect();
    const q = row1.querySelector(".run-queue-chip")?.getBoundingClientRect();
    const tn = row1.querySelector(".row-turns-chip")?.getBoundingClientRect();
    return { statusRight: st.right, queueLeft: q?.left || 0, queueRight: q?.right || 0, turnsLeft: tn?.left || 0, hasQ: Boolean(q) };
  });
  assert.equal(detailGroup.hasQ, true, "s1 queue chip present in detail (board sessionQueues propagated)");
  assert.ok(detailGroup.queueLeft > detailGroup.statusRight, "queue chip sits on right side away from left status");
  assert.ok(detailGroup.queueRight <= detailGroup.turnsLeft + 6, `queue and turns adjacent in right group: ${JSON.stringify(detailGroup)}`);
  void compactRightGroup;
  console.log("density modes browser test passed");
}
