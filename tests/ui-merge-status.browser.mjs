import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runMergeStatusBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "mg-snap",
    pluginVersion: "0.9.31",
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: {
      codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high", label: "high" }] } },
    },
    sessions: [],
  };
  const live = [
    { key: "s-new", title: "整合收件箱能力优化工作台", status: "running", activity: "thinking", updatedAt: now - 10000, model: "m1", taskRecord: 1500, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-ask", title: "选择模型方案 T-58", status: "running", activity: "command", updatedAt: now - 8000, model: "m1", taskRecord: 1502, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-solo", title: "话题号配对的任务", status: "running", activity: "command", updatedAt: now - 6000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const items = [
    { id: "tr_t57", title: "整合收件箱能力优化工作台", summary: "已有一版进展", oneLineSummary: "已有一版进展等你查看", lineSummary: "已有一版进展等你查看", itemNo: 57, badge: { kind: "item", text: "T-57", no: 57, room: "room-dev", seq: 100 }, thread: 1500, taskRecord: 1500, sessionKey: "s-old-t57", whoUid: "ai-dev", room: "room-dev", seq: 300, bucket: "fyi", waitState: "done", priority: 3, isAction: false, updatedAt: now - 3000, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }] },
    { id: "tr_ask58", title: "选择模型方案 T-58", summary: "A 还是 B", oneLineSummary: "方案 A 或 B 请拍板", itemNo: 58, badge: { kind: "item", text: "T-58", no: 58 }, thread: 1502, taskRecord: 1502, sessionKey: "s-ask", whoUid: "ai-dev", room: "room-dev", seq: 301, bucket: "must_decide", waitState: "asking", priority: 2, isAction: true, canReplyInline: true, updatedAt: now - 2000, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }], suggestedReplies: [{ id: "sg1", label: "选 B", text: "请按方案 B" }] },
    { id: "tr_thread", title: "话题号配对的进展", summary: "话题号匹配进展", oneLineSummary: "话题号匹配进展", thread: 1599, sessionKey: "s-old-thread", whoUid: "ai-dev", room: "room-dev", seq: 303, bucket: "fyi", waitState: "done", priority: 3, isAction: false, updatedAt: now - 1500, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }] },
    { id: "tr_unrelated", title: "另一条无关待办通知", summary: "无事项号无任务号", oneLineSummary: "与运行会话不相关", sessionKey: "", whoUid: "ai-dev", room: "room-dev", seq: 302, bucket: "must_decide", waitState: "asking", priority: 2, isAction: true, canReplyInline: true, updatedAt: now - 1000, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }] },
    { id: "tr_other_room", title: "别的话题同号但不合并", summary: "房间不同不应合并", oneLineSummary: "房间不同", thread: 1599, sessionKey: "s-x", whoUid: "ai-dev", room: "other-room", seq: 304, bucket: "fyi", waitState: "done", priority: 3, isAction: false, updatedAt: now - 500, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }] },
  ];

  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {},
      removed: {},
      items: ${JSON.stringify(items)},
      snapshot: ${JSON.stringify(snapshot)},
      live: ${JSON.stringify(live)},
    };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: { get: async () => null, set: async () => true, watch: () => {} },
      ui: { title: () => {}, toast: () => {}, openSession: async () => {} },
      sessions: { watch: () => {}, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: window.testState.live } }) },
      service: {
        call: async (service, tool, args) => {
          const st = window.testState;
          window.testCalls.push({ tool, args });
          if (tool === "get_snapshot") return structuredClone(st.snapshot);
          if (tool === "get_inbox_board") {
            return {
              ok: true,
              items: structuredClone(st.items),
              kept: [], recent: [], p0: null, counts: { action: 2, fyi: 2 },
              supersededSessionKeys: [],
              badgesBySession: {
                "s-new": { kind: "item", text: "T-57", no: 57, room: "room-dev", seq: 100 },
                "s-ask": { kind: "item", text: "T-58", no: 58, room: "room-dev", seq: 102 },
              },
              tasksBySession: {
                "s-new": { thread: 1500, room: "room-dev" },
                "s-ask": { thread: 1502, room: "room-dev" },
                "s-solo": { thread: 1599, room: "room-dev" },
              },
              sessionMeta: {
                "s-new": { taskRecord: 1500, room: "room-dev", model: "m1", kindLabel: "助手事项", turns: 5 },
                "s-ask": { taskRecord: 1502, room: "room-dev", model: "m1", kindLabel: "助手事项", turns: 3 },
                "s-solo": { taskRecord: 0, room: "room-dev", model: "m1", kindLabel: "助手事项", turns: 2 },
              },
              costsBySession: {},
              progressBySession: {
                "s-new": { state: "running", stage: "running", doing: "正在写合并代码", planShort: "4/6 步", planFull: "第 4/6 步：合并" },
                "s-ask": { state: "running", stage: "running", doing: "正在准备候选方案", planShort: "" },
                "s-solo": { state: "running", stage: "running", doing: "正在执行别的命令", planShort: "" },
              },
              unreadKeys: [], todaySessions: [],
            };
          }
          if (tool === "act_attention" && args.action === "dismiss") {
            const found = st.items.find((x) => x.id === args.id);
            if (found) st.removed[found.id] = found;
            st.items = st.items.filter((x) => x.id !== args.id);
            return { ok: true, message: "已知道了" };
          }
          if (tool === "reply_attention") {
            const found = st.items.find((x) => x.id === args.id);
            if (found) st.removed[found.id] = found;
            st.items = st.items.filter((x) => x.id !== args.id);
            return { ok: true, message: "已送达原话题" };
          }
          if (tool === "act_inbox" && (args.action === "reopen" || args.action === "reopen_many")) {
            const ids = args.action === "reopen" ? [args.id] : args.ids;
            for (const id of ids) {
              const it = st.removed[id];
              if (it && !st.items.some((x) => x.id === id)) st.items.push(it);
              delete st.removed[id];
            }
            return { ok: true, message: "已恢复待处理" };
          }
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          return { ok: true };
        },
      },
    };
  `;
  const pageHtml = html.replace("<script>", `<script>${mock}</script><script>`);

  for (const coarse of [false, true]) {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse, maxTouchPoints: 5 });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 1000, deviceScaleFactor: 2, mobile: coarse });
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: pageHtml,
    });
    await page.waitForFunction(() => document.querySelectorAll(".merged-state-row").length === 3, undefined, { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 200));

    const layout = await page.evaluate(() => {
      const card = document.querySelector('.bot-card[data-bot-id="dev"]');
      const runRows = [...card.querySelectorAll(".run-sessions-row")];
      const attRows = [...card.querySelectorAll(".attention-panel .attention-row")];
      const sNew = card.querySelector('.run-sessions-row[data-session-key="s-new"]');
      const rStatus = sNew.querySelector(".run-status").getBoundingClientRect();
      const aStatus = sNew.querySelector(".merged-att-state").getBoundingClientRect();
      return {
        docSW: document.documentElement.scrollWidth,
        runRowKeys: runRows.map((r) => r.dataset.sessionKey),
        mergedCount: card.querySelectorAll(".run-sessions-row.merged-state-row").length,
        attRowIds: attRows.map((r) => r.dataset.attentionId),
        runLabel: card.querySelector('.panel-section-label[data-for="run"]')?.textContent || "",
        attLabel: card.querySelector('.panel-section-label[data-for="attention"]')?.textContent || "",
        runStatusText: sNew.querySelector(".run-status")?.textContent || "",
        attStatusText: sNew.querySelector(".merged-att-state")?.textContent || "",
        tagHeights: [Math.round(rStatus.height), Math.round(aStatus.height)],
        tagTopDiff: Math.abs(rStatus.top - aStatus.top),
        quickBtnHeights: [...sNew.querySelectorAll(".run-icon-btn")].map((b) => Math.round(b.getBoundingClientRect().height)),
        row20Heights: [...sNew.querySelectorAll(".run-id-slot, .run-open-btn, .run-status, .merged-att-state")].map((el) => Math.round(el.getBoundingClientRect().height)),
      };
    });
    assert.ok(layout.docSW <= 360, `doc overflow coarse=${coarse}: ${layout.docSW}`);
    assert.deepEqual([...layout.runRowKeys].sort(), ["s-ask", "s-new", "s-solo"], "no duplicate run rows, old sessionKey not listed");
    assert.equal(layout.mergedCount, 3);
    assert.deepEqual(layout.attRowIds.sort(), ["tr_other_room", "tr_unrelated"], "only unmerged / other-room items stay in attention panel");
    assert.equal(layout.runLabel, "", "no run group label text");
    assert.equal(layout.attLabel, "", "no attention group label text");
    assert.equal(await page.evaluate(() => document.querySelectorAll(".panel-section-label").length), 0, "no .panel-section-label nodes rendered");
    assert.equal(layout.attStatusText, "待你看");
    assert.ok(layout.runStatusText.length > 0);
    assert.deepEqual(layout.tagHeights, [20, 20]);
    assert.ok(layout.tagTopDiff <= 1);
    assert.ok(layout.quickBtnHeights.every((h) => h === 20));
    assert.ok(layout.row20Heights.every((h) => h === 20), `20px uniform frames: ${layout.row20Heights}`);

    if (coarse) {
      if (screenshotDir) {
        await mkdir(screenshotDir, { recursive: true });
        await page.screenshot({ path: path.join(screenshotDir, "merged-dual-status-360.png") });
      }
      continue;
    }

    // needsReply 合并行默认带就地回复框并可发送
    const askReply = await page.evaluate(() => {
      const row = document.querySelector('.run-sessions-row[data-session-key="s-ask"]');
      const input = row.querySelector(".merged-reply-handle .attention-reply-input");
      const btn = row.querySelector(".merged-reply-handle .attention-reply-line .attention-btn.primary");
      if (input) { input.value = "请按方案 B 继续"; input.dispatchEvent(new Event("input", { bubbles: true })); }
      btn?.click();
      return { hasInput: Boolean(input), statusText: row.querySelector(".merged-att-state")?.textContent || "" };
    });
    assert.equal(askReply.hasInput, true);
    assert.equal(askReply.statusText, "等你回复");
    await page.waitForFunction(() => !document.querySelector('.run-sessions-row[data-session-key="s-ask"] .merged-att-state'));
    const replyCalls = await page.evaluate(() => window.testCalls.filter((c) => c.tool === "reply_attention").map((c) => c.args));
    assert.deepEqual(replyCalls, [{ id: "tr_ask58", text: "请按方案 B 继续" }]);

    // fyi 合并行：向下展开箭头在对勾右侧且位于行尾最右
    const mergedTailPos = await page.evaluate(() => {
      const row = document.querySelector('.run-sessions-row[data-session-key="s-new"]');
      const det = row.querySelector(".detail-toggle").getBoundingClientRect();
      const ack = row.querySelector(".merged-ack-btn").getBoundingClientRect();
      return { detLeft: det.left, detRight: det.right, ackRight: ack.right, rowRight: row.getBoundingClientRect().right };
    });
    assert.ok(mergedTailPos.detLeft > mergedTailPos.ackRight, `合并行详情箭头应排在对勾右侧: ${JSON.stringify(mergedTailPos)}`);
    assert.ok(Math.abs(mergedTailPos.detRight - mergedTailPos.rowRight) <= 2, `合并行详情箭头右边缘贴行最右: ${JSON.stringify(mergedTailPos)}`);

    // fyi 合并行默认纯两行无回复框，打开详情卡可点「就地回复这条事项」展开/收起
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('.run-sessions-row[data-session-key="s-new"] .merged-reply-handle'))), false);
    await page.click('.run-sessions-row[data-session-key="s-new"] .detail-toggle');
    await page.waitForFunction(() => Boolean(document.querySelector('.run-sessions-row[data-session-key="s-new"] .detail-footer-actions .detail-inline-reply-btn')));
    await page.click('.run-sessions-row[data-session-key="s-new"] .detail-inline-reply-btn');
    await page.waitForFunction(() => Boolean(document.querySelector('.run-sessions-row[data-session-key="s-new"] .merged-reply-handle')));
    await page.click('.run-sessions-row[data-session-key="s-new"] .detail-inline-reply-btn');
    await page.waitForFunction(() => !document.querySelector('.run-sessions-row[data-session-key="s-new"] .merged-reply-handle'));
    // 收起详情卡保持干净截图/断言环境
    await page.click('.run-sessions-row[data-session-key="s-new"] .detail-toggle');
    await page.waitForFunction(() => !document.querySelector('.run-sessions-row[data-session-key="s-new"] .run-detail-card'));

    // 知道了 -> 待处理标签消失、不重复；撤销 -> 恢复合并且不重复
    await page.click('.run-sessions-row[data-session-key="s-new"] .merged-ack-btn');
    await page.waitForFunction(() => !document.querySelector('.run-sessions-row[data-session-key="s-new"] .merged-att-state'));
    await page.waitForFunction(() => !document.querySelector("#inbox-undo-bar").hidden);
    const titleOccurrence = await page.evaluate(() => [...document.querySelectorAll('.bot-card[data-bot-id="dev"] .run-sessions-title-text, .bot-card[data-bot-id="dev"] .attention-title')].filter((n) => n.textContent.includes("整合收件箱能力优化工作台")).length);
    assert.equal(titleOccurrence, 1, "after ack still listed exactly once");

    await page.click("#inbox-undo-btn");
    await page.waitForFunction(() => Boolean(document.querySelector('.run-sessions-row[data-session-key="s-new"] .merged-att-state')));
    const afterUndoCount = await page.evaluate(() => {
      const card = document.querySelector('.bot-card[data-bot-id="dev"]');
      return card.querySelectorAll('.run-sessions-row[data-session-key="s-new"]').length
        + [...card.querySelectorAll(".attention-row")].filter((r) => (r.textContent || "").includes("整合收件箱能力优化工作台")).length;
    });
    assert.equal(afterUndoCount, 1, "after undo T-57 still merged into one row");
  }

  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.cdp("Emulation.setEmulatedMedia", { features: [] });
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  console.log("merge status browser test passed");
}
