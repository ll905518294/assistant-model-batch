import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runItemBarRouteBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const pluginVersion = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8")).version;
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "bar-route-snap", pluginVersion, pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [{ id: "dev", uid: "ai-dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "star" }],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }] } },
    sessions: [],
  };
  // 故意让「任务话题 chatRoom/chatSeq」与「绑定事项根 room/seq」不同，硬校验蓝条走的是事项根而非话题按钮地址
  const live = [
    { key: "s-a", sessionKey: "s-a", botId: "dev", title: "事项甲的超长正式任务标题用于窄屏省略验证布局不溢出", status: "running", activity: "thinking", updatedAt: now - 1000, model: "m1", taskRecord: 4001, chatRoom: "room-topic-a", chatSeq: 8001, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-b", sessionKey: "s-b", botId: "dev", title: "合并事项乙绑定T62", status: "running", activity: "thinking", updatedAt: now - 2000, model: "m1", taskRecord: 4002, chatRoom: "room-topic-b", chatSeq: 8002, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-noroom", sessionKey: "s-noroom", botId: "dev", title: "无房间位置的事项回退会话", status: "running", activity: "thinking", updatedAt: now - 2500, model: "m1", taskRecord: 4003, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-plain", sessionKey: "s-plain", botId: "dev", title: "普通会话只有任务记录号", status: "running", activity: "command", updatedAt: now - 3000, model: "m1", taskRecord: 4099, chatRoom: "room-plain", chatSeq: 8099, assistant: { id: "ai-dev", name: "产品研发" } },
  ];
  const board = {
    ok: true,
    items: [
      { id: "m-b", whoUid: "ai-dev", title: "合并事项乙绑定T62", oneLineSummary: "乙进展", sessionKey: "s-b", room: "room-item-b", seq: 9002, itemNo: 62, thread: 62, badge: { kind: "item", text: "T-62", no: 62, room: "room-item-b" }, bucket: "fyi", waitState: "done", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 500 },
    ],
    kept: [], recent: [], p0: null, counts: { action: 0, fyi: 1 },
    sessionMeta: {
      "s-a": { model: "m1", room: "room-topic-a", turns: 3 },
      "s-b": { model: "m1", room: "room-topic-b", turns: 4 },
      "s-noroom": { model: "m1", turns: 2 },
      "s-plain": { model: "m1", room: "room-plain", turns: 1 },
    },
    badgesBySession: {
      "s-a": { kind: "item", text: "T-61", no: 61, room: "room-item-a", seq: 9001 },
      "s-b": { kind: "item", text: "T-62", no: 62, room: "room-item-b", seq: 9002 },
      "s-noroom": { kind: "item", text: "T-63", no: 63, room: "", seq: 0 },
      "s-plain": { kind: "task", text: "#4099", room: "room-plain", seq: 4099 },
    },
    progressBySession: {
      "s-a": { doing: "正在推进事项甲内部实现", state: "running" },
      "s-b": { doing: "正在推进事项乙实现", state: "running" },
      "s-noroom": { doing: "正在处理第三项", state: "running" },
      "s-plain": { doing: "正在跑普通任务", state: "running" },
    },
    sessionQueues: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (display) => `
    <script>
      document.documentElement.dataset.display = ${JSON.stringify(display)};
      window.testState = { storage: {}, display: ${JSON.stringify(display)}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)}, openChatCalls: [], openItemCalls: [], openedSessions: [], route: null, watchCb: null };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: { title: () => {}, toast: () => {}, display: () => window.testState.display, openSession: async (k) => { window.testState.openedSessions.push(k); window.testState.route = { kind: "session", key: k }; } },
        sessions: { watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }) },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.board.items) };
            if (tool === "get_session_targets") {
              return { ok: true, targets: { "s-a": { room: "room-topic-a", seq: 8001 }, "s-b": { room: "room-topic-b", seq: 8002 }, "s-plain": { room: "room-plain", seq: 8099 } }, flows: {}, models: {} };
            }
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "open_chat") {
              window.testState.openChatCalls.push(structuredClone(args));
              window.testState.route = { kind: "chat", room: args.room, seq: args.seq };
              window.location.hash = "/item-thread/" + encodeURIComponent(args.room) + "/" + args.seq;
              return { ok: true, structuredContent: { ok: true } };
            }
            if (tool === "open_item") {
              window.testState.openItemCalls.push(structuredClone(args));
              return { ok: true, structuredContent: { ok: true } };
            }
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

  const mount = async (display) => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: html.replace("<script>", `${buildHtml(display)}<script>`),
    });
    await page.waitForFunction(() => document.querySelectorAll(".run-sessions-row .run-id-slot").length >= 3, undefined, { timeout: 10000 });
    await page.evaluate(() => { window.location.hash = "/workbench"; });
    await new Promise((r) => setTimeout(r, 200));
  };

  // ── 1. 桌面：无右侧重复标签；蓝条身份与提示明确；点蓝条进事项内部线程而非话题按钮地址 ──
  await setViewport(1280, false);
  await mount("panel");

  const dom = await page.evaluate(() => {
    const info = {};
    for (const row of document.querySelectorAll(".run-sessions-row")) {
      const bar = row.querySelector(".run-id-slot");
      info[row.dataset.sessionKey] = {
        cls: bar.className,
        ref: bar.dataset.ref || "",
        runAction: bar.dataset.runAction,
        room: bar.dataset.room || "",
        seq: bar.dataset.seq || "",
        title: bar.title || "",
        barBeforeTitle: bar.getBoundingClientRect().right <= row.querySelector(".run-sessions-title-text").getBoundingClientRect().left + 1,
      };
    }
    return {
      info,
      itemTagBtns: document.querySelectorAll(".run-item-tag-btn").length,
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    };
  });
  assert.equal(dom.itemTagBtns, 0, "重复的右侧「事项」文字标签已彻底不渲染");
  assert.ok(dom.info["s-a"].cls.includes("kind-item") && dom.info["s-b"].cls.includes("kind-item"));
  assert.equal(dom.info["s-a"].ref, "T-61");
  assert.equal(dom.info["s-a"].runAction, "open-chat");
  assert.equal(dom.info["s-a"].room, "room-item-a");
  assert.equal(dom.info["s-a"].seq, "9001");
  assert.ok(dom.info["s-a"].title.includes("事项 T-61") && dom.info["s-a"].title.includes("进入该事项内部"), `蓝条提示说明进入事项内部: ${dom.info["s-a"].title}`);
  assert.equal(dom.info["s-a"].barBeforeTitle, true, "蓝条在行首标题前");
  assert.ok(!dom.info["s-plain"].cls.includes("kind-item"), "普通会话是青绿 kind-session 竖条而非蓝条");

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "item-blue-bar-desktop.png") });
  }

  await page.click('.run-sessions-row[data-session-key="s-a"] .run-id-slot');
  await page.waitForFunction(() => window.testState.openChatCalls.length === 1, undefined, { timeout: 5000 });
  const afterA = await page.evaluate(() => ({ calls: window.testState.openChatCalls, itemCalls: window.testState.openItemCalls, opened: window.testState.openedSessions, hash: window.location.hash }));
  assert.equal(afterA.calls[0].room, "room-item-a");
  assert.equal(afterA.calls[0].seq, 9001, "蓝条精确跳到该行绑定事项 T-61 的根位置 9001，而不是话题按钮的 8001");
  assert.equal(afterA.calls[0].display, "panel");
  assert.equal(afterA.itemCalls.length, 0, "不再调跳事项大页签的 open_item");
  assert.equal(afterA.opened.length, 0, "蓝条有事项位置时不开会话页");
  assert.ok(afterA.hash.includes("room-item-a") && afterA.hash.includes("9001"));

  // 返回路径后点合并行蓝条 → 走事项乙自己的根，不串甲
  await page.evaluate(() => { window.history.back(); });
  await page.waitForFunction(() => window.location.hash.includes("/workbench"));
  await page.click('.run-sessions-row[data-session-key="s-b"].merged-state-row .run-id-slot');
  await page.waitForFunction(() => window.testState.openChatCalls.length === 2, undefined, { timeout: 5000 });
  const bCall = await page.evaluate(() => window.testState.openChatCalls[1]);
  assert.equal(bCall.room, "room-item-b");
  assert.equal(bCall.seq, 9002, "合并行蓝条按各自事项 T-62 根路由，不串号");

  // 无房间位置的事项回退打开会话
  await page.click('.run-sessions-row[data-session-key="s-noroom"] .run-id-slot');
  await page.waitForFunction(() => window.testState.openedSessions.includes("s-noroom"), undefined, { timeout: 5000 });

  // 右侧「话题」按钮仍打开任务话题 8001（与蓝条地址区分清楚、各自保留）
  await page.click('.run-sessions-row[data-session-key="s-a"] .chat-action');
  await page.waitForFunction(() => window.testState.openChatCalls.length === 3, undefined, { timeout: 5000 });
  const topicCall = await page.evaluate(() => window.testState.openChatCalls[2]);
  assert.equal(topicCall.room, "room-topic-a");
  assert.equal(topicCall.seq, 8001, "右侧话题按钮继续打开任务卡片话题，原功能不变");

  // ── 1b. 竖线加宽到 6px，布局槽宽仍 8px 不动对齐；框外左侧 2.5px 伪元素热区可真实点击 ──
  const hitGeom = await page.evaluate(() => {
    const row = document.querySelector('.run-sessions-row[data-session-key="s-a"]');
    const bar = row.querySelector(".run-id-slot");
    const br = bar.getBoundingClientRect();
    const lr = bar.querySelector(".tree-bar-line").getBoundingClientRect();
    const tr = row.querySelector(".run-sessions-title-text").getBoundingClientRect();
    const xOutside = br.left + 10;
    const y = br.top + br.height / 2;
    const hitEl = document.elementFromPoint(xOutside, y);
    return {
      boxW: br.width, lineW: lr.width, titleOffset: tr.left - row.getBoundingClientRect().left,
      xOutside, y,
      hitIsBar: hitEl === bar || bar.contains(hitEl),
      titleLeftProtected: (() => { const el = document.elementFromPoint(tr.left + 1.5, y); return !(el === bar || bar.contains(el)); })(),
    };
  });
  assert.ok(Math.abs(hitGeom.boxW - 12) <= 0.5, `按钮原生宽已加宽到 12px: ${hitGeom.boxW}`);
  assert.ok(hitGeom.lineW >= 5.5, `可视竖线已加宽到约 6px: ${hitGeom.lineW}`);
  assert.ok(Math.abs(hitGeom.titleOffset - 13) <= 2, `标题左沿仍约 13px: ${hitGeom.titleOffset}`);
  assert.equal(hitGeom.hitIsBar, true, "原 8px 框外右侧（左沿+10px）命中热区为蓝条按钮本身");
  assert.equal(hitGeom.titleLeftProtected, true, "扩热区不得遮挡标题文字点击");
  await page.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: hitGeom.xOutside, y: hitGeom.y, button: "left", clickCount: 1 });
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: hitGeom.xOutside, y: hitGeom.y, button: "left", clickCount: 1 });
  await page.waitForFunction(() => window.testState.openChatCalls.length === 4, undefined, { timeout: 5000 });
  const offBoxCall = await page.evaluate(() => window.testState.openChatCalls[3]);
  assert.equal(offBoxCall.room, "room-item-a");
  assert.equal(offBoxCall.seq, 9001, "点在原 8px 布局框之外的新扩展热区也应精确打开同一事项话题");

  // ── 2. 360px 触屏与细指针：蓝条在标题前、无右侧重复标签、无横向溢出、精简模式顺序恢复 ──
  for (const coarse of [true, false]) {
    await setViewport(360, coarse);
    await mount("phone");
    const m = await page.evaluate(() => {
      const r = document.querySelector('.run-sessions-row[data-session-key="s-a"]');
      const bar = r.querySelector(".run-id-slot").getBoundingClientRect();
      const title = r.querySelector(".run-sessions-title-text").getBoundingClientRect();
      const st = r.querySelector(".run-status").getBoundingClientRect();
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, barRight: bar.right, titleLeft: title.left, titleStatusGap: st.left - title.left, tags: r.querySelectorAll(".run-item-tag-btn").length };
    });
    assert.equal(m.tags, 0);
    assert.ok(m.sw <= m.iw + 1, `360px ${coarse ? "coarse" : "fine"} 无横向溢出: ${JSON.stringify(m)}`);
    assert.ok(m.barRight <= m.titleLeft + 1, "竖条在标题文字左边");
    await page.click('.run-sessions-row[data-session-key="s-a"] .run-id-slot');
    await page.waitForFunction(() => window.testState.openChatCalls.length === 1, undefined, { timeout: 5000 });
    const ph = await page.evaluate(() => window.testState.openChatCalls[0]);
    assert.equal(ph.room, "room-item-a");
    assert.equal(ph.seq, 9001);
    assert.equal(ph.display, "phone");

    if (screenshotDir && coarse) await page.screenshot({ path: path.join(screenshotDir, "item-blue-bar-mobile-360.png") });
  }
}
