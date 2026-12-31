import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runPlaneLinkageBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "plane-linkage-test",
    pluginVersion: "0.9.83",
    pluginMode: "local",
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "gpt-6.2-sol", effort: "high", runnable: true, credit: "account", uid: "ai-matrix" },
      { id: "developer-uvjoiv", name: "产品研发", agent: "codex", model: "group/mg-dgz", effort: "high", runnable: true, credit: "account", uid: "ai-developer-uvjoiv" },
      { id: "design-sr8rur", name: "设计", agent: "codex", model: "group/mg-dgz", effort: "high", runnable: true, credit: "account", uid: "ai-design-sr8rur" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "gpt-6.2-sol" }, { id: "group/mg-dgz" }], effort: [{ id: "high", label: "high" }], effortByModel: {} } },
    sessions: [],
  };
  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {
        "assistant-model-batch.attention-auto-expand.v1": { enabled: true },
        "assistant-model-batch.boost-active-cards.v1": { version: 1, enabled: false },
      },
      snapshot: ${JSON.stringify(snapshot)},
      live: [],
      flows: {},
      sessionMeta: {},
      sessionItems: {},
      items: [
        { id: "att-a", whoUid: "ai-matrix", sessionKey: "codex:link-a", title: "事项甲对应卡片行", summary: "任务甲说明", room: "room-task-a", seq: 8001, itemNo: 101, bucket: "fyi", disposition: "pending", isAction: false },
        { id: "att-b", whoUid: "ai-matrix", sessionKey: "codex:link-b", title: "事项乙对应卡片行", summary: "任务乙说明", room: "room-task-b", seq: 8002, itemNo: 102, bucket: "fyi", disposition: "pending", isAction: false },
      ],
      watchSessions: null,
    };
    window.planeStats = { adds: [], maxConcurrent: 0, sameKeyOverlap: 0, rings: [], samples: 0 };
    const recordBadges = () => {
      for (const r of document.querySelectorAll(".plane-landing-ring")) {
        const tone = r.dataset.tone || "primary";
        if (!window.planeStats.rings.includes(tone)) window.planeStats.rings.push(tone);
      }
    };
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.classList.contains("plane-token")) {
            const tf = node.style.transform || "";
            const mm = tf.match(/translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)/);
            const x = mm ? Number(mm[1]) + 20 : 0;
            const y = mm ? Number(mm[2]) + 20 : 0;
            window.planeStats.adds.push({
              key: node.dataset.flowKey, kind: node.dataset.flowKind, outcome: node.dataset.flowOutcome,
              fromTier: node.dataset.fromTier, toTier: node.dataset.toTier, x, y, at: performance.now(),
            });
          }
          if (node.classList.contains("plane-land-badge")) recordBadges();
        }
      }
      recordBadges();
    }).observe(document, { childList: true, subtree: true });
    const tickStats = () => {
      const planes = [...document.querySelectorAll(".plane-token")];
      window.planeStats.maxConcurrent = Math.max(window.planeStats.maxConcurrent, planes.length);
      const keys = new Set();
      for (const p of planes) {
        if (keys.has(p.dataset.flowKey)) window.planeStats.sameKeyOverlap += 1;
        keys.add(p.dataset.flowKey);
      }
      recordBadges();
      requestAnimationFrame(tickStats);
    };
    requestAnimationFrame(tickStats);
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = value; return true; },
        watch: () => {},
      },
      ui: {
        title: () => {}, toast: (m) => window.testCalls.push({ tool: "toast", message: m }),
        openSession: async () => {}, display: () => "desktop",
      },
      sessions: {
        watch: (callback) => { window.testState.watchSessions = callback; },
        list: async () => ({ sessions: window.testState.live }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testCalls.push({ service, tool, args });
          if (tool === "get_snapshot") return window.testState.snapshot;
          if (tool === "get_inbox_board" || tool === "get_attention") {
            return {
              ok: true, items: window.testState.items, sessionQueues: {}, sessionMeta: window.testState.sessionMeta,
              badgesBySession: {}, costsBySession: {}, sessionItems: window.testState.sessionItems,
            };
          }
          if (tool === "get_session_targets") {
            const targets = {}, flows = {};
            for (const key of args.sessionKeys || []) {
              const f = window.testState.flows[key] || null;
              flows[key] = f;
              targets[key] = f ? { room: f.chatRoom, seq: f.chatSeq } : null;
            }
            return { ok: true, targets, flows };
          }
          if (tool === "get_session_items") {
            return { ok: true, items: window.testState.sessionItems };
          }
          if (tool === "open_chat" || tool === "open_bot_chat") return { ok: true };
          throw new Error("Unexpected write: " + tool);
        },
      },
    };
  `;
  const pageHtml = html.replace("<script>", `<script>${mock}</script><script>`);
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: pageHtml,
  });
  await page.waitForSelector('[data-bot-id="matrix"] .attention-row[data-attention-id="att-a"]', { timeout: 6000 });
  await page.waitForFunction(() => typeof window.testState.watchSessions === "function", undefined, { timeout: 5000 });

  const pushLiveFlow = async (key, flowPatch, livePatch) => {
    await page.evaluate(({ key, flowPatch, livePatch }) => {
      const prevFlow = window.testState.flows[key] || {
        sessionKey: key, dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv", selfExecuted: false,
        chatRoom: "", chatSeq: 0, status: "running", phase: "streaming",
      };
      const nextFlow = { ...prevFlow, ...flowPatch, sessionKey: key, updatedAt: Date.now() };
      window.testState.flows[key] = nextFlow;
      const rest = window.testState.live.filter((s) => s.key !== key);
      if (livePatch) {
        const prevLive = window.testState.live.find((s) => s.key === key) || {
          key, title: nextFlow.title, status: "running", updatedAt: Date.now(),
          assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
        };
        rest.push({ ...prevLive, ...livePatch, key });
      }
      window.testState.live = rest;
      window.testState.watchSessions();
    }, { key, flowPatch, livePatch });
  };

  // 1) 行到行起飞：从发起卡关联待办行起飞、落到执行卡对应运行行
  const keyA = "codex:link-a";
  await pushLiveFlow(keyA, {
    title: "甲-跨Bot联动任务", dispatcher: "ai-matrix", executor: "ai-developer-uvjoiv",
    chatRoom: "room-task-a", chatSeq: 8001, status: "running",
  }, { status: "running", title: "甲-跨Bot联动任务" });
  await page.waitForSelector(`.plane-token[data-flow-key="${keyA}"]`, { timeout: 6000 });
  const dispatchStart = await page.evaluate((key) => {
    const plane = document.querySelector(`.plane-token[data-flow-key="${key}"]`);
    const originRow = document.querySelector('.attention-row[data-attention-id="att-a"]');
    const targetRow = document.querySelector(`[data-bot-id="developer-uvjoiv"] .run-sessions-row[data-session-key="${key}"]`);
    const originCard = document.querySelector('[data-bot-id="matrix"]');
    const targetCard = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    const r = originRow.getBoundingClientRect();
    const bar = originRow.querySelector(".tree-bar-line").getBoundingClientRect();
    const m = plane.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
    const px = Number(m[1]) + 20, py = Number(m[2]) + 20;
    const expectedX = bar.left + bar.width / 2 + 14;
    const expectedY = bar.top + bar.height / 2;
    return {
      fromTier: plane.dataset.fromTier, toTier: plane.dataset.toTier,
      startErr: Math.hypot(px - expectedX, py - expectedY),
      cardCenterX: originCard.getBoundingClientRect().left + originCard.getBoundingClientRect().width / 2,
      rowCenterX: r.left + r.width / 2,
      rowH: targetRow.offsetHeight,
      originSending: originRow.classList.contains("flow-row-sending"),
      targetIncoming: targetRow.classList.contains("flow-row-incoming"),
      originShadow: getComputedStyle(originRow).boxShadow,
      targetOutline: getComputedStyle(targetRow).outlineStyle,
      toastRadius: getComputedStyle(document.querySelector("#flow-toast")).borderRadius,
      originCardCls: originCard.classList.contains("flow-card-origin"),
      targetCardCls: targetCard.classList.contains("flow-card-target"),
      planePE: getComputedStyle(plane).pointerEvents,
      toastText: document.querySelector("#flow-toast").textContent,
      toastOutcome: document.querySelector("#flow-toast").dataset.flowOutcome,
    };
  }, keyA);
  assert.equal(dispatchStart.fromTier, "row", JSON.stringify(dispatchStart));
  assert.equal(dispatchStart.toTier, "row", JSON.stringify(dispatchStart));
  assert.ok(dispatchStart.startErr < 18, `takeoff point must sit on origin row bar: ${JSON.stringify(dispatchStart)}`);
  assert.ok(dispatchStart.originSending && dispatchStart.targetIncoming, JSON.stringify(dispatchStart));
  assert.ok(dispatchStart.originShadow.includes("inset"), JSON.stringify(dispatchStart));
  assert.equal(dispatchStart.targetOutline, "dashed", JSON.stringify(dispatchStart));
  assert.equal(dispatchStart.toastRadius, "6px", JSON.stringify(dispatchStart));
  assert.ok(dispatchStart.originCardCls && dispatchStart.targetCardCls, JSON.stringify(dispatchStart));
  assert.equal(dispatchStart.planePE, "none");
  assert.ok(dispatchStart.toastText.includes("Mira Bot → 产品研发") && dispatchStart.toastText.includes("甲-跨Bot联动任务"), dispatchStart.toastText);
  assert.equal(dispatchStart.toastOutcome, "dispatching");

  // 行高不受高亮影响
  const rowHeightStable = await page.evaluate((key) => {
    const row = document.querySelector(`[data-bot-id="developer-uvjoiv"] .run-sessions-row[data-session-key="${key}"]`);
    const h1 = row.getBoundingClientRect().height;
    row.classList.remove("flow-row-incoming");
    const h2 = row.getBoundingClientRect().height;
    row.classList.add("flow-row-incoming");
    return h1 === h2;
  }, keyA);
  assert.ok(rowHeightStable, "row highlight must not change row height");

  if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/linkage-dispatch-flight.png` });

  await page.waitForFunction(
    (key) => !document.querySelector(`.plane-token[data-flow-key="${key}"]`)
      && document.querySelector("#flow-toast")?.dataset.flowOutcome === "delivered",
    keyA,
    { timeout: 8000 },
  );
  const deliveredState = await page.evaluate((key) => {
    const row = document.querySelector(`[data-bot-id="developer-uvjoiv"] .run-sessions-row[data-session-key="${key}"]`);
    const card = document.querySelector('[data-bot-id="developer-uvjoiv"]');
    return {
      rowDelivered: row?.classList.contains("flow-row-outcome-delivered"),
      rowBg: row ? getComputedStyle(row).backgroundColor : "",
      rowShadow: row ? getComputedStyle(row).boxShadow : "",
      cardDelivered: card?.classList.contains("flow-card-outcome-delivered"),
      rings: window.planeStats.rings.slice(),
      toastText: document.querySelector("#flow-toast").textContent,
    };
  }, keyA);
  assert.ok(deliveredState.rowDelivered && deliveredState.cardDelivered, JSON.stringify(deliveredState));
  assert.equal(deliveredState.rowBg, "rgba(0, 0, 0, 0)", "outcome row keeps transparent background: " + JSON.stringify(deliveredState));
  assert.ok(deliveredState.rowShadow.includes("inset"), JSON.stringify(deliveredState));
  assert.ok(deliveredState.rings.includes("primary"), JSON.stringify(deliveredState.rings));
  assert.ok(deliveredState.toastText.includes("已送达执行"), deliveredState.toastText);

  // 轮询原位刷新后保留送达反馈，且不重复起飞
  await page.evaluate(() => window.testState.watchSessions());
  await page.waitForFunction(
    () => document.querySelectorAll(".plane-token").length === 0,
    undefined,
    { timeout: 4000 },
  );
  assert.equal(
    await page.evaluate((key) => document.querySelector(`[data-bot-id="developer-uvjoiv"] .run-sessions-row[data-session-key="${key}"]`)?.classList.contains("flow-row-outcome-delivered"), keyA),
    true,
  );

  // 2) running -> waiting 自动飞回发起卡，琥珀色「等你处理」并在行/卡保留
  await pushLiveFlow(keyA, { status: "waiting" }, { status: "waiting" });
  await page.waitForSelector(`.plane-token[data-flow-key="${keyA}"][data-flow-kind="return"][data-flow-outcome="waiting"]`, { timeout: 8000 });
  const waitTrail = await page.evaluate(() => ({
    stroke: document.querySelector('[data-plane-trail][data-tone="waiting"]')?.getAttribute("stroke") || "",
    toastText: document.querySelector("#flow-toast").textContent,
  }));
  assert.equal(waitTrail.stroke, "#d9941a", JSON.stringify(waitTrail));
  assert.ok(waitTrail.toastText.includes("等你处理"), waitTrail.toastText);
  await page.waitForFunction(
    (key) => !document.querySelector(`.plane-token[data-flow-key="${key}"]`)
      && document.querySelector('.attention-row[data-attention-id="att-a"]')?.classList.contains("flow-row-outcome-waiting"),
    keyA,
    { timeout: 8000 },
  );
  assert.ok(await page.evaluate(() => window.planeStats.rings.includes("waiting")));
  assert.ok(await page.evaluate(() => document.querySelector('[data-bot-id="matrix"]')?.classList.contains("flow-card-outcome-waiting")));

  // 仍处 waiting 的重复轮询不重放提醒
  const addsBeforeWaitRepeat = await page.evaluate((key) => window.planeStats.adds.filter((a) => a.key === key).length, keyA);
  await page.evaluate(() => window.testState.watchSessions());
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(
    await page.evaluate((key) => window.planeStats.adds.filter((a) => a.key === key).length, keyA),
    addsBeforeWaitRepeat,
    "waiting reminder must be deduped per episode",
  );

  // 3) 回到 running 再 completed：绿色成功回传落到发起卡关联行、结果保留、点击行区域清除
  await pushLiveFlow(keyA, { status: "running" }, { status: "running" });
  await page.evaluate(() => window.testState.watchSessions());
  await pushLiveFlow(keyA, { status: "completed", completedAt: Date.now() }, null);
  await page.waitForSelector(`.plane-token[data-flow-key="${keyA}"][data-flow-kind="return"][data-flow-outcome="completed"]`, { timeout: 8000 });
  assert.ok(await page.evaluate(() => document.querySelector("#flow-toast .flow-toast-status")?.classList.contains("tone-completed")), "completed return toast tone shown during flight");
  await page.waitForFunction(
    (key) => !document.querySelector(`.plane-token[data-flow-key="${key}"]`)
      && document.querySelector('.attention-row[data-attention-id="att-a"]')?.classList.contains("flow-row-outcome-completed"),
    keyA,
    { timeout: 8000 },
  );
  assert.ok(await page.evaluate(() => window.planeStats.rings.includes("completed")));
  assert.ok(await page.evaluate(() => document.querySelector('[data-bot-id="matrix"]')?.classList.contains("flow-card-outcome-completed")));
  await page.evaluate(() => window.testState.watchSessions());
  await page.waitForFunction(
    (key) => !document.querySelector(`.plane-token[data-flow-key="${key}"]`),
    keyA,
    { timeout: 8000 },
  );
  assert.equal(
    await page.evaluate(() => document.querySelector('.attention-row[data-attention-id="att-a"]')?.classList.contains("flow-row-outcome-completed")),
    true,
    "completed outcome must survive poll re-render",
  );
  if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/linkage-completed-landed.png` });
  await page.evaluate(() => document.querySelector('.attention-row[data-attention-id="att-a"]').click());
  assert.equal(
    await page.evaluate(() => document.querySelector('.attention-row[data-attention-id="att-a"]').classList.contains("flow-row-outcome-completed")),
    false,
    "clicking row/panel area clears retained outcome highlight",
  );

  // 4) error 失败回传（离开运行列表 + get_session_targets 状态 error），以及手动中断不误报失败
  const keyErr = "codex:link-err";
  await pushLiveFlow(keyErr, {
    title: "失败回传任务", dispatcher: "ai-matrix", executor: "design-sr8rur", chatRoom: "room-err", chatSeq: 8100, status: "running",
  }, { status: "running", assistant: { id: "ai-design-sr8rur", name: "设计" }, title: "失败回传任务" });
  await page.waitForSelector(`[data-bot-id="design-sr8rur"] .run-sessions-row[data-session-key="${keyErr}"]`, { timeout: 6000 });
  await page.waitForFunction(
    (key) => !document.querySelector(`.plane-token[data-flow-key="${key}"]`),
    keyErr,
    { timeout: 9000 },
  );
  await pushLiveFlow(keyErr, { status: "error" }, null);
  await page.waitForSelector(`.plane-token[data-flow-key="${keyErr}"][data-flow-outcome="error"]`, { timeout: 8000 });
  assert.ok(await page.evaluate(() => document.querySelector('[data-plane-trail][data-tone="error"]')?.getAttribute("stroke") === "#d9534f"));
  await page.waitForFunction(
    () => document.querySelector('[data-bot-id="matrix"]')?.classList.contains("flow-card-outcome-error"),
    undefined,
    { timeout: 9000 },
  );
  assert.ok(await page.evaluate(() => window.planeStats.rings.includes("error")));

  const keyInt = "codex:link-int";
  await pushLiveFlow(keyInt, {
    title: "用户手动中断任务", dispatcher: "ai-matrix", executor: "design-sr8rur", chatRoom: "room-int", chatSeq: 8200, status: "running",
  }, { status: "running", assistant: { id: "ai-design-sr8rur", name: "设计" }, title: "用户手动中断任务" });
  await page.waitForSelector(`[data-bot-id="design-sr8rur"] .run-sessions-row[data-session-key="${keyInt}"]`, { timeout: 6000 });
  await page.evaluate((key) => {
    window.testState.callsBeforeInt = window.testCalls.length;
    window.testState.sessionMeta[key] = { hasFailure: false };
    window.testState.live = window.testState.live.filter((s) => s.key !== key);
    window.testState.flows[key].status = "error";
    window.testState.watchSessions();
  }, keyInt);
  await page.waitForFunction(
    (key) => window.testCalls.slice(window.testState.callsBeforeInt || 0).some((c) => c.tool === "get_session_targets" && (c.args.sessionKeys || []).includes(key)),
    keyInt,
    { timeout: 9000 },
  );
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(
    await page.evaluate((key) => window.planeStats.adds.some((a) => a.key === key && a.outcome === "error"), keyInt),
    false,
    "manual interruption must not trigger red failure return",
  );

  // 5) 关联卡片被筛选隐藏：不硬飞假落点，toast 明确降级说明，列表高度不跳变
  await page.click('[data-inbox-view="action"]');
  await page.waitForFunction(
    () => !document.querySelector('[data-bot-id="design-sr8rur"]'),
    undefined,
    { timeout: 5000 },
  );
  const listHBefore = await page.evaluate(() => document.querySelector("#bot-list").getBoundingClientRect().height);
  const keyHidden = "codex:link-hidden";
  await pushLiveFlow(keyHidden, {
    title: "目标卡被筛选隐藏的任务", dispatcher: "ai-matrix", executor: "design-sr8rur", chatRoom: "room-h", chatSeq: 8300, status: "running",
  }, { status: "running", assistant: { id: "ai-design-sr8rur", name: "设计" }, title: "目标卡被筛选隐藏的任务" });
  await page.waitForFunction(
    () => document.querySelector("#flow-toast")?.dataset.flowFallback === "card-unavailable",
    undefined,
    { timeout: 6000 },
  );
  assert.equal(
    await page.evaluate((key) => window.planeStats.adds.some((a) => a.key === key), keyHidden),
    false,
    "no fake flight when target card filtered out",
  );
  const fallbackInfo = await page.evaluate(() => ({
    note: document.querySelector("#flow-toast .flow-toast-note")?.textContent || "",
    text: document.querySelector("#flow-toast").textContent,
    listH: document.querySelector("#bot-list").getBoundingClientRect().height,
  }));
  assert.ok(fallbackInfo.note.includes("卡片"), JSON.stringify(fallbackInfo));
  assert.equal(fallbackInfo.listH, listHBefore, "fallback highlight must not shift list height");
  await page.click('[data-inbox-view="all"]');
  await page.waitForSelector('[data-bot-id="design-sr8rur"]', { timeout: 5000 });

  // 6) 快速连续 3 个任务：最多 2 架并发、同一任务从不同时两架在飞
  await page.evaluate(() => {
    window.planeStats.maxConcurrent = 0;
    window.planeStats.sameKeyOverlap = 0;
    window.planeStats.adds = [];
  });
  const burstKeys = ["codex:burst-1", "codex:burst-2", "codex:burst-3"];
  await page.evaluate((keys) => {
    for (const [i, key] of keys.entries()) {
      const f = {
        sessionKey: key, title: `并发任务${i + 1}`, dispatcher: "ai-matrix", executor: i === 1 ? "ai-design-sr8rur" : "ai-developer-uvjoiv",
        selfExecuted: false, chatRoom: `room-b-${i}`, chatSeq: 8500 + i, status: "running", phase: "streaming", updatedAt: Date.now(), taskAt: Date.now(),
      };
      window.testState.flows[key] = f;
      window.testState.live.push({
        key, title: f.title, status: "running", updatedAt: Date.now(),
        assistant: { id: i === 1 ? "ai-design-sr8rur" : "ai-developer-uvjoiv", name: i === 1 ? "设计" : "产品研发" },
      });
    }
    window.testState.watchSessions();
  }, burstKeys);
  await page.waitForFunction(
    (keys) => keys.every((k) => !document.querySelector(`.plane-token[data-flow-key="${k}"]`))
      && keys.every((k) => window.planeStats.adds.some((a) => a.key === k)),
    burstKeys,
    { timeout: 15000 },
  );
  const burstStats = await page.evaluate(() => ({ maxConcurrent: window.planeStats.maxConcurrent, sameKeyOverlap: window.planeStats.sameKeyOverlap }));
  assert.ok(burstStats.maxConcurrent >= 2 && burstStats.maxConcurrent <= 2, JSON.stringify(burstStats));
  assert.equal(burstStats.sameKeyOverlap, 0, JSON.stringify(burstStats));

  // 7) prefers-reduced-motion 与动画开关：不飞但给文字与静态反馈
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const keyRm = "codex:link-rm";
  await pushLiveFlow(keyRm, {
    title: "减少动效任务", dispatcher: "ai-matrix", executor: "design-sr8rur", chatRoom: "room-rm", chatSeq: 8600, status: "running",
  }, { status: "running", assistant: { id: "ai-design-sr8rur", name: "设计" }, title: "减少动效任务" });
  await page.waitForFunction(
    () => document.querySelector("#flow-toast")?.dataset.flowKey === "codex:link-rm"
      && !document.querySelector("#flow-toast")?.hidden,
    undefined,
    { timeout: 6000 },
  );
  assert.equal(await page.evaluate((key) => window.planeStats.adds.some((a) => a.key === key), keyRm), false);
  assert.ok(await page.evaluate(() => document.querySelector('[data-bot-id="design-sr8rur"]')?.classList.contains("flow-card-outcome-delivered")));
  await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });

  // 8) 窄屏 360px：真实交接联动不横向溢出、飞机与环不挡点击、无残余浮动标签
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await page.evaluate(() => {
    const b = document.querySelector("#sync-settings-overlay")?.hidden === false ? document.querySelector("#sync-settings-close") : null;
    b?.click();
  });
  const keyM = "codex:link-mobile";
  await pushLiveFlow(keyM, {
    title: "窄屏联动任务", dispatcher: "ai-matrix", executor: "design-sr8rur", chatRoom: "room-m", chatSeq: 8700, status: "running",
  }, { status: "running", assistant: { id: "ai-design-sr8rur", name: "设计" }, title: "窄屏联动任务" });
  await page.waitForSelector(`.plane-token[data-flow-key="${keyM}"]`, { timeout: 6000 });
  await new Promise((r) => setTimeout(r, 450));
  const narrowInfo = await page.evaluate(() => {
    const p = document.querySelector(".plane-token");
    const r = p?.getBoundingClientRect();
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      planeLeft: r?.left ?? 0, planeRight: r?.right ?? 0,
      planePE: p ? getComputedStyle(p).pointerEvents : "none",
      oldTagCount: document.querySelectorAll(".plane-route-tag, .plane-land-badge").length,
      btnClipped: (() => {
        const b = document.querySelector("#flow-toast .flow-btn");
        if (!b) return false;
        const cs = getComputedStyle(b);
        const range = document.createRange();
        range.selectNodeContents(b);
        const textW = range.getBoundingClientRect().width;
        const availW = b.clientWidth - parseFloat(cs.paddingLeft || "0") - parseFloat(cs.paddingRight || "0");
        return textW > availW + 1;
      })(),
    };
  });
  assert.ok(narrowInfo.scrollWidth <= narrowInfo.innerWidth + 1, JSON.stringify(narrowInfo));
  assert.ok(narrowInfo.planeLeft >= -6 && narrowInfo.planeRight <= 366, JSON.stringify(narrowInfo));
  assert.equal(narrowInfo.planePE, "none");
  assert.equal(narrowInfo.oldTagCount, 0);
  assert.equal(narrowInfo.btnClipped, false, "topic button label must not be ellipsized on 360px");
  if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/linkage-mobile-360.png` });
  await page.waitForFunction(
    (key) => !document.querySelector(`.plane-token[data-flow-key="${key}"]`),
    keyM,
    { timeout: 9000 },
  );
  assert.equal(await page.evaluate(() => document.querySelectorAll(".plane-token").length), 0);
  console.log("plane linkage browser test passed");
}
