import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runAckPinnedBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "ack-pin-snap",
    pluginVersion: "0.9.49",
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const baseLive = [
    { key: "s-pin", title: "整合收件箱能力优化工作台", status: "error", updatedAt: now - 60000, model: "kimi/k3", assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-merged", title: "合并事项会话", status: "running", activity: "thinking", updatedAt: now - 30000, model: "kimi/k3", assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const baseItems = [
    {
      id: "att-pin", whoUid: "ai-dev", title: "整合收件箱能力优化工作台", oneLineSummary: "报错显示问题已修好，新版已安装",
      sessionKey: "s-pin", room: "r1", seq: 10, itemNo: 57, badge: { text: "T-57" }, thread: 10,
      pinned: true, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2,
      actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
      updatedAt: now - 5000,
    },
    {
      id: "att-retry", whoUid: "ai-dev", title: "普通知会第二条", oneLineSummary: "用来验证失败后重试入口",
      sessionKey: "s-other", room: "r2", seq: 20, itemNo: 78, badge: { text: "T-78" },
      pinned: false, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2,
      actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
      updatedAt: now - 8000,
    },
    {
      id: "att-merged", whoUid: "ai-dev", title: "合并事项待你看", oneLineSummary: "合并行里的知道了按钮",
      sessionKey: "s-merged", room: "r3", seq: 30, itemNo: 88, badge: { text: "T-88" }, thread: 30,
      pinned: false, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2,
      actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
      updatedAt: now - 9000,
    },
  ];
  const baseBoard = {
    ok: true, items: baseItems, kept: [], recent: [], p0: null, counts: { action: 0, fyi: 3 },
    sessionMeta: {
      "s-pin": { failureText: "kimi exited 1073807364", failedAt: now - 60000, archived: false, room: "r1" },
      "s-merged": { failureText: "", failedAt: 0, archived: false, room: "r3" },
    },
    badgesBySession: { "s-merged": { kind: "item", no: 88, text: "T-88", title: "合并事项待你看" } },
    progressBySession: { "s-merged": { doing: "正在处理合并任务", state: "running" } },
    sessionQueues: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = () => {
    const mock = `
      window.testState = {
        storage: {}, live: ${JSON.stringify(baseLive)}, board: ${JSON.stringify(baseBoard)}, items: ${JSON.stringify(baseItems)},
        ackCalls: [], failNextById: {}, failRawPinnedNext: false, watchCb: null, toasts: [],
      };
      const okWrap = (obj) => ({ isError: false, structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });
      const errWrap = (obj) => ({ isError: true, structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: {
          title: () => {},
          toast: (t) => { window.testState.toasts.push(String(t || "")); },
          display: () => "phone",
          openSession: async () => {},
        },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; },
          avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }),
        },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") {
              const b = structuredClone(window.testState.board);
              b.items = structuredClone(window.testState.items);
              return b;
            }
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.items) };
            if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "act_attention") {
              window.testState.ackCalls.push(structuredClone(args));
              if (window.testState.failRawPinnedNext) {
                window.testState.failRawPinnedNext = false;
                return errWrap({ ok: false, code: "pinned", message: "待办处理失败（pinned）" });
              }
              if (window.testState.failNextById[args.id]) {
                window.testState.failNextById[args.id] = false;
                return errWrap({ ok: false, code: "io", message: "写入 Mira 消息失败，请稍后重试" });
              }
              window.testState.items = window.testState.items.filter((x) => x.id !== args.id);
              return okWrap({ ok: true, message: "已知道了" });
            }
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  await page.goto("about:blank");
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }] });
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 950, deviceScaleFactor: 1, mobile: true });
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: buildHtml(),
  });
  await page.waitForFunction(() => {
    return document.querySelectorAll(".attention-inline-ack").length >= 2
      && document.querySelector("#bot-summary")?.textContent.includes("报错");
  }, undefined, { timeout: 10000 });

  // 0) 初始：置顶条目有「知道了」，会话报错在顶部有报错计数
  const init = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    mergedRowCount: document.querySelectorAll(".merged-state-row").length,
  }));
  assert.ok(init.summary.includes("报错"), init.summary);
  assert.ok(init.scrollW <= init.innerW + 1, `360px overflow: ${init.scrollW} > ${init.innerW}`);

  // 1) 点置顶事项的「知道了」→ 成功收掉待看，并同步消除该会话关联的报错提示
  await page.click('.attention-row[data-attention-id="att-pin"] .attention-inline-ack');
  await page.waitForFunction(() => !document.querySelector('.attention-row[data-attention-id="att-pin"]'), undefined, { timeout: 5000 });
  const afterPinAck = await page.evaluate(() => ({
    summary: document.querySelector("#bot-summary").textContent,
    dismissed: window.testState.storage["assistant-model-batch.dismissed-errors.v1"],
    undoVisible: !document.querySelector("#inbox-undo-bar").hidden,
    calls: window.testState.ackCalls,
  }));
  assert.ok(afterPinAck.summary.includes("运行中会话 1") || !afterPinAck.summary.includes("报错"), `报错应同步消除: ${afterPinAck.summary}`);
  assert.ok(Number(afterPinAck.dismissed?.items?.["s-pin"]) > 0, "知道了成功后同步把关联会话报错标记消除");
  assert.equal(afterPinAck.undoVisible, true, "处理后保留撤销入口");
  assert.deepEqual(afterPinAck.calls.at(-1), { id: "att-pin", action: "dismiss" });

  // 2) 普通失败：给中文可读原因 + 明确的「重试」按钮；点重试后成功
  await page.evaluate(() => { window.testState.failNextById["att-retry"] = true; });
  await page.click('.attention-row[data-attention-id="att-retry"] .attention-inline-ack');
  await page.waitForFunction(() => document.querySelector('.attention-row[data-attention-id="att-retry"] .attention-retry-inline'));
  const failState = await page.evaluate(() => {
    const box = document.querySelector('.attention-row[data-attention-id="att-retry"] .attention-feedback.error');
    const retry = box.querySelector(".attention-retry-inline");
    return {
      text: box.textContent,
      retryText: retry.textContent,
      retryDisabled: retry.disabled,
      retryH: retry.getBoundingClientRect().height,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    };
  });
  assert.ok(failState.text.includes("写入 Mira 消息失败"), failState.text);
  assert.ok(!failState.text.includes("（io）"), failState.text);
  assert.equal(failState.retryText, "重试");
  assert.equal(failState.retryDisabled, false);
  assert.ok(failState.retryH >= 18 && failState.retryH <= 22, `重试按钮高度 20px: ${failState.retryH}`);
  assert.ok(failState.scrollW <= failState.innerW + 1);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "ack-retry-error-360.png") });
  }

  await page.click('.attention-row[data-attention-id="att-retry"] .attention-retry-inline');
  await page.waitForFunction(() => !document.querySelector('.attention-row[data-attention-id="att-retry"]'), undefined, { timeout: 5000 });

  // 3) 合并行（回复框收起状态）失败：不藏红字、不出现英文 pinned、带「重试」可重试成功
  assert.equal(await page.evaluate(() => document.querySelectorAll('.merged-state-row[data-merged-attention-id="att-merged"]').length), 1);
  await page.evaluate(() => { window.testState.failRawPinnedNext = true; });
  await page.click('.merged-state-row[data-merged-attention-id="att-merged"] .merged-ack-btn');
  await page.waitForFunction(() => document.querySelector('.merged-state-row[data-merged-attention-id="att-merged"] .merged-reply-handle .attention-retry-inline'), undefined, { timeout: 5000 });
  const mergedFail = await page.evaluate(() => {
    const h = document.querySelector('.merged-state-row[data-merged-attention-id="att-merged"] .merged-reply-handle');
    return { text: h.textContent, openInput: !!h.querySelector(".attention-reply-input") };
  });
  assert.ok(!mergedFail.text.includes("pinned"), `不应显示英文 pinned: ${mergedFail.text}`);
  assert.ok(mergedFail.text.includes("置顶") && mergedFail.text.includes("重试"), mergedFail.text);

  await page.click('.merged-state-row[data-merged-attention-id="att-merged"] .merged-reply-handle .attention-retry-inline');
  await page.waitForFunction(() => !document.querySelector('.merged-state-row[data-merged-attention-id="att-merged"]'), undefined, { timeout: 5000 });
  const finalState = await page.evaluate(() => ({
    hasAnyErrorFeedback: document.querySelectorAll(".attention-feedback.error").length,
    ackCount: window.testState.ackCalls.length,
  }));
  assert.equal(finalState.hasAnyErrorFeedback, 0, "全部重试成功后不再残留错误提示");
}
