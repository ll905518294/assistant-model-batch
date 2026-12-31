import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runBoostCardsBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const pluginVersion = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8")).version;
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "boost-snap", pluginVersion, pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "b1", uid: "ai-b1", name: "甲Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "star" },
      { id: "b2", uid: "ai-b2", name: "乙Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "heart" },
      { id: "b3", uid: "ai-b3", name: "丙Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "cat" },
      { id: "b4", uid: "ai-b4", name: "丁Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "dog" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }] } },
    sessions: [],
  };

  const initialLive = [
    { key: "s-b1", sessionKey: "s-b1", botId: "b1", title: "甲Bot运行任务", status: "running", activity: "thinking", updatedAt: now - 1000, model: "m1", assistant: { id: "ai-b1", name: "甲Bot" } },
    { key: "s-b3", sessionKey: "s-b3", botId: "b3", title: "丙Bot运行任务", status: "running", activity: "thinking", updatedAt: now - 1100, model: "m1", assistant: { id: "ai-b3", name: "丙Bot" } },
  ];
  const initialItems = [
    { id: "att-b3", whoUid: "ai-b3", title: "丙Bot等你拍板", oneLineSummary: "请选择方案", sessionKey: "s-b3", bucket: "must_decide", waitState: "asking", priority: 1, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 300 },
    { id: "att-b4-fyi", whoUid: "ai-b4", title: "丁Bot普通待看非决策", oneLineSummary: "知会一下", sessionKey: "s-b4-none", bucket: "fyi", waitState: "done", priority: 2, isAction: false, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 400 },
  ];
  const initialBoard = {
    ok: true, items: initialItems, kept: [], recent: [], p0: null, counts: { action: 1, fyi: 1 },
    sessionMeta: { "s-b1": { model: "m1", turns: 2 }, "s-b3": { model: "m1", turns: 3 } },
    badgesBySession: {}, progressBySession: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [], sessionQueues: {},
  };

  let sharedStorage = {
    "assistant-model-batch.bot-order.v1": { ids: ["b1", "b2", "b3", "b4"] },
  };

  const buildHtml = (display, extraItems = [], extraLive = []) => `
    <script>
      document.documentElement.dataset.display = ${JSON.stringify(display)};
      window.testState = {
        storage: structuredClone(${JSON.stringify(sharedStorage)}),
        display: ${JSON.stringify(display)},
        live: structuredClone(${JSON.stringify(initialLive)}),
        extraLive: ${JSON.stringify(extraLive)},
        board: structuredClone(${JSON.stringify(initialBoard)}),
        extraItems: ${JSON.stringify(extraItems)},
        watchSessionsCb: null,
      };
      window.testState.board.items.push(...window.testState.extraItems);
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: {
          get: async (k) => window.testState.storage[k] ?? null,
          set: async (k, v) => { window.testState.storage[k] = v; return true; },
          watch: () => {},
        },
        ui: { title: () => {}, toast: () => {}, display: () => window.testState.display, openSession: async () => {} },
        sessions: {
          watch: (cb) => { window.testState.watchSessionsCb = cb; }, avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: [...structuredClone(window.testState.live), ...structuredClone(window.testState.extraLive)] } }),
        },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.board.items) };
            if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            return { ok: true };
          },
        },
      };
    </script>`;

  const setViewport = async (width, coarse) => {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await new Promise((r) => setTimeout(r, 100));
  };

  const mount = async (display, extraItems = [], extraLive = []) => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: html.replace("<script>", `${buildHtml(display, extraItems, extraLive)}<script>`),
    });
    await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length === 4, undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 200));
  };

  const order = () => page.evaluate(() => [...document.querySelectorAll("#bot-list .bot-card")].map((c) => c.dataset.botId));
  const readStorage = async (key) => page.evaluate((k) => window.testState.storage[k] ?? null, key);

  // ── 1. 桌面默认开启（无存储记录）：需决策(b3) > 运行(b1) > 其余稳定原序(b2, b4) ──
  await setViewport(1280, false);
  await mount("panel");
  assert.deepEqual(await order(), ["b3", "b1", "b2", "b4"], "默认开启时：需决策最前、运行其次、普通待看(非决策)与空闲保持原顺序");

  // 设置开关存在、aria-checked 默认 true
  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#boost-active-cards-toggle", { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.querySelector("#boost-active-cards-toggle")?.getAttribute("aria-checked")), "true", "开关默认开启");
  assert.ok(await page.evaluate(() => Boolean(document.querySelector("#boost-active-cards-toggle").closest(".settings-group")?.textContent.includes("自动上移"))), "开关在设置显示分组内");

  // 关闭开关 -> 立即恢复 botOrder 原序 [b1,b2,b3,b4] 并持久化 enabled:false
  await page.click("#boost-active-cards-toggle");
  await page.waitForFunction(() => document.querySelector("#boost-active-cards-toggle")?.getAttribute("aria-checked") === "false");
  await page.waitForFunction(() => document.querySelector("#bot-list .bot-card")?.dataset.botId === "b1");
  assert.deepEqual(await order(), ["b1", "b2", "b3", "b4"], "关闭后恢复原有 botOrder 排序");
  const savedOff = await readStorage("assistant-model-batch.boost-active-cards.v1");
  assert.equal(savedOff?.enabled, false);
  assert.equal(savedOff?.version, 1);
  await page.click("#sync-settings-close");

  // 持久化重载：用刚写入的 storage 重开页面，关闭状态仍生效
  sharedStorage = await page.evaluate(() => structuredClone(window.testState.storage));
  await mount("panel");
  assert.deepEqual(await order(), ["b1", "b2", "b3", "b4"], "重开页面后仍记住关闭状态");
  await page.click("#sync-settings-toggle");
  assert.equal(await page.evaluate(() => document.querySelector("#boost-active-cards-toggle")?.getAttribute("aria-checked")), "false");

  // 再开启 -> 恢复上移并持久化 enabled:true
  await page.click("#boost-active-cards-toggle");
  await page.waitForFunction(() => document.querySelector("#bot-list .bot-card")?.dataset.botId === "b3");
  assert.deepEqual(await order(), ["b3", "b1", "b2", "b4"]);
  sharedStorage = await page.evaluate(() => structuredClone(window.testState.storage));
  await page.click("#sync-settings-close");

  // ── 2. 状态变化动态跟随（运行状态经 sessions.watch 轮询触发；事项经轮询触发） ──
  // b2 从空闲变运行：进入运行组（与 b1 按原顺序 b1 在前、b2 其次），b4 仍垫底
  await page.evaluate(() => {
    window.testState.extraLive.push({ key: "s-b2", sessionKey: "s-b2", botId: "b2", title: "乙Bot新开始运行", status: "running", activity: "command", updatedAt: Date.now(), model: "m1", assistant: { id: "ai-b2", name: "乙Bot" } });
    window.testState.watchSessionsCb?.();
  });
  await page.waitForFunction(() => {
    const ids = [...document.querySelectorAll("#bot-list .bot-card")].map((c) => c.dataset.botId);
    return ids.join(",") === "b3,b1,b2,b4" || ids.join(",") === "b1,b3,b2,b4";
  }, undefined, { timeout: 5000 });
  const afterB2Run = await order();
  assert.equal(afterB2Run.indexOf("b2") < afterB2Run.indexOf("b4"), true, "b2 开始运行后自动上移到非运行 b4 前面");
  assert.ok(afterB2Run.indexOf("b2") < afterB2Run.indexOf("b4") && afterB2Run.indexOf("b4") === 3, "b4 仍在剩余组末尾");

  // b1 运行结束（从 live 移除）：掉回非提升组并保持原相对位置（原 b1 在 b2/b4 之前）
  await page.evaluate(() => {
    window.testState.live = window.testState.live.filter((s) => s.sessionKey !== "s-b1");
    window.testState.watchSessionsCb?.();
  });
  await page.waitForFunction(() => {
    const ids = [...document.querySelectorAll("#bot-list .bot-card")].map((c) => c.dataset.botId);
    return ids.join(",") === "b3,b2,b1,b4";
  }, undefined, { timeout: 5000 });
  assert.deepEqual(await order(), ["b3", "b2", "b1", "b4"], "b1 停止运行后掉回非提升组首（原序 b1 在 b4 前），组内与原剩余组顺序均稳定");

  // b4 新增「等你回复/需决策」事项 -> 升到决策组（与原决策 b3 保持原顺序：b3 原索引 2 < b4 原索引 3 → b3 在 b4 前）
  await page.evaluate(() => {
    window.testState.extraItems.push({ id: "att-b4-ask", whoUid: "ai-b4", title: "丁Bot紧急决策", oneLineSummary: "请拍板", sessionKey: "s-b4-ask", bucket: "must_decide", waitState: "asking", priority: 0, actions: [], updatedAt: Date.now() });
    window.testState.board.items.push(window.testState.extraItems.at(-1));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(() => {
    const ids = [...document.querySelectorAll("#bot-list .bot-card")].map((c) => c.dataset.botId);
    return ids.includes("b4") && ids.indexOf("b4") < ids.indexOf("b2");
  }, undefined, { timeout: 8000 });
  const afterB4Ask = await order();
  assert.equal(afterB4Ask[0], "b3");
  assert.equal(afterB4Ask[1], "b4", `需决策组内保持原顺序（b3 原在 b4 前）: ${JSON.stringify(afterB4Ask)}`);

  // 编辑模式手动排序优先：即使开关开启也不强行上移
  await page.click("#edit-mode-toggle");
  await page.waitForFunction(() => document.body.classList.contains("edit-mode"));
  const editOrder = await order();
  assert.deepEqual(editOrder, ["b1", "b2", "b3", "b4"], "编辑模式下保持手动 botOrder 顺序不抢序");
  await page.click("#view-mode-toggle");
  await page.waitForFunction(() => !document.body.classList.contains("edit-mode"));
  assert.deepEqual(await order(), ["b3", "b4", "b2", "b1"], "切回纯净模式自动恢复上移排序");

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "boost-cards-desktop.png") });
  }

  // ── 3. 手机 360px 触屏：开关与自动上移可用且不溢出 ──
  await setViewport(360, true);
  await mount("phone");
  assert.deepEqual(await order(), ["b3", "b1", "b2", "b4"]);
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 361);
  // 设置面板压缩与冗余标题清理验证（在下方打开设置开关后测量）

  await page.click("#sync-settings-toggle");
  await page.click("#boost-active-cards-toggle");
  await page.waitForFunction(() => document.querySelector("#bot-list .bot-card")?.dataset.botId === "b1");
  assert.deepEqual(await order(), ["b1", "b2", "b3", "b4"]);
  const compactSettings = await page.evaluate(() => {
    const sec = document.querySelector('#sync-settings-overlay section[aria-label="显示"]');
    const opts = [...sec.querySelectorAll(".run-animation-setting")];
    const gaps = opts.slice(1).map((o, i) => +(o.getBoundingClientRect().top - opts[i].getBoundingClientRect().bottom).toFixed(2));
    const sw = sec.querySelector(".bot-switch").getBoundingClientRect();
    const strongSize = parseFloat(getComputedStyle(sec.querySelector(".run-animation-copy strong")).fontSize);
    const spanSize = parseFloat(getComputedStyle(sec.querySelector(".run-animation-copy span")).fontSize);
    return {
      secH: sec.getBoundingClientRect().height,
      gaps,
      switchW: sw.width, switchH: sw.height,
      strongSize, spanSize,
      hasOldTitle: Boolean(document.querySelector("#settings-display-title")),
      overflowY: getComputedStyle(document.querySelector(".sync-settings-body")).overflowY,
      swPage: document.documentElement.scrollWidth, iw: window.innerWidth,
    };
  });
  assert.equal(compactSettings.hasOldTitle, false, "冗余显示标题块已移除");
  assert.ok(compactSettings.secH < 600, `360px 显示分组高度较旧版 835px 明显压缩: ${compactSettings.secH}`);
  assert.ok(Math.max(...compactSettings.gaps) <= 6, `相邻选项 grid 间距均匀且 ≤6px: ${JSON.stringify(compactSettings.gaps)}`);
  assert.ok(compactSettings.gaps.every((g) => Math.abs(g - compactSettings.gaps[0]) < 0.5), "各选项间距一致不被拉伸");
  assert.ok(compactSettings.switchW >= 25 && compactSettings.switchH >= 14, `开关点击尺寸不缩小: ${compactSettings.switchW}×${compactSettings.switchH}`);
  assert.ok(compactSettings.strongSize >= 12 && compactSettings.spanSize >= 10.5, "文字字号保持可读未机械缩小");
  assert.ok(compactSettings.swPage <= compactSettings.iw + 1);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "boost-switch-mobile-360.png") });
}
