import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runItemTagBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const pluginVersion = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8")).version;
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "item-tag-snap", pluginVersion, pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", uid: "ai-dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "star" },
      { id: "other", uid: "ai-other", name: "内容运营", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "heart" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };

  const live = [
    { key: "s-item-a", sessionKey: "s-item-a", botId: "dev", title: "正式事项任务超长标题用于验证窄屏省略号与多标签同时显示不溢出", status: "running", activity: "thinking", updatedAt: now - 1000, model: "m1", taskRecord: 2301, chatRoom: "room-a", chatSeq: 101, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-item-b", sessionKey: "s-item-b", botId: "dev", title: "合并事项甲绑定T62", status: "running", activity: "thinking", updatedAt: now - 2000, model: "m1", taskRecord: 2302, chatRoom: "room-b", chatSeq: 102, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-item-c", sessionKey: "s-item-c", botId: "dev", title: "合并事项乙绑定T63", status: "waiting", activity: "thinking", updatedAt: now - 3000, model: "m1", taskRecord: 2303, chatRoom: "room-c", chatSeq: 103, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-plain", sessionKey: "s-plain", botId: "dev", title: "普通任务会话只有任务记录号", status: "running", activity: "command", updatedAt: now - 4000, model: "m1", taskRecord: 2350, chatRoom: "room-p", chatSeq: 104, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-si", sessionKey: "s-si", botId: "other", title: "经get_session_items查到的事项", status: "running", activity: "thinking", updatedAt: now - 5000, model: "m1", chatRoom: "room-si-c", chatSeq: 105, assistant: { id: "ai-other", name: "内容运营" } },
  ];

  const board = {
    ok: true, items: [
      { id: "m-b", whoUid: "ai-dev", title: "合并事项甲绑定T62", oneLineSummary: "甲进展", sessionKey: "s-item-b", room: "room-b", seq: 102, itemNo: 62, thread: 62, badge: { kind: "item", text: "T-62", no: 62 }, bucket: "fyi", waitState: "done", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 600 },
      { id: "m-c", whoUid: "ai-dev", title: "合并事项乙绑定T63", oneLineSummary: "乙进展", sessionKey: "s-item-c", room: "room-c", seq: 103, itemNo: 63, thread: 63, badge: { kind: "item", text: "T-63", no: 63 }, bucket: "must_decide", waitState: "asking", needsReply: true, isAction: true, priority: 1, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 700 },
    ],
    kept: [], recent: [], p0: null, counts: { action: 1, fyi: 1 },
    sessionMeta: {
      "s-item-a": { model: "m1", room: "room-a", turns: 3 },
      "s-item-b": { model: "m1", room: "room-b", turns: 4 },
      "s-item-c": { model: "m1", room: "room-c", turns: 2 },
      "s-plain": { model: "m1", room: "room-p", turns: 1 },
    },
    badgesBySession: {
      "s-item-a": { kind: "item", text: "T-61", no: 61, room: "room-a", seq: 9001 },
      "s-item-b": { kind: "item", text: "T-62", no: 62, room: "room-b", seq: 9002 },
      "s-item-c": { kind: "item", text: "T-63", no: 63, room: "room-c", seq: 9003 },
      "s-plain": { kind: "task", text: "#2350", room: "room-p", seq: 2350 },
    },
    sessionItems: {},
    progressBySession: {
      "s-item-a": { doing: "正在处理事项甲代码", state: "running", planShort: "2/5 步" },
      "s-item-b": { doing: "正在合并事项甲", state: "running" },
      "s-item-c": { doing: "等待确认乙", state: "waiting" },
      "s-plain": { doing: "正在执行普通命令", state: "running" },
    },
    sessionQueues: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (display) => {
    const mock = `
      document.documentElement.dataset.display = ${JSON.stringify(display)};
      window.testState = {
        storage: {}, display: ${JSON.stringify(display)}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)},
        openItemCalls: [], openChatCalls: [], openedSessions: [], route: null, failOpenItem: false, watchCb: null,
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: {
          title: () => {}, toast: () => {}, display: () => window.testState.display,
          openSession: async (k) => { window.testState.openedSessions.push(k); },
        },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null,
          list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }),
        },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.board.items) };
            if (tool === "get_session_targets") {
              return { ok: true, targets: { "s-item-a": { room: "room-a", seq: 101 }, "s-item-b": { room: "room-b", seq: 102 }, "s-plain": { room: "room-p", seq: 104 } }, flows: {}, models: {} };
            }
            if (tool === "get_session_items") {
              return { ok: true, items: { "s-si": { no: 64, key: "T-64", title: "事项64标题", room: "room-si-real", seq: 9200 } } };
            }
            if (tool === "open_item") {
              window.testState.openItemCalls.push(structuredClone(args));
              if (window.testState.failOpenItem) {
                const payload = { ok: false, code: "item_not_found", message: "未找到事项 T-" + args.itemNo + " 的页面位置" };
                return { isError: true, structuredContent: payload, content: [{ type: "text", text: JSON.stringify(payload) }] };
              }
              window.testState.route = { kind: "item", itemNo: args.itemNo, itemId: args.itemId };
              window.location.hash = "/item/" + args.itemNo;
              const payload = { ok: true, itemNo: args.itemNo, itemId: args.itemId, room: "room-item-" + args.itemNo, seq: 9000 + args.itemNo, route: "item-page" };
              return { ok: true, structuredContent: payload, content: [{ type: "text", text: JSON.stringify(payload) }] };
            }
            if (tool === "open_chat") {
              window.testState.openChatCalls.push(structuredClone(args));
              return { ok: true, structuredContent: { ok: true }, content: [{ type: "text", text: '{"ok":true}' }] };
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
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await new Promise((r) => setTimeout(r, 120));
  };

  const mount = async (display) => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(display),
    });
    await page.waitForFunction(() => {
      return document.querySelectorAll('.run-sessions-row .run-item-tag-btn').length >= 3
        && document.querySelectorAll('.run-sessions-row').length >= 4;
    }, undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 250));
  };

  const tagSel = (key) => `.run-sessions-row[data-session-key="${key}"] .run-item-tag-btn`;
  const workbenchHash = async () => {
    await page.evaluate(() => { window.location.hash = "/workbench"; });
    await new Promise((r) => setTimeout(r, 60));
  };

  // ── 1. 桌面 1280px 详细模式：可见性、位置顺序、普通会话不显示、真实点击路由与返回 ──
  await setViewport(1280, false);
  await mount("panel");
  await workbenchHash();

  const detail = await page.evaluate(() => {
    const rows = [...document.querySelectorAll(".run-sessions-row")];
    const byKey = Object.fromEntries(rows.map((r) => [r.dataset.sessionKey, r]));
    const info = {};
    for (const key of Object.keys(byKey)) {
      const row = byKey[key];
      const tagEl = row.querySelector(".run-item-tag-btn");
      const tag = tagEl?.getBoundingClientRect();
      const title = row.querySelector(".run-sessions-title-text").getBoundingClientRect();
      const st = row.querySelector(".run-status")?.getBoundingClientRect();
      const actions = row.querySelector(".run-actions").getBoundingClientRect();
      info[key] = {
        merged: row.classList.contains("merged-state-row"),
        hasTag: Boolean(tagEl),
        itemNo: tagEl?.dataset.itemNo || "",
        itemId: tagEl?.dataset.itemId || "",
        text: tagEl?.textContent || "",
        height: tag?.height || 0,
        radius: tagEl ? getComputedStyle(tagEl).borderRadius : "",
        inTitle: tagEl ? tagEl.parentElement === row.querySelector(".run-sessions-title") : false,
        afterTitle: Boolean(tag && st && title.left < st.left - 1 && st.left < tag.left + 2),
        beforeActions: tag ? tag.right <= actions.left + 1 : true,
      };
    }
    return {
      info,
      count: document.querySelectorAll(".run-item-tag-btn").length,
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    };
  });
  assert.equal(detail.info["s-item-a"].hasTag && detail.info["s-item-b"].hasTag && detail.info["s-item-c"].hasTag && detail.info["s-si"].hasTag, true);
  assert.equal(detail.info["s-plain"].hasTag, false, "无正式事项绑定的普通会话不得显示事项标签");
  assert.equal(detail.count, 4, "只给 4 个绑定正式事项的运行行渲染事项标签");
  assert.equal(detail.info["s-item-b"].merged && detail.info["s-item-c"].merged, true, "两条合并行正确合并");
  assert.deepEqual(
    [detail.info["s-item-a"].itemNo, detail.info["s-item-b"].itemNo, detail.info["s-item-c"].itemNo, detail.info["s-si"].itemNo],
    ["61", "62", "63", "64"],
  );
  for (const key of ["s-item-a", "s-item-b", "s-item-c", "s-si"]) {
    const m = detail.info[key];
    assert.equal(m.text, "事项");
    assert.ok(Math.abs(m.height - 20) < 0.5, `${key} 标签高 20px`);
    assert.equal(m.radius, "4px", `${key} 小圆角非胶囊`);
    assert.equal(m.inTitle, true);
    assert.equal(m.afterTitle, true, `${key} 标签在标题与运行状态标签之后`);
    assert.equal(m.beforeActions, true, `${key} 标签在话题/会话按钮之前不重叠`);
  }
  assert.ok(detail.sw <= detail.iw + 1);

  // 真实鼠标点击 s-item-a → open_item(61)，不触发 open_chat 或 openSession
  await page.click(tagSel("s-item-a"));
  await page.waitForFunction(() => window.testState.openItemCalls.length === 1, undefined, { timeout: 5000 });
  const click1 = await page.evaluate(() => ({ calls: window.testState.openItemCalls, chats: window.testState.openChatCalls, opened: window.testState.openedSessions, route: window.testState.route, hash: window.location.hash }));
  assert.equal(click1.calls[0].itemNo, 61);
  assert.equal(click1.calls[0].itemId, "T-61");
  assert.equal(click1.route.kind, "item");
  assert.equal(click1.chats.length, 0, "点事项标签不得走 open_chat 话题路由");
  assert.equal(click1.opened.length, 0, "点事项标签不得打开会话");

  // 返回路径：history.back 回到工作台，列表与标签仍在
  await page.evaluate(() => { window.history.back(); });
  await page.waitForFunction(() => window.location.hash.includes("/workbench"), undefined, { timeout: 3000 });
  assert.equal(await page.evaluate(() => document.querySelectorAll(".run-item-tag-btn").length), 4, "返回工作台后事项标签与列表完整保留");

  // 合并行各自按自己的事项路由（62、63 不串号），且异步原位刷新保留按钮节点不被销毁
  await page.evaluate(() => {
    window.__tagNodeKeep = document.querySelector('.run-sessions-row[data-session-key="s-item-b"] .run-item-tag-btn');
    window.testState.watchCb?.(structuredClone(window.testState.live));
  });
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(await page.evaluate(() => Boolean(window.__tagNodeKeep?.isConnected)), true, "刷新后事项按钮原位保留不被重建");

  await page.click(tagSel("s-item-b"));
  await page.waitForFunction(() => window.testState.openItemCalls.length === 2, undefined, { timeout: 5000 });
  await page.evaluate(() => { window.history.back(); });
  await new Promise((r) => setTimeout(r, 80));
  await page.click(tagSel("s-item-c"));
  await page.waitForFunction(() => window.testState.openItemCalls.length === 3, undefined, { timeout: 5000 });
  const mergedCalls = await page.evaluate(() => window.testState.openItemCalls.map((c) => c.itemNo));
  assert.deepEqual(mergedCalls, [61, 62, 63], "普通行与合并行依次点击各自路由不串号");

  // 「话题」「会话」原有按钮行为保持
  await workbenchHash();
  await page.click('.run-sessions-row[data-session-key="s-item-a"] .chat-action');
  await page.waitForFunction(() => window.testState.openChatCalls.length === 1, undefined, { timeout: 5000 });
  assert.equal(await page.evaluate(() => window.testState.openItemCalls.length), 3, "点话题不触发事项打开");

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await workbenchHash();
    await page.screenshot({ path: path.join(screenshotDir, "item-tag-desktop-1280.png") });
  }

  // ── 2. 360px 手机触屏与细指针：不溢出、多状态标签完整、点击与返回、失败提示 ──
  for (const coarse of [true, false]) {
    await setViewport(360, coarse);
    await mount("phone");
    await workbenchHash();
    const layout = await page.evaluate(() => {
      const r = document.querySelector('.run-sessions-row[data-session-key="s-item-b"]');
      const st = r.querySelector(".run-status").getBoundingClientRect();
      const at = r.querySelector(".merged-att-state").getBoundingClientRect();
      const tag = r.querySelector(".run-item-tag-btn").getBoundingClientRect();
      const acts = r.querySelector(".run-actions").getBoundingClientRect();
      return {
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        orderOk: st.left < at.left && at.right <= tag.left + 1.5,
        tagBeforeActions: tag.right <= acts.left + 1.5,
        tagH: tag.height, tagRight: tag.right,
      };
    });
    assert.ok(layout.sw <= layout.iw + 1, `360px ${coarse ? "coarse" : "fine"} 无横向溢出: ${JSON.stringify(layout)}`);
    assert.equal(layout.orderOk, true, `状态标签原有顺序保持且事项标签在其后: ${JSON.stringify(layout)}`);
    assert.equal(layout.tagBeforeActions, true, `360px 事项标签不被右侧按钮挤压: ${JSON.stringify(layout)}`);
    assert.ok(Math.abs(layout.tagH - 20) < 0.5);

    await page.click(tagSel("s-item-c"));
    await page.waitForFunction(() => window.testState.openItemCalls.length === 1, undefined, { timeout: 5000 });
    const phCall = await page.evaluate(() => ({ c: window.testState.openItemCalls[0], route: window.testState.route }));
    assert.equal(phCall.c.itemNo, 63);
    assert.equal(phCall.c.display, "phone");
    assert.equal(phCall.route.kind, "item");

    if (screenshotDir) {
      await workbenchHash();
      if (coarse) await page.screenshot({ path: path.join(screenshotDir, "item-tag-mobile-360-detail.png") });
    }

    // 精简模式：标签仍在标题与状态标签后、单行不溢出
    await page.click("#sync-settings-toggle");
    await page.click("#density-compact-btn");
    await page.click("#sync-settings-close");
    await page.waitForFunction(() => document.body.classList.contains("density-compact"), undefined, { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 150));
    const compact = await page.evaluate(() => {
      const r = document.querySelector('.run-sessions-row[data-session-key="s-item-b"]');
      const title = r.querySelector(".run-sessions-title-text").getBoundingClientRect();
      const st = r.querySelector(".run-status").getBoundingClientRect();
      const at = r.querySelector(".merged-att-state").getBoundingClientRect();
      const tagEl = r.querySelector(".run-item-tag-btn");
      const tag = tagEl.getBoundingClientRect();
      return {
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        titleLeft: title.left, stLeft: st.left, atRight: at.right, tagLeft: tag.left, tagH: tag.height,
        tagDisplay: getComputedStyle(tagEl).display,
      };
    });
    assert.ok(compact.tagDisplay === "inline-flex" || compact.tagDisplay === "flex", "精简模式事项标签可见");
    assert.ok(compact.sw <= compact.iw + 1, `精简模式 360px 无横向溢出: ${JSON.stringify(compact)}`);
    assert.ok(compact.titleLeft < compact.stLeft - 1 && compact.atRight <= compact.tagLeft + 1.5, `精简模式顺序 标题→状态→事项标签: ${JSON.stringify(compact)}`);
    assert.ok(Math.abs(compact.tagH - 20) < 0.5);

    if (screenshotDir && coarse) {
      await page.screenshot({ path: path.join(screenshotDir, "item-tag-mobile-360-compact.png") });
    }

    // 切回详细模式并验证失败提示不假装跳转
    await page.click("#sync-settings-toggle");
    await page.click("#density-detail-btn");
    await page.click("#sync-settings-close");
    await page.waitForFunction(() => !document.body.classList.contains("density-compact"), undefined, { timeout: 5000 });

    if (coarse) {
      await page.evaluate(() => { window.testState.failOpenItem = true; });
      const beforeHash = await page.evaluate(() => window.location.hash);
      await page.click(tagSel("s-item-a"));
      await page.waitForFunction(() => [...document.querySelectorAll("#bottom-toast-stack .op-toast-item.error")].some((n) => n.textContent.includes("无法打开事项")), undefined, { timeout: 5000 });
      assert.equal(await page.evaluate(() => window.location.hash), beforeHash, "打开事项失败时不改变当前路由");
    }
  }
}
