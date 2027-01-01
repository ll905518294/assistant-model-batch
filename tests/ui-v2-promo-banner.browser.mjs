import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const V2_URL = "https://mira.pro/zh/plugins/ll905518294/bot-workbench-v2";
const PROMO_KEY = "assistant-model-batch.v2-sunset-dismissed.v1";

function makeSnapshot() {
  return {
    ok: true,
    canEdit: true,
    snapshotId: "v2-promo-test",
    pluginVersion: "0.9.84",
    pluginMode: "local",
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "gpt-6.2-sol", effort: "high", runnable: true, uid: "ai-matrix" },
      { id: "developer-uvjoiv", name: "产品研发", agent: "codex", model: "group/mg-dgz", effort: "high", runnable: true, uid: "ai-developer-uvjoiv" },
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
}

function makeHtml(baseHtml, snapshot, initialStorage) {
  const mock = `
    window.testState = {
      storage: { ...${JSON.stringify(initialStorage)} },
      snapshot: ${JSON.stringify(snapshot)},
      calls: [],
      openedExternal: [],
      watchStorage: null,
    };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = structuredClone(value); return true; },
        watch: (cb) => { window.testState.watchStorage = cb; },
      },
      ui: {
        title: () => {},
        toast: () => {},
        openSession: async () => {},
        openExternal: async (url) => { window.testState.openedExternal.push(url); return { ok: true }; },
      },
      sessions: {
        watch: () => {},
        list: async () => ({ sessions: [] }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testState.calls.push({ tool, args });
          if (tool === "get_snapshot") return window.testState.snapshot;
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "get_attention") return { ok: true, items: [] };
          if (tool === "get_inbox_board") return { ok: true, items: [], kept: [], recent: [], p0: null };
          if (tool === "open_chat" || tool === "open_bot_chat") return { ok: true };
          return { ok: true };
        },
      },
    };
  `;
  return baseHtml.replace("<script>", `<script>${mock}</script><script>`);
}

async function mount(page, baseHtml, snapshot, storage, width = 1280) {
  await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: makeHtml(baseHtml, snapshot, storage),
  });
  await page.waitForSelector('[data-bot-id="matrix"]', { timeout: 8000 });
}

export async function runV2PromoBannerBrowserTest(page) {
  const baseHtml = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const snapshot = makeSnapshot();

  // 1) Default visible, non-modal, never touches model/session writes on CTA
  await mount(page, baseHtml, snapshot, {});
  await page.waitForFunction(
    () => document.querySelector("#v2-promo-banner")?.hidden === false,
    undefined,
    { timeout: 5000 },
  );
  const initial = await page.evaluate(() => {
    const b = document.querySelector("#v2-promo-banner");
    const list = document.querySelector("#bot-list");
    const br = b.getBoundingClientRect();
    return {
      text: b.textContent,
      beforeList: Boolean(b.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
      nonModal: b.getAttribute("role") !== "dialog",
      hasClose: b.querySelector("#v2-promo-close-btn")?.getAttribute("aria-label"),
      animation: getComputedStyle(b).animationName,
    };
  });
  assert.ok(initial.text.includes("维护模式") && initial.text.includes("不再新增功能与修复") && initial.text.includes("超级工作台") && initial.text.includes("Bot工作台 V2") && initial.text.includes("持续维护") && initial.text.includes("一键导入") && initial.text.includes("停用或卸载旧版"), "banner announces maintenance mode, V2 replacement and migration steps");
  assert.equal(initial.beforeList, true, "banner sits above bot list in normal flow");
  assert.equal(initial.nonModal, true);
  assert.equal(initial.hasClose, "关闭迁移提示，不再提示");
  assert.equal(initial.animation, "none", "promo banner never auto-animates");

  await page.click("#v2-promo-open-btn");
  await page.waitForFunction(
    () => window.testState.openedExternal.length === 1,
    undefined,
    { timeout: 3000 },
  );
  const afterClick = await page.evaluate(() => ({
    opened: window.testState.openedExternal,
    writes: window.testState.calls.filter((c) => ["apply_batch", "sync_session_model", "set_bot_enabled", "act_inbox", "act_attention", "reply_attention"].includes(c.tool)),
    hidden: document.querySelector("#v2-promo-banner")?.hidden,
  }));
  assert.deepEqual(afterClick.opened, [V2_URL], "CTA opens official V2 market URL via space.ui.openExternal");
  assert.deepEqual(afterClick.writes, [], "promo banner never calls write tools");
  assert.equal(afterClick.hidden, false, "opening link does not dismiss banner unexpectedly");

  // Pure and edit mode both show banner when not dismissed
  await page.click("#edit-mode-toggle");
  await page.waitForFunction(() => document.body.classList.contains("edit-mode") && document.querySelector("#v2-promo-banner")?.hidden === false, undefined, { timeout: 5000 });
  await page.click("#view-mode-toggle");
  await page.waitForFunction(() => !document.body.classList.contains("edit-mode") && document.querySelector("#v2-promo-banner")?.hidden === false, undefined, { timeout: 5000 });

  // 2) Close persists and stays hidden on remount; no repeat nagging
  await page.click("#v2-promo-close-btn");
  await page.waitForFunction(
    () => document.querySelector("#v2-promo-banner")?.hidden === true
      && window.testState.storage["assistant-model-batch.v2-sunset-dismissed.v1"]?.dismissed === true,
    undefined,
    { timeout: 3000 },
  );
  const saved = await page.evaluate(() => ({
    storage: { ...window.testState.storage },
    callsBeforeWait: window.testState.calls.length,
  }));
  await page.evaluate(() => new Promise((r) => setTimeout(r, 500)));
  assert.equal(await page.evaluate(() => document.querySelector("#v2-promo-banner").hidden), true, "banner stays hidden after close and re-renders");

  await mount(page, baseHtml, snapshot, saved.storage);
  await page.waitForSelector('[data-bot-id="matrix"]', { timeout: 5000 });
  await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
  const afterReload = await page.evaluate(() => {
    const b = document.querySelector("#v2-promo-banner");
    return { hidden: b.hidden, display: getComputedStyle(b).display, promoWrites: window.testState.calls.filter((c) => !["get_snapshot", "get_session_targets", "get_session_items", "get_attention", "get_inbox_board", "open_chat", "open_bot_chat"].includes(c.tool)).length };
  });
  assert.deepEqual(afterReload, { hidden: true, display: "none", promoWrites: 0 }, "dismissal persists across panel reopen");

  // 2b) Users who dismissed the 0.9.84 promo still see the maintenance notice; old key alone does not hide it
  await mount(page, baseHtml, snapshot, { "assistant-model-batch.v2-promo-dismissed.v1": { version: 1, dismissed: true, targetVersion: "2.0.0" } });
  await page.waitForFunction(() => document.querySelector("#v2-promo-banner")?.hidden === false, undefined, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.querySelector("#v2-promo-banner").hidden), false, "legacy promo dismissal key no longer suppresses the maintenance notice");

  // 3) Geometry and narrow 360px layout: non-overlap, close button inside banner, no horizontal overflow
  for (const width of [1280, 360, 320]) {
    await mount(page, baseHtml, snapshot, {}, width);
    await page.waitForFunction(() => document.querySelector("#v2-promo-banner")?.hidden === false, undefined, { timeout: 5000 });
    const geom = await page.evaluate(() => {
      const b = document.querySelector("#v2-promo-banner");
      const br = b.getBoundingClientRect();
      const cr = document.querySelector("#bot-list").getBoundingClientRect();
      const closeR = document.querySelector("#v2-promo-close-btn").getBoundingClientRect();
      const openR = document.querySelector("#v2-promo-open-btn").getBoundingClientRect();
      return {
        bannerLeft: br.left, bannerRight: br.right, bannerH: br.height,
        closeInside: closeR.left >= br.left - 0.5 && closeR.right <= br.right + 0.5 && closeR.top >= br.top - 0.5 && closeR.bottom <= br.bottom + 0.5,
        openInside: openR.left >= br.left - 0.5 && openR.right <= br.right + 0.5,
        aboveCards: br.bottom <= cr.top + 1,
        docScrollW: document.documentElement.scrollWidth,
        scrollAreaOverflowX: document.querySelector(".scroll-area").scrollWidth > document.querySelector(".scroll-area").clientWidth + 1,
      };
    });
    assert.ok(geom.bannerLeft >= 0 && geom.bannerRight <= width + 1, `width ${width}: banner within viewport: ${JSON.stringify(geom)}`);
    assert.equal(geom.closeInside, true, `width ${width}: close button inside banner`);
    assert.equal(geom.openInside, true, `width ${width}: open button inside banner`);
    assert.equal(geom.aboveCards, true, `width ${width}: banner never overlaps cards`);
    assert.ok(geom.docScrollW <= width && !geom.scrollAreaOverflowX, `width ${width}: zero horizontal overflow: ${JSON.stringify(geom)}`);
    assert.ok(geom.bannerH <= 150, `width ${width}: banner stays compact: ${geom.bannerH}px`);
  }
}
