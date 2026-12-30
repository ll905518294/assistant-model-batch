import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

function makeSnapshot() {
  return {
    ok: true,
    canEdit: true,
    snapshotId: "version-info-test",
    pluginVersion: "0.9.40",
    pluginMode: "local",
    assistants: [
      {
        id: "matrix", name: "Mira Bot", agent: "codex", model: "gpt-6.2-sol",
        effort: "high", runnable: true, uid: "ai-matrix",
      },
      {
        id: "developer-uvjoiv", name: "产品研发", agent: "codex",
        model: "group/mg-dgz", effort: "high", runnable: true,
        uid: "ai-developer-uvjoiv",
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
}

function makeCache(snapshot, pluginVersion) {
  return {
    version: 1,
    savedAt: Date.now() - 5000,
    pluginVersion,
    pluginMode: "local",
    assistants: snapshot.assistants,
    agents: snapshot.agents,
    optionsByAgent: snapshot.optionsByAgent,
    optionErrors: {},
    sessions: [],
    sessionsWithoutTime: 0,
    sessionsError: "",
    liveSessions: [],
    sessionItems: {},
  };
}

function makeHtml(baseHtml, snapshot, initialStorage) {
  const mock = `
    window.testState = {
      storage: { "assistant-model-batch.bot-scope.v1": { mode: "all" }, ...${JSON.stringify(initialStorage)} },
      snapshot: ${JSON.stringify(snapshot)},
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
        toast: () => {},
        openSession: async () => {},
      },
      sessions: {
        watch: (callback) => { window.testState.watchSessions = callback; },
        list: async () => ({ sessions: [] }),
      },
      service: {
        call: async (service, tool, args) => {
          if (tool === "get_snapshot") return window.testState.snapshot;
          if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {} };
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "get_attention") return { ok: true, items: [] };
          if (tool === "open_chat" || tool === "open_bot_chat") return { ok: true };
          throw new Error("Unexpected write: " + tool);
        },
      },
    };
  `;
  return baseHtml.replace("<script>", `<script>${mock}</script><script>`);
}

async function mount(page, baseHtml, snapshot, storage) {
  const html = makeHtml(baseHtml, snapshot, storage);
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html,
  });
  await page.waitForSelector('[data-bot-id="matrix"]', { timeout: 5000 });
}

export async function runVersionInfoBrowserTest(page, { screenshotDir = "" } = {}) {
  const baseHtml = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const snapshot = makeSnapshot();
  const seenKey = "assistant-model-batch.last-seen-version.v1";
  const cacheKey = "assistant-model-batch.snapshot-cache.v1";

  await mount(page, baseHtml, snapshot, {
    [cacheKey]: makeCache(snapshot, "0.9.18"),
  });
  await page.waitForFunction(
    () => !document.querySelector("#version-notice")?.hidden
      && document.querySelector("#header-version")?.textContent === "v0.9.40",
    undefined,
    { timeout: 5000 },
  );
  const pill = await page.evaluate(() => ({
    text: document.querySelector("#header-version")?.textContent,
    dotHidden: document.querySelector("#version-update-dot")?.hidden,
    notice: document.querySelector("#version-notice-text")?.textContent,
    title: document.querySelector("#header-version")?.title,
  }));
  assert.equal(pill.text, "v0.9.40");
  assert.equal(pill.dotHidden, false);
  assert.ok(pill.notice.includes("已升级到 v0.9.40"), JSON.stringify(pill));
  assert.ok(pill.notice.includes("运行小标签"), JSON.stringify(pill));
  assert.ok(pill.title.includes("v0.9.40"));
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/version-notice-1280.png` });
  }

  await page.click("#header-version");
  await page.waitForFunction(
    () => !document.querySelector("#version-popover")?.hidden,
    undefined,
    { timeout: 5000 },
  );
  const popover = await page.evaluate(() => ({
    current: document.querySelector("#version-popover-current")?.textContent,
    entries: [...document.querySelectorAll(".version-entry-head strong")]
      .map((node) => node.textContent),
    currentBadge: [...document.querySelectorAll(".version-entry")]
      .find((node) => node.textContent.includes("v0.9.40"))
      ?.querySelector(".version-entry-badge")?.textContent,
    summary: [...document.querySelectorAll(".version-entry-summary")]
      .map((node) => node.textContent),
  }));
  assert.ok(popover.current.includes("当前版本 v0.9.40"), JSON.stringify(popover));
  assert.ok(popover.current.includes("本地安装版"), JSON.stringify(popover));
  assert.deepEqual(popover.entries.slice(0, 4), ["v0.9.40", "v0.9.39", "v0.9.38", "v0.9.37"]);
  assert.equal(popover.currentBadge, "当前");
  assert.ok(popover.summary.some((text) => text.includes("纸飞机")), JSON.stringify(popover));
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/version-popover-1280.png` });
  }

  await page.click("#version-popover-close");
  await page.waitForFunction(
    () => document.querySelector("#version-popover")?.hidden,
    undefined,
    { timeout: 5000 },
  );
  await page.click("#header-version");
  await page.waitForFunction(
    () => !document.querySelector("#version-popover")?.hidden,
    undefined,
    { timeout: 5000 },
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelector("#version-popover")?.hidden,
    undefined,
    { timeout: 5000 },
  );
  await page.click("#header-version");
  await page.click("#bot-summary");
  await page.waitForFunction(
    () => document.querySelector("#version-popover")?.hidden,
    undefined,
    { timeout: 5000 },
  );

  await page.click("#version-notice-close");
  await page.waitForFunction(
    () => document.querySelector("#version-notice")?.hidden
      && document.querySelector("#version-update-dot")?.hidden,
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.last-seen-version.v1"]?.version === "0.9.40",
    undefined,
    { timeout: 5000 },
  );
  const savedAfterDismiss = await page.evaluate(() => ({
    storage: window.testState.storage,
    sectionTitle: document.querySelector(".pane-heading strong")?.textContent,
  }));
  assert.equal(savedAfterDismiss.sectionTitle, "Bot工作台");
  assert.equal(
    savedAfterDismiss.storage["assistant-model-batch.last-seen-version.v1"].version,
    "0.9.40",
  );

  await mount(page, baseHtml, snapshot, savedAfterDismiss.storage);
  await page.waitForFunction(
    () => {
      const text = document.querySelector("#bot-summary")?.textContent || "";
      return text.length > 0 && !text.includes("个 Bot");
    },
    undefined,
    { timeout: 5000 },
  );
  const afterReload = await page.evaluate(() => ({
    noticeHidden: document.querySelector("#version-notice")?.hidden,
    dotHidden: document.querySelector("#version-update-dot")?.hidden,
    pill: document.querySelector("#header-version")?.textContent,
  }));
  assert.equal(afterReload.noticeHidden, true);
  assert.equal(afterReload.dotHidden, true);
  assert.equal(afterReload.pill, "v0.9.40");

  await mount(page, baseHtml, snapshot, {});
  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.last-seen-version.v1"]?.version === "0.9.40",
    undefined,
    { timeout: 5000 },
  );
  const firstInstall = await page.evaluate(() => ({
    noticeHidden: document.querySelector("#version-notice")?.hidden,
    dotHidden: document.querySelector("#version-update-dot")?.hidden,
    seen: window.testState.storage["assistant-model-batch.last-seen-version.v1"]?.version,
  }));
  assert.equal(firstInstall.noticeHidden, true);
  assert.equal(firstInstall.dotHidden, true);
  assert.equal(firstInstall.seen, "0.9.40");

  await mount(page, baseHtml, snapshot, {
    [seenKey]: { version: "0.9.15" },
  });
  await page.waitForFunction(
    () => !document.querySelector("#version-notice")?.hidden,
    undefined,
    { timeout: 5000 },
  );

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const mobile = await page.evaluate(() => {
    const pillNode = document.querySelector("#header-version");
    const title = document.querySelector(".pane-title-line strong");
    const notice = document.querySelector("#version-notice");
    return {
      pageWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      pillRect: pillNode?.getBoundingClientRect().toJSON(),
      titleRect: title?.getBoundingClientRect().toJSON(),
      titleHeight: title?.getBoundingClientRect().height || 0,
      noticeRight: notice?.getBoundingClientRect().right || 0,
    };
  });
  assert.ok(mobile.pageWidth <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.pillRect.right <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.titleHeight <= 22, JSON.stringify(mobile));
  assert.ok(mobile.noticeRight <= mobile.innerWidth + 1, JSON.stringify(mobile));
  await page.click("#header-version");
  await page.waitForFunction(
    () => !document.querySelector("#version-popover")?.hidden,
    undefined,
    { timeout: 5000 },
  );
  const mobilePopover = await page.evaluate(() => {
    const rect = document.querySelector("#version-popover").getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: window.innerWidth };
  });
  assert.ok(mobilePopover.left >= 0 && mobilePopover.right <= mobilePopover.width + 1,
    JSON.stringify(mobilePopover));
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/version-popover-390.png` });
  }
  console.log("version info browser test passed");
}
