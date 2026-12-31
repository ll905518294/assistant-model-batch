import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runTagPlacementBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "tag-p-snap", pluginVersion: "0.9.53", pluginMode: "local",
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
    sessionQueues: {}, badgesBySession: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = () => {
    const mock = `
      window.testState = { storage: {}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)}, opened: [], openBot: [], watchCb: null };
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

  const mount = async (width, coarse) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(),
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
    assert.equal(m.atParentIsTitle, true, `${label}: merged-att-state 父容器应为第一行标题`);
    assert.equal(m.metaHasNoTags, true, `${label}: 第二行 meta 不应再有状态标签`);
    assert.equal(m.stHeight, 20);
    assert.equal(m.atHeight, 20);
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
    assert.equal(m.aTagHeight, 20);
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
        return {
          spread: Math.max(...parts) - Math.min(...parts),
          doingDisplay: getComputedStyle(r.querySelector(".run-doing-text")).display,
          sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        };
      });
      assert.ok(compact.spread <= 2, `精简模式标签与标题仍单行对齐: ${compact.spread}`);
      assert.equal(compact.doingDisplay, "none");
      assert.ok(compact.sw <= compact.iw + 1);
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
}
