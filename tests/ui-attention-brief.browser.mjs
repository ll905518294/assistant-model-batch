import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const LONG_SUMMARY =
  "这次事项涉及把事项入口统一到左侧蓝色竖条、去掉重复的右侧文字标签，并处理了长标题与 360px 手机端的换行挤压。" +
  "期间补充了多组隔离浏览器回归，并逐项核对点击跳转目标是事项内部而不是普通会话页面；" +
  "本机也已重新安装并回读确认启用状态正常。" +
  "接下来如果你认可这个方向就确认收掉，如果想换成别的交互请在下面直接写调整意见。末尾标记ZEND。";

function makeFixture() {
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "attention-brief-snap",
    pluginVersion: "0.9.77",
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
      id: "fyi-a",
      title: "补齐事项标签跳转并验证超长高亮卡片标题在窄屏与手机端下展开按钮仍固定在最右侧不挤压标签",
      summary: LONG_SUMMARY,
      oneLineSummary: "已改完并本机安装验证",
      whoUid: "ai-dev",
      whoName: "产品研发",
      sessionKey: "s-fyia",
      room: "room-dev",
      seq: 801,
      thread: 801,
      bucket: "fyi",
      waitState: "done",
      priority: 3,
      isAction: false,
      updatedAt: now - 5 * 60_000,
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    },
    {
      id: "fyi-b",
      title: "第二条待你看事项",
      summary: "第二条事项的完整说明，用于验证收掉按钮只处理本行。",
      oneLineSummary: "第二条简短进展",
      whoUid: "ai-dev",
      whoName: "产品研发",
      sessionKey: "s-fyib",
      room: "room-dev",
      seq: 802,
      bucket: "fyi",
      waitState: "done",
      priority: 3,
      isAction: false,
      updatedAt: now - 3 * 60_000,
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
    },
    {
      id: "ask-1",
      title: "需要你拍板的方案选择",
      summary: "方案 A 改动小，方案 B 更彻底。",
      oneLineSummary: "等你确认选 A 还是 B",
      whoUid: "ai-dev",
      whoName: "产品研发",
      sessionKey: "s-ask",
      room: "room-dev",
      seq: 803,
      bucket: "must_decide",
      waitState: "asking",
      priority: 0,
      isAction: true,
      canReplyInline: true,
      suggestedReplies: [{ id: "r1", label: "选方案 B", text: "选方案 B，彻底改干净" }],
      updatedAt: now - 2 * 60_000,
      actions: [{ id: "dismiss", label: "先放着", value: "dismiss", kind: "dismiss", risk: "light" }],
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
    sessionMeta: {
      "s-fyia": { turns: 19, preview: "已把蓝条跳转与本机验证结果整理好，等你过目", kindLabel: "助手事项" },
    },
    badgesBySession: {},
    counts: { total: items.length, action: 1, fyi: 2, snoozed: 0, recentToday: 0 },
    progressBySession: {},
  };
  return { snapshot, board };
}

const rowSel = (id) => `.attention-row[data-attention-id="${id}"]`;

export async function runAttentionBriefBrowserTest(page, { screenshotDir = "" } = {}) {
  const appHtml = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");

  const mountAt = async (width, height, mobile = false) => {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    const { snapshot, board } = makeFixture();
    const mock = `
      window.testCalls = [];
      window.testState = {
        storage: {},
        board: ${JSON.stringify(board)},
        snapshot: ${JSON.stringify(snapshot)},
        replies: [],
        dismissed: [],
        hostToasts: [],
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
              return { ok: true, message: "已回复并同步到原任务话题" };
            }
            if (tool === "act_attention") {
              if (args.action === "dismiss") {
                st.dismissed.push(args.id);
                return { ok: true, message: "已收掉" };
              }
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
      const row = document.querySelector('.attention-row[data-attention-id="fyi-a"]');
      if (row && row.getBoundingClientRect().height > 0) return true;
      document.querySelector('[data-bot-id="dev"] .attention-pill')?.click();
      return false;
    }, undefined, { timeout: 8000 });
  };

  await mountAt(1280, 900, false);

  // 1) 默认折叠态保持原有紧凑结构，但多出可点向下箭头
  const initial = await page.evaluate(() => {
    const sel = (id) => '.attention-row[data-attention-id="' + id + '"]';
    const row = document.querySelector(sel("fyi-a"));
    const btn = row.querySelector(".attention-brief-toggle");
    const r = btn.getBoundingClientRect();
    return {
      cards: document.querySelectorAll(".attention-brief-card").length,
      toggleVisible: r.width >= 18 && r.height >= 18,
      expanded: btn.getAttribute("aria-expanded"),
      inlineAck: Boolean(row.querySelector(".attention-inline-ack")),
      briefLeft: r.left,
      briefRight: r.right,
      briefWidth: r.width,
      briefHeight: r.height,
      ackRight: row.querySelector(".attention-inline-ack").getBoundingClientRect().right,
      rowRight: row.getBoundingClientRect().right,
      sessionBtnRight: row.querySelector(".run-actions .run-open-btn:last-child").getBoundingClientRect().right,
      handle: Boolean(row.querySelector(".attention-handle")),
      input: Boolean(row.querySelector(".attention-reply-input")),
      askHasDefaultInput: Boolean(document.querySelector(sel("ask-1") + " .attention-handle .attention-reply-input")),
      askHasBriefToggle: Boolean(document.querySelector(sel("ask-1") + " .attention-brief-toggle")),
    };
  });
  assert.equal(initial.cards, 0);
  assert.equal(initial.toggleVisible, true);
  assert.equal(initial.expanded, "false");
  assert.equal(initial.inlineAck, true);
  assert.equal(initial.handle, false);
  assert.equal(initial.input, false);
  assert.equal(initial.askHasDefaultInput, true, "0.9.81 起等你回复默认展开回复框");
  assert.equal(initial.askHasBriefToggle, true, "0.9.81 起等你回复行也有统一展开箭头");
  assert.ok(initial.briefLeft > initial.ackRight + 2, `展开箭头应在对勾右侧而非左侧: ${JSON.stringify(initial)}`);
  assert.ok(Math.abs(initial.briefRight - initial.rowRight) <= 1, `展开箭头应贴行右边缘: ${JSON.stringify(initial)}`);
  assert.ok(Math.abs(initial.briefRight - initial.sessionBtnRight) <= 1, `展开箭头右边缘应与「会话」按钮对齐: ${JSON.stringify(initial)}`);
  assert.ok(initial.briefWidth >= 20 && initial.briefHeight >= 20, "点击热区尺寸保持 20×20");

  // 1b) 键盘可达性：焦点可达 + Enter 展开/收起 + 焦点保持
  await page.evaluate(() => document.querySelector('.attention-row[data-attention-id="fyi-b"] .attention-brief-toggle').focus());
  await page.keyboard.press("Enter");
  await page.waitForSelector(`${rowSel("fyi-b")} .attention-brief-card`);
  const kbOpen = await page.evaluate(() => {
    const btn = document.querySelector('.attention-row[data-attention-id="fyi-b"] .attention-brief-toggle');
    return { expanded: btn.getAttribute("aria-expanded"), focused: document.activeElement === btn };
  });
  assert.deepEqual(kbOpen, { expanded: "true", focused: true });
  await page.keyboard.press("Enter");
  await page.waitForFunction((s) => !document.querySelector(s + " .attention-brief-card"), rowSel("fyi-b"));

  // 2) 展开后向下显示完整概况、身份提示与判断操作
  await page.click(`${rowSel("fyi-a")} .attention-brief-toggle`);
  await page.waitForSelector(`${rowSel("fyi-a")} .attention-brief-card`);
  const opened = await page.evaluate(() => {
    const sel = (id) => '.attention-row[data-attention-id="' + id + '"]';
    const row = document.querySelector(sel("fyi-a"));
    const card = row.querySelector(".attention-brief-card");
    const summary = card.querySelector(".attention-brief-summary");
    const hint = card.querySelector(".reply-identity-hint");
    const cr = card.getBoundingClientRect();
    const tr = row.querySelector(".attention-title").getBoundingClientRect();
    return {
      text: card.textContent,
      summaryText: summary.textContent,
      whiteSpace: getComputedStyle(summary).whiteSpace,
      belowTitle: cr.top >= tr.bottom - 1,
      hintText: hint?.textContent || "",
      hintBeforeLine: hint?.nextElementSibling?.classList.contains("attention-reply-line") === true,
      okText: card.querySelector(".attention-brief-ok-btn")?.textContent || "",
      expandedAttr: row.querySelector(".attention-brief-toggle").getAttribute("aria-expanded"),
      otherClosed: !document.querySelector(sel("fyi-b") + " .attention-brief-card"),
      borderWidth: getComputedStyle(card).borderTopWidth,
      radius: parseFloat(getComputedStyle(card).borderTopLeftRadius),
    };
  });
  assert.ok(opened.summaryText.includes("末尾标记ZEND"), "展开卡应展示完整 summary 而非单行截断");
  assert.ok(opened.text.includes("最近回复："), "展开卡展示最近回复摘要");
  assert.ok(opened.text.includes("发起人：产品研发") && opened.text.includes("19 轮"));
  assert.ok(opened.whiteSpace.includes("pre-wrap"));
  assert.equal(opened.belowTitle, true);
  assert.ok(opened.hintText.includes("以你的身份回复到："));
  assert.equal(opened.hintBeforeLine, true);
  assert.equal(opened.okText, "可以，收掉");
  assert.equal(opened.expandedAttr, "true");
  assert.equal(opened.otherClosed, true);
  assert.equal(opened.borderWidth, "1px");
  assert.ok(opened.radius <= 6.1, `小圆角约定，实际 ${opened.radius}`);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "attention-brief-desktop.png") });
  }

  // 3) 输入草稿后触发刷新，展开态与草稿都保留
  await page.fill(`${rowSel("fyi-a")} .attention-brief-card .attention-reply-input`, "方向不对，请把入口改回列表上方");
  await page.click("#refresh");
  await new Promise((r) => setTimeout(r, 450));
  const afterRefresh = await page.evaluate(() => {
    const sel = (id) => '.attention-row[data-attention-id="' + id + '"]';
    const card = document.querySelector(sel("fyi-a") + " .attention-brief-card");
    return { open: Boolean(card), val: card?.querySelector(".attention-reply-input")?.value || "" };
  });
  assert.equal(afterRefresh.open, true, "刷新后轮询不应收起已展开的概况卡");
  assert.equal(afterRefresh.val, "方向不对，请把入口改回列表上方");

  // 4) 「不行」路径：发送调整意见到原话题，以本人身份
  await page.click(`${rowSel("fyi-a")} .attention-brief-card .attention-reply-line button`);
  await page.waitForFunction(() => window.testState.replies.length === 1, undefined, { timeout: 5000 });
  const replyInfo = await page.evaluate((id) => ({
    reply: window.testState.replies[0],
    rowGone: !document.querySelector('.attention-row[data-attention-id="' + id + '"]'),
    undoText: document.querySelector("#inbox-undo-bar")?.textContent || "",
  }), "fyi-a");
  assert.deepEqual(replyInfo.reply, { id: "fyi-a", text: "方向不对，请把入口改回列表上方" });
  assert.equal(replyInfo.rowGone, true, "回复成功后该条应像既有回复一样移出待办并进入可撤销态");
  assert.ok(replyInfo.undoText.includes("撤销") || replyInfo.undoText.includes("已回复"), replyInfo.undoText);

  // 收起再展开正常（用仍在列表中的 fyi-b 之外另一项，先验证 fyi-a 收起逻辑用 fyi-b 卡片）
  await page.click(`${rowSel("fyi-b")} .attention-brief-toggle`);
  await page.waitForSelector(`${rowSel("fyi-b")} .attention-brief-card`);
  await page.click(`${rowSel("fyi-b")} .attention-brief-toggle`);
  await page.waitForFunction((s) => !document.querySelector(s + " .attention-brief-card"), rowSel("fyi-b"));

  // 5) 「可以」路径：展开卡点「可以，收掉」调用 dismiss 且只处理本行
  await page.click(`${rowSel("fyi-b")} .attention-brief-toggle`);
  await page.waitForSelector(`${rowSel("fyi-b")} .attention-brief-card`);
  await page.click(`${rowSel("fyi-b")} .attention-brief-ok-btn`);
  await page.waitForFunction(() => window.testState.dismissed.length === 1, undefined, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.testState.dismissed), ["fyi-b"]);

  // 6) 精简模式：箭头仍可见可展开，卡片换行显示
  await mountAt(1280, 900, false);
  await page.evaluate(() => document.querySelector("#density-compact-btn").click());
  await new Promise((r) => setTimeout(r, 250));
  await page.click(`${rowSel("fyi-a")} .attention-brief-toggle`);
  await page.waitForSelector(`${rowSel("fyi-a")} .attention-brief-card`);
  const compactState = await page.evaluate(() => {
    const sel = (id) => '.attention-row[data-attention-id="' + id + '"]';
    const row = document.querySelector(sel("fyi-a"));
    const btn = row.querySelector(".attention-brief-toggle");
    const card = row.querySelector(".attention-brief-card");
    const br = btn.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    return {
      btnVisible: getComputedStyle(btn).display !== "none" && br.width >= 18,
      cardWidth: cr.width,
      cardBelow: cr.top >= row.querySelector(".attention-title").getBoundingClientRect().bottom - 1,
      briefRight: br.right,
      rowRight: row.getBoundingClientRect().right,
      actionsRight: row.querySelector(".run-actions").getBoundingClientRect().right,
    };
  });
  assert.equal(compactState.btnVisible, true, "精简模式下展开箭头必须可见");
  assert.ok(Math.abs(compactState.briefRight - compactState.rowRight) <= 1.5, `精简模式箭头也应贴行最右: ${JSON.stringify(compactState)}`);
  assert.ok(compactState.briefRight >= compactState.actionsRight - 0.5, `精简模式箭头不早于话题/会话: ${JSON.stringify(compactState)}`);
  assert.ok(compactState.cardWidth > 180, `精简模式展开卡应有足够宽度，实际 ${compactState.cardWidth}`);
  assert.equal(compactState.cardBelow, true);

  // 7) 360px 手机端：展开卡与输入框不横向溢出
  await mountAt(360, 780, true);
  await page.click(`${rowSel("fyi-a")} .attention-brief-toggle`);
  await page.waitForSelector(`${rowSel("fyi-a")} .attention-brief-card`);
  const mobileLayout = await page.evaluate(() => {
    const sel = (id) => '.attention-row[data-attention-id="' + id + '"]';
    const row = document.querySelector(sel("fyi-a"));
    const card = row.querySelector(".attention-brief-card");
    const cr = card.getBoundingClientRect();
    const input = card.querySelector(".attention-reply-input").getBoundingClientRect();
    return {
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      cardLeft: cr.left,
      cardRight: cr.right,
      inputRight: input.right,
      briefRight: document.querySelector(sel("fyi-a") + " .attention-brief-toggle").getBoundingClientRect().right,
      briefLeft: document.querySelector(sel("fyi-a") + " .attention-brief-toggle").getBoundingClientRect().left,
      ackRight: document.querySelector(sel("fyi-a") + " .attention-inline-ack").getBoundingClientRect().right,
      rowRight: row.getBoundingClientRect().right,
    };
  });
  assert.ok(mobileLayout.cardLeft >= 0 && mobileLayout.cardRight <= 360.5, `360px 卡片越界: ${JSON.stringify(mobileLayout)}`);
  assert.ok(mobileLayout.inputRight <= mobileLayout.cardRight + 0.5, `360px 输入框超出卡片: ${JSON.stringify(mobileLayout)}`);
  assert.ok(mobileLayout.docScrollWidth <= 361, `360px 页面横向溢出: ${mobileLayout.docScrollWidth}`);
  assert.ok(mobileLayout.briefLeft > mobileLayout.ackRight + 2, `360px 箭头仍应在对勾右侧: ${JSON.stringify(mobileLayout)}`);
  assert.ok(Math.abs(mobileLayout.briefRight - mobileLayout.rowRight) <= 1, `360px 箭头仍应贴行最右: ${JSON.stringify(mobileLayout)}`);
  assert.ok(mobileLayout.briefRight <= 360.5, "360px 箭头不越出视口");

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "attention-brief-mobile-360.png") });
  }

  console.log("attention brief browser test passed");
}
