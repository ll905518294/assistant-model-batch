import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runQualityRacesBrowserTest(page) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "qr-snap", pluginVersion: "0.9.52", pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };

  const buildHtml = (live, items, sessionMeta, initialStorage, badges = {}) => {
    const board = {
      ok: true, items, kept: [], recent: [], p0: null, counts: { action: 0, fyi: items.length },
      sessionMeta, progressBySession: {}, sessionQueues: {}, badgesBySession: badges, tasksBySession: {},
      costsBySession: {}, unreadKeys: [], todaySessions: [],
    };
    const mock = `
      window.__origNow = Date.now;
      window.__timeOffset = 0;
      Date.now = () => window.__origNow() + (window.__timeOffset || 0);
      window.testState = {
        storage: ${JSON.stringify(initialStorage)},
        live: ${JSON.stringify(live)},
        boardBase: ${JSON.stringify(board)},
        items: ${JSON.stringify(items)},
        sessionMetaExtra: {},
        boardCalls: 0,
        liveCalls: 0,
        ackCalls: [],
        boardMode: "ok",
        failAck: false,
        storageWatch: null,
        watchCb: null,
        storageStaleGet: null,
      };
      const okWrap = (obj) => ({ isError: false, structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });
      const errWrap = (obj) => ({ isError: true, structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: {
          get: async (k) => {
            if (window.testState.storageStaleGet && k in window.testState.storageStaleGet) return window.testState.storageStaleGet[k];
            return window.testState.storage[k] ?? null;
          },
          set: async (k, v) => { window.testState.storage[k] = v; return true; },
          watch: (cb) => { window.testState.storageWatch = cb; },
        },
        ui: { title: () => {}, toast: () => {}, display: () => "panel", openSession: async () => {} },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; },
          avatar: async () => null,
          list: async () => { window.testState.liveCalls += 1; return { ok: true, data: { sessions: structuredClone(window.testState.live) } }; },
        },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") {
              window.testState.boardCalls += 1;
              if (window.testState.boardMode === "notfoundErr") {
                return errWrap({ ok: false, code: "io", message: "上游会话资源 not found" });
              }
              if (window.testState.boardMode === "toolMissing") {
                return errWrap({ ok: false, code: "not_found", message: "tool get_inbox_board not found" });
              }
              const b = structuredClone(window.testState.boardBase);
              b.items = structuredClone(window.testState.items);
              b.sessionMeta = { ...b.sessionMeta, ...window.testState.sessionMetaExtra };
              return b;
            }
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.items) };
            if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "act_attention") {
              window.testState.ackCalls.push(structuredClone(args));
              if (window.testState.failAck) return errWrap({ ok: false, code: "io", message: "模拟处理失败" });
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

  const mount = async (live, items, sessionMeta = {}, initialStorage = {}, badges = {}) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(live, items, sessionMeta, initialStorage, badges),
    });
    await page.waitForFunction(() => document.querySelectorAll(".bot-card").length >= 1, undefined, { timeout: 10000 });
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const triggerFocusRefresh = async () => {
    await page.evaluate(() => { window.__timeOffset = (window.__timeOffset || 0) + 6000; window.dispatchEvent(new Event("focus")); });
  };
  const rawClick = async (x, y, clickCount = 1) => {
    await page.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount });
    await page.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount });
  };
  const blankPoint = async () => page.evaluate(() => {
    const head = document.querySelector('.bot-card[data-bot-id="dev"] .bot-head');
    const t = head.querySelector(".bot-title").getBoundingClientRect();
    const r = head.querySelector(".bot-head-right").getBoundingClientRect();
    const x = Math.round((t.right + r.left) / 2), y = Math.round(t.top + t.height / 2);
    return { x, y, isHead: document.elementFromPoint(x, y) === head };
  });
  const panelOpen = () => page.evaluate(() => {
    const c = document.querySelector('.bot-card[data-bot-id="dev"]');
    return c.classList.contains("expanded") && !!c.querySelector(".run-sessions");
  });

  // ── Case 1: 延时单击被卡内 .run-pill / 滚轮取消，不在 250ms 后把状态翻回去 ──
  const runLive = [{ key: "s1", title: "任务一", status: "running", activity: "thinking", updatedAt: Date.now() - 1000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } }];
  await mount(runLive, [], {}, { "assistant-model-batch.run-auto-expand.v1": { enabled: false, version: 1 } });
  await sleep(250);
  assert.equal(await panelOpen(), false);
  const p1 = await blankPoint();
  assert.equal(p1.isHead, true);
  await rawClick(p1.x, p1.y, 1);
  await sleep(70);
  await page.click('.bot-card[data-bot-id="dev"] .run-pill'); // 手动先展开
  await sleep(320);
  assert.equal(await panelOpen(), true, "延时单击挂起时点 run-pill 展开后，挂起 timer 不得再把它收回去");

  const p2 = await blankPoint();
  await rawClick(p2.x, p2.y, 1);
  await sleep(70);
  await page.click('.bot-card[data-bot-id="dev"] .run-pill'); // 手动再收起
  await sleep(320);
  assert.equal(await panelOpen(), false, "延时单击挂起时点 run-pill 收起后，挂起 timer 不得又把面板弹开");

  const p3 = await blankPoint();
  await rawClick(p3.x, p3.y, 1);
  await page.evaluate(() => window.dispatchEvent(new WheelEvent("wheel")));
  await sleep(320);
  assert.equal(await panelOpen(), false, "单击后立刻滚轮滚动页面应取消挂起展开");

  // ── Case 2: 回复输入框聚焦时轮询不重建节点不打断输入，blur 后补刷并保留草稿 ──
  const items2 = [
    { id: "itA", whoUid: "ai-dev", title: "需要回复事项A", oneLineSummary: "A摘要", sessionKey: "s-a", room: "r1", seq: 11, bucket: "must_decide", waitState: "asking", isAction: true, canReplyInline: true, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: Date.now() - 1000 },
    { id: "itB", whoUid: "ai-dev", title: "知会事项B", oneLineSummary: "B旧摘要", sessionKey: "s-b", room: "r1", seq: 12, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: Date.now() - 2000 },
  ];
  await mount([], items2, {}, { "assistant-model-batch.run-auto-expand.v1": { enabled: false, version: 1 } });
  await page.waitForFunction(() => !!document.querySelector('.attention-row[data-attention-id="itA"] .attention-reply-input'), undefined, { timeout: 5000 });
  await page.evaluate(() => {
    const input = document.querySelector('.attention-row[data-attention-id="itA"] .attention-reply-input');
    window.__inputNode = input;
    input.focus();
    input.value = "正在输入的拼音草稿";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  });
  // 触发后台看板轮询并改变另一条事项摘要（使面板 signature 变化）
  const bcBefore = await page.evaluate(() => window.testState.boardCalls);
  await page.evaluate(() => { window.testState.items[1].oneLineSummary = "轮询更新后的新摘要ABC"; });
  await triggerFocusRefresh();
  await page.waitForFunction((n) => window.testState.boardCalls >= n, bcBefore + 1, { timeout: 5000 });
  await sleep(150);
  const duringType = await page.evaluate(() => ({
    connected: window.__inputNode.isConnected,
    focused: document.activeElement === window.__inputNode,
    value: window.__inputNode.value,
  }));
  assert.equal(duringType.connected, true, "输入中轮询不得把原 input 节点销毁重建");
  assert.equal(duringType.focused, true, "输入中焦点不得丢失");
  assert.equal(duringType.value, "正在输入的拼音草稿");

  await page.evaluate(() => {
    window.__inputNode.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    window.__inputNode.blur();
  });
  await page.waitForFunction(() => document.body.textContent.includes("轮询更新后的新摘要ABC"), undefined, { timeout: 3000 });
  const afterBlur = await page.evaluate(() => ({
    newVal: document.querySelector('.attention-row[data-attention-id="itA"] .attention-reply-input')?.value,
  }));
  assert.equal(afterBlur.newVal, "正在输入的拼音草稿", "blur 补刷后草稿完整保留");

  // ── Case 3: 手动收起待办面板后不被自动展开轮询抢开 ──
  const items3 = [
    { id: "it-fyi", whoUid: "ai-dev", title: "待看事项", oneLineSummary: "摘要v1", sessionKey: "s-fyi", room: "r1", seq: 21, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: Date.now() - 1000 },
  ];
  await mount([], items3);
  await page.waitForFunction(() => !!document.querySelector('.bot-card[data-bot-id="dev"] .attention-panel'), undefined, { timeout: 5000 });
  await page.click('.bot-card[data-bot-id="dev"] .attention-pill');
  await page.waitForFunction(() => !document.querySelector('.bot-card[data-bot-id="dev"] .attention-panel'));
  await page.evaluate(() => { window.testState.items[0].updatedAt = Date.now() + 10000; window.testState.items[0].oneLineSummary = "后台刷新了更新时间"; });
  await triggerFocusRefresh();
  await sleep(250);
  assert.equal(await page.evaluate(() => !!document.querySelector('.bot-card[data-bot-id="dev"] .attention-panel')), false, "手动收起后后台更新不得强行重新展开");
  await page.click('.bot-card[data-bot-id="dev"] .attention-pill');
  await page.waitForFunction(() => !!document.querySelector('.bot-card[data-bot-id="dev"] .attention-panel'), undefined, { timeout: 3000 });

  // ── Case 4: 消除后 board 含 not found 失败不永久停用 + 状态重跑再报错重现 + 存储单调合并防闪回 ──
  const T1 = Date.now() - 5 * 60 * 1000;
  const liveErr = [{ key: "s-err", title: "易错会话", status: "error", updatedAt: T1, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } }];
  await mount(liveErr, [], { "s-err": { failedAt: T1, failureText: "第一次失败原因" } });
  await page.waitForFunction(() => document.querySelector("#bot-summary")?.textContent.includes("报错"), undefined, { timeout: 5000 });
  await page.click('#live-error-panel .live-error-btn.ack');
  await page.waitForFunction(() => !document.querySelector("#bot-summary")?.textContent.includes("报错"));

  // 存储旧值回读（模拟另一窗口 watch 读到旧 storage）：单调合并不得让报错闪回
  const dismissedNow = await page.evaluate(() => window.testState.storage["assistant-model-batch.dismissed-errors.v1"]);
  await page.evaluate((oldVal) => {
    window.testState.storageStaleGet = { "assistant-model-batch.dismissed-errors.v1": { version: 1, items: {} } };
    window.testState.storageWatch?.();
  }, dismissedNow);
  await sleep(400);
  assert.equal(await page.evaluate(() => document.querySelector("#bot-summary").textContent.includes("报错")), false, "storage watch 读到空旧表时不得让已消除报错闪回");

  // board 报普通 not found 错 → 只退避不永久停用；推进时钟后仍能恢复使用 board
  const bc0 = await page.evaluate(() => window.testState.boardCalls);
  await page.evaluate(() => { window.testState.boardMode = "notfoundErr"; });
  await triggerFocusRefresh();
  await page.waitForFunction((n) => window.testState.boardCalls >= n, bc0 + 1, { timeout: 5000 });
  const bc1 = await page.evaluate(() => window.testState.boardCalls);
  await page.evaluate(() => { window.testState.boardMode = "ok"; });
  await triggerFocusRefresh(); // triggerFocusRefresh 内部已把时钟推进 6s 越过 5s 退避
  await page.waitForFunction((n) => window.testState.boardCalls >= n, bc1 + 1, { timeout: 5000 });
  await page.evaluate(() => { window.testState.sessionMetaExtra = {}; });
  await sleep(100);

  // 会话恢复 running 再失败（此时看板仍返回冻结的旧 failedAt，未带新 failedAt）
  await page.evaluate(() => { window.testState.live[0].status = "running"; window.testState.watchCb?.(); });
  await page.waitForFunction(() => document.querySelector("#bot-summary")?.textContent.includes("运行中会话 1") && !document.querySelector("#bot-summary")?.textContent.includes("报错"), undefined, { timeout: 5000 });
  await page.evaluate(() => {
    window.__timeOffset = (window.__timeOffset || 0) + 30000;
    window.testState.live[0].status = "error";
    window.testState.live[0].updatedAt = Date.now();
    window.testState.watchCb?.();
  });
  await page.waitForFunction(() => document.querySelector("#bot-summary")?.textContent.includes("报错") && !document.querySelector("#live-error-panel")?.hidden, undefined, { timeout: 5000 });

  // 再验证「工具不支持」60 秒后自动探测恢复
  const bc2 = await page.evaluate(() => window.testState.boardCalls);
  await page.evaluate(() => { window.testState.boardMode = "toolMissing"; });
  await triggerFocusRefresh();
  await page.waitForFunction((n) => window.testState.boardCalls >= n, bc2 + 1, { timeout: 5000 });
  const bc3 = await page.evaluate(() => window.testState.boardCalls);
  await page.evaluate(() => { window.testState.boardMode = "ok"; window.__timeOffset = (window.__timeOffset || 0) + 61000; });
  await triggerFocusRefresh();
  await page.waitForFunction((n) => window.testState.boardCalls >= n, bc3 + 1, { timeout: 5000 });

  // ── Case 5: 服务端已消失事项的旧失败状态被清理，不复用到同 ID 新事项 ──
  const items5 = [{ id: "reuse-id", whoUid: "ai-dev", title: "第一条事项", oneLineSummary: "原摘要", sessionKey: "s-x1", room: "r1", seq: 31, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: Date.now() - 1000 }];
  await mount([], items5);
  await page.waitForSelector('.attention-row[data-attention-id="reuse-id"] .attention-inline-ack');
  await page.evaluate(() => { window.testState.failAck = true; });
  await page.click('.attention-row[data-attention-id="reuse-id"] .attention-inline-ack');
  await page.waitForSelector('.attention-row[data-attention-id="reuse-id"] .attention-feedback.error');
  await page.evaluate(() => { window.testState.items = []; window.testState.failAck = false; });
  await triggerFocusRefresh();
  await page.waitForFunction(() => !document.querySelector('.attention-row[data-attention-id="reuse-id"]'), undefined, { timeout: 5000 });
  await page.evaluate(() => {
    window.testState.items = [{ id: "reuse-id", whoUid: "ai-dev", title: "同ID的新事项", oneLineSummary: "新摘要", sessionKey: "s-x2", room: "r1", seq: 32, bucket: "fyi", waitState: "fyi", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: Date.now() }];
  });
  await triggerFocusRefresh();
  await page.waitForSelector('.attention-row[data-attention-id="reuse-id"]');
  assert.equal(await page.evaluate(() => document.querySelectorAll('.attention-row[data-attention-id="reuse-id"] .attention-feedback.error').length), 0, "复用同 ID 的新事项不得带上次失败红字");

  // ── Case 6: 归档会话在 toggleCardPanels 与行渲染口径一致（不空翻转内部 expanded） ──
  const archLive = [{ key: "s-arch", title: "已归档运行任务", status: "running", updatedAt: Date.now() - 1000, model: "m1", assistant: { id: "ai-dev", name: "产品研发" } }];
  await mount(archLive, [], { "s-arch": { archived: true } }, { "assistant-model-batch.run-auto-expand.v1": { enabled: false, version: 1 } });
  await sleep(200);
  assert.equal(await page.evaluate(() => document.querySelector('.bot-card[data-bot-id="dev"]').classList.contains("expanded")), false);
  const pa = await blankPoint();
  await rawClick(pa.x, pa.y, 1);
  await sleep(320);
  assert.equal(await page.evaluate(() => document.querySelector('.bot-card[data-bot-id="dev"]').classList.contains("expanded")), false, "唯一活跃会话已归档时点右侧空白不得把内部 expanded 翻成 true");
  await rawClick(pa.x, pa.y, 1);
  await sleep(320);
  assert.equal(await page.evaluate(() => document.querySelector('.bot-card[data-bot-id="dev"]').classList.contains("expanded")), false, "再点一次也不得翻转内部 expanded");
}
