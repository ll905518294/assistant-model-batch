import { withTaskSpace } from "./ego-task-space.mjs";

const TEST_SPACE = "assistant-model-batch-ui-" + Date.now();
const CASES = [
  ["ui-run-actions.browser.mjs", "runActionsBrowserTest"],
  ["ui-flow-view.browser.mjs", "runFlowViewBrowserTest"],
  ["ui-refresh-cache.browser.mjs", "runRefreshCacheBrowserTest"],
  ["ui-run-status-sync.browser.mjs", "runRunStatusSyncBrowserTest"],
  ["ui-version-info.browser.mjs", "runVersionInfoBrowserTest"],
  ["ui-flow-motion.browser.mjs", "runFlowMotionBrowserTest"],
  ["ui-plane-linkage.browser.mjs", "runPlaneLinkageBrowserTest"],
  ["ui-layout-look.browser.mjs", "runLayoutLookBrowserTest"],
  ["ui-workbench.browser.mjs", "runWorkbenchBrowserTest"],
  ["ui-inbox-workbench.browser.mjs", "runInboxWorkbenchBrowserTest"],
  ["ui-session-tools.browser.mjs", "runSessionToolsBrowserTest"],
  ["ui-merge-status.browser.mjs", "runMergeStatusBrowserTest"],
  ["ui-poll-resilience.browser.mjs", "runPollResilienceBrowserTest"],
  ["ui-density-modes.browser.mjs", "runDensityModesBrowserTest"],
  ["ui-topic-nav.browser.mjs", "runTopicNavBrowserTest"],
  ["ui-error-summary.browser.mjs", "runErrorSummaryBrowserTest"],
  ["ui-ack-pinned.browser.mjs", "runAckPinnedBrowserTest"],
  ["ui-card-zones.browser.mjs", "runCardZonesBrowserTest"],
  ["ui-pure-mode.browser.mjs", "runPureModeBrowserTest"],
  ["ui-quality-races.browser.mjs", "runQualityRacesBrowserTest"],
  ["ui-tag-placement.browser.mjs", "runTagPlacementBrowserTest"],
  ["ui-status-label-right.browser.mjs", "runStatusLabelRightBrowserTest"],
  ["ui-width-stability.browser.mjs", "runWidthStabilityBrowserTest"],
  ["ui-bottom-toast.browser.mjs", "runBottomToastBrowserTest"],
  ["ui-pending-filter.browser.mjs", "runPendingFilterBrowserTest"],
  ["ui-item-bar-route.browser.mjs", "runItemBarRouteBrowserTest"],
  ["ui-reply-and-expand.browser.mjs", "runReplyAndExpandBrowserTest"],
  ["ui-unbound-sessions.browser.mjs", "runUnboundSessionsBrowserTest"],
  ["ui-boost-cards.browser.mjs", "runBoostCardsBrowserTest"],
  ["ui-attention-brief.browser.mjs", "runAttentionBriefBrowserTest"],
  ["ui-defect-regressions.browser.mjs", "runDefectRegressionsBrowserTest"],
  ["ui-session-sync-slider.browser.mjs", "runSessionSyncSliderBrowserTest"],
  ["ui-reply-row-expand.browser.mjs", "runReplyRowExpandBrowserTest"],
  ["ui-v2-promo-banner.browser.mjs", "runV2PromoBannerBrowserTest"],
];

async function runCase(page, file, fn) {
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page.goto("about:blank");
  const mod = await import(new URL(file, import.meta.url).href);
  await mod[fn](page);
  console.log(`${file} passed`);
}

await withTaskSpace(TEST_SPACE, async (task) => {
  const page = task.page("p1");
  for (const [file, fn] of CASES) {
    await runCase(page, file, fn);
  }
});
