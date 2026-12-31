import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import path from "node:path";

const STORAGE_KEY = "assistant-model-batch.session-range-hours.v1";

async function mount(page, initialStorage = {}, { width = 1280, height = 900 } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const mock = `
    const now = Date.now();
    const MIN = 60 * 1000;
    const HOUR = 60 * MIN;
    window.testState = {
      storage: ${JSON.stringify(initialStorage)},
      watchCallbacks: [],
      calls: [],
      applyArgs: null,
      sessions: [
        { sessionKey: "s-5m", botId: "ui-test", model: "legacy-model", title: "5分钟前", updatedAt: now - 5 * MIN, lastActivityAt: now - 5 * MIN, status: "done" },
        { sessionKey: "s-10m", botId: "ui-test", model: "legacy-model", title: "10分钟前", updatedAt: now - 10 * MIN, lastActivityAt: now - 10 * MIN, status: "done" },
        { sessionKey: "s-25m", botId: "ui-test", model: "legacy-model", title: "25分钟前", updatedAt: now - 25 * MIN, lastActivityAt: now - 25 * MIN, status: "done" },
        { sessionKey: "s-45m", botId: "ui-test", model: "legacy-model", title: "45分钟前", updatedAt: now - 45 * MIN, lastActivityAt: now - 45 * MIN, status: "done" },
        { sessionKey: "s-3h", botId: "ui-test", model: "legacy-model", title: "3小时前", updatedAt: now - 3 * HOUR, lastActivityAt: now - 3 * HOUR, status: "done" },
        { sessionKey: "s-20h", botId: "ui-test", model: "legacy-model", title: "20小时前", updatedAt: now - 20 * HOUR, lastActivityAt: now - 20 * HOUR, status: "done" },
        { sessionKey: "s-26h", botId: "ui-test", model: "legacy-model", title: "26小时前", updatedAt: now - 26 * HOUR, lastActivityAt: now - 26 * HOUR, status: "done" },
      ],
    };
    window.space = {
      me: async () => ({ role: "owner", id: "usr_test", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = value; return true; },
        watch: (cb) => { window.testState.watchCallbacks.push(cb); },
      },
      ui: { title: () => {}, toast: () => {}, openSession: async () => {} },
      sessions: {
        watch: () => {},
        list: async () => ({ sessions: [] }),
      },
      service: { call: async (service, tool, args) => {
        window.testState.calls.push({ service, tool, args });
        if (tool === "get_attention") return { ok: true, items: [] };
        if (tool === "get_session_items") return { ok: true, items: {} };
        if (tool === "get_inbox_board") return { ok: false, code: "unsupported" };
        if (tool === "apply_batch") {
          window.testState.applyArgs = args;
          const changed = new Set((args.sessionUpdates || []).map((s) => s.sessionKey));
          const targetModel = args.updates?.find((u) => u.id === "ui-test")?.model || "test-model-1";
          for (const s of window.testState.sessions) {
            if (changed.has(s.sessionKey)) s.model = targetModel;
          }
          return {
            ok: true,
            applied: args.updates?.length || 0,
            results: (args.updates || []).map((u) => ({ id: u.id, ok: true, model: u.model })),
            sessionApplied: changed.size,
            sessionSkipped: 0,
            sessionsFailed: 0,
            sessionResults: [...changed].map((sessionKey) => ({ sessionKey, ok: true, model: targetModel })),
            notes: [],
          };
        }
        return {
          ok: true, canEdit: true, snapshotId: "slider-snap", pluginVersion: "0.9.79", pluginMode: "local",
          assistants: [
            { id: "ui-test", name: "测试助手", agent: "codex", model: "test-model-0", effort: "high", runnable: true, credit: "account" },
          ],
          agents: [{ id: "codex", label: "Codex" }],
          optionsByAgent: {
            codex: {
              models: [0, 1, 2].map((i) => ({ id: "test-model-" + i, label: "模型 " + i })),
              effort: [{ id: "high", label: "high" }],
              effortByModel: {},
            },
          },
          sessions: structuredClone(window.testState.sessions),
          sessionsWithoutTime: 0,
          supersededSessionKeys: [],
        };
      } },
    };
  `;
  const injected = html.replace("<script>", `<script>${mock}</script><script>`);
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: 1, mobile: width < 600,
  });
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html: injected,
  });
  await page.waitForFunction(() => window.testState && !document.querySelector("#session-range").disabled, undefined, { timeout: 8000 });
  await page.click("#edit-mode-toggle");
  await page.waitForSelector('[data-bot-id="ui-test"] .bot-switch');
}

async function setSlider(page, value) {
  await page.evaluate((v) => {
    const el = document.querySelector("#session-range");
    el.value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function openSettingsAndSelectModel(page) {
  await page.click("#select-all");
  await page.click("#model-trigger");
  await page.evaluate(() => {
    [...document.querySelectorAll("#model-menu .model-option")]
      .find((item) => item.textContent.includes("test-model-1"))
      ?.click();
  });
  await page.click("#sync-settings-toggle");
  await page.waitForFunction(() => !document.querySelector("#sync-settings-overlay").hidden);
}

async function pressKey(page, key, code, vk) {
  await page.cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk });
  await page.cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
}

async function sliderSnapshot(page) {
  return page.evaluate(() => {
    const range = document.querySelector("#session-range");
    const block = document.querySelector(".session-range-block");
    const label = document.querySelector("#session-sync-label");
    const keys = [...document.querySelectorAll("#session-sync-list .session-row .session-meta")]
      .map((el) => el.textContent.match(/s-\d+[mh]/)?.[0] || el.textContent);
    return {
      tag: range.tagName,
      type: range.type,
      min: range.min,
      max: range.max,
      step: range.step,
      value: Number(range.value),
      ariaValueText: range.getAttribute("aria-valuetext"),
      valueText: document.querySelector("#session-range-value").textContent,
      labelText: label.querySelector("span").textContent,
      labelTitle: label.getAttribute("title"),
      countText: document.querySelector("#session-sync-count").textContent,
      candidateKeys: keys,
      stored: window.testState.storage["assistant-model-batch.session-range-hours.v1"] || null,
      applyArgs: window.testState.applyArgs,
    };
  });
}

export async function runSessionSyncSliderBrowserTest(page, { screenshotDir = "" } = {}) {
  await mount(page, {});
  await openSettingsAndSelectModel(page);

  let snap = await sliderSnapshot(page);
  assert.equal(snap.tag, "INPUT");
  assert.equal(snap.type, "range");
  assert.equal(snap.min, "0.1");
  assert.equal(snap.max, "24");
  assert.equal(snap.step, "0.1");
  assert.equal(snap.value, 0.5, "未保存配置时默认 0.5 小时");
  assert.equal(snap.valueText, "0.5 小时（30 分钟）");
  assert.equal(snap.ariaValueText, "0.5 小时（30 分钟）");
  assert.equal(snap.labelText, "同步更新近期活跃会话模型");
  assert.ok(snap.labelTitle.includes("0.5 小时"), `动态提示含当前范围：${snap.labelTitle}`);
  assert.equal(snap.stored, null, "仅加载默认值时不写存储覆盖用户配置");
  assert.deepEqual(snap.candidateKeys, ["s-5m", "s-10m", "s-25m"]);

  await page.evaluate(() => document.querySelector("#session-range").focus());
  await pressKey(page, "ArrowLeft", "ArrowLeft", 37);
  await page.waitForFunction(() => Number(document.querySelector("#session-range").value) === 0.4);
  snap = await sliderSnapshot(page);
  assert.equal(snap.valueText, "0.4 小时（24 分钟）");
  assert.deepEqual(snap.candidateKeys, ["s-5m", "s-10m"], "键盘调小后候选窗口立即收窄");

  await pressKey(page, "Home", "Home", 36);
  await page.waitForFunction(() => Number(document.querySelector("#session-range").value) === 0.1);
  await pressKey(page, "ArrowLeft", "ArrowLeft", 37);
  snap = await sliderSnapshot(page);
  assert.equal(snap.value, 0.1, "低于下限 0.1 被钳制");
  assert.equal(snap.valueText, "0.1 小时（6 分钟）");
  assert.deepEqual(snap.candidateKeys, ["s-5m"]);

  await pressKey(page, "End", "End", 35);
  await page.waitForFunction(() => Number(document.querySelector("#session-range").value) === 24);
  snap = await sliderSnapshot(page);
  assert.equal(snap.valueText, "24 小时");
  assert.deepEqual(snap.candidateKeys, ["s-5m", "s-10m", "s-25m", "s-45m", "s-3h", "s-20h"], "24 小时窗口覆盖 20h 会话且排除 26h 会话");

  await setSlider(page, 4);
  await page.waitForFunction(() => window.testState.storage["assistant-model-batch.session-range-hours.v1"]?.hours === 4);
  snap = await sliderSnapshot(page);
  assert.equal(snap.value, 4);
  assert.equal(snap.valueText, "4 小时");
  assert.deepEqual(snap.candidateKeys, ["s-5m", "s-10m", "s-25m", "s-45m", "s-3h"]);

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "session-sync-slider-desktop.png") });
  }

  await page.click("#sync-settings-close");
  await page.waitForFunction(() => document.querySelector("#sync-settings-overlay").hidden);
  await page.click("#apply");
  await page.waitForFunction(() => window.testState.applyArgs !== null, undefined, { timeout: 8000 });
  const applied = await sliderSnapshot(page);
  assert.equal(applied.applyArgs.sessionRangeHours, 4, "apply_batch 传入滑杆小时数");
  assert.deepEqual(
    applied.applyArgs.sessionUpdates.map((s) => s.sessionKey),
    ["s-5m", "s-10m", "s-25m", "s-45m", "s-3h"],
    "实际同步的会话与滑杆 4 小时窗口完全一致",
  );

  const savedStorage = await page.evaluate(() => JSON.parse(JSON.stringify(window.testState.storage)));
  await mount(page, savedStorage);
  await page.click("#select-all");
  await page.click("#sync-settings-toggle");
  await page.waitForFunction(() => !document.querySelector("#sync-settings-overlay").hidden);
  snap = await sliderSnapshot(page);
  assert.equal(snap.value, 4, "重新打开页面后保留已保存的 4 小时设置");
  assert.equal(snap.valueText, "4 小时");

  const boundsCases = [
    [{ [STORAGE_KEY]: { version: 1, hours: 2.5 } }, 2.5, "2.5 小时（150 分钟）"],
    [{ [STORAGE_KEY]: { version: 1, hours: 0 } }, 0.1, "0.1 小时（6 分钟）"],
    [{ [STORAGE_KEY]: { version: 1, hours: -3 } }, 0.1, "0.1 小时（6 分钟）"],
    [{ [STORAGE_KEY]: { version: 1, hours: 99 } }, 24, "24 小时"],
    [{ [STORAGE_KEY]: { version: 1, hours: "abc" } }, 0.5, "0.5 小时（30 分钟）"],
    [{ [STORAGE_KEY]: { version: 1, hours: null } }, 0.5, "0.5 小时（30 分钟）"],
    [{ [STORAGE_KEY]: { version: 1, sessionRange: "1h" } }, 1, "1 小时"],
    [{ [STORAGE_KEY]: { version: 1, sessionRange: "30m" } }, 0.5, "0.5 小时（30 分钟）"],
    [{ [STORAGE_KEY]: { version: 1, sessionRange: "10m" } }, 0.2, "0.2 小时（12 分钟）"],
    [{ [STORAGE_KEY]: 7 }, 7, "7 小时"],
  ];
  for (const [initial, expected, expectedText] of boundsCases) {
    await mount(page, initial);
    const s = await sliderSnapshot(page);
    assert.equal(s.value, expected, `存储 ${JSON.stringify(initial)} 应解析为 ${expected}`);
    assert.equal(s.valueText, expectedText);
    const rawStored = s.stored ? s.stored.hours : undefined;
    if (expectedText === "2.5 小时（150 分钟）") {
      assert.equal(rawStored, 2.5, "合法已保存设置不被默认 0.5 覆盖");
    }
  }

  await mount(page, { [STORAGE_KEY]: { version: 1, hours: 1 } });
  await page.evaluate((key) => {
    window.testState.storage[key] = { version: 1, hours: 6.5 };
    for (const cb of window.testState.watchCallbacks) cb();
  }, STORAGE_KEY);
  await page.waitForFunction(() => Number(document.querySelector("#session-range").value) === 6.5, undefined, { timeout: 3000 });

  for (const width of [360, 320]) {
    await mount(page, {}, { width, height: 800 });
    await page.click("#sync-settings-toggle");
    await page.waitForFunction(() => !document.querySelector("#sync-settings-overlay").hidden);
    await page.evaluate(() => document.querySelector("#session-range").focus());
    await pressKey(page, "ArrowRight", "ArrowRight", 39);
    const layout = await page.evaluate(() => {
      const overlay = document.querySelector("#sync-settings-overlay");
      const sheet = overlay.querySelector(".sync-settings-sheet");
      const block = overlay.querySelector(".session-range-block");
      const slider = document.querySelector("#session-range");
      const valueBadge = document.querySelector("#session-range-value");
      const body = overlay.querySelector(".sync-settings-body");
      const sheetRect = sheet.getBoundingClientRect();
      const blockRect = block.getBoundingClientRect();
      const sliderRect = slider.getBoundingClientRect();
      const badgeRect = valueBadge.getBoundingClientRect();
      const outlineStyle = getComputedStyle(slider).outlineStyle;
      const outlineWidth = getComputedStyle(slider).outlineWidth;
      return {
        sheetLeft: sheetRect.left, sheetRight: sheetRect.right, viewport: window.innerWidth,
        blockLeft: blockRect.left, blockRight: blockRect.right,
        sliderWidth: sliderRect.width, sliderLeft: sliderRect.left, sliderRight: sliderRect.right,
        badgeLeft: badgeRect.left, badgeRight: badgeRect.right,
        bodyOverflowX: body.scrollWidth - body.clientWidth,
        outlineStyle, outlineWidth,
      };
    });
    assert.ok(layout.sheetLeft >= -1 && layout.sheetRight <= width + 1, `${width}px 设置弹窗不超出屏幕`);
    assert.ok(layout.blockLeft >= layout.sheetLeft && layout.blockRight <= layout.sheetRight + 1);
    assert.ok(layout.sliderLeft >= layout.blockLeft - 1 && layout.sliderRight <= layout.blockRight + 1);
    assert.ok(layout.sliderWidth >= 180, `${width}px 下滑杆仍有足够宽度`);
    assert.ok(layout.badgeRight <= layout.blockRight + 1);
    assert.ok(layout.bodyOverflowX <= 1, `${width}px 下设置内容无横向溢出: ${layout.bodyOverflowX}`);
    assert.notEqual(layout.outlineStyle, "none", "键盘聚焦滑杆有可见焦点框");
    if (width === 360 && screenshotDir) {
      await mkdir(screenshotDir, { recursive: true });
      await page.screenshot({ path: path.join(screenshotDir, "session-sync-slider-mobile-360.png") });
    }
  }

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
}
