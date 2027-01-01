import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

function analyzeTrace(trace) {
  assert.ok(trace.length >= 12, `expected animation samples, got ${trace.length}`);
  const first = trace[0];
  const last = trace[trace.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const distance = Math.hypot(dx, dy) || 1;
  let maxDeviation = 0;
  for (const point of trace) {
    const deviation = Math.abs(
      (point.x - first.x) * dy - (point.y - first.y) * dx,
    ) / distance;
    maxDeviation = Math.max(maxDeviation, deviation);
  }
  const angles = trace.map((point) => point.angle);
  const scales = trace.map((point) => point.scale);
  // 机头朝向与实时运动方向夹角（采样窗口跨越约 4 帧，过滤端点极低速段）
  const headingErrors = [];
  for (let i = 3; i < trace.length - 3; i++) {
    // 高帧率（120/144Hz）下固定 ±3 帧位移过小会全部被过滤；按位移自适应扩大到 ≥4px 再比机头与速度夹角
    let r = 3;
    let mx = 0, my = 0, ms = 0;
    while (r <= Math.max(i, trace.length - 1 - i)) {
      const a = trace[Math.max(0, i - r)];
      const b = trace[Math.min(trace.length - 1, i + r)];
      mx = b.x - a.x;
      my = b.y - a.y;
      ms = Math.hypot(mx, my);
      if (ms >= 4) break;
      r += 1;
    }
    if (ms < 3) continue;
    const rad = trace[i].angle * Math.PI / 180;
    const s = Number(trace[i].flip) < 0 ? -1 : 1;
    const nx = s * Math.cos(rad);
    const ny = s * Math.sin(rad);
    const cross = nx * my - ny * mx;
    const dot = nx * mx + ny * my;
    headingErrors.push(Math.abs(Math.atan2(cross, dot) * 180 / Math.PI));
  }
  headingErrors.sort((a, b) => a - b);
  const medianHeadingErr = headingErrors.length ? headingErrors[Math.floor(headingErrors.length / 2)] : 999;
  const p90HeadingErr = headingErrors.length ? headingErrors[Math.min(headingErrors.length - 1, Math.floor(headingErrors.length * 0.9))] : 999;
  const horizontalAngles = [];
  const chordHorizontal = Math.abs((trace[trace.length - 1]?.x || 0) - (trace[0]?.x || 0)) >= 24;
  for (let i = 0; chordHorizontal && i < trace.length - 3 && i >= 3; i++) {
    const mx = trace[i + 3].x - trace[i - 3].x;
    const my = trace[i + 3].y - trace[i - 3].y;
    if (Math.abs(mx) > 2 * Math.abs(my) && Math.hypot(mx, my) > 3) horizontalAngles.push(Math.abs(trace[i].angle));
  }
  return {
    horizontalPitchMax: horizontalAngles.length ? Math.max(...horizontalAngles) : 0,
    maxDeviation,
    medianHeadingErr,
    p90HeadingErr,
    anglesMin: Math.min(...angles),
    anglesMax: Math.max(...angles),
    angleRange: Math.max(...angles) - Math.min(...angles),
    firstScale: scales[0],
    middleScale: Math.max(...scales),
    lastScale: scales[scales.length - 1],
    minX: Math.min(...trace.map((point) => point.x)),
    maxX: Math.max(...trace.map((point) => point.x)),
    minY: Math.min(...trace.map((point) => point.y)),
    maxY: Math.max(...trace.map((point) => point.y)),
  };
}

export async function runFlowMotionBrowserTest(page) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "flow-motion-test",
    pluginVersion: "0.9.17",
    pluginMode: "dev",
    assistants: [
      {
        id: "matrix", name: "Mira Bot", agent: "codex", model: "gpt-6.2-sol",
        effort: "high", runnable: true, credit: "account", uid: "ai-matrix",
      },
      {
        id: "developer-uvjoiv", name: "产品研发", agent: "codex",
        model: "group/mg-dgz", effort: "high", runnable: true,
        credit: "account", uid: "ai-developer-uvjoiv",
      },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: {
      codex: {
        models: [{ id: "gpt-6.2-sol" }, { id: "group/mg-dgz" }],
        effort: [{ id: "high", label: "high" }],
        effortByModel: {},
      },
    },
    sessions: [],
  };
  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: { "assistant-model-batch.bot-scope.v1": { mode: "all" } },
      snapshot: ${JSON.stringify(snapshot)},
      live: [],
      flows: {},
      watchSessions: null,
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
        toast: (message) => window.testCalls.push({ tool: "toast", message }),
        openSession: async () => {},
      },
      sessions: {
        watch: (callback) => { window.testState.watchSessions = callback; },
        list: async () => ({ sessions: window.testState.live }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testCalls.push({ service, tool, args });
          if (tool === "get_snapshot") return window.testState.snapshot;
          if (tool === "get_session_targets") {
            const targets = {};
            const flows = {};
            for (const key of args.sessionKeys) {
              const flow = window.testState.flows[key] || null;
              flows[key] = flow;
              targets[key] = flow ? { room: flow.chatRoom, seq: flow.chatSeq } : null;
            }
            return { ok: true, targets, flows };
          }
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "get_attention") return { ok: true, items: [] };
          if (tool === "open_chat" || tool === "open_bot_chat") return { ok: true };
          throw new Error("Unexpected write: " + tool);
        },
      },
    };
  `;
  const pageHtml = html.replace("<script>", `<script>${mock}</script><script>`);
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: pageHtml,
  });
  await page.waitForSelector('[data-bot-id="matrix"]', { timeout: 5000 });
  await page.waitForFunction(
    () => typeof window.testState.watchSessions === "function",
    undefined,
    { timeout: 5000 },
  );

  await page.evaluate(() => {
    window.planeTrace = [];
    window.planeActive = false;
    window.planeStart = 0;
    window.planeEnd = 0;
    window.planeMaxPuffs = 0;
    window.planeTrailSpanMax = 0;
    window.planeParamsList = [];
    const readTransform = (node) => {
      const value = node?.style?.transform || "";
      const angle = Number((value.match(/rotate\(([-\d.]+)deg\)/) || [])[1] || 0);
      const scale = Number((value.match(/scale\(([-\d.]+)\)/) || [])[1] || 1);
      return { angle, scale };
    };
    const sample = () => {
      const node = document.querySelector(".plane-token");
      if (!node) {
        if (window.planeActive) {
          window.planeActive = false;
          window.planeEnd = performance.now();
        }
        return;
      }
      const rect = node.getBoundingClientRect();
      const { angle, scale } = readTransform(node);
      const flipVal = node.style.getPropertyValue("--flip") || "1";
      const trailEl = document.querySelector("[data-plane-trail]");
      if (trailEl) {
        const tr = trailEl.getBoundingClientRect();
        window.planeTrailSpanMax = Math.max(window.planeTrailSpanMax, Math.hypot(tr.width, tr.height));
      }
      window.planeMaxPuffs = Math.max(window.planeMaxPuffs, document.querySelectorAll(".plane-doodle-puff").length);
      if (node.dataset.pathParams) { window.__allParams = window.__allParams || []; if (!window.__allParams.includes(node.dataset.pathParams)) window.__allParams.push(node.dataset.pathParams); }
      window.planeTrace.push({
        t: performance.now() - window.planeStart,
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        angle,
        scale,
        flip: flipVal,
      });
      window.requestAnimationFrame(sample);
    };
    new MutationObserver(() => {
      const node = document.querySelector(".plane-token");
      if (node && !window.planeActive) {
        window.planeActive = true;
        window.planeStart = performance.now();
        window.planeTrace = [];
        window.requestAnimationFrame(sample);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });

  const key = "codex:motion-plane";
  const flow = {
    sessionKey: key,
    title: "弧线纸飞机测试",
    dispatcher: "ai-matrix",
    executor: "ai-developer-uvjoiv",
    selfExecuted: false,
    chatRoom: "room-test",
    chatSeq: 2001,
    status: "running",
    phase: "streaming",
    updatedAt: now,
    taskAt: now,
    returned: false,
  };
  await page.evaluate(({ key, flow, now }) => {
    window.testState.flows[key] = flow;
    window.testState.live = [{
      key,
      title: flow.title,
      status: "running",
      activity: "thinking",
      updatedAt: now,
      assistant: { id: "ai-developer-uvjoiv", name: "产品研发" },
    }];
    window.testState.watchSessions();
  }, { key, flow, now });
  await page.waitForFunction(
    () => window.planeActive && window.planeTrace.length >= 4,
    undefined,
    { timeout: 5000 },
  );

  const planeLook = await page.evaluate(() => {
    const el = document.querySelector(".plane-token");
    const svg = el?.querySelector("svg.plane-svg");
    const grp = svg?.querySelector("g");
    const tagCount = document.querySelectorAll(".plane-route-tag").length;
      const toastText = document.querySelector("#flow-toast")?.textContent || "";
    const fills = [...(svg?.querySelectorAll("path") || [])].map((n) => n.getAttribute("fill"));
    return {
      bg: el ? getComputedStyle(el).backgroundColor : "",
      facets: el ? el.querySelectorAll("svg.plane-svg path").length : 0,
      strokeLinecap: grp?.getAttribute("stroke-linecap"),
      strokeLinejoin: grp?.getAttribute("stroke-linejoin"),
      maxStrokeWidth: Math.max(...[...(svg?.querySelectorAll("path[stroke]") || [])].map((n) => Number(n.getAttribute("stroke-width")) || 0)),
      fills,
      tagCount,
      toastText,
      pathParams: el?.dataset.pathParams || "",
    };
  });
  assert.equal(planeLook.bg, "rgba(0, 0, 0, 0)", JSON.stringify(planeLook));
  assert.ok(planeLook.facets >= 4, JSON.stringify(planeLook));
  assert.equal(planeLook.strokeLinecap, "round");
  assert.equal(planeLook.strokeLinejoin, "round");
  assert.ok(planeLook.maxStrokeWidth >= 1.6, JSON.stringify(planeLook));
  assert.ok(planeLook.fills.includes("#fffdf8") && planeLook.fills.includes("#d8ebff"), JSON.stringify(planeLook));
  assert.ok(planeLook.pathParams.length > 0, "plane exposes generated random path params");
  assert.equal(planeLook.tagCount, 0, `floating route tag must not cover card titles: ${JSON.stringify(planeLook)}`);
  assert.ok(planeLook.toastText.includes("→"), `bottom flow toast keeps route info: ${planeLook.toastText}`);
  const toastState = await page.evaluate(() => {
    const toast = document.querySelector("#flow-toast");
    const rect = toast.getBoundingClientRect();
    const topic = toast.querySelector(".flow-btn");
    const close = toast.querySelector(".flow-close-btn");
    return {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      pointer: getComputedStyle(toast).pointerEvents,
      topicPointer: topic ? getComputedStyle(topic).pointerEvents : "",
      closePointer: close ? getComputedStyle(close).pointerEvents : "",
    };
  });
  assert.ok(toastState.top > toastState.innerHeight * 0.55, JSON.stringify(toastState));
  assert.ok(toastState.bottom <= toastState.innerHeight + 1, JSON.stringify(toastState));
  assert.equal(toastState.pointer, "none");
  assert.equal(toastState.topicPointer, "auto");
  assert.equal(toastState.closePointer, "auto");

  await page.click("#edit-mode-toggle");
  await page.waitForSelector("#agent-trigger:not([disabled])");
  await page.click("#agent-trigger");
  await page.waitForFunction(
    () => !document.querySelector("#agent-menu")?.hidden
      && getComputedStyle(document.querySelector("#flow-toast")).opacity === "0",
    undefined,
    { timeout: 3000 },
  );
  await page.evaluate(() => {
    document.querySelector("#agent-trigger")?.click();
  });
  await page.waitForFunction(
    () => window.planeActive === false && window.planeEnd > window.planeStart,
    undefined,
    { timeout: 6000 },
  );
  const dispatchTrace = await page.evaluate(() => ({
    trace: window.planeTrace.slice(),
    duration: window.planeEnd - window.planeStart,
    maxPuffs: window.planeMaxPuffs,
    trailSpanMax: window.planeTrailSpanMax,
  }));
  assert.ok(dispatchTrace.duration >= 1800 && dispatchTrace.duration <= 3400,
    `dispatch duration ${dispatchTrace.duration}`);
  const dispatchMetrics = analyzeTrace(dispatchTrace.trace);
  assert.ok(dispatchMetrics.maxDeviation >= 12, JSON.stringify(dispatchMetrics));
  assert.ok(dispatchMetrics.angleRange >= 8, JSON.stringify(dispatchMetrics));
  assert.ok(dispatchMetrics.firstScale < 0.62, `start small scale: ${JSON.stringify(dispatchMetrics)}`);
  assert.ok(dispatchMetrics.middleScale >= 1.08, `mid-flight grows big: ${JSON.stringify(dispatchMetrics)}`);
  assert.ok(dispatchMetrics.lastScale < 0.66, `end shrinks small: ${JSON.stringify(dispatchMetrics)}`);
  assert.ok(dispatchMetrics.middleScale >= dispatchMetrics.firstScale * 2, `clear perspective size arc: ${JSON.stringify(dispatchMetrics)}`);
  assert.ok(dispatchMetrics.medianHeadingErr < 8 && dispatchMetrics.p90HeadingErr < 18, `nose follows real-time direction: ${JSON.stringify(dispatchMetrics)}`);
  assert.ok(dispatchMetrics.horizontalPitchMax === undefined || dispatchMetrics.horizontalPitchMax < 75, `horizontal segments stay upright: ${JSON.stringify(dispatchMetrics)}`);
  assert.ok(dispatchTrace.maxPuffs >= 3, `expected cartoon puffs during dispatch, got ${dispatchTrace.maxPuffs}`);
  assert.ok(dispatchTrace.trailSpanMax < Math.hypot(dispatchMetrics.maxX - dispatchMetrics.minX, dispatchMetrics.maxY - dispatchMetrics.minY) * 0.65, `trail must be a short tail: ${dispatchTrace.trailSpanMax} vs diag ${Math.hypot(dispatchMetrics.maxX - dispatchMetrics.minX, dispatchMetrics.maxY - dispatchMetrics.minY).toFixed(1)}`);
  assert.ok(dispatchMetrics.minX > 0 && dispatchMetrics.maxX < 1280, JSON.stringify(dispatchMetrics));
  assert.ok(dispatchMetrics.minY > 0 && dispatchMetrics.maxY < 900, JSON.stringify(dispatchMetrics));

  await page.evaluate((key) => {
    window.testState.flows[key].status = "completed";
    window.testState.live = [];
    window.planeTrace = [];
    window.planeActive = false;
    window.planeStart = 0;
    window.planeEnd = 0;
    window.planeMaxPuffs = 0;
    window.planeTrailSpanMax = 0;
    window.planeParamsList = [];
    window.testState.watchSessions();
  }, key);
  await page.waitForFunction(
    () => window.planeActive && window.planeTrace.length >= 4,
    undefined,
    { timeout: 6000 },
  );
  await page.waitForFunction(
    () => window.planeActive === false && window.planeEnd > window.planeStart,
    undefined,
    { timeout: 6000 },
  );
  const returnTrace = await page.evaluate(() => ({
    trace: window.planeTrace.slice(),
    duration: window.planeEnd - window.planeStart,
    maxPuffs: window.planeMaxPuffs,
  }));
  assert.ok(returnTrace.duration >= 1800 && returnTrace.duration <= 3400,
    `return duration ${returnTrace.duration}`);
  const returnMetrics = analyzeTrace(returnTrace.trace);
  assert.ok(returnMetrics.maxDeviation >= 12, JSON.stringify(returnMetrics));
  assert.ok(returnMetrics.angleRange >= 8, JSON.stringify(returnMetrics));
  assert.ok(returnMetrics.horizontalPitchMax < 75, `return horizontal segments stay upright: ${JSON.stringify(returnMetrics)}`);
  assert.ok(returnMetrics.medianHeadingErr < 8 && returnMetrics.p90HeadingErr < 18, `return nose follows real-time direction: ${JSON.stringify(returnMetrics)}`);
  assert.ok(returnMetrics.firstScale < 0.62 && returnMetrics.lastScale < 0.66 && returnMetrics.middleScale >= 1.08, `return perspective scale arc: ${JSON.stringify(returnMetrics)}`);
  assert.ok(returnTrace.trace.every((p) => p.flip === "-1"), "leftward return flight uses fixed horizontal mirror");
  assert.ok(returnTrace.maxPuffs >= 3);

  await page.evaluate(() => {
    document.querySelector("#flow-toast")?.querySelector(".flow-close-btn")?.click();
  });
  await page.waitForFunction(
    () => document.querySelector("#flow-toast")?.hidden,
    undefined,
    { timeout: 3000 },
  );

  await page.evaluate(() => {
    document.querySelector("#sync-settings-toggle")?.click();
  });
  await page.waitForSelector("#flow-preview-btn", { timeout: 3000 });
  const previewReady = await page.evaluate(() => ({
    disabled: document.querySelector("#flow-preview-btn")?.disabled,
    settingsOpen: !document.querySelector("#sync-settings-overlay")?.hidden,
  }));
  assert.equal(previewReady.settingsOpen, true);
  assert.equal(previewReady.disabled, false);
  await page.evaluate(() => {
    window.planeTrace = [];
    window.planeActive = false;
    window.planeStart = 0;
    window.planeEnd = 0;
    window.planeMaxPuffs = 0;
    window.planeTrailSpanMax = 0;
    window.planeParamsList = [];
    document.querySelector("#flow-preview-btn")?.click();
  });
  await page.waitForFunction(
    () => document.querySelector("#sync-settings-overlay")?.hidden
      && window.planeActive && window.planeTrace.length >= 4,
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => window.planeActive === false && window.planeEnd > window.planeStart,
    undefined,
    { timeout: 6000 },
  );
  const previewTrace = await page.evaluate(() => ({
    trace: window.planeTrace.slice(),
    duration: window.planeEnd - window.planeStart,
  }));
  assert.ok(previewTrace.duration >= 1800 && previewTrace.duration <= 3400,
    `preview duration ${previewTrace.duration}`);
  assert.ok(analyzeTrace(previewTrace.trace).maxDeviation >= 12);
  const sampleAt = (trace, frac) => {
    const pos = frac * (trace.length - 1);
    const lo = Math.floor(pos), hi = Math.min(trace.length - 1, lo + 1);
    return { x: trace[lo].x + (trace[hi].x - trace[lo].x) * (pos - lo), y: trace[lo].y + (trace[hi].y - trace[lo].y) * (pos - lo) };
  };
  const allParamStrings = await page.evaluate(() => window.__allParams || []);
  assert.ok(allParamStrings.length >= 3, `collected random param tuples from multiple flights: ${allParamStrings.length}`);
  assert.equal(new Set(allParamStrings).size, allParamStrings.length, "random generator produced distinct parameter sets across flights");
  for (const tr of [dispatchTrace.trace, returnTrace.trace, previewTrace.trace]) {
    const m = analyzeTrace(tr);
    assert.ok(m.minX > 4 && m.maxX < 1276 && m.minY > 4 && m.maxY < 896, `path stays within viewport: ${JSON.stringify(m)}`);
  }

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const mobile = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(mobile.pageWidth <= mobile.innerWidth + 1, JSON.stringify(mobile));
  console.log("flow motion browser test passed");
}
