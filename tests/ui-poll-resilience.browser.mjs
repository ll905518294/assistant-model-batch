import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runPollResilienceBrowserTest(page) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "poll-res", pluginVersion: "0.9.46", pluginMode: "local", supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发与维护团队", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const baseLive = [
    { key: "s-run", title: "带编号会话整合任务", status: "running", activity: "command", updatedAt: now - 5000, model: "kimi/k3", taskRecord: 1926, botId: "dev", assistant: { id: "ai-dev", name: "产品研发与维护团队" } },
    { key: "s-nonum", title: "普通对话无编号任务标题很长的一行测试文字", status: "running", activity: "thinking", updatedAt: now - 8000, model: "kimi/k3", botId: "dev", assistant: { id: "ai-dev", name: "产品研发与维护团队" } },
  ];
  const baseItems = [
    { id: "a-reply", title: "需要你拍板的方案", oneLineSummary: "请回复", whoUid: "ai-dev", sessionKey: "other-1", room: "r", thread: 501, seq: 501, bucket: "must_decide", waitState: "asking", priority: 1, isAction: true, canReplyInline: true, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 1000 },
    { id: "a-fyi-1", title: "待你看通知一", oneLineSummary: "知会1", whoUid: "ai-dev", sessionKey: "other-2", room: "r", thread: 502, seq: 502, bucket: "fyi", waitState: "fyi", priority: 2, isAction: false, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 2000 },
    { id: "a-fyi-2", title: "待你看通知二", oneLineSummary: "知会2", whoUid: "ai-dev", sessionKey: "other-3", room: "r", thread: 503, seq: 503, bucket: "fyi", waitState: "fyi", priority: 3, isAction: false, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 3000 },
  ];
  const board = {
    ok: true, items: baseItems, kept: [], recent: [], p0: null, counts: { action: 1, fyi: 2 },
    sessionMeta: { "s-run": { room: "r", model: "kimi/k3", turns: 3 }, "s-nonum": { room: "r2", model: "kimi/k3" }, "other-1": { room: "r", model: "kimi/k3", turns: 5 } },
    progressBySession: { "s-run": { doing: "第一版进展", state: "running" } },
    badgesBySession: { "s-run": { kind: "item", no: 57, text: "T-57", room: "r-item", seq: 777 } }, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };
  const mock = `
    window.testState = {
      storage: { "assistant-model-batch.bot-scope.v1": { mode: "all" }, "assistant-model-batch.last-seen-version.v1": { version: "0.9.34" } },
      liveFail: false, boardFail: false, boardCalls: 0,
      live: ${JSON.stringify(baseLive)},
      board: ${JSON.stringify(board)},
      serviceCalls: [],
      openedSessions: [],
      items: ${JSON.stringify(baseItems)},
    };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
      ui: { title: () => {}, toast: () => {}, openSession: async (k) => { window.testState.openedSessions.push(k); } },
      sessions: {
        watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null,
        list: async () => {
          window.testState.livePolls = (window.testState.livePolls || 0) + 1;
          if (window.testState.liveFail) return { ok: false, error: { message: "模拟运行超时" } };
          return { ok: true, data: { sessions: structuredClone(window.testState.live) } };
        },
      },
      service: {
        call: async (svc, tool, args) => {
          const st = window.testState;
          st.serviceCalls.push({ tool, args });
          if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
          if (tool === "get_inbox_board") {
            st.boardCalls += 1;
            if (st.boardFail) return { ok: false, isError: true, message: "模拟看板网络抖动" };
            const b = structuredClone(st.board);
            b.items = structuredClone(st.items);
            return b;
          }
          if (tool === "get_attention") return { ok: true, items: structuredClone(st.items), sessionQueues: {} };
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          return { ok: true };
        },
      },
    };
  `;
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: html.replace("<script>", `<script>${mock}</script><script>`),
  });

  await page.waitForFunction(() => document.querySelectorAll(".run-sessions-row").length >= 2, undefined, { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector("#bot-summary")?.textContent.includes("待你看"), undefined, { timeout: 8000 });

  // 1) 摘要与 pill 计数准确：不将待你看计入等你处理
  const counts = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    pill: document.querySelector('[data-bot-id="dev"] .attention-pill')?.textContent || "",
  }));
  assert.ok(counts.summary.includes("等你处理 1") && counts.summary.includes("待你看 2"), `summary split: ${JSON.stringify(counts)}`);
  assert.ok(!counts.summary.includes("等你处理 3"), `summary must not merge counts: ${counts.summary}`);
  assert.equal(counts.pill, "待你处理 3", `mixed pill label: ${counts.pill}`);
  const runPillInfo = await page.evaluate(() => {
    const pill = document.querySelector('[data-bot-id="dev"] .run-pill');
    return { label: pill?.querySelector(".run-label")?.textContent || "", title: pill?.title || "", expanded: pill?.getAttribute("aria-expanded") };
  });
  assert.equal(runPillInfo.label, "运行 2", `concise run pill label: ${JSON.stringify(runPillInfo)}`);
  assert.ok(!runPillInfo.label.includes("T-") && runPillInfo.title.length > 0, "run pill shows count only on face");
  assert.ok(runPillInfo.expanded === "true" || runPillInfo.expanded === "false");

  // 1a-2) 取消 bot 组、状态分段上移合并一行（含全部知道图标按钮出现时也不溢出）
  const toolbarInfo = await page.evaluate(() => {
    const tb = document.querySelector(".list-toolbar").getBoundingClientRect();
    const mode = document.querySelector("#mode-switch").getBoundingClientRect();
    const bar = document.querySelector("#inbox-view-bar").getBoundingClientRect();
    const chips = [...document.querySelectorAll("#inbox-view-bar [data-inbox-view]")].map((el) => ({
      v: el.dataset.inboxView,
      top: el.getBoundingClientRect().top,
      h: Math.round(el.getBoundingClientRect().height),
    }));
    return {
      scopeGone: !document.querySelector("#bot-scope-row") && !document.querySelector("#bot-scope-all") && !document.querySelector("#bot-scope-related"),
      barInToolbar: Boolean(document.querySelector(".list-toolbar > #inbox-view-bar")),
      barIsSegment: document.querySelector("#inbox-view-bar").classList.contains("segmented-group"),
      order: chips.map((c) => c.v),
      sameTop: chips.every((c) => Math.abs(c.top - mode.top) <= 2),
      heights: [...new Set(chips.map((c) => c.h))],
      tbH: Math.round(tb.height),
      barLeftAfterMode: bar.left >= mode.right - 1,
      tbSW: document.querySelector(".list-toolbar").scrollWidth,
      tbCW: document.querySelector(".list-toolbar").clientWidth,
      docSW: document.documentElement.scrollWidth,
      summaryWrapOverflow: (() => { const el = document.querySelector('#bot-summary'); return el.scrollHeight - el.clientHeight; })(),
      ackVisible: !document.querySelector("#inbox-ack-all-btn").hidden,
    };
  });
  assert.equal(toolbarInfo.scopeGone, true);
  assert.equal(toolbarInfo.barInToolbar && toolbarInfo.barIsSegment, true);
  assert.deepEqual(toolbarInfo.order, ["all", "action", "running", "snoozed", "recent"]);
  assert.equal(toolbarInfo.sameTop, true, `merged toolbar all on one row: ${JSON.stringify(toolbarInfo)}`);
  assert.deepEqual(toolbarInfo.heights, [24]);
  assert.equal(toolbarInfo.barLeftAfterMode, true);
  assert.ok(toolbarInfo.tbSW <= toolbarInfo.tbCW + 1 && toolbarInfo.docSW <= 360, `360 toolbar no overflow: ${JSON.stringify(toolbarInfo)}`);
  assert.equal(toolbarInfo.ackVisible, true, "ack-all icon shown when fyi items exist");
  assert.ok(toolbarInfo.summaryWrapOverflow <= 3, `header summary stays single-line without wrap clipping: ${toolbarInfo.summaryWrapOverflow}`);

  // 触屏 coarse 360px 且全部知道图标出现（顶栏 5 图标）时，Bot工作台 标题仍完整不省略
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }] });
  await new Promise((r) => setTimeout(r, 150));
  const coarseTitle = await page.evaluate(() => {
    const t = document.querySelector(".pane-heading strong");
    const h = document.querySelector(".pane-heading").getBoundingClientRect();
    const a = document.querySelector(".pane-actions").getBoundingClientRect();
    return { fits: t.scrollWidth <= t.clientWidth + 1, text: t.textContent, overlap: h.right > a.left + 0.5, docSW: document.documentElement.scrollWidth };
  });
  assert.ok(coarseTitle.fits && !coarseTitle.overlap && coarseTitle.docSW <= 360, `coarse 360 title full with ack icon: ${JSON.stringify(coarseTitle)}`);
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });
  await new Promise((r) => setTimeout(r, 80));

  // 状态决定 Bot 显示范围：全部含主 Bot（无待办也显示），待处理/进行中只含有对应项的 Bot
  await page.click('[data-inbox-view="action"]');
  await page.waitForFunction(() => !document.querySelector('[data-bot-id="matrix"]') && Boolean(document.querySelector('[data-bot-id="dev"]')), undefined, { timeout: 5000 });
  await page.click('[data-inbox-view="all"]');
  await page.waitForFunction(() => Boolean(document.querySelector('[data-bot-id="matrix"]')), undefined, { timeout: 5000 });

  // 1b) 轮次常驻显示、20px 等高、未知不显示、随轮询自动更新
  await page.waitForSelector('.run-sessions-row[data-session-key="s-run"] .row-turns-chip', { timeout: 5000 });
  const turnInit = await page.evaluate(() => {
    const chip = document.querySelector('.run-sessions-row[data-session-key="s-run"] .row-turns-chip');
    const status = document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-status');
    const r = chip.getBoundingClientRect();
    return {
      text: chip.textContent,
      h: Math.round(r.height),
      sameTopAsStatus: Math.abs(r.top - status.getBoundingClientRect().top) <= 1,
      nonumHasChip: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-nonum"] .row-turns-chip')),
      attText: document.querySelector('.attention-row .row-turns-chip')?.textContent || "",
      docSW: document.documentElement.scrollWidth,
    };
  });
  assert.equal(turnInit.text, "3 轮", `initial turns chip text: ${JSON.stringify(turnInit)}`);
  assert.equal(turnInit.h, 20, "turns chip 20px height matching frame spec");
  assert.equal(turnInit.sameTopAsStatus, true, "turns chip top-aligned with status chip");
  assert.equal(turnInit.nonumHasChip, false, "unknown turns hide chip instead of fake 0");
  assert.equal(turnInit.attText, "5 轮", "unmerged attention row also shows session turns");
  assert.ok(turnInit.docSW <= 360);

  await page.evaluate(() => {
    window.testState.board.sessionMeta["s-run"].turns = 8;
    window.testState.board.sessionMeta["other-1"].turns = 6;
  });
  await page.click('[data-inbox-view="action"]');
  await page.click('[data-inbox-view="all"]');
  await page.waitForFunction(
    () => document.querySelector('.run-sessions-row[data-session-key="s-run"] .row-turns-chip')?.textContent === "8 轮"
      && document.querySelector('.attention-row .row-turns-chip')?.textContent === "6 轮",
    undefined,
    { timeout: 6000 },
  );

  // 2) 无编号行标题不被 48px 隐形占位推右
  const offsets = await page.evaluate(() => {
    const info = (k) => {
      const r = document.querySelector(`.run-sessions-row[data-session-key="${k}"]`);
      const rowLeft = r.getBoundingClientRect().left;
      const titleLeft = r.querySelector(".run-sessions-title-text").getBoundingClientRect().left;
      return titleLeft - rowLeft;
    };
    return { num: info("s-run"), noNum: info("s-nonum") };
  });
  assert.ok(offsets.num >= 8 && offsets.num <= 20 && Math.abs(offsets.num - offsets.noNum) <= 3, `uniform color-bar title alignment: ${JSON.stringify(offsets)}`);

  // 3) 短暂故障容忍：A 短暂失败恢复不提示；B 持续失败满 10s 且 >=3 次才提示且稳定；C 恢复自动清除并重置宽限
  await page.evaluate(() => {
    const realNow = Date.now.bind(Date);
    let offset = 0;
    Date.now = () => realNow() + offset;
    window.__clock = { advance: (ms) => { offset += ms; } };
  });
  const liveAttempt = async (advanceMs) => {
    const before = await page.evaluate(() => window.testState.livePolls || 0);
    if (advanceMs) await page.evaluate((ms) => window.__clock.advance(ms), advanceMs);
    await page.evaluate(() => window.testState.watchCb?.());
    await page.waitForFunction((n) => (window.testState.livePolls || 0) > n, before, { timeout: 5000 });
    await new Promise((r2) => setTimeout(r2, 120));
  };

  // A. 短暂失败（约 4.5 秒）后恢复：横幅始终不出现、摘要不变、上次数据保留
  await page.evaluate(() => { window.testState.liveFail = true; });
  await liveAttempt(0);
  await liveAttempt(3000);
  const briefState = await page.evaluate(() => ({
    alertHidden: document.querySelector("#status-inline-alert").hidden,
    sRunVisible: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-run"]')),
    sNonumVisible: Boolean(document.querySelector('.run-sessions-row[data-session-key="s-nonum"]')),
    summary: document.querySelector("#bot-summary").textContent,
  }));
  assert.equal(briefState.alertHidden, true, "transient failures do NOT show banner within grace");
  assert.ok(briefState.sRunVisible && briefState.sNonumVisible, "transient failure keeps last good session rows");
  assert.ok(!briefState.summary.includes("重试中") && !briefState.summary.includes("运行状态未知"), `summary stays calm in grace: ${briefState.summary}`);
  await page.evaluate(() => { window.testState.liveFail = false; });
  await liveAttempt(1500);
  assert.equal(await page.evaluate(() => document.querySelector("#status-inline-alert").hidden), true, "still no banner after brief recovery");

  // 防交替闪：恢复后再抖 1 次短失败也不弹
  await page.evaluate(() => { window.testState.liveFail = true; });
  await liveAttempt(800);
  assert.equal(await page.evaluate(() => document.querySelector("#status-inline-alert").hidden), true, "post-recovery short blip does not re-show banner");
  await page.evaluate(() => { window.testState.liveFail = false; });
  await liveAttempt(500);

  // B. 持续失败：5s/2 次仍不弹，满 10s 且第 3 次连续失败才出现轻量提示且保留数据；持续期不闪
  await page.evaluate(() => { window.testState.liveFail = true; });
  await liveAttempt(0);
  await liveAttempt(5000);
  assert.equal(await page.evaluate(() => document.querySelector("#status-inline-alert").hidden), true, "2 failures over 5s still inside grace");
  await liveAttempt(5500);
  await page.waitForSelector("#status-inline-alert:not([hidden])", { timeout: 5000 });
  const persistentInfo = await page.evaluate(() => ({
    text: document.querySelector("#status-inline-alert-text").textContent,
    rowsKept: document.querySelectorAll('.run-sessions-row[data-session-key="s-run"], .run-sessions-row[data-session-key="s-nonum"]').length,
    summary: document.querySelector("#bot-summary").textContent,
  }));
  assert.ok(persistentInfo.text.includes("模拟运行超时") && persistentInfo.text.includes("运行状态"), `persistent banner real reason: ${persistentInfo.text}`);
  assert.equal(persistentInfo.rowsKept, 2, "persistent failure still keeps last good data rows");
  assert.ok(persistentInfo.summary.includes("重试中"), `summary shows persistent retry hint: ${persistentInfo.summary}`);
  await liveAttempt(3000);
  assert.equal(await page.evaluate(() => document.querySelector("#status-inline-alert").hidden), false, "banner stays steady during ongoing outage");

  // C. 恢复成功一轮后自动清除提示与摘要重试字样（保持时钟单调不跳回）
  await page.evaluate(() => { window.testState.liveFail = false; });
  await liveAttempt(2500);
  await page.waitForFunction(() => document.querySelector("#status-inline-alert").hidden, undefined, { timeout: 5000 });
  const recoveredInfo = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    rows: document.querySelectorAll(".run-sessions-row").length,
  }));
  assert.ok(!recoveredInfo.summary.includes("重试中") && recoveredInfo.summary.includes("运行中会话 2"), `summary restored after recovery: ${recoveredInfo.summary}`);
  assert.ok(recoveredInfo.rows >= 2);

  // 4) 看板接口瞬时失败：短暂退避不连打坏接口、保留旧进度，恢复后自动更新
  await page.waitForFunction(() => document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-doing-text')?.textContent === "第一版进展", undefined, { timeout: 6000 });
  await page.evaluate(() => {
    window.testState.boardFail = true;
    window.testState.board.progressBySession["s-run"].doing = "恢复后的进展";
  });
  const triggerBoardPoll = async () => {
    await page.click('[data-inbox-view="action"]');
    await page.click('[data-inbox-view="all"]');
  };
  const beforeCalls = await page.evaluate(() => window.testState.boardCalls);
  await triggerBoardPoll();
  await page.waitForFunction((n) => window.testState.boardCalls > n, beforeCalls, { timeout: 5000 });
  const afterFirstFailCalls = await page.evaluate(() => window.testState.boardCalls);

  await new Promise((r) => setTimeout(r, 300));
  await triggerBoardPoll();
  await new Promise((r) => setTimeout(r, 500));
  const backoffCalls = await page.evaluate(() => ({
    calls: window.testState.boardCalls,
    doingStillOld: document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-doing-text')?.textContent,
  }));
  assert.equal(backoffCalls.calls, afterFirstFailCalls, `backoff prevents hammering failed board: ${backoffCalls.calls} vs ${afterFirstFailCalls}`);
  assert.equal(backoffCalls.doingStillOld, "第一版进展", `progress retained while board retrying: ${backoffCalls.doingStillOld}`);

  await page.evaluate(() => { window.testState.boardFail = false; });
  await page.waitForFunction(
    () => document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-doing-text')?.textContent === "恢复后的进展",
    undefined,
    { timeout: 15000 },
  );

  // 4a-2) 彩色竖条点击打开正确目标，详情卡内保留具体编号
  const sRunKind = await page.evaluate(() => document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-id-slot')?.dataset.kind);
  assert.equal(sRunKind, "item", "s-run with T-57 badge gets item blue bar");
  await page.click('.run-sessions-row[data-session-key="s-run"] .run-id-slot');
  await page.waitForFunction(() => window.testState.serviceCalls.some((c) => c.tool === "open_chat" && c.args.room === "r-item" && c.args.seq === 777), undefined, { timeout: 5000 });
  await page.click('.run-sessions-row[data-session-key="s-nonum"] .run-id-slot');
  await page.waitForFunction(() => window.testState.openedSessions.includes("s-nonum"), undefined, { timeout: 5000 });
  await page.click('.run-sessions-row[data-session-key="s-run"] .detail-toggle');
  await page.waitForSelector('.run-sessions-row[data-session-key="s-run"] .run-detail-card');
  const detailTagText = await page.evaluate(() => document.querySelector('.run-sessions-row[data-session-key="s-run"] .detail-tags')?.textContent || "");
  assert.ok(detailTagText.includes("T-57"), `detail card keeps concrete item number: ${detailTagText}`);
  await page.click('.run-sessions-row[data-session-key="s-run"] .detail-toggle');
  await page.waitForFunction(() => !document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-detail-card'));

  // 4b) 第二行 meta 跨满整行宽度（长文本延伸到话题按钮下方），320/360 多种宽度不溢出
  await page.evaluate(() => {
    window.testState.board.progressBySession["s-run"].doing = "写 0.9.38 实现与测试，运行官方回归并安装到本机";
  });
  await page.click('[data-inbox-view="action"]');
  await page.click('[data-inbox-view="all"]');
  await page.waitForFunction(() => document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-doing-text')?.textContent.includes("0.9.38"), undefined, { timeout: 6000 });

  for (const width of [360, 320]) {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 150));
    const layout = await page.evaluate(() => {
      const row = document.querySelector('.run-sessions-row[data-session-key="s-run"]');
      const meta = row.querySelector(".run-sessions-meta");
      const extra = row.querySelector(".run-extra-actions");
      const doing = row.querySelector(".run-doing-text");
      const chatBtn = row.querySelector(".chat-action");
      const rr = row.getBoundingClientRect();
      const mr = meta.getBoundingClientRect();
      const er = extra.getBoundingClientRect();
      const dr = doing.getBoundingClientRect();
      const cr = chatBtn?.getBoundingClientRect();
      return {
        metaRightGapToRow: rr.right - mr.right,
        extraRightGapToRow: rr.right - er.right,
        doingExtendsPastChatLeft: cr ? dr.right > cr.left + 10 : true,
        verticalOverlapWithChat: cr ? dr.bottom > cr.bottom && dr.top < cr.bottom && mr.top < cr.bottom - 1 : false,
        metaBottomAfterChat: cr ? mr.top >= cr.bottom - 2 : true,
        docSW: document.documentElement.scrollWidth,
      };
    });
    assert.ok(Math.abs(layout.metaRightGapToRow) <= 2, `meta spans full row width at ${width}: ${JSON.stringify(layout)}`);
    assert.ok(Math.abs(layout.extraRightGapToRow) <= 2, `detail icons flush to row right at ${width}: ${JSON.stringify(layout)}`);
    assert.ok(layout.doingExtendsPastChatLeft, `doing text uses space under topic buttons at ${width}: ${JSON.stringify(layout)}`);
    assert.equal(layout.metaBottomAfterChat, true, `line2 meta sits below line1 buttons without overlap: ${JSON.stringify(layout)}`);
    assert.ok(layout.docSW <= width + 1, `no horizontal overflow at ${width}: ${layout.docSW}`);
    assert.ok(await page.evaluate(() => document.querySelector(".list-toolbar").scrollWidth <= document.querySelector(".list-toolbar").clientWidth + 1), `toolbar no overflow at ${width}`);
  }
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 900, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 120));

  // 5) 编辑模式 360px：隐藏冗余 run-pill，长 Bot 名称完整不省略，顶栏 4 图标不压标题
  await page.click("#edit-mode-toggle");
  await new Promise((r) => setTimeout(r, 300));
  const editInfo = await page.evaluate(() => {
    const nameEl = document.querySelector('[data-bot-id="dev"] .bot-name');
    const titleEl = document.querySelector(".pane-heading strong");
    const runPill = document.querySelector('[data-bot-id="dev"] .bot-head .run-pill');
    const actions = document.querySelector(".pane-actions").getBoundingClientRect();
    const heading = document.querySelector(".pane-heading").getBoundingClientRect();
    return {
      runPillVisible: Boolean(runPill) && runPill.getBoundingClientRect().width > 0,
      nameOverflow: nameEl.scrollWidth - nameEl.clientWidth,
      nameText: nameEl.textContent,
      titleOverflow: titleEl.scrollWidth - titleEl.clientWidth,
      titleText: titleEl.textContent,
      headIcons: document.querySelectorAll(".pane-actions button:not([hidden])").length,
      editRowTitleWidth: (() => { const t = document.querySelector('.run-sessions-row[data-session-key="s-run"] .run-sessions-title-text'); return t ? t.getBoundingClientRect().width : 0; })(),
      editRowHeight: Math.round(document.querySelector('.run-sessions-row[data-session-key="s-run"]').getBoundingClientRect().height),
      overlap: heading.right > actions.left + 0.5,
      docSW: document.documentElement.scrollWidth,
    };
  });
  assert.ok(editInfo.runPillVisible, `run pill stays available in edit mode: ${JSON.stringify(editInfo)}`);
  assert.ok(editInfo.nameOverflow <= 1, `bot name not crushed in edit mode: ${JSON.stringify(editInfo)}`);
  assert.equal(editInfo.titleText, "Bot工作台");
  assert.ok(editInfo.titleOverflow <= 1, `header title full visible: ${JSON.stringify(editInfo)}`);
  assert.ok(editInfo.headIcons >= 4 && editInfo.headIcons <= 5, `visible header icons 4 or 5 with conditional ack: ${editInfo.headIcons}`);
  assert.equal(editInfo.overlap, false);
  assert.ok(editInfo.docSW <= 360);

  await page.click("#view-mode-toggle");
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });
  console.log("poll resilience browser test passed");
}
