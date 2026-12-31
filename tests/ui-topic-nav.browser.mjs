import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runTopicNavBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "topic-nav-snap",
    pluginVersion: "0.9.47",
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
  const live = [
    { key: "s1", title: "任务甲：整合收件箱话题跳转", status: "running", activity: "command", updatedAt: now - 4000, model: "kimi/k3", taskRecord: 57, botId: "dev", assistant: { id: "ai-dev", name: "产品研发" }, chatRoom: "room-task-a", chatSeq: 101 },
    { key: "s2", title: "任务乙：验证不同话题不串号", status: "running", activity: "thinking", updatedAt: now - 6000, model: "kimi/k3", taskRecord: 58, botId: "dev", assistant: { id: "ai-dev", name: "产品研发" }, chatRoom: "room-task-b", chatSeq: 202 },
  ];
  const board = {
    ok: true, items: [], kept: [], recent: [], p0: null, counts: { action: 0, fyi: 0 },
    sessionMeta: {
      s1: { room: "room-task-a", model: "kimi/k3", turns: 5, taskRecord: 57 },
      s2: { room: "room-task-b", model: "kimi/k3", turns: 3, taskRecord: 58 },
    },
    progressBySession: {
      s1: { doing: "正在实现话题按钮跳转修复", state: "running" },
      s2: { doing: "正在回归另一条任务话题", state: "running" },
    },
    sessionQueues: {}, badgesBySession: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (display) => {
    const mock = `
      document.documentElement.dataset.display = ${JSON.stringify(display)};
      window.testState = {
        storage: {}, display: ${JSON.stringify(display)}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)},
        openChatCalls: [], openedSessions: [], toasts: [], failOpenChat: false, route: null, watchCb: null,
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: {
          title: () => {},
          toast: (text) => { window.testState.toasts.push(String(text || "")); },
          display: () => window.testState.display,
          openSession: async (k) => {
            window.testState.openedSessions.push(k);
            window.testState.route = { kind: "session", key: k };
            window.location.hash = "/session/" + encodeURIComponent(k);
          },
        },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; },
          avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }),
        },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: [] };
            if (tool === "get_session_targets") {
              return { ok: true, targets: { s1: { room: "room-task-a", seq: 101 }, s2: { room: "room-task-b", seq: 202 } }, flows: {}, models: {} };
            }
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "open_chat") {
              window.testState.openChatCalls.push(structuredClone(args));
              if (window.testState.failOpenChat) {
                const payload = { ok: false, code: "open_chat_failed", message: "手机端暂未找到在线的聊天跳转通道" };
                return { isError: true, structuredContent: payload, content: [{ type: "text", text: JSON.stringify(payload) }] };
              }
              window.testState.route = { kind: "topic", room: args.room, seq: args.seq };
              window.location.hash = "/chat/" + encodeURIComponent(args.room) + "/" + args.seq;
              return { ok: true, structuredContent: { ok: true }, content: [{ type: "text", text: "{\\"ok\\":true}" }] };
            }
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  const setViewport = async (width, coarse) => {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await new Promise((r) => setTimeout(r, 120));
  };

  const mount = async (display) => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(display),
    });
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll(".run-sessions-row")];
      return rows.length >= 2 && rows.every((r) => r.querySelector(".chat-action"));
    }, undefined, { timeout: 10000 });
  };

  const rowSelector = (key, btnClass) => `.run-sessions-row[data-session-key="${key}"] ${btnClass}`;

  // ── 手机 360px + 触屏模式 ──
  await setViewport(360, true);
  await mount("phone");

  const layout = await page.evaluate(() => {
    const btns = [...document.querySelectorAll(".run-sessions-row .chat-action")];
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      rects: btns.map((b) => {
        const r = b.getBoundingClientRect();
        return { text: b.textContent.trim(), left: r.left, right: r.right, height: r.height, width: r.width };
      }),
    };
  });
  assert.equal(layout.scrollWidth <= layout.innerWidth + 1, true, `360px no horizontal overflow: ${JSON.stringify(layout)}`);
  assert.equal(layout.rects.length >= 2, true);
  for (const r of layout.rects) {
    assert.equal(r.text, "话题");
    assert.ok(r.right <= layout.innerWidth, `话题按钮在 360px 内不被挤出: ${JSON.stringify(r)}`);
    assert.ok(r.width >= 26 && r.height >= 18 && r.height <= 24, `话题按钮保持紧凑尺寸: ${JSON.stringify(r)}`);
  }

  // 1) 真实点击第一条任务的「话题」→ 切到 room-task-a#101，携带 display=phone
  await page.click(rowSelector("s1", ".chat-action"));
  await page.waitForFunction(() => window.testState.route?.kind === "topic" && window.testState.route.room === "room-task-a", undefined, { timeout: 5000 });
  const afterFirst = await page.evaluate(() => ({
    hash: window.location.hash,
    openChatCalls: window.testState.openChatCalls,
    route: window.testState.route,
    toasts: window.testState.toasts,
  }));
  assert.equal(afterFirst.hash, "#/chat/room-task-a/101");
  assert.deepEqual(afterFirst.route, { kind: "topic", room: "room-task-a", seq: 101 });
  assert.deepEqual(afterFirst.openChatCalls, [{ room: "room-task-a", seq: 101, display: "phone" }]);
  assert.equal(afterFirst.toasts.length, 0, "成功跳转不应报错 toast");

  // 2) 模拟返回工作台（hash 路由回到工作台），列表状态仍在
  await page.evaluate(() => { window.location.hash = "/workbench"; });
  await page.waitForFunction(() => window.location.hash.endsWith("/workbench"));
  assert.equal(await page.evaluate(() => document.querySelectorAll(".run-sessions-row").length >= 2), true, "返回后工作台卡片仍在");

  // 3) 点击第二条任务的「话题」→ 切到 room-task-b#202，不串到第一条
  await page.click(rowSelector("s2", ".chat-action"));
  await page.waitForFunction(() => window.testState.route?.room === "room-task-b", undefined, { timeout: 5000 });
  const afterSecond = await page.evaluate(() => ({
    hash: window.location.hash,
    openChatCalls: window.testState.openChatCalls,
    route: window.testState.route,
  }));
  assert.equal(afterSecond.hash, "#/chat/room-task-b/202");
  assert.deepEqual(afterSecond.route, { kind: "topic", room: "room-task-b", seq: 202 });
  assert.equal(afterSecond.openChatCalls.length, 2);
  assert.deepEqual(afterSecond.openChatCalls[1], { room: "room-task-b", seq: 202, display: "phone" });

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.evaluate(() => { window.location.hash = "/workbench"; });
    await page.screenshot({ path: path.join(screenshotDir, "topic-nav-mobile-360.png") });
  }

  // 4) 「会话」按钮仍走 openSession，不受影响，也不重复调 open_chat
  await page.click(rowSelector("s1", ".run-open-btn:not(.chat-action)"));
  await page.waitForFunction(() => window.testState.openedSessions.includes("s1"), undefined, { timeout: 5000 });
  const afterSessionBtn = await page.evaluate(() => ({
    opened: window.testState.openedSessions,
    openChatCount: window.testState.openChatCalls.length,
    hash: window.location.hash,
  }));
  assert.deepEqual(afterSessionBtn.opened, ["s1"]);
  assert.equal(afterSessionBtn.openChatCount, 2);
  assert.equal(afterSessionBtn.hash, "#/session/s1");

  // 5) 打开话题失败时弹出明确错误提示，不静默、不错误改路由
  await page.evaluate(() => { window.testState.failOpenChat = true; });
  await page.click(rowSelector("s2", ".chat-action"));
  await page.waitForFunction(() => [...document.querySelectorAll("#bottom-toast-stack .op-toast-item.error")]
    .some((node) => node.textContent.includes("手机端暂未找到在线的聊天跳转通道")), undefined, { timeout: 5000 });
  const afterFail = await page.evaluate(() => ({
    lastToast: [...document.querySelectorAll("#bottom-toast-stack .op-toast-item.error")].at(-1)?.textContent || "",
    route: window.testState.route,
    openChatCalls: window.testState.openChatCalls,
  }));
  assert.match(afterFail.lastToast, /无法打开话题/);
  assert.deepEqual(afterFail.route, { kind: "session", key: "s1" }, "失败时不应假装跳到其他页面");
  assert.equal(afterFail.openChatCalls.length, 3);

  // ── 桌面面板模式回归 ──
  await setViewport(1280, false);
  await mount("panel");
  await page.click(rowSelector("s2", ".chat-action"));
  await page.waitForFunction(() => window.testState.route?.kind === "topic", undefined, { timeout: 5000 });
  const deskChat = await page.evaluate(() => window.testState.openChatCalls[0]);
  assert.deepEqual(deskChat, { room: "room-task-b", seq: 202, display: "panel", shell: "desktop-client" });

  await page.click(rowSelector("s2", ".run-open-btn:not(.chat-action)"));
  await page.waitForFunction(() => window.testState.openedSessions.includes("s2"), undefined, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => window.testState.openedSessions), ["s2"]);
}
