import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runTagPlacementBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "tag-p-snap", pluginVersion: "0.9.57", pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
      { id: "other", name: "内容运营", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-other", face: "heart" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const live = [
    { key: "s-m1", title: "合并事项标题超长测试用于窄屏省略号验证整齐度", status: "running", activity: "thinking", updatedAt: now - 1000, model: "m1", taskRecord: 88, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-wait", title: "等待确认的会话", status: "waiting", updatedAt: now - 2000, model: "m1", assistant: { id: "ai-other", name: "内容运营" } },
  ];
  const items = [
    { id: "m-att", whoUid: "ai-dev", title: "合并事项标题超长测试用于窄屏省略号验证整齐度", oneLineSummary: "正在处理合并任务正文进展", sessionKey: "s-m1", room: "r1", seq: 88, itemNo: 88, thread: 88, badge: { text: "T-88" }, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 500 },
    { id: "u-att", whoUid: "ai-other", title: "普通待办事项标题", oneLineSummary: "普通待办第二行正文摘要内容", sessionKey: "s-att-only", room: "r2", seq: 99, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 800 },
  ];
  const board = {
    ok: true, items, kept: [], recent: [], p0: null, counts: { action: 0, fyi: 2 },
    sessionMeta: { "s-m1": { model: "m1", room: "r1", turns: 4 }, "s-wait": { model: "m1", room: "r3" } },
    progressBySession: {
      "s-m1": { doing: "正在处理合并任务正文进展", state: "running" },
      "s-wait": { doing: "等待你确认下一步操作", state: "waiting" },
    },
    sessionQueues: {}, badgesBySession: {}, tasksBySession: { "s-m1": { thread: 88, room: "r1" } }, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (liveData = live, itemsData = items, boardData = board) => {
    const useBoard = { ...boardData, items: itemsData };
    const mock = `
      window.testState = { storage: {}, live: ${JSON.stringify(liveData)}, board: ${JSON.stringify(useBoard)}, opened: [], openBot: [], watchCb: null };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: {
          title: () => {}, toast: () => {}, display: () => "panel",
          openSession: async (k) => { window.testState.opened.push(k); },
        },
        sessions: { watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }) },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.board.items) };
            if (tool === "get_session_targets") return { ok: true, targets: { "s-m1": { room: "r1", seq: 88 }, "s-wait": { room: "r3", seq: 77 } }, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "open_bot_chat") { window.testState.openBot.push(args); return { ok: true }; }
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  const mount = async (width, coarse, overrides = {}) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(overrides.live || live, overrides.items || items, overrides.board || board),
    });
    await page.waitForFunction(() => {
      return document.querySelector('.run-sessions-row[data-session-key="s-m1"] .merged-att-state')
        && document.querySelector('.attention-row[data-attention-id="u-att"] .attention-state');
    }, undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 150));
  };

  const measureDetail = () => page.evaluate(() => {
    const centerY = (r) => r.top + r.height / 2;
    const row = document.querySelector('.run-sessions-row[data-session-key="s-m1"]');
    const meta = row.querySelector(".run-sessions-meta");
    const titleText = row.querySelector(".run-sessions-title-text").getBoundingClientRect();
    const st = row.querySelector(".run-status").getBoundingClientRect();
    const at = row.querySelector(".merged-att-state").getBoundingClientRect();
    const doing = row.querySelector(".run-doing-text");
    const dr = doing.getBoundingClientRect();
    const rowR = row.getBoundingClientRect();
    const actions = row.querySelector(".run-actions").getBoundingClientRect();

    const aRow = document.querySelector('.attention-row[data-attention-id="u-att"]');
    const aInfo = aRow.querySelector(".attention-info");
    const aState = aRow.querySelector(".attention-state").getBoundingClientRect();
    const aTitle = aRow.querySelector(".attention-title").getBoundingClientRect();
    const aDoing = aRow.querySelector(".attention-doing");
    const aDr = aRow.querySelector(".attention-doing-text").getBoundingClientRect();
    const aRowR = aRow.getBoundingClientRect();

    return {
      stParentIsTitle: row.querySelector(".run-status").parentElement === row.querySelector(".run-sessions-title"),
      titleBeforeTags: titleText.left < st.left - 1 && titleText.left < at.left - 1,
      atParentIsTitle: row.querySelector(".merged-att-state").parentElement === row.querySelector(".run-sessions-title"),
      metaHasNoTags: meta.querySelectorAll(".run-status, .merged-att-state").length === 0,
      stHeight: st.height, atHeight: at.height,
      stCenterDiff: Math.abs(centerY(st) - centerY(titleText)),
      atCenterDiff: Math.abs(centerY(at) - centerY(titleText)),
      tagStAboveMeta: st.bottom <= meta.getBoundingClientRect().top + 2,
      tagAtAboveMeta: at.bottom <= meta.getBoundingClientRect().top + 2,
      tagsBeforeActions: at.right <= actions.left + 1 && st.right <= actions.left + 1,
      doingPaddingLeft: getComputedStyle(doing).paddingLeft,
      doingBoxLeftDiff: Math.abs(dr.left - rowR.left),
      titleLeftOffset: titleText.left - rowR.left,
      doingTopBelowTitle: dr.top >= titleText.bottom - 1,

      aTitleBeforeState: aTitle.left < aState.left - 1,
      aStateParentInfo: aInfo.querySelector(".attention-state") === aRow.querySelector(".attention-state") && aRow.querySelector(".attention-state").parentElement === aInfo,
      aDoingHasNoTag: aDoing.querySelectorAll(".attention-state").length === 0,
      aDoingFirstIsText: aDoing.firstElementChild === aRow.querySelector(".attention-doing-text"),
      aTagHeight: aState.height,
      aCenterDiff: Math.abs(centerY(aState) - centerY(aTitle)),
      aTagAboveDoing: aState.bottom <= aDoing.getBoundingClientRect().top + 2,
      aDoingPadLeft: getComputedStyle(aRow.querySelector(".attention-doing-text")).paddingLeft,
      aDoingBoxLeftDiff: Math.abs(aDr.left - aRowR.left),
      aTitleLeftOffset: aTitle.left - aRowR.left,
      docSW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      titleOverflow: getComputedStyle(row.querySelector(".run-sessions-title-text")).overflow,
    };
  });

  const assertDetail = (m, label) => {
    assert.equal(m.stParentIsTitle, true, `${label}: run-status 父容器应为第一行标题`);
    assert.equal(m.titleBeforeTags, true, `${label}: 详细模式标签必须在标题文字后面（titleText.left < status.left）`);
    assert.equal(m.aTitleBeforeState, true, `${label}: 普通待办标签也必须在标题文字后面`);
    assert.equal(m.atParentIsTitle, true, `${label}: merged-att-state 父容器应为第一行标题`);
    assert.equal(m.metaHasNoTags, true, `${label}: 第二行 meta 不应再有状态标签`);
    assert.ok(Math.abs(m.stHeight - 20) < 0.5 && Math.abs(m.atHeight - 20) < 0.5);
    assert.ok(m.stCenterDiff <= 2 && m.atCenterDiff <= 2, `${label}: 第一行标签与标题中线对齐 ${m.stCenterDiff}, ${m.atCenterDiff}`);
    assert.ok(m.tagStAboveMeta && m.tagAtAboveMeta, `${label}: 状态标签完全位于第二行上方不压正文`);
    assert.ok(m.tagsBeforeActions, `${label}: 第一行标签不被右侧按钮挤压裁切`);
    assert.equal(m.doingPaddingLeft, "13px");
    assert.ok(m.doingBoxLeftDiff <= 1.5, `${label}: 第二行正文盒左沿与行左对齐 ${m.doingBoxLeftDiff}`);
    assert.ok(Math.abs(m.titleLeftOffset - 13) <= 2, `${label}: 标题文字左沿距行左约 13px（正文左缩进与之对齐） ${m.titleLeftOffset}`);
    assert.equal(m.doingTopBelowTitle, true, `${label}: 正文在标题行下方`);

    assert.equal(m.aStateParentInfo, true, `${label}: 普通待办 .attention-state 移入 .attention-info`);
    assert.equal(m.aDoingHasNoTag, true);
    assert.equal(m.aDoingFirstIsText, true, `${label}: 普通待办第二行以正文起头`);
    assert.ok(Math.abs(m.aTagHeight - 20) < 0.5);
    assert.ok(m.aCenterDiff <= 2);
    assert.ok(m.aTagAboveDoing);
    assert.equal(m.aDoingPadLeft, "13px");
    assert.ok(m.aDoingBoxLeftDiff <= 1.5);
    assert.ok(Math.abs(m.aTitleLeftOffset - 13) <= 2, `${label}: 待办标题文字左沿与第二行正文缩进一致 ${m.aTitleLeftOffset}`);
    assert.ok(m.docSW <= m.innerW + 1, `${label}: 不横向溢出 ${m.docSW} <= ${m.innerW}`);
    assert.equal(m.titleOverflow, "hidden");
  };

  for (const [width, coarse, label] of [[360, true, "mobile-360-coarse"], [360, false, "mobile-360-fine"], [390, true, "mobile-390"], [1280, false, "desktop"]]) {
    await mount(width, coarse);
    const m = await measureDetail();
    assertDetail(m, label);
    if (width === 360 && coarse) {
      if (screenshotDir) {
        await mkdir(screenshotDir, { recursive: true });
        await page.screenshot({ path: path.join(screenshotDir, "tag-row1-mobile-360.png") });
      }

      // 精简模式兼容：拍平后仍单行，状态标签与竖线/标题同一行中线，正文隐藏
      await page.click("#sync-settings-toggle");
      await page.click("#density-compact-btn");
      await page.click("#sync-settings-close");
      await page.waitForFunction(() => document.body.classList.contains("density-compact"));
      await new Promise((r) => setTimeout(r, 120));
      const compact = await page.evaluate(() => {
        const r = document.querySelector('.run-sessions-row[data-session-key="s-m1"]');
        const parts = [r.querySelector(".run-id-slot"), r.querySelector(".run-status"), r.querySelector(".merged-att-state"), r.querySelector(".run-sessions-title-text")].map((el) => {
          const b = el.getBoundingClientRect(); return b.top + b.height / 2;
        });
        const attR = [...document.querySelectorAll(".attention-row")].find((el) => el.querySelector(".attention-state"));
        const attTitleLeft = attR.querySelector(".attention-title").getBoundingClientRect().left;
        const attStateLeft = attR.querySelector(".attention-state").getBoundingClientRect().left;
        return {
          titleLeft: r.querySelector(".run-sessions-title-text").getBoundingClientRect().left,
          stLeft: r.querySelector(".run-status").getBoundingClientRect().left,
          atLeft: r.querySelector(".merged-att-state").getBoundingClientRect().left,
          attTitleLeft, attStateLeft,
          spread: Math.max(...parts) - Math.min(...parts),
          doingDisplay: getComputedStyle(r.querySelector(".run-doing-text")).display,
          sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        };
      });
      assert.ok(compact.spread <= 2, `精简模式标签与标题仍单行对齐: ${compact.spread}`);
      assert.ok(compact.titleLeft < compact.stLeft - 1 && compact.titleLeft < compact.atLeft - 1, `精简模式标题文字必须在状态标签前面: ${JSON.stringify(compact)}`);
      assert.ok(compact.attTitleLeft < compact.attStateLeft - 1, `精简模式普通待办也是标题在前、标签在后: ${JSON.stringify(compact)}`);
      if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "tag-compact-order-360.png") });
      assert.equal(compact.doingDisplay, "none");
      assert.ok(compact.sw <= compact.iw + 1);
      await page.click('.run-sessions-row[data-session-key="s-m1"] .detail-toggle');
      await page.waitForSelector('.run-sessions-row[data-session-key="s-m1"] .run-detail-card');
      const cardPos = await page.evaluate(() => {
        const r = document.querySelector('.run-sessions-row[data-session-key="s-m1"]');
        return r.querySelector(".run-detail-card").getBoundingClientRect().top >= r.querySelector(".run-sessions-title-text").getBoundingClientRect().bottom - 1;
      });
      assert.equal(cardPos, true, "精简模式展开详情卡时详情卡仍位于首行下方");
      await page.click('.run-sessions-row[data-session-key="s-m1"] .detail-toggle');
      await page.waitForFunction(() => !document.querySelector('.run-sessions-row[data-session-key="s-m1"] .run-detail-card'));

      await page.click("#sync-settings-toggle");
      await page.click("#density-detail-btn");
      await page.click("#sync-settings-close");
      await page.waitForFunction(() => !document.body.classList.contains("density-compact"));
      await new Promise((r) => setTimeout(r, 120));
      assertDetail(await measureDetail(), "切回详细模式后");
    }
  }

  // 上移后的按钮型状态标签（waiting 的 .run-status）点击仍打开对应会话，且不触发开 Bot 聊天或面板误切
  await mount(360, true);
  await page.click('.run-sessions-row[data-session-key="s-wait"] button.run-status.waiting');
  await page.waitForFunction(() => window.testState.opened.includes("s-wait"), undefined, { timeout: 3000 });
  assert.equal(await page.evaluate(() => window.testState.openBot.length), 0, "点状态标签不应误开 Bot 聊天窗口");

  // ── 补充专测（#2244）：「等你回复」与「待你看」同规则上移第一行，双状态顺序/间距/回复框与输入保留 ──
  const askLive = [
    ...live,
    { key: "s-ask", title: "双标签合并事项", status: "running", activity: "thinking", updatedAt: now - 1100, model: "m1", taskRecord: 99, assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const askItems = [
    ...items,
    { id: "ask-att", whoUid: "ai-dev", title: "双标签合并事项标题", oneLineSummary: "合并等你回复摘要", sessionKey: "s-ask", room: "r1", seq: 99, itemNo: 99, thread: 99, badge: { text: "T-99" }, bucket: "must_decide", waitState: "asking", isAction: true, canReplyInline: true, priority: 1, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 400 },
    { id: "u-ask", whoUid: "ai-other", title: "普通等你回复事项", oneLineSummary: "普通等你回复第二行摘要正文", sessionKey: "s-u-ask", room: "r2", seq: 77, bucket: "must_decide", waitState: "asking", isAction: true, canReplyInline: true, priority: 1, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 600 },
  ];
  const askBoard = {
    ...board,
    sessionMeta: { ...board.sessionMeta, "s-ask": { model: "m1", room: "r1", turns: 6 } },
    tasksBySession: { ...(board.tasksBySession || {}), "s-ask": { thread: 99, room: "r1" } },
    progressBySession: { ...board.progressBySession, "s-ask": { doing: "正在编写合并任务的第二行正文进展", state: "running" } },
  };
  await mount(360, true, { live: askLive, items: askItems, board: askBoard });
  await page.waitForSelector('.run-sessions-row[data-session-key="s-ask"] .merged-att-state');
  await page.waitForFunction(() => {
    const m = document.querySelector('.run-sessions-row[data-session-key="s-ask"]');
    return m?.querySelector(".merged-att-state")?.textContent === "等你回复" && m.querySelector(".merged-reply-handle .attention-reply-input");
  }, undefined, { timeout: 5000 });

  const mergedAsk = await page.evaluate(() => {
    const row = document.querySelector('.run-sessions-row[data-session-key="s-ask"]');
    const title = row.querySelector(".run-sessions-title");
    const stEl = row.querySelector(".run-status");
    const atEl = row.querySelector(".merged-att-state");
    const st = stEl.getBoundingClientRect(), at = atEl.getBoundingClientRect();
    const meta = row.querySelector(".run-sessions-meta");
    const doing = row.querySelector(".run-doing-text");
    const input = row.querySelector(".merged-reply-handle .attention-reply-input");
    return {
      stText: stEl.textContent.trim(),
      atText: atEl.textContent.trim(),
      stParentTitle: stEl.parentElement === title,
      atParentTitle: atEl.parentElement === title,
      stBeforeAt: Boolean(stEl.compareDocumentPosition(atEl) & Node.DOCUMENT_POSITION_FOLLOWING),
      gap: at.left - st.right,
      stH: st.height, atH: at.height,
      centerDiff: Math.abs((st.top + st.height / 2) - (at.top + at.height / 2)),
      tagsAboveMeta: Math.max(st.bottom, at.bottom) <= meta.getBoundingClientRect().top + 2,
      doingPadLeft: getComputedStyle(doing).paddingLeft,
      metaHasNoTags: meta.querySelectorAll(".run-status, .merged-att-state").length === 0,
      inputVisible: input.getBoundingClientRect().height > 0,
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    };
  });
  assert.equal(mergedAsk.atText, "等你回复");
  assert.equal(mergedAsk.stParentTitle && mergedAsk.atParentTitle, true, "思考中与等你回复都应在第一行标题内");
  assert.equal(mergedAsk.stBeforeAt, true, "顺序应为运行状态在前、事项状态（等你回复）在后");
  assert.ok(mergedAsk.gap >= 4 && mergedAsk.gap <= 6, `双状态标签间距应为 5px，实际 ${mergedAsk.gap}`);
  assert.ok(Math.abs(mergedAsk.stH - 20) < 0.5 && Math.abs(mergedAsk.atH - 20) < 0.5);
  assert.ok(mergedAsk.centerDiff <= 1.5);
  assert.ok(mergedAsk.tagsAboveMeta && mergedAsk.metaHasNoTags, "双标签上移后第二行只留对齐正文");
  assert.equal(mergedAsk.doingPadLeft, "13px");
  assert.equal(mergedAsk.inputVisible, true, "「等你回复」的回复输入框保留可见");
  assert.ok(mergedAsk.sw <= mergedAsk.iw + 1, `360px 无横向溢出: ${mergedAsk.sw}`);

  const askInputSel = '.run-sessions-row[data-session-key="s-ask"] .merged-reply-handle .attention-reply-input';
  await page.fill(askInputSel, "可以，按这个方案继续");
  await page.evaluate(() => window.testState.watchCb?.());
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await page.evaluate((s) => document.querySelector(s)?.value, askInputSel), "可以，按这个方案继续", "输入回复后轮询仍保留回复草稿");

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "tag-row1-ask-reply-360.png") });
  }

  // 普通未合并「等你回复」行
  await page.waitForFunction(() => {
    const r = document.querySelector('.attention-row[data-attention-id="u-ask"]');
    return r?.querySelector(".attention-state")?.textContent === "等你回复" && r.querySelector(".attention-handle .attention-reply-input");
  }, undefined, { timeout: 5000 });
  const plainAsk = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="u-ask"]');
    const info = row.querySelector(".attention-info");
    const st = row.querySelector(".attention-state");
    const sr = st.getBoundingClientRect(), tr = row.querySelector(".attention-title").getBoundingClientRect();
    const doing = row.querySelector(".attention-doing");
    return {
      text: st.textContent.trim(),
      parentInfo: st.parentElement === info,
      inTitleLine: sr.top < doing.getBoundingClientRect().top - 10,
      h: sr.height,
      centerDiff: Math.abs((sr.top + sr.height / 2) - (tr.top + tr.height / 2)),
      doingFirstIsText: doing.firstElementChild === row.querySelector(".attention-doing-text"),
      inputPresent: !!row.querySelector(".attention-handle .attention-reply-input"),
    };
  });
  assert.equal(plainAsk.text, "等你回复");
  assert.equal(plainAsk.parentInfo && plainAsk.inTitleLine, true);
  assert.equal(plainAsk.h, 20);
  assert.ok(plainAsk.centerDiff <= 2);
  assert.equal(plainAsk.doingFirstIsText && plainAsk.inputPresent, true);

  const uInputSel = '.attention-row[data-attention-id="u-ask"] .attention-handle .attention-reply-input';
  await page.fill(uInputSel, "你好，我选方案二");
  await page.evaluate(() => window.testState.watchCb?.());
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(await page.evaluate((s) => document.querySelector(s)?.value, uInputSel), "你好，我选方案二", "普通等你回复输入框聚焦输入时不被轮询打断且保留内容");
}
