import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const LONG_ASK_SUMMARY =
  "请确认工作台模型同步策略是否按方案二执行：只同步最近活跃会话，并保留已手动改过模型的会话。" +
  "我们需要同时核对执行 Bot 与发起 Bot 的区分、会话强度覆盖清除提示、失败重试与回滚细节，" +
  "还要保证窄屏 360px 与 320px 下按钮不挤压标题、长英文标识符 SuperLongModelIdentifierWithoutSpacesABCDEF123456 能正常折行显示。" +
  "下面这行是全文末尾标记，用来验证展开区展示完整说明而不是截断摘要：ASK-END-MARK。";

function makeFixture() {
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "reply-expand-snap",
    pluginVersion: "0.9.81",
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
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
  const items = [
    {
      id: "ask-open",
      title: "需要你拍板的模型同步方案（带很长很长的问题标题用来检验窄屏与长内容下展开按钮依然固定在最右侧）",
      summary: LONG_ASK_SUMMARY,
      oneLineSummary: "等你确认选方案一还是方案二",
      whoUid: "ai-dev",
      whoName: "产品研发",
      sessionKey: "s-ask",
      room: "room-dev",
      seq: 901,
      thread: 901,
      bucket: "must_decide",
      waitState: "asking",
      priority: 0,
      isAction: true,
      canReplyInline: true,
      suggestedReplies: [{ id: "r1", label: "选方案二", text: "选方案二，按原模型保留手动覆盖" }],
      updatedAt: now - 2 * 60_000,
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    },
    {
      id: "ask-second",
      title: "第二条等你回复的问题",
      summary: "第二条问题完整说明：请给出调整意见。",
      oneLineSummary: "第二条等你回复",
      whoUid: "ai-dev",
      whoName: "产品研发",
      sessionKey: "s-ask2",
      room: "room-dev",
      seq: 902,
      thread: 902,
      bucket: "must_decide",
      waitState: "asking",
      priority: 1,
      isAction: true,
      canReplyInline: true,
      suggestedReplies: [],
      updatedAt: now - 90_000,
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    },
    {
      id: "choose-row",
      title: "带选项的待拍板事项（非 needsReply 但需决策）",
      summary: "请选择采用方案 A 还是方案 B 继续推进。",
      oneLineSummary: "请选择一个方案",
      whoUid: "ai-dev",
      whoName: "产品研发",
      sessionKey: "s-choose",
      room: "room-dev",
      seq: 903,
      thread: 903,
      bucket: "fyi",
      waitState: "done",
      priority: 2,
      isAction: false,
      updatedAt: now - 60_000,
      actions: [
        { id: "choose-a", label: "采用方案 A", value: "a", kind: "choose", risk: "light" },
        { id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" },
      ],
    },
    {
      id: "fyi-row",
      title: "普通待你看知会事项",
      summary: "普通知会完整说明，默认仍保持折叠概况卡。",
      oneLineSummary: "普通知会一行摘要",
      whoUid: "ai-dev",
      whoName: "产品研发",
      sessionKey: "s-fyi",
      room: "room-dev",
      seq: 904,
      thread: 904,
      bucket: "fyi",
      waitState: "done",
      priority: 3,
      isAction: false,
      updatedAt: now - 30_000,
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    },
  ];
  const board = {
    ok: true,
    items,
    kept: [],
    recent: [],
    p0: null,
    boardLead: "",
    supersededSessionKeys: [],
    sessionQueues: {},
    sessionMeta: {},
    badgesBySession: {},
    counts: { total: items.length, action: 2, fyi: 2, snoozed: 0, recentToday: 0 },
    progressBySession: {},
  };
  return { snapshot, board };
}

const rowSel = (id) => `.attention-row[data-attention-id="${id}"]`;
const btnSel = (id) => `${rowSel(id)} .attention-row-toggle`;

export async function runReplyRowExpandBrowserTest(page, { screenshotDir = "" } = {}) {
  const appHtml = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");

  const mountAt = async (width, height, mobile = false, initialStorage = {}) => {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: mobile ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    const { snapshot, board } = makeFixture();
    const mock = `
      window.testCalls = [];
      window.testState = {
        storage: ${JSON.stringify(initialStorage)},
        board: ${JSON.stringify(board)},
        snapshot: ${JSON.stringify(snapshot)},
        replies: [],
        dismissed: [],
        chosen: [],
        hostToasts: [],
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: {
          get: async (key) => window.testState.storage[key] ?? null,
          set: async (key, value) => { window.testState.storage[key] = value; return true; },
          watch: (cb) => { window.testStorageWatch = cb; },
        },
        ui: {
          title: () => {},
          toast: (t) => { window.testState.hostToasts.push(String(t || "")); },
          openSession: async () => {},
        },
        sessions: {
          watch: () => {},
          avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: [] } }),
        },
        service: {
          call: async (service, tool, args) => {
            window.testCalls.push({ service, tool, args });
            const st = window.testState;
            if (tool === "get_snapshot") return structuredClone(st.snapshot);
            if (tool === "get_inbox_board") return structuredClone(st.board);
            if (tool === "get_attention") {
              return { ok: true, items: structuredClone(st.board.items), total: st.board.items.length, sessionQueues: {} };
            }
            if (tool === "reply_attention") {
              st.replies.push(args);
              return { ok: true, message: "已回复" };
            }
            if (tool === "act_attention") {
              if (args.action === "dismiss") return { ok: true, message: "已收掉" };
              if (args.action === "choose") { st.chosen.push(args); return { ok: true, message: "已选择" }; }
              return { ok: true, message: "已处理" };
            }
            if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            return { ok: true, items: [] };
          },
        },
      };
    `;
    const pageHtml = appHtml.replace("<script>", `<script>${mock}</script><script>`);
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: pageHtml,
    });
    await page.waitForSelector('[data-bot-id="dev"]', { timeout: 8000 });
    await page.waitForFunction(() => {
      const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
      if (row && row.getBoundingClientRect().height > 0) return true;
      document.querySelector('[data-bot-id="dev"] .attention-pill')?.click();
      return false;
    }, undefined, { timeout: 8000 });
  };

  // 1) 默认展开 + 图标/位置/热区/语义统一
  await mountAt(1280, 900, false);
  const initial = await page.evaluate(() => {
    const sel = (id) => `.attention-row[data-attention-id="${id}"]`;
    const row = document.querySelector(sel("ask-open"));
    const btn = row.querySelector(".attention-row-toggle");
    const handle = row.querySelector(".attention-handle");
    const input = row.querySelector(".attention-reply-input");
    const hr = handle.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    const summary = row.querySelector(".attention-reply-summary");
    const hint = handle.querySelector(".reply-identity-hint");
    const fyiBtn = document.querySelector(sel("fyi-row") + " .attention-row-toggle");
    return {
      expanded: btn.getAttribute("aria-expanded"),
      controlsMatches: btn.getAttribute("aria-controls") === handle.id && handle.id.length > 0,
      handleVisible: getComputedStyle(handle).display !== "none" && hr.height > 0,
      inputVisible: input.getBoundingClientRect().height > 0,
      summaryText: summary?.textContent || "",
      summaryWrap: getComputedStyle(summary).whiteSpace,
      hintBeforeLine: hint?.nextElementSibling?.classList.contains("attention-reply-line") === true,
      sameSvgAsBrief: btn.querySelector("path")?.getAttribute("d") === fyiBtn.querySelector("path")?.getAttribute("d"),
      sameClassAsBrief: btn.classList.contains("attention-brief-toggle") && fyiBtn.classList.contains("attention-row-toggle"),
      btnWidth: br.width,
      btnHeight: br.height,
      btnRightGapToRow: Math.abs(br.right - row.getBoundingClientRect().right),
      btnRightGapToSession: Math.abs(br.right - row.querySelector(".run-actions .run-open-btn:last-child").getBoundingClientRect().right),
      btnLeftVsSnooze: br.left - row.querySelector('[data-inbox-icon-act="snooze"]').getBoundingClientRect().right,
      askSecondExpanded: document.querySelector(sel("ask-second") + " .attention-row-toggle")?.getAttribute("aria-expanded"),
      chooseExpanded: document.querySelector(sel("choose-row") + " .attention-row-toggle")?.getAttribute("aria-expanded"),
      chooseBtnText: document.querySelector(sel("choose-row") + " .attention-extra-line .attention-btn")?.textContent,
      fyiCollapsed: fyiBtn?.getAttribute("aria-expanded"),
      fyiCardCount: document.querySelectorAll(sel("fyi-row") + " .attention-brief-card").length,
    };
  });
  assert.equal(initial.expanded, "true");
  assert.equal(initial.controlsMatches, true);
  assert.equal(initial.handleVisible, true);
  assert.equal(initial.inputVisible, true);
  assert.ok(initial.summaryText.includes("ASK-END-MARK"), "展开区应展示完整问题全文");
  assert.ok(initial.summaryText.includes("SuperLongModelIdentifierWithoutSpacesABCDEF123456"));
  assert.ok(initial.summaryWrap.includes("pre-wrap"));
  assert.equal(initial.hintBeforeLine, true);
  assert.equal(initial.sameSvgAsBrief, true, "与待你看行展开图标 SVG 完全一致");
  assert.equal(initial.sameClassAsBrief, true, "复用同一展开按钮样式类");
  assert.ok(Math.abs(initial.btnWidth - 20) <= 1 && Math.abs(initial.btnHeight - 20) <= 1, `20x20 热区: ${initial.btnWidth}x${initial.btnHeight}`);
  assert.ok(initial.btnRightGapToRow <= 1, `详细模式箭头贴行最右: ${JSON.stringify(initial)}`);
  assert.ok(initial.btnRightGapToSession <= 1, `与话题/会话按钮右沿对齐: ${JSON.stringify(initial)}`);
  assert.ok(initial.btnLeftVsSnooze >= 2, `箭头在置顶/延后图标右侧: ${JSON.stringify(initial)}`);
  assert.equal(initial.askSecondExpanded, "true");
  assert.equal(initial.chooseExpanded, "true");
  assert.equal(initial.chooseBtnText, "采用方案 A");
  assert.equal(initial.fyiCollapsed, "false", "普通待你看仍默认收起概况");
  assert.equal(initial.fyiCardCount, 0);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "reply-expand-desktop.png") });
  }

  // 2) 键盘收起 + 焦点保持 + 草稿保留 + 手动状态不被轮询/视图切换/全量重绘重置
  await page.fill(`${rowSel("ask-open")} .attention-reply-input`, "草稿：请保留手动调整的三处参数");
  await page.evaluate(() => document.querySelector('.attention-row[data-attention-id="ask-open"] .attention-row-toggle').focus());
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    const handle = row?.querySelector(".attention-handle");
    return row?.querySelector(".attention-row-toggle")?.getAttribute("aria-expanded") === "false"
      && handle && getComputedStyle(handle).display === "none";
  });
  const afterCollapse = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    return {
      focusedIsFreshToggle: document.activeElement === row.querySelector(".attention-row-toggle"),
      draftStillInInput: row.querySelector(".attention-reply-input").value,
      collapsedRowHeight: row.getBoundingClientRect().height,
    };
  });
  assert.equal(afterCollapse.focusedIsFreshToggle, true, "键盘 Enter 收起后焦点应保留在新箭头上");
  assert.equal(afterCollapse.draftStillInInput, "草稿：请保留手动调整的三处参数");

  // 触发后台数据变化 + 手动刷新（强制 syncAttentionPanel 重建）+ 切换筛选视图触发整卡 renderRows
  await page.evaluate(() => {
    window.testState.board.items.find((i) => i.id === "ask-open").oneLineSummary = "进展已更新：Bot 补充了新的实现说明";
    document.querySelector("#refresh").click();
  });
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => {
    // 强制清空面板签名模拟状态更新重建，检验 open override 而非侥幸缓存
    document.querySelectorAll(".attention-panel").forEach((p) => { p.dataset.signature = ""; });
    window.testState.board.counts.action = 2;
    document.querySelector('[data-inbox-view="action"]')?.click();
  });
  await page.waitForSelector(rowSel("ask-open"));
  await page.evaluate(() => document.querySelector('#inbox-view-bar [data-inbox-view="all"]')?.click());
  await page.evaluate(() => {
    document.querySelectorAll(".attention-panel").forEach((p) => { p.dataset.signature = ""; });
    window.dispatchEvent(new Event("focus"));
  });
  await new Promise((r) => setTimeout(r, 500));
  await page.waitForSelector(rowSel("ask-open"));
  const afterPoll = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    const handle = row.querySelector(".attention-handle");
    return {
      expanded: row.querySelector(".attention-row-toggle").getAttribute("aria-expanded"),
      handleDisplay: getComputedStyle(handle).display,
      draft: row.querySelector(".attention-reply-input").value,
      doingText: row.querySelector(".attention-doing-text").textContent,
    };
  });
  assert.equal(afterPoll.expanded, "false", "刷新与视图切换后手动收起不能被重置");
  assert.equal(afterPoll.handleDisplay, "none");
  assert.equal(afterPoll.draft, "草稿：请保留手动调整的三处参数");
  assert.equal(afterPoll.doingText, "进展已更新：Bot 补充了新的实现说明", "内容刷新本身仍正常生效");

  // 未手动碰过的第二条仍展开（逐行独立），切回全部视图确认
  const otherOpen = await page.evaluate(() => {
    const r2 = document.querySelector('.attention-row[data-attention-id="ask-second"]');
    return r2 ? r2.querySelector(".attention-row-toggle").getAttribute("aria-expanded") : "missing";
  });
  assert.equal(otherOpen, "true");

  // Space 键重新展开，草稿仍在
  await page.evaluate(() => document.querySelector('.attention-row[data-attention-id="ask-open"] .attention-row-toggle').focus());
  await page.keyboard.press(" ");
  await page.waitForFunction(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    const handle = row?.querySelector(".attention-handle");
    return row?.querySelector(".attention-row-toggle")?.getAttribute("aria-expanded") === "true"
      && handle && getComputedStyle(handle).display !== "none";
  });
  assert.equal(await page.evaluate(() => document.querySelector('.attention-row[data-attention-id="ask-open"] .attention-reply-input').value), "草稿：请保留手动调整的三处参数");

  // 3) 设置项：纯净模式可见、持久化、只改未手动覆盖行的默认值
  await page.click("#sync-settings-toggle");
  await page.waitForFunction(() => !document.querySelector("#sync-settings-overlay").hidden);
  const settingInit = await page.evaluate(() => {
    const btn = document.querySelector("#reply-cards-default-open-toggle");
    return {
      inDisplayGroup: Boolean(btn.closest('.settings-group[aria-label="显示"]')),
      checked: btn.getAttribute("aria-checked"),
      role: btn.getAttribute("role"),
      visibleInPureMode: !document.body.classList.contains("edit-mode") && btn.getBoundingClientRect().height > 0,
    };
  });
  assert.deepEqual(settingInit, { inDisplayGroup: true, checked: "true", role: "switch", visibleInPureMode: true });

  await page.click("#reply-cards-default-open-toggle");
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.reply-cards-default-open.v1"]?.enabled === false);
  await page.waitForFunction(() => document.querySelector('.attention-row[data-attention-id="ask-second"] .attention-row-toggle')?.getAttribute("aria-expanded") === "false");
  const afterSettingOff = await page.evaluate(() => {
    const sel = (id) => `.attention-row[data-attention-id="${id}"]`;
    return {
      askOpenManualStillOpen: document.querySelector(sel("ask-open") + " .attention-row-toggle").getAttribute("aria-expanded"),
      askSecondAutoClosed: getComputedStyle(document.querySelector(sel("ask-second") + " .attention-handle")).display === "none",
      chooseAutoClosed: getComputedStyle(document.querySelector(sel("choose-row") + " .attention-handle")).display === "none",
      fyiStillClosed: document.querySelector(sel("fyi-row") + " .attention-row-toggle").getAttribute("aria-expanded"),
      stored: window.testState.storage["assistant-model-batch.reply-cards-default-open.v1"],
    };
  });
  assert.deepEqual(afterSettingOff, {
    askOpenManualStillOpen: "true",
    askSecondAutoClosed: true,
    chooseAutoClosed: true,
    fyiStillClosed: "false",
    stored: { version: 1, enabled: false },
  });

  if (screenshotDir) {
    await page.screenshot({ path: path.join(screenshotDir, "reply-expand-settings.png") });
  }

  await page.click("#reply-cards-default-open-toggle");
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.reply-cards-default-open.v1"]?.enabled === true);
  await page.waitForFunction(() => document.querySelector('.attention-row[data-attention-id="ask-second"] .attention-row-toggle')?.getAttribute("aria-expanded") === "true");
  await page.click("#sync-settings-close");
  await page.waitForFunction(() => document.querySelector("#sync-settings-overlay").hidden);

  // 4) 持久化默认值：storage 预置 enabled:false 时重开页面默认收起，手动可展开
  await mountAt(1280, 900, false, { "assistant-model-batch.reply-cards-default-open.v1": { version: 1, enabled: false } });
  const persistedClosed = await page.evaluate(() => {
    const sel = (id) => `.attention-row[data-attention-id="${id}"]`;
    return {
      askOpen: document.querySelector(sel("ask-open") + " .attention-row-toggle").getAttribute("aria-expanded"),
      askOpenHandleDisplay: getComputedStyle(document.querySelector(sel("ask-open") + " .attention-handle")).display,
      choose: document.querySelector(sel("choose-row") + " .attention-row-toggle").getAttribute("aria-expanded"),
      settingChecked: document.querySelector("#reply-cards-default-open-toggle").getAttribute("aria-checked"),
    };
  });
  assert.deepEqual(persistedClosed, { askOpen: "false", askOpenHandleDisplay: "none", choose: "false", settingChecked: "false" });

  // 真实鼠标点击热区（非 evaluate .click()）
  await page.click(btnSel("ask-open"));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.attention-row[data-attention-id="ask-open"] .attention-handle')).display !== "none");

  // 5) 窄屏 360px 与 320px（含 coarse 触屏）：默认展开不溢出、收起紧凑、精简模式箭头最右可见可展开
  await mountAt(360, 800, true);
  const mobileOpen = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    const btn = row.querySelector(".attention-row-toggle").getBoundingClientRect();
    const handle = row.querySelector(".attention-handle").getBoundingClientRect();
    const input = row.querySelector(".attention-reply-input").getBoundingClientRect();
    const send = row.querySelector(".attention-reply-line .attention-btn.primary").getBoundingClientRect();
    return {
      docSW: document.documentElement.scrollWidth,
      btnRight: btn.right,
      rowRight: row.getBoundingClientRect().right,
      btnSize: [btn.width, btn.height],
      handleBelow: handle.top >= row.querySelector(".attention-title").getBoundingClientRect().bottom - 1,
      inputFits: input.right <= handle.right + 1,
      sendFits: send.right <= handle.right + 1,
    };
  });
  assert.ok(mobileOpen.docSW <= 361, `360px 默认展开不横向溢出: ${JSON.stringify(mobileOpen)}`);
  assert.ok(Math.abs(mobileOpen.btnRight - mobileOpen.rowRight) <= 1, `360px 箭头贴最右: ${JSON.stringify(mobileOpen)}`);
  assert.ok(mobileOpen.btnSize[0] >= 19.5 && mobileOpen.btnSize[1] >= 19.5, "触屏下箭头热区仍 20px");
  assert.equal(mobileOpen.handleBelow, true);
  assert.equal(mobileOpen.inputFits && mobileOpen.sendFits, true);

  if (screenshotDir) {
    await page.screenshot({ path: path.join(screenshotDir, "reply-expand-mobile-360.png") });
  }

  // 精简模式下：箭头可见贴最右，展开内容换行整宽显示且不撑乱第一行；手动收起后单行紧凑
  await page.evaluate(() => document.querySelector("#density-compact-btn").click());
  await page.waitForFunction(() => document.body.classList.contains("density-compact"));
  const compactOpen = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    const btn = row.querySelector(".attention-row-toggle");
    const br = btn.getBoundingClientRect();
    const handle = row.querySelector(".attention-handle");
    const hr = handle.getBoundingClientRect();
    const title = row.querySelector(".attention-title").getBoundingClientRect();
    const actions = row.querySelector(".run-actions").getBoundingClientRect();
    return {
      btnVisible: getComputedStyle(btn).display !== "none" && br.width >= 19.5,
      btnRight: br.right,
      rowRight: row.getBoundingClientRect().right,
      actionsRight: actions.right,
      expanded: btn.getAttribute("aria-expanded"),
      handleVisible: getComputedStyle(handle).display !== "none",
      handleFullWidth: hr.width > 180,
      handleBelowTitle: hr.top >= title.bottom - 1,
      docSW: document.documentElement.scrollWidth,
    };
  });
  assert.equal(compactOpen.btnVisible, true, `精简模式箭头可见: ${JSON.stringify(compactOpen)}`);
  assert.ok(Math.abs(compactOpen.btnRight - compactOpen.rowRight) <= 1.5, `精简模式箭头贴最右: ${JSON.stringify(compactOpen)}`);
  assert.ok(compactOpen.btnRight >= compactOpen.actionsRight - 0.5, "精简模式箭头不早于话题/会话按钮");
  assert.equal(compactOpen.expanded, "true");
  assert.equal(compactOpen.handleVisible, true);
  assert.equal(compactOpen.handleFullWidth, true);
  assert.equal(compactOpen.handleBelowTitle, true);
  assert.ok(compactOpen.docSW <= 361, `精简模式展开不横向溢出: ${compactOpen.docSW}`);

  await page.click(btnSel("ask-open"));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.attention-row[data-attention-id="ask-open"] .attention-handle')).display === "none");
  const compactClosed = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    const btn = row.querySelector(".attention-row-toggle");
    const title = row.querySelector(".attention-title").getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    return {
      expanded: btn.getAttribute("aria-expanded"),
      btnVisible: getComputedStyle(btn).display !== "none",
      sameLine: Math.abs((title.top + title.height / 2) - (br.top + br.height / 2)) <= 2,
      docSW: document.documentElement.scrollWidth,
    };
  });
  assert.equal(compactClosed.expanded, "false");
  assert.equal(compactClosed.btnVisible, true);
  assert.equal(compactClosed.sameLine, true, "精简模式收起后箭头与标题同一行");
  assert.ok(compactClosed.docSW <= 361);

  // 320px 极窄屏：默认展开 + 长内容也不横向溢出、箭头仍最右
  await mountAt(320, 760, true);
  const tiny = await page.evaluate(() => {
    const row = document.querySelector('.attention-row[data-attention-id="ask-open"]');
    const br = row.querySelector(".attention-row-toggle").getBoundingClientRect();
    return {
      docSW: document.documentElement.scrollWidth,
      btnRight: br.right,
      rowRight: row.getBoundingClientRect().right,
      expanded: row.querySelector(".attention-row-toggle").getAttribute("aria-expanded"),
    };
  });
  assert.ok(tiny.docSW <= 321, `320px 不横向溢出: ${JSON.stringify(tiny)}`);
  assert.ok(Math.abs(tiny.btnRight - tiny.rowRight) <= 1.5 && tiny.btnRight <= 320.5, `320px 箭头贴最右: ${JSON.stringify(tiny)}`);
  assert.equal(tiny.expanded, "true");

  console.log("reply row expand browser test passed");
}
