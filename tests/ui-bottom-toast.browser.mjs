import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

function makeFixture() {
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "bottom-toast-snap",
    pluginVersion: "0.9.60",
    pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: {
      codex: {
        models: [{ id: "m1" }],
        routeByModel: { m1: "direct" },
        effort: [{ id: "high", label: "high" }],
        effortByModel: { m1: [{ id: "high", label: "high" }] },
      },
    },
    sessions: [],
  };
  const items = ["t1", "t2", "t3", "t4", "t5", "t6"].map((id, index) => ({
    id,
    title: `底部提示测试事项 ${id.toUpperCase()}`,
    summary: `测试摘要 ${id}`,
    oneLineSummary: `测试进展 ${id}`,
    whoUid: "ai-dev",
    whoName: "产品研发",
    sessionKey: `s-${id}`,
    room: "room-dev",
    seq: 700 + index,
    bucket: "fyi",
    waitState: "done",
    priority: 3,
    isAction: false,
    updatedAt: now - 10000 - index * 1000,
    actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
  }));
  const board = {
    ok: true,
    items,
    kept: [],
    recent: [],
    p0: null,
    boardLead: "",
    supersededSessionKeys: [],
    sessionQueues: {},
    sessionMeta: {},
    badgesBySession: {},
    counts: { total: items.length, action: 0, fyi: items.length, snoozed: 0, recentToday: 0 },
    progressBySession: {},
  };
  return { snapshot, board };
}

async function mount(page, baseHtml, width, height, mobile = false) {
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile,
  });
  const { snapshot, board } = makeFixture();
  const mock = `
    window.testCalls = [];
    window.testState = {
      storage: {},
      board: ${JSON.stringify(board)},
      removed: {},
      snapshot: ${JSON.stringify(snapshot)},
      failSnoozeIds: {},
      hostToasts: [],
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
        toast: (t) => { window.testState.hostToasts.push(String(t || "")); },
        openSession: async () => {},
      },
      sessions: {
        watch: () => {},
        avatar: async () => null,
        list: async () => ({ ok: true, data: { sessions: [] } }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testCalls.push({ service, tool, args });
          const st = window.testState;
          if (tool === "get_snapshot") return structuredClone(st.snapshot);
          if (tool === "get_inbox_board") return structuredClone(st.board);
          if (tool === "get_attention") {
            return { ok: true, items: structuredClone(st.board.items), total: st.board.items.length, sessionQueues: {} };
          }
          if (tool === "act_inbox") {
            if (args.action === "pin") {
              const item = st.board.items.find((entry) => entry.id === args.id);
              if (item) item.pinned = args.pinned !== false;
              return { ok: true, message: item?.pinned ? "已置顶" : "已取消置顶" };
            }
            if (args.action === "snooze") {
              if (st.failSnoozeIds[args.id]) {
                return { ok: false, message: "延后失败：网络波动，请重试" };
              }
              const item = st.board.items.find((entry) => entry.id === args.id);
              if (item) {
                st.removed[item.id] = item;
                st.board.items = st.board.items.filter((entry) => entry.id !== item.id);
              }
              return { ok: true, message: "已延后" };
            }
            if (args.action === "reopen" || args.action === "reopen_many") {
              const ids = args.action === "reopen" ? [args.id] : args.ids;
              const list = ids.map((id) => st.removed[id]).filter(Boolean);
              for (const id of ids) {
                delete st.removed[id];
                st.board.recent = st.board.recent.filter((row) => row.id !== id);
                st.board.kept = st.board.kept.filter((row) => row.id !== id);
              }
              if (list.length) st.board.items = [...list, ...st.board.items.filter((entry) => !list.some((l) => l.id === entry.id))];
              return { ok: true, message: "已捞回" };
            }
          }
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          return { ok: true, items: [] };
        },
      },
    };
  `;
  const pageHtml = baseHtml.replace("<script>", `<script>${mock}</script><script>`);
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: pageHtml,
  });
  await page.waitForSelector('[data-bot-id="dev"]', { timeout: 5000 });
  await page.waitForFunction(() => {
    const card = document.querySelector('.bot-card[data-bot-id="dev"]') || document.querySelector('[data-bot-id="dev"]');
    const row = document.querySelector('.attention-row[data-attention-id="t1"]');
    if (row && row.getBoundingClientRect().height > 0) return true;
    card?.querySelector(".attention-pill")?.click();
    return false;
  }, undefined, { timeout: 5000 });
}

async function layoutMetrics(page) {
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 3, y: 3 });
  await page.evaluate(async () => {
    document.activeElement?.blur();
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
  return page.evaluate(() => {
    const pane = document.querySelector(".bot-pane").getBoundingClientRect();
    const toolbar = document.querySelector(".list-toolbar").getBoundingClientRect();
    const sa = document.querySelector(".scroll-area");
    const firstCard = document.querySelector(".bot-card")?.getBoundingClientRect();
    return {
      paneTop: pane.top,
      paneH: pane.height,
      toolbarTop: toolbar.top,
      toolbarH: toolbar.height,
      saClientH: sa.clientHeight,
      saScrollH: sa.scrollHeight,
      scrollTop: sa.scrollTop,
      cardTop: firstCard ? firstCard.top : 0,
      docW: document.documentElement.scrollWidth,
    };
  });
}

async function snoozeItem(page, id) {
  await page.click(`.attention-row[data-attention-id="${id}"] [data-inbox-icon-act="snooze"]`);
  await page.waitForSelector('.inbox-snooze-menu [data-snooze-preset="1h"]');
  await page.click('.inbox-snooze-menu [data-snooze-preset="1h"]');
}

export async function runBottomToastBrowserTest(page, { screenshotDir = "" } = {}) {
  const baseHtml = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

  await mount(page, baseHtml, 1280, 900, false);

  const structure = await page.evaluate(() => ({
    undoInsideScroll: document.querySelector(".scroll-area").contains(document.querySelector("#inbox-undo-bar")),
    stackPosition: getComputedStyle(document.querySelector("#bottom-toast-stack")).position,
    undoHidden: document.querySelector("#inbox-undo-bar").hidden,
    flowBottom: parseFloat(getComputedStyle(document.querySelector("#flow-toast")).bottom),
  }));
  assert.equal(structure.undoInsideScroll, false, "撤销提示不再放在列表滚动容器内");
  assert.equal(structure.stackPosition, "fixed");
  assert.equal(structure.undoHidden, true);

  // 1) 成功提示出现在底部且不改变列表高度/卡片位置/滚动指标；手动关闭后仍不变
  const beforePin = await layoutMetrics(page);
  await page.click('.attention-row[data-attention-id="t4"] [data-inbox-icon-act="pin"]');
  await page.waitForSelector(".op-toast-item.success");
  const pinState = await page.evaluate(() => {
    const item = document.querySelector(".op-toast-item.success");
    const r = item.getBoundingClientRect();
    const close = item.querySelector(".op-toast-close");
    return {
      text: item.textContent,
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      h: window.innerHeight,
      w: window.innerWidth,
      radius: getComputedStyle(item).borderRadius,
      borderW: getComputedStyle(item).borderTopWidth,
      closeRadius: getComputedStyle(close).borderRadius,
      closeH: close.getBoundingClientRect().height,
      offsetVar: document.documentElement.style.getPropertyValue("--bottom-toast-offset"),
    };
  });
  assert.ok(pinState.text.includes("已置顶"), pinState.text);
  assert.ok(pinState.top > pinState.h * 0.5 && pinState.bottom <= pinState.h + 1, JSON.stringify(pinState));
  assert.ok(pinState.left >= 0 && pinState.right <= pinState.w + 1);
  assert.equal(pinState.radius, "6px");
  assert.equal(pinState.borderW, "1px");
  assert.equal(pinState.closeRadius, "4px");
  assert.ok(pinState.closeH >= 20 && pinState.closeH <= 24, `close height ${pinState.closeH}`);
  assert.notEqual(pinState.offsetVar, "0px");
  assert.deepEqual(await layoutMetrics(page), beforePin, "成功提示显示前后页面高度与列表位置完全不变");
  await page.click(".op-toast-item.success .op-toast-close");
  await page.waitForFunction(() => document.querySelectorAll(".op-toast-item.success").length === 0);
  assert.deepEqual(await layoutMetrics(page), beforePin, "成功提示关闭前后页面高度与列表位置完全不变");

  // 2) 连续多条撤销并存、各自独立撤销/关闭，且与纸飞机底部提示错开
  const beforeSnooze1 = await layoutMetrics(page);
  await snoozeItem(page, "t1");
  await page.waitForFunction(() => document.querySelectorAll(".inbox-undo-item").length === 1);
  assert.equal((await layoutMetrics(page)).cardTop, beforeSnooze1.cardTop, "撤销条不再把 Bot 卡片往下推");
  await snoozeItem(page, "t2");
  await page.waitForFunction(() => document.querySelectorAll(".inbox-undo-item").length === 2);
  await page.click('.attention-row[data-attention-id="t5"] [data-inbox-icon-act="pin"]');
  await page.waitForSelector(".op-toast-item.success");

  const stackLook = await page.evaluate(() => {
    const items = [...document.querySelectorAll(".op-toast-item")];
    const rects = items.map((n) => n.getBoundingClientRect());
    let nonOverlap = true;
    for (let i = 1; i < rects.length; i++) {
      if (rects[i].top < rects[i - 1].bottom - 0.5) nonOverlap = false;
    }
    return {
      undoCount: document.querySelectorAll(".inbox-undo-item").length,
      undoBarVisible: !document.querySelector("#inbox-undo-bar").hidden,
      defaultBtnText: document.querySelector("#inbox-undo-text")?.textContent,
      ids: [...document.querySelectorAll(".inbox-undo-item")].map((n) => n.dataset.undoKey),
      nonOverlap,
      firstRect: { left: rects[0].left, right: rects[rects.length - 1].right, top: rects[0].top, bottom: rects[rects.length - 1].bottom },
      h: window.innerHeight,
      flowBottom: parseFloat(getComputedStyle(document.querySelector("#flow-toast")).bottom),
      hostToasts: window.testState.hostToasts.length,
    };
  });
  assert.equal(stackLook.undoCount, 2, "连续两条操作各保留一条撤销提示");
  assert.equal(stackLook.undoBarVisible, true);
  assert.ok(stackLook.defaultBtnText.includes("T2"), stackLook.defaultBtnText);
  assert.equal(stackLook.nonOverlap, true, "多条底部提示互不重叠");
  assert.ok(stackLook.firstRect.bottom <= stackLook.h + 1 && stackLook.firstRect.top > stackLook.h * 0.5);
  assert.ok(stackLook.flowBottom > structure.flowBottom + 30, `flow toast bottom should lift: ${structure.flowBottom} -> ${stackLook.flowBottom}`);
  assert.equal(stackLook.hostToasts, 0, "操作反馈不再走宿主默认 toast");

  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "toast-bottom-desktop.png") });

  await page.click(`.inbox-undo-item[data-undo-key="${stackLook.ids[0]}"] [data-undo-act="undo"]`);
  await page.waitForFunction(() =>
    document.querySelectorAll(".inbox-undo-item").length === 1
      && Boolean(document.querySelector('.attention-row[data-attention-id="t1"]')),
  );
  const afterFirstUndo = await page.evaluate(() =>
    window.testCalls.filter((c) => c.tool === "act_inbox" && (c.args.action === "reopen" || c.args.action === "reopen_many")).map((c) => c.args),
  );
  assert.equal(afterFirstUndo.length, 1);
  assert.deepEqual(afterFirstUndo[0].ids, ["t1"]);
  assert.ok((await page.evaluate(() => document.querySelector(".inbox-undo-item .undo-text").textContent)).includes("T2"));

  await page.click("#inbox-undo-close");
  await page.waitForFunction(() => document.querySelector("#inbox-undo-bar").hidden);
  assert.equal(
    await page.evaluate(() => window.testCalls.filter((c) => c.tool === "act_inbox" && c.args.action === "reopen").length),
    1,
    "关闭撤销不触发恢复",
  );
  await page.evaluate(() => {
    for (const btn of document.querySelectorAll(".op-toast-item .op-toast-close")) btn.click();
  });
  await page.waitForFunction(() => document.querySelector("#op-toast-list").hidden);
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bottom-toast-offset")), "0px");

  // 3) 失败提示也在底部浮动展示（中文原因 + 可关闭 + 自动消失）
  await page.evaluate(() => { window.testState.failSnoozeIds.t3 = true; });
  await snoozeItem(page, "t3");
  await page.waitForSelector(".op-toast-item.error");
  const errState = await page.evaluate(() => {
    const el = document.querySelector(".op-toast-item.error");
    return { text: el.textContent, role: el.getAttribute("role"), bottom: el.getBoundingClientRect().bottom, h: window.innerHeight };
  });
  assert.ok(errState.text.includes("延后失败：网络波动，请重试"), errState.text);
  assert.equal(errState.role, "alert");
  assert.ok(errState.bottom <= errState.h + 1 && errState.bottom > errState.h * 0.5);
  await page.click(".op-toast-item.error .op-toast-close");
  await page.waitForFunction(() => document.querySelectorAll(".op-toast-item.error").length === 0);

  // 3b) 同一操作/并发失败产生相同文案提示时去重，只保留一条并重置计时
  await page.evaluate(() => {
    window.testState.failSnoozeIds.t1 = true;
  });
  await snoozeItem(page, "t1");
  await page.waitForFunction(() => document.querySelectorAll(".op-toast-item.error").length === 1);
  await snoozeItem(page, "t1");
  await page.waitForFunction(() => document.querySelectorAll(".op-toast-item.error").length === 1);
  await snoozeItem(page, "t1");
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(await page.evaluate(() => document.querySelectorAll(".op-toast-item.error").length), 1, "相同错误文案不得叠出多条提示");
  await page.click(".op-toast-item.error .op-toast-close");
  await page.waitForFunction(() => document.querySelectorAll(".op-toast-item.error").length === 0);
  await page.evaluate(() => { window.testState.failSnoozeIds = {}; });

  // 4) 自动消失：成功 4 秒、撤销 8 秒各自独立计时（指针与焦点移开时）
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 3, y: 3 });
  await page.evaluate(() => document.activeElement?.blur());
  await page.click('.attention-row[data-attention-id="t6"] [data-inbox-icon-act="pin"]');
  await page.waitForSelector(".op-toast-item.success");
  await snoozeItem(page, "t1");
  await page.waitForFunction(() => document.querySelectorAll(".inbox-undo-item").length === 1);
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 3, y: 3 });
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForFunction(
    () => document.querySelectorAll(".op-toast-item.success").length === 0,
    undefined,
    { timeout: 6000 },
  );
  assert.equal(await page.evaluate(() => document.querySelectorAll(".inbox-undo-item").length), 1, "4 秒时撤销提示仍在（未误用 4 秒计时）");
  await page.waitForFunction(() => document.querySelector("#inbox-undo-bar").hidden, undefined, { timeout: 6500 });
  assert.equal(await page.evaluate(() => document.querySelectorAll(".op-toast-item").length), 0);

  // 5) 360px 手机窄屏：多条提示并列不溢出、不挤压页面、可正常撤销
  await mount(page, baseHtml, 360, 740, true);
  await page.click('.attention-row[data-attention-id="t4"] [data-inbox-icon-act="pin"]');
  await page.waitForSelector(".op-toast-item.success");
  await snoozeItem(page, "t1");
  await page.waitForFunction(() => document.querySelectorAll(".inbox-undo-item").length === 1);
  await snoozeItem(page, "t2");
  await page.waitForFunction(() => document.querySelectorAll(".inbox-undo-item").length === 2);
  const mobileLayout = await layoutMetrics(page);
  const mobileToast = await page.evaluate(() => {
    const items = [...document.querySelectorAll(".op-toast-item")].map((n) => {
      const r = n.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, radius: getComputedStyle(n).borderRadius };
    });
    return {
      items,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      docW: document.documentElement.scrollWidth,
      position: getComputedStyle(document.querySelector("#bottom-toast-stack")).position,
    };
  });
  assert.equal(mobileToast.position, "fixed");
  assert.ok(mobileToast.docW <= mobileToast.innerW + 1, `360px doc overflow: ${mobileToast.docW}`);
  assert.equal(mobileToast.items.length, 3);
  for (const r of mobileToast.items) {
    assert.ok(r.left >= 0 && r.right <= mobileToast.innerW + 1, JSON.stringify(r));
    assert.ok(r.top > mobileToast.innerH * 0.4 && r.bottom <= mobileToast.innerH + 1, JSON.stringify(r));
    assert.equal(r.radius, "6px");
  }
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "toast-bottom-mobile-360.png") });
  await page.evaluate(() => {
    for (const btn of document.querySelectorAll(".op-toast-item .op-toast-close")) btn.click();
  });
  await page.waitForFunction(() => document.querySelector("#inbox-undo-bar").hidden && document.querySelector("#op-toast-list").hidden);
  assert.deepEqual(await layoutMetrics(page), mobileLayout, "360px 关闭全部提示后页面高度、列表位置与滚动指标完全不变");

  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  console.log("bottom toast browser test passed");
}
