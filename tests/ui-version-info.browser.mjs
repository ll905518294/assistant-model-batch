import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

function makeSnapshot() {
  return {
    ok: true,
    canEdit: true,
    snapshotId: "version-info-test",
    pluginVersion: "0.9.87",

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
  const pjMeta = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8"));
  const zh = pjMeta.extensions["pro.mira"].descriptionZh || "";
  assert.ok(zh.startsWith("全新重构升级为「超级工作台」") && zh.includes("Orca") && zh.includes("Mira") && zh.includes("维护模式") && zh.includes("超级工作台") && zh.includes("解决 Mira") && zh.includes("痛点") && zh.includes("自动上移") && zh.includes("直接回复") && zh.includes("蓝条") && zh.includes("批量"), `descriptionZh 首屏先推荐超级工作台，维护说明后移并含核心能力: ${zh}`);
  assert.ok(pjMeta.description.startsWith("Fully rebuilt and upgraded as “Super Workbench”"), "英文 description 首句同为推荐超级工作台");
  assert.ok(readFile && pjMeta.version === "0.9.87", "plugin.json 版本与本次元数据版本一致");
  const pjMira = pjMeta.extensions["pro.mira"];
  assert.equal(pjMira.cover, "pro.mira/assets/cover-migration.png", "市场卡片缩略图指向迁移公告封面");
  assert.deepEqual(pjMira.screenshots.slice(0, 2).map((item) => item.src), ["pro.mira/assets/cover-migration.png", "pro.mira/assets/cover.png"], "迁移公告为详情第 1 页，原封面顺延为第 2 页");
  assert.equal(pjMira.screenshots.length, 5, "市场展示共 5 张图（市场最多 5 张）");

  const baseHtml = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const snapshot = makeSnapshot();
  const seenKey = "assistant-model-batch.last-seen-version.v1";
  const cacheKey = "assistant-model-batch.snapshot-cache.v1";
  const curVer = snapshot.pluginVersion;
  const timeRe = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

  // 1) 升级后出现小红点，无下方横幅；版本号为无边框无底纯文字
  await mount(page, baseHtml, snapshot, { [cacheKey]: makeCache(snapshot, "0.9.18") });
  await page.waitForFunction(
    () => document.querySelector("#version-update-dot")?.hidden === false
      && document.querySelector("#header-version")?.textContent === "v0.9.87",

    undefined,
    { timeout: 5000 },
  );
  const pill = await page.evaluate(() => {
    const p = document.querySelector("#header-version");
    const cs = getComputedStyle(p);
    return {
      text: p.textContent,
      borderTop: cs.borderTopWidth,
      bg: cs.backgroundColor,
      dotHidden: document.querySelector("#version-update-dot")?.hidden,
      bannerExists: Boolean(document.querySelector("#version-notice")),
      title: p.title,
    };
  });
  assert.equal(pill.text, `v${curVer}`);
  assert.equal(pill.borderTop, "0px", `version pill no border: ${JSON.stringify(pill)}`);
  assert.equal(pill.bg, "rgba(0, 0, 0, 0)", `version pill transparent background: ${JSON.stringify(pill)}`);
  assert.equal(pill.dotHidden, false, "unread update dot shown on version update");
  assert.equal(pill.bannerExists, false, "standalone version update banner removed");
  assert.ok(pill.title.includes(curVer) && pill.title.includes("更新"), pill.title);
  if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/version-dot-1280.png` });

  // 2) 点击版本号查看说明：弹窗显示本次更新内容、每条记录含精确到时分发布时间，查看后小红点消失并持久化已读
  await page.click("#header-version");
  await page.waitForFunction(
    () => !document.querySelector("#version-popover")?.hidden
      && document.querySelector("#version-update-dot")?.hidden === true,
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.last-seen-version.v1"]?.version === "0.9.87",

    undefined,
    { timeout: 5000 },
  );
  const popover = await page.evaluate(() => ({
    current: document.querySelector("#version-popover-current")?.textContent,
    entries: [...document.querySelectorAll(".version-entry-head strong")].map((node) => node.textContent),
    times: [...document.querySelectorAll(".version-entry-time")].map((node) => node.textContent),
    currentBadge: [...document.querySelectorAll(".version-entry")]
      .find((node) => node.querySelector(".version-entry-head strong")?.textContent === "v0.9.87")

      ?.querySelector(".version-entry-badge")?.textContent,
    summaries: [...document.querySelectorAll(".version-entry-summary")].map((node) => node.textContent),
    itemsText: document.querySelector(".version-entry")?.textContent || "",
  }));
  assert.ok(popover.current.includes(`当前版本 v${curVer}`) && popover.current.includes("本地安装版"), JSON.stringify(popover.current));
  assert.deepEqual(popover.entries.slice(0, 4), ["v0.9.87", "v0.9.86", "v0.9.85", "v0.9.84"]);

  assert.equal(popover.currentBadge, "当前");
  assert.ok(popover.times.length >= 4, "release times rendered for entries");
  for (const tm of popover.times.slice(0, 6)) {
    assert.ok(timeRe.test(tm), `release time exact to hour & minute: ${tm}`);
  }
  assert.ok(popover.summaries[0].includes("超级工作台") && popover.summaries[0].includes("维护") && popover.itemsText.includes("Orca") && popover.itemsText.includes("Mira"), "current version update content shown at top");
  assert.ok(popover.summaries[1].includes("迁移公告") && popover.summaries[1].includes("维护模式") && popover.summaries[1].includes("超级工作台"), "previous version summary shifted cleanly");
  assert.ok(popover.summaries[4].includes("联动") && popover.summaries[5].includes("滑杆") && popover.summaries[6].includes("默认展开") && popover.summaries[7].includes("纯净模式"), "previous version summaries shifted cleanly");

  if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/version-popover-time-1280.png` });

  // 原有弹窗交互回归：关闭按钮、再次打开 Escape、点击外部关闭
  await page.click("#version-popover-close");
  await page.waitForFunction(() => document.querySelector("#version-popover")?.hidden, undefined, { timeout: 5000 });
  await page.click("#header-version");
  await page.waitForFunction(() => !document.querySelector("#version-popover")?.hidden, undefined, { timeout: 5000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector("#version-popover")?.hidden, undefined, { timeout: 5000 });
  await page.click("#header-version");
  await page.click("#bot-summary");
  await page.waitForFunction(() => document.querySelector("#version-popover")?.hidden, undefined, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.querySelector("#version-update-dot")?.hidden), true, "dot stays cleared after closing popover");

  // 3) 重开面板已读状态保持（不再显示小红点，也不出现横幅）
  const savedStorage = await page.evaluate(() => ({ ...window.testState.storage }));
  assert.equal(savedStorage[seenKey].version, curVer);
  await mount(page, baseHtml, snapshot, savedStorage);
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.last-seen-version.v1"]?.version === "0.9.87" && document.querySelector("#bot-summary")?.textContent, undefined, { timeout: 5000 });

  const afterReload = await page.evaluate(() => ({
    dotHidden: document.querySelector("#version-update-dot")?.hidden,
    banner: Boolean(document.querySelector("#version-notice")),
    pill: document.querySelector("#header-version")?.textContent,
  }));
  assert.deepEqual(afterReload, { dotHidden: true, banner: false, pill: `v${curVer}` });

  // 4) 首次安装不误报小红点，并记录当前已读版本
  await mount(page, baseHtml, snapshot, {});
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.last-seen-version.v1"]?.version === "0.9.87", undefined, { timeout: 5000 });

  const firstInstall = await page.evaluate(() => ({
    dotHidden: document.querySelector("#version-update-dot")?.hidden,
    banner: Boolean(document.querySelector("#version-notice")),
    seen: window.testState.storage["assistant-model-batch.last-seen-version.v1"]?.version,
    settingsTime: document.querySelector("#settings-version-time")?.textContent || "",
  }));
  assert.equal(firstInstall.dotHidden, true);
  assert.equal(firstInstall.banner, false);
  assert.equal(firstInstall.seen, curVer);
  assert.ok(/^\d{2}-\d{2} \d{2}:\d{2}$/.test(firstInstall.settingsTime), `settings release time MM-DD HH:mm: ${firstInstall.settingsTime}`);

  // 5) 存储里记录的是旧版本时显示小红点，打开说明即清除（无需点关闭按钮）
  await mount(page, baseHtml, snapshot, { [seenKey]: { version: "0.9.15" } });
  await page.waitForFunction(() => document.querySelector("#version-update-dot")?.hidden === false, undefined, { timeout: 5000 });
  await page.click("#header-version");
  await page.waitForFunction(() => document.querySelector("#version-update-dot")?.hidden === true, undefined, { timeout: 5000 });

  // 6) 390px 手机宽度无溢出、标题与版本号紧凑、弹窗在视口内
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const mobile = await page.evaluate(() => {
    const pillNode = document.querySelector("#header-version");
    const title = document.querySelector(".pane-title-line strong");
    return {
      pageWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      pillRect: pillNode?.getBoundingClientRect().toJSON(),
      titleHeight: title?.getBoundingClientRect().height || 0,
      pillBorder: getComputedStyle(pillNode).borderTopWidth,
    };
  });
  assert.ok(mobile.pageWidth <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.pillRect.right <= mobile.innerWidth + 1, JSON.stringify(mobile));
  assert.ok(mobile.titleHeight <= 22, JSON.stringify(mobile));
  assert.equal(mobile.pillBorder, "0px");
  await page.evaluate(() => { if (document.querySelector("#version-popover")?.hidden !== false) document.querySelector("#header-version").click(); });
  await page.waitForFunction(() => !document.querySelector("#version-popover")?.hidden, undefined, { timeout: 5000 });
  const mobilePopover = await page.evaluate(() => {
    const rect = document.querySelector("#version-popover").getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, width: window.innerWidth };
  });
  assert.ok(mobilePopover.left >= 0 && mobilePopover.right <= mobilePopover.width + 1 && mobilePopover.top >= 30,
    JSON.stringify(mobilePopover));
  if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/version-popover-time-390.png` });
  console.log("version info browser test passed");
}
