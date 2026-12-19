// End-to-end Playwright verification of STEM PhD Atlas 2027 Explorer UI v5 Overhaul.
// Usage: NODE_PATH=$(npm root -g) PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright node tests/explorer_v5_check.cjs <path-to-Atlas.html>
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright");

async function open(browser, opts, errors, requests) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  await ctx.route("**/*", (route) => {
    const u = route.request().url();
    if (/^(file|blob|data):/.test(u)) return route.continue();
    requests.push(u);
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page };
}

async function ready(page) {
  await page.waitForFunction(() => window.ATLAS_READY === true, null, { timeout: 20000 });
}

async function waitRailReady(page) {
  await page.waitForSelector("#reqsPanel button[data-req]", { state: "attached", timeout: 10000 });
}

async function openSec(page, id) {
  const b = page.locator(id);
  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
}

async function waitDownload(page, triggerFn) {
  const [dl] = await Promise.all([page.waitForEvent("download"), triggerFn()]);
  return { name: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), "utf8") };
}

async function summaryCount(page) {
  const txt = await page.locator("#summary b").first().innerText();
  return parseInt(txt.replace(/,/g, ""), 10);
}

async function waitToast(page, rx) {
  await page.waitForFunction((pattern) => {
    const t = document.getElementById("toast");
    if (!t || t.hidden) return false;
    return !pattern || new RegExp(pattern, "i").test(t.textContent || "");
  }, rx ? rx.source : "", { timeout: 5000 });
  return (await page.locator("#toast").innerText()).trim();
}

(async () => {
  if (!process.argv[2]) {
    console.error("Usage: node tests/explorer_v5_check.cjs <path-to-Atlas.html>");
    process.exit(1);
  }
  const file = pathToFileURL(path.resolve(process.argv[2])).href;
  const errors = [];
  const requests = [];
  const results = {};
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-v5-"));
  const browser = await chromium.launch();

  try {
    // 0. Probe real representative programs & ground-truth counts from the built Atlas
    const probe = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
    await probe.page.goto(file, { waitUntil: "load" });
    await ready(probe.page);
    const sample = await probe.page.evaluate(() => {
      const progs = window.atlasTest.programs;
      const now = new Date();
      const todayIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
      const feeIsZero = (p) => p.f.app_fee.code.startsWith("0");
      const isPaid = (p) => /^\d+(?:\.\d+)?\s+[A-Z]{3}\b/.test(p.f.app_fee.code) && !feeIsZero(p) && p.inr > 0 && p.usd > 0;
      const isBachelorOk = (p) => p.f.entry_route.code === "Direct from bachelor's" || p.f.entry_route.code === "Either";
      const isSupNotReq = (p) => p.f.supervisor.code === "Not required";

      const byUni = {};
      for (const p of progs) {
        if (!byUni[p.uni]) byUni[p.uni] = [];
        byUni[p.uni].push(p);
      }

      const freeCount = progs.filter(feeIsZero).length;
      const feeLe50Count = progs.filter((p) => feeIsZero(p) || (p.usd !== null && p.usd !== undefined && p.usd <= 50)).length;
      const bachelorCount = progs.filter(isBachelorOk).length;
      const supNotReqCount = progs.filter(isSupNotReq).length;
      const combinedReqCount = progs.filter((p) =>
        (feeIsZero(p) || (p.usd !== null && p.usd !== undefined && p.usd <= 50))
        && isBachelorOk(p)
        && isSupNotReq(p)
      ).length;
      const japanCount = progs.filter((p) => p.country === "Japan").length;

      // Pick a paid program with upcoming deadline & multi-program uni if possible
      const paidUpcoming = progs.find((p) => isPaid(p) && isDate(p.f.deadline.code) && p.f.deadline.code >= todayIso && byUni[p.uni].length <= 25)
        || progs.find((p) => isPaid(p) && byUni[p.uni].length <= 25)
        || progs.find(isPaid);
      const paid2 = progs.find((p) => isPaid(p) && p.id !== paidUpcoming.id && isDate(p.f.deadline.code) && p.f.deadline.code >= todayIso)
        || progs.find((p) => isPaid(p) && p.id !== paidUpcoming.id);
      const datedUpcoming = progs.find((p) => isDate(p.f.deadline.code) && p.f.deadline.code >= todayIso && p.id !== paidUpcoming.id && (!paid2 || p.id !== paid2.id));
      const multiUniProg = progs.find((p) => byUni[p.uni].length >= 3 && byUni[p.uni].length <= 20)
        || progs.find((p) => byUni[p.uni].length >= 2);
      const hideableOther = progs.find((p) => p.id !== paidUpcoming.id && (!paid2 || p.id !== paid2.id) && (!datedUpcoming || p.id !== datedUpcoming.id));

      const pack = (p) => p ? {
        id: p.id,
        label: p.label,
        title: p.title,
        uName: p.u.n,
        uni: p.uni,
        fname: p.fname,
        page: p.page,
        feeCode: p.f.app_fee.code,
        inr: p.inr,
        usd: p.usd,
        deadline: p.f.deadline.code,
        sibCount: byUni[p.uni].length - 1
      } : null;

      return {
        total: progs.length,
        freeCount,
        feeLe50Count,
        bachelorCount,
        supNotReqCount,
        combinedReqCount,
        japanCount,
        paid1: pack(paidUpcoming),
        paid2: pack(paid2),
        datedUpcoming: pack(datedUpcoming),
        multiUniProg: pack(multiUniProg),
        hideableOther: pack(hideableOther)
      };
    });
    await probe.ctx.close();

    assert.ok(sample.total > 0, "Atlas loaded programs");
    assert.ok(sample.paid1 && sample.paid2, "Found two paid programs");
    assert.ok(sample.datedUpcoming, "Found upcoming dated program");
    assert.ok(sample.multiUniProg && sample.multiUniProg.sibCount >= 1, "Found multi-program university");

    // 1–5. Situation presets, Requirements rail, Region quick search, #qClear, 4-mode view switcher
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await waitRailReady(page);

      // --- 1. Situation 1-click presets ---
      assert.strictEqual(await page.locator('#sitBody button[aria-pressed="true"]').count(), 0,
        "Initial load has 0 pressed Situation buttons");
      const presetBtns = page.locator("#sitBody .preset-btn");
      const presetCount = await presetBtns.count();
      assert.ok(presetCount >= 2, `Expected >= 2 Situation presets, got ${presetCount}`);

      await presetBtns.nth(0).click();
      await waitToast(page, /Applied preset/i);
      assert.strictEqual(await page.locator('#sitBody button[aria-pressed="true"]').count(), 7,
        "1-click preset populates all 7 Situation answers");
      assert.ok((await page.locator("#sitCount").innerText()).includes("7/7"), "sitCount reflects 7/7");
      assert.ok(await page.locator("#summary .fitbar").isVisible(), "Fit bar appears after preset");
      assert.strictEqual(await page.locator("#summary .fc").count(), 3, "Fit counts (match/check/obstacle) rendered");

      await presetBtns.nth(1).click();
      assert.strictEqual(await page.locator('#sitBody button[aria-pressed="true"]').count(), 7,
        "Second preset keeps 7 answers populated");
      assert.ok(await page.locator("#sitBody .scores input").count() >= 2,
        "Master's · Tests preset reveals TOEFL/IELTS score inputs");

      await page.locator("#sitBody .sit-foot button").click();
      assert.strictEqual(await page.locator('#sitBody button[aria-pressed="true"]').count(), 0,
        "Reset answers restores 0 pressed Situation buttons");
      results.presets = { status: "passed", presetCount };

      // --- 2. Requirements rail section (#pop-reqs) ---
      assert.strictEqual(await page.locator("#reqsBtn").getAttribute("aria-expanded"), "false",
        "#pop-reqs starts collapsed by default");
      await openSec(page, "#reqsBtn");
      assert.strictEqual(await page.locator("#reqsBtn").getAttribute("aria-expanded"), "true", "#reqsBtn opened");
      assert.strictEqual(await page.locator("#reqsPanel").isVisible(), true, "#reqsPanel visible");

      // Max fee: Free only (fee:0)
      await page.locator('#reqsPanel button[data-req="fee:0"]').click();
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="fee:0"]').getAttribute("aria-pressed"), "true");
      assert.ok(await page.locator('#activeChips button[data-chip="req:maxFee"]').isVisible(), "req:maxFee chip shown for fee:0");
      assert.strictEqual(await summaryCount(page), sample.freeCount, "fee:0 summary matches exact free count");
      const allFreeCards = await page.evaluate(() => {
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p]));
        const pids = [...document.querySelectorAll(".card[data-pid]")].map(c => c.getAttribute("data-pid"));
        return pids.length > 0 && pids.every(id => byId[id].f.app_fee.code.startsWith("0"));
      });
      assert.strictEqual(allFreeCards, true, "All visible cards under fee:0 have 0 fee");

      // Max fee: <= $50 (fee:50)
      await page.locator('#reqsPanel button[data-req="fee:50"]').click();
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="fee:50"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="fee:0"]').getAttribute("aria-pressed"), "false");
      assert.ok(await page.locator('#activeChips button[data-chip="req:maxFee"]').isVisible(), "req:maxFee chip shown for fee:50");
      assert.strictEqual(await summaryCount(page), sample.feeLe50Count, "fee:50 summary matches exact <= $50 count");

      // Entry route: bachelor
      await page.locator('#reqsPanel button[data-req="entry:bachelor"]').click();
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="entry:bachelor"]').getAttribute("aria-pressed"), "true");
      assert.ok(await page.locator('#activeChips button[data-chip="req:entry"]').isVisible(), "req:entry chip shown");

      // Supervisor: Not required
      await page.locator('#reqsPanel button[data-req="sup:Not required"]').click();
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="sup:Not required"]').getAttribute("aria-pressed"), "true");
      assert.ok(await page.locator('#activeChips button[data-chip="req:sup"]').isVisible(), "req:sup chip shown");
      assert.strictEqual(await summaryCount(page), sample.combinedReqCount,
        "Combined fee:50 + entry:bachelor + sup:Not required matches exact count");

      const allCombinedValid = await page.evaluate(() => {
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p]));
        const pids = [...document.querySelectorAll(".card[data-pid]")].map(c => c.getAttribute("data-pid"));
        return pids.length > 0 && pids.every(id => {
          const p = byId[id];
          const feeOk = p.f.app_fee.code.startsWith("0") || (p.usd !== null && p.usd !== undefined && p.usd <= 50);
          const entryOk = p.f.entry_route.code === "Direct from bachelor's" || p.f.entry_route.code === "Either";
          const supOk = p.f.supervisor.code === "Not required";
          return feeOk && entryOk && supOk;
        });
      });
      assert.strictEqual(allCombinedValid, true, "All visible cards satisfy all 3 Requirements filters");

      // Save search preserves req filters, #resetAllFilters clears them, reload + apply restores them
      await openSec(page, "#savedBtn");
      await page.fill("#saveSearchName", "V5 Reqs Combo");
      await page.locator("#saveSearchBtn").click();
      assert.strictEqual(await page.locator('#savedPanel .ss-item[data-saved="V5 Reqs Combo"]').count(), 1);

      await page.locator("#resetAllFilters").click();
      assert.strictEqual(await page.locator("#activeChips").isHidden(), true, "#resetAllFilters hides #activeChips");
      assert.strictEqual(await page.locator('#reqsPanel button[aria-pressed="true"]').count(), 0,
        "#resetAllFilters clears all req buttons");
      assert.strictEqual(await summaryCount(page), sample.total, "#resetAllFilters restores full count");

      await page.reload();
      await ready(page);
      await waitRailReady(page);
      await openSec(page, "#savedBtn");
      await openSec(page, "#reqsBtn");
      await page.locator('#savedPanel .ss-item[data-saved="V5 Reqs Combo"] .ss-apply').click();
      assert.ok(await page.locator('#activeChips button[data-chip="req:maxFee"]').isVisible(), "Saved search restored req:maxFee");
      assert.ok(await page.locator('#activeChips button[data-chip="req:entry"]').isVisible(), "Saved search restored req:entry");
      assert.ok(await page.locator('#activeChips button[data-chip="req:sup"]').isVisible(), "Saved search restored req:sup");
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="fee:50"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="entry:bachelor"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator('#reqsPanel button[data-req="sup:Not required"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await summaryCount(page), sample.combinedReqCount, "Saved search restored exact combined req count");
      await page.locator("#resetAllFilters").click();
      results.requirementsRail = { status: "passed", freeCount: sample.freeCount, feeLe50Count: sample.feeLe50Count, combinedReqCount: sample.combinedReqCount };

      // --- 3. Region country quick search (#regionSearch) ---
      await openSec(page, "#regionBtn");
      const regSearch = page.locator("#regionSearch");
      await regSearch.click();
      await page.keyboard.type("jap");
      const activeAfterJap = await page.evaluate(() => document.activeElement && document.activeElement.id);
      assert.strictEqual(activeAfterJap, "regionSearch", "#regionSearch retains focus while typing 'jap'");
      assert.strictEqual(await regSearch.inputValue(), "jap", "#regionSearch preserves full typed value 'jap'");
      assert.strictEqual(await page.locator('#regionPanel label[data-country="Japan"]').isVisible(), true,
        "Japan visible when filtering Region list by 'jap'");
      const visibleCountries = await page.locator("#regionPanel label[data-country]").evaluateAll(
        (els) => els.map((e) => e.getAttribute("data-country"))
      );
      assert.deepStrictEqual(visibleCountries, ["Japan"],
        `Region list filtered strictly to Japan, got: ${JSON.stringify(visibleCountries)}`);
      await regSearch.fill("");
      assert.ok((await page.locator("#regionPanel label[data-country]").count()) > 5, "Clearing #regionSearch restores countries");
      results.regionSearch = { status: "passed", filteredCountries: visibleCountries };

      // --- 4. Search clear button (#qClear) ---
      assert.strictEqual(await page.locator("#qClear").isHidden(), true, "#qClear hidden when #q is empty");
      await page.fill("#q", "waterloo");
      await page.waitForSelector("#qClear:not([hidden])", { timeout: 5000 });
      assert.strictEqual(await page.locator("#qClear").isVisible(), true, "#qClear visible when #q has text");
      const waterlooCnt = await summaryCount(page);
      assert.ok(waterlooCnt > 0 && waterlooCnt < sample.total, "Search filtered results");
      await page.locator("#qClear").click();
      assert.strictEqual(await page.locator("#q").inputValue(), "", "#qClear clears #q");
      assert.strictEqual(await page.locator("#qClear").isHidden(), true, "#qClear hides after clearing");
      assert.strictEqual(await summaryCount(page), sample.total, "Clearing #q restores full count");
      results.qClear = { status: "passed" };

      // --- 5. 4-mode view switcher (#vUnis, #vInsights, #vTable, #vCards) ---
      // 5a. Universities view (#vUnis)
      await page.locator("#vUnis").click();
      assert.strictEqual(await page.locator("#vUnis").getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator("#vCards").getAttribute("aria-pressed"), "false");
      const uniCardCount = await page.locator(".uni-card").count();
      assert.ok(uniCardCount > 0, `Universities view rendered ${uniCardCount} .uni-card elements`);

      const firstUniCard = page.locator(".uni-card").first();
      const firstUniHead = firstUniCard.locator(".uni-head");
      if ((await firstUniHead.getAttribute("aria-expanded")) !== "true") {
        await firstUniHead.click();
      }
      assert.strictEqual(await firstUniHead.getAttribute("aria-expanded"), "true", "University card expanded");
      const firstUniProws = firstUniCard.locator(".uni-prow");
      assert.ok((await firstUniProws.count()) >= 1, "Expanding university reveals .uni-prow programs");
      const prowPid = await firstUniProws.first().getAttribute("data-pid");
      await firstUniProws.first().click();
      await page.waitForSelector("#detail[open]", { timeout: 5000 });
      assert.ok((await page.locator("#dTitle").innerText()).trim().length > 0, "Clicking .uni-prow opens #detail");
      await page.locator("#dClose").click();
      assert.strictEqual(await page.locator("#detail[open]").count(), 0);

      // 5b. Insights view (#vInsights)
      await page.locator("#vInsights").click();
      assert.strictEqual(await page.locator("#vInsights").getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator(".ins-kpis .ins-kpi").count(), 4, "Insights renders 4 KPIs");
      const monthBarCount = await page.locator(".mchart .mbar-col").count();
      assert.ok(monthBarCount > 0, `Insights renders ${monthBarCount} month bars in .mchart`);
      const barListCount = await page.locator(".bar-list").count();
      assert.ok(barListCount >= 2, `Insights renders >= 2 .bar-list widgets (countries & policies), got ${barListCount}`);
      assert.ok((await page.locator(".bar-list .bar-row").count()) >= 6, "Insights bar rows rendered");

      // Clicking a month bar sets req:month chip and returns to #vCards
      await page.locator(".mchart .mbar-col").first().click();
      assert.strictEqual(await page.locator("#vCards").getAttribute("aria-pressed"), "true",
        "Clicking month bar returns to #vCards");
      assert.strictEqual(await page.locator("#vInsights").getAttribute("aria-pressed"), "false");
      assert.ok(await page.locator('#activeChips button[data-chip="req:month"]').isVisible(),
        "Clicking month bar sets req:month chip");
      const monthFilteredCnt = await summaryCount(page);
      assert.ok(monthFilteredCnt > 0 && monthFilteredCnt < sample.total, "Month filter narrowed program list");
      assert.ok((await page.locator(".card").count()) > 0, "Cards rendered for filtered month");
      await page.locator('#activeChips button[data-chip="req:month"]').click();
      assert.strictEqual(await summaryCount(page), sample.total, "Clearing req:month restored full count");

      // 5c. Table view (#vTable) with sortable headers (.th-sort)
      await page.locator("#vTable").click();
      assert.strictEqual(await page.locator("#vTable").getAttribute("aria-pressed"), "true");
      assert.ok((await page.locator("table.grid .th-sort").count()) >= 4, "Sortable headers rendered in table");
      await page.locator("table.grid .th-sort", { hasText: "Fee" }).click();
      assert.strictEqual(await page.locator("#sort").inputValue(), "fee", "Clicking Fee .th-sort updates #sort to fee");
      assert.ok((await page.locator("table.grid .th-sort.on").innerText()).includes("Fee"), "Fee header marked active (.on)");
      await page.locator("table.grid .th-sort", { hasText: "Program" }).click();
      assert.strictEqual(await page.locator("#sort").inputValue(), "name", "Clicking Program .th-sort updates #sort to name");
      const tableRowNames = await page.locator("table.grid tbody tr td.prog b").evaluateAll(
        (els) => els.slice(0, 5).map((e) => e.textContent.trim().toLowerCase())
      );
      assert.ok(tableRowNames.length >= 2, "Table rows rendered after re-sort");
      await page.selectOption("#sort", "fit");
      await page.locator("#vCards").click();

      results.viewSwitcher = { status: "passed", uniCardCount, prowPid, monthBarCount, barListCount };
      await ctx.close();
    }

    // 6. Evidence Drawer upgrades: Prev/Next + [/], starred inline note + fee-st, Draft email + Copy toast, Siblings, Hide + Undo + hidden-pill + Restore all
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // 6a. Prev/Next navigation (#dNext, #dPrev, #dPos) and [ / ] keys
      const firstDet = page.locator(".card button[data-detail]").first();
      await firstDet.click();
      await page.waitForSelector("#detail[open]");
      assert.strictEqual(await page.locator("#dNav").isVisible(), true, "#dNav visible in Find tab");
      const pos1 = (await page.locator("#dPos").innerText()).trim();
      assert.ok(pos1.startsWith("1 / "), `Initial #dPos starts with '1 / ': ${pos1}`);
      assert.strictEqual(await page.locator("#dPrev").isDisabled(), true, "#dPrev disabled at index 0");
      assert.strictEqual(await page.locator("#dNext").isDisabled(), false, "#dNext enabled at index 0");
      const title1 = (await page.locator("#dTitle").innerText()).trim();

      await page.locator("#dNext").click();
      await page.waitForFunction(() => (document.getElementById("dPos")?.textContent || "").trim().startsWith("2 / "), null, { timeout: 5000 });
      const title2 = (await page.locator("#dTitle").innerText()).trim();
      assert.notStrictEqual(title2, title1, "#dNext advances to next program");
      assert.strictEqual(await page.locator("#dPrev").isDisabled(), false, "#dPrev enabled at index 1");

      await page.locator("#dPrev").click();
      await page.waitForFunction(() => (document.getElementById("dPos")?.textContent || "").trim().startsWith("1 / "), null, { timeout: 5000 });
      assert.strictEqual((await page.locator("#dTitle").innerText()).trim(), title1, "#dPrev returns to first program");

      // Keyboard ] and [
      await page.keyboard.press("]");
      await page.waitForFunction(() => (document.getElementById("dPos")?.textContent || "").trim().startsWith("2 / "), null, { timeout: 5000 });
      assert.strictEqual((await page.locator("#dTitle").innerText()).trim(), title2, "']' key steps to next program");

      await page.keyboard.press("[");
      await page.waitForFunction(() => (document.getElementById("dPos")?.textContent || "").trim().startsWith("1 / "), null, { timeout: 5000 });
      assert.strictEqual((await page.locator("#dTitle").innerText()).trim(), title1, "'[' key steps to previous program");

      await page.locator("#dClose").click();

      // 6b. Starred program inline note (.d-plan-box input) + fee-st on paid program + Draft email + Copy toast
      await page.fill("#q", sample.paid1.label);
      await page.waitForSelector(`.card[data-pid="${sample.paid1.id}"]`, { timeout: 5000 });
      await page.locator(`.card[data-pid="${sample.paid1.id}"] button[data-detail]`).click();
      await page.waitForSelector("#detail[open]");

      assert.strictEqual(await page.locator(".d-plan-box").count(), 0, ".d-plan-box hidden before starring");
      await page.locator("#dActions button", { hasText: "Add to My plan" }).click();
      await page.waitForSelector(".d-plan-box input", { timeout: 5000 });
      await page.locator(".d-plan-box input").fill("Check Prof. Chen's lab funding");

      const drawerFeeBtn = page.locator(".d-plan-box .fee-st");
      assert.strictEqual(await drawerFeeBtn.isVisible(), true, ".fee-st visible in drawer for starred paid program");
      assert.strictEqual((await drawerFeeBtn.innerText()).trim(), "Fee: Pending");
      await drawerFeeBtn.click();
      assert.strictEqual((await drawerFeeBtn.innerText()).trim(), "Fee: Waived");
      await drawerFeeBtn.click();
      assert.strictEqual((await drawerFeeBtn.innerText()).trim(), "Fee: Paid");
      await drawerFeeBtn.click();
      assert.strictEqual((await drawerFeeBtn.innerText()).trim(), "Fee: Pending");

      // Draft email + Copy email + Copy summary
      await page.locator("#dActions button", { hasText: "Draft email" }).click();
      await page.waitForSelector(".d-email textarea", { timeout: 5000 });
      const emailVal = await page.locator(".d-email textarea").inputValue();
      assert.ok(emailVal.includes("Subject:") && emailVal.includes(sample.paid1.uName) && emailVal.includes(sample.paid1.page),
        "Draft email textarea contains Subject, university name, and official page URL");

      await page.locator(".d-email button", { hasText: "Copy email" }).click();
      const emailToast = await waitToast(page, /Email draft copied/i);
      assert.ok(/Email draft copied/i.test(emailToast), `Copy email triggered toast: ${emailToast}`);

      await page.locator("#dActions button", { hasText: /^Copy$/ }).click();
      const copyToast = await waitToast(page, /Copied program summary/i);
      assert.ok(/Copied program summary/i.test(copyToast), `Copy triggered toast: ${copyToast}`);

      // Verify inline note persisted in localStorage
      const savedNote = await page.evaluate((pid) => {
        const m = JSON.parse(localStorage.getItem("atlas2-plan-meta") || "{}");
        return m[pid] && m[pid].note;
      }, sample.paid1.id);
      assert.strictEqual(savedNote, "Check Prof. Chen's lab funding", "Drawer inline note persisted");
      await page.locator("#dClose").click();

      // 6c. Sibling university programs (.d-sib)
      await page.fill("#q", sample.multiUniProg.label);
      await page.waitForSelector(`.card[data-pid="${sample.multiUniProg.id}"]`, { timeout: 5000 });
      await page.locator(`.card[data-pid="${sample.multiUniProg.id}"] button[data-detail]`).click();
      await page.waitForSelector("#detail[open]");
      const sibCountDom = await page.locator(".d-sibs .d-sib").count();
      assert.ok(sibCountDom >= 1, `Expected >= 1 sibling program (.d-sib), got ${sibCountDom}`);
      const beforeSibTitle = (await page.locator("#dTitle").innerText()).trim();
      await page.locator(".d-sibs .d-sib").first().click();
      await page.waitForFunction((prev) => {
        const t = document.getElementById("dTitle");
        return t && t.textContent.trim() && t.textContent.trim() !== prev;
      }, beforeSibTitle, { timeout: 5000 });
      assert.strictEqual(await page.locator("#detail[open]").count(), 1, "Drawer stays open after switching to sibling");
      await page.locator("#dClose").click();

      // 6d. Hide + Undo toast + .hidden-pill + Restore all
      await page.locator("#qClear").click();
      const totalBeforeHide = await summaryCount(page);
      const targetHideBtn = page.locator(".card button[data-detail]").first();
      const hidePid = await targetHideBtn.getAttribute("data-detail");
      await targetHideBtn.click();
      await page.waitForSelector("#detail[open]");
      await page.locator("#dActions button", { hasText: /^Hide$/ }).click();

      assert.strictEqual(await page.locator("#detail[open]").count(), 0, "Hide closes drawer");
      assert.strictEqual(await summaryCount(page), totalBeforeHide - 1, "Hide decrements summary count by 1");
      assert.strictEqual(await page.locator(`.card[data-pid="${hidePid}"]`).count(), 0, "Hidden card removed from list");
      await waitToast(page, /Hidden /i);
      const undoBtn = page.locator("#toast button", { hasText: "Undo" });
      assert.strictEqual(await undoBtn.isVisible(), true, "Hide toast shows Undo button");
      await undoBtn.click();
      assert.strictEqual(await summaryCount(page), totalBeforeHide, "Undo restores hidden program count");
      assert.strictEqual(await page.locator(".hidden-pill").count(), 0, "No .hidden-pill after Undo");

      // Hide again -> verify .hidden-pill & Restore all
      await page.locator(`.card[data-pid="${hidePid}"] button[data-detail]`).click();
      await page.waitForSelector("#detail[open]");
      await page.locator("#dActions button", { hasText: /^Hide$/ }).click();
      const hiddenPill = page.locator(".hidden-pill");
      assert.strictEqual(await hiddenPill.isVisible(), true, ".hidden-pill shown when program hidden");
      assert.ok((await hiddenPill.innerText()).includes("1 hidden"), `.hidden-pill text: ${await hiddenPill.innerText()}`);

      await hiddenPill.click();
      assert.ok((await hiddenPill.innerText()).includes("Showing 1 hidden"), "Clicking .hidden-pill toggles showHidden");
      const restoreAllBtn = page.locator("#summary button", { hasText: "Restore all" });
      assert.strictEqual(await restoreAllBtn.isVisible(), true, "Restore all button visible");
      await restoreAllBtn.click();
      assert.strictEqual(await page.locator(".hidden-pill").count(), 0, "Restore all clears .hidden-pill");
      assert.strictEqual(await summaryCount(page), totalBeforeHide, "Restore all restores total count");

      results.drawerUpgrades = { status: "passed", sibCountDom, hidePid };
      await ctx.close();
    }

    // 7. My Plan upgrades: #planViewSeg (Board/Calendar/Triage), .fee-st & #planFeeKpi, custom tasks + reload + delete, JSON backup/restore round-trip, Compare saved
    {
      const planIds = [sample.paid1.id, sample.paid2.id, sample.datedUpcoming.id]
        .filter((v, i, a) => v && a.indexOf(v) === i);
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await page.evaluate(({ ids, hiddenId }) => {
        localStorage.clear();
        localStorage.setItem("atlas2-stars", JSON.stringify(ids));
        localStorage.setItem("atlas2-hidden", JSON.stringify([hiddenId]));
        localStorage.setItem("atlas2-tab", JSON.stringify("plan"));
      }, { ids: planIds, hiddenId: sample.hideableOther.id });
      await page.reload();
      await ready(page);

      assert.strictEqual(await page.locator("#view-plan").isVisible(), true, "My Plan visible");
      assert.ok(!(await page.locator("#view-plan").innerText()).includes("null"), "Zero literal 'null' in #view-plan");

      // 7a. View switcher #planViewSeg: Triage -> Board -> Calendar -> Triage
      const seg = page.locator("#planViewSeg");
      assert.strictEqual(await seg.isVisible(), true, "#planViewSeg visible");
      assert.strictEqual(await seg.locator('button[data-pview="triage"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator(".todo").count(), planIds.length, "Triage shows all starred .todo cards");

      // Switch to Board
      await seg.locator('button[data-pview="board"]').click();
      assert.strictEqual(await seg.locator('button[data-pview="board"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator(".board .board-col").count(), 6, "Board renders 6 .board-col columns");
      assert.strictEqual(await page.locator(".board .bcard").count(), planIds.length, "Board renders all .bcard cards");

      // Advance stage on first .bcard in Researching column
      const col0Before = await page.locator(".board .board-col").nth(0).locator(".bcard").count();
      const col1Before = await page.locator(".board .board-col").nth(1).locator(".bcard").count();
      assert.ok(col0Before >= 1, "At least 1 card in Researching column");
      await page.locator(".board .board-col").nth(0).locator(".bcard .bcard-adv").first().click();
      const col0After = await page.locator(".board .board-col").nth(0).locator(".bcard").count();
      const col1After = await page.locator(".board .board-col").nth(1).locator(".bcard").count();
      assert.strictEqual(col0After, col0Before - 1, "Advancing stage moved card out of Researching");
      assert.strictEqual(col1After, col1Before + 1, "Advancing stage moved card into Contacting");
      // Reset that card's stage back to Researching so Triage tests start clean
      await page.locator(".board .board-col").nth(1).locator(".bcard .plan-stage").first().selectOption("Researching");

      // Switch to Calendar
      await seg.locator('button[data-pview="calendar"]').click();
      assert.strictEqual(await seg.locator('button[data-pview="calendar"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator(".cal-grid").isVisible(), true, ".cal-grid rendered");
      assert.strictEqual(await page.locator(".cal-grid .cal-dow").count(), 7, "7 day-of-week headers in .cal-grid");
      assert.ok((await page.locator(".cal-grid .cal-cell").count()) >= 28, "Calendar cells rendered");
      const calEvCount = await page.locator(".cal-grid .cal-ev").count();
      assert.ok(calEvCount >= 1, `Expected >= 1 .cal-ev event in Calendar, got ${calEvCount}`);
      await page.locator(".cal-grid .cal-ev").first().click();
      await page.waitForSelector("#detail[open]", { timeout: 5000 });
      assert.ok((await page.locator("#dTitle").innerText()).trim().length > 0, "Clicking .cal-ev opens #detail");
      await page.locator("#dClose").click();

      // Switch back to Triage
      await seg.locator('button[data-pview="triage"]').click();
      assert.strictEqual(await seg.locator('button[data-pview="triage"]').getAttribute("aria-pressed"), "true");
      assert.strictEqual(await page.locator(".todo").count(), planIds.length, "Switching back to Triage restores .todo cards");

      // 7b. Fee status pill (.fee-st) on paid program toggles Pending -> Waived -> Paid and updates #planFeeKpi
      const paidCard = page.locator(`.todo[data-pid="${sample.paid1.id}"]`);
      const feePill = paidCard.locator(".fee-st");
      assert.strictEqual(await feePill.isVisible(), true, ".fee-st pill visible on paid program card");
      assert.strictEqual((await feePill.innerText()).trim(), "Fee: Pending");
      const kpiPending = (await page.locator("#planFeeKpi b").innerText()).trim();

      await feePill.click();
      assert.strictEqual((await paidCard.locator(".fee-st").innerText()).trim(), "Fee: Waived");
      assert.ok((await paidCard.locator(".fee-st").getAttribute("class")).includes("waived"));
      const kpiWaived = (await page.locator("#planFeeKpi b").innerText()).trim();
      const subWaived = (await page.locator("#planFeeKpi span").innerText()).trim();
      assert.notStrictEqual(kpiWaived, kpiPending, "#planFeeKpi total updates when fee marked Waived");
      assert.ok(/1 waived/i.test(subWaived), `#planFeeKpi sub mentions 1 waived: ${subWaived}`);

      await paidCard.locator(".fee-st").click();
      assert.strictEqual((await paidCard.locator(".fee-st").innerText()).trim(), "Fee: Paid");
      assert.ok((await paidCard.locator(".fee-st").getAttribute("class")).includes("paid"));
      const subPaid = (await page.locator("#planFeeKpi span").innerText()).trim();
      assert.ok(/1 paid/i.test(subPaid), `#planFeeKpi sub mentions 1 paid: ${subPaid}`);

      await paidCard.locator(".fee-st").click();
      assert.strictEqual((await paidCard.locator(".fee-st").innerText()).trim(), "Fee: Pending");
      assert.strictEqual((await page.locator("#planFeeKpi b").innerText()).trim(), kpiPending,
        "#planFeeKpi total restores when toggled back to Pending");

      // Leave as Waived for backup/restore round-trip test
      await paidCard.locator(".fee-st").click();
      assert.strictEqual((await paidCard.locator(".fee-st").innerText()).trim(), "Fee: Waived");

      // 7c. Custom checklist task (.custom-add input): add, check + persist across reload, delete
      const liBefore = await paidCard.locator("ul li").count();
      const addInput = paidCard.locator(".custom-add input");
      await addInput.fill("Email Prof. Turing about fall funding");
      await addInput.press("Enter");
      assert.strictEqual(await paidCard.locator("ul li").count(), liBefore + 1, "Adding custom task appends <li>");
      const customLi = paidCard.locator("ul li", { hasText: "Email Prof. Turing about fall funding" });
      assert.strictEqual(await customLi.count(), 1, "Custom task <li> present");
      await customLi.locator('input[type="checkbox"]').check();
      assert.strictEqual(await customLi.locator('input[type="checkbox"]').isChecked(), true, "Custom task checked");

      // Reload & verify persistence
      await page.reload();
      await ready(page);
      const paidCardAfter = page.locator(`.todo[data-pid="${sample.paid1.id}"]`);
      const persistedLi = paidCardAfter.locator("ul li", { hasText: "Email Prof. Turing about fall funding" });
      assert.strictEqual(await persistedLi.count(), 1, "Custom task persisted across reload");
      assert.strictEqual(await persistedLi.locator('input[type="checkbox"]').isChecked(), true,
        "Custom task checked state persisted across reload");

      // Add a second custom task & delete it
      await paidCardAfter.locator(".custom-add input").fill("Temporary task to delete");
      const addBtn = paidCardAfter.locator(".custom-add button");
      if (await addBtn.count()) await addBtn.click();
      else await paidCardAfter.locator(".custom-add input").press("Enter");
      const tempLi = paidCardAfter.locator("ul li", { hasText: "Temporary task to delete" });
      assert.strictEqual(await tempLi.count(), 1, "Second custom task added");
      await tempLi.locator(".task-del").click();
      assert.strictEqual(await paidCardAfter.locator("ul li", { hasText: "Temporary task to delete" }).count(), 0,
        "Deleting custom task removes <li>");
      assert.strictEqual(await paidCardAfter.locator("ul li").count(), liBefore + 1, "Remaining checklist count exact");

      // 7d. JSON backup & restore round-trip of customTasks, feeStatus, hidden
      const bak = await waitDownload(page, () => page.locator("#planBackupBtn").click());
      const bakJson = JSON.parse(bak.text);
      assert.strictEqual(bakJson.schemaVersion, 1, "Backup schemaVersion remains 1");
      assert.ok(bakJson.data.customTasks && Array.isArray(bakJson.data.customTasks[sample.paid1.id])
        && bakJson.data.customTasks[sample.paid1.id].some((t) => t.text === "Email Prof. Turing about fall funding"),
        "Backup includes customTasks");
      assert.strictEqual(bakJson.data.feeStatus && bakJson.data.feeStatus[sample.paid1.id], "waived",
        "Backup includes feeStatus");
      assert.ok(Array.isArray(bakJson.data.hidden) && bakJson.data.hidden.includes(sample.hideableOther.id),
        "Backup includes hidden IDs");

      const bakPath = path.join(tmpDir, "v5-roundtrip.json");
      fs.writeFileSync(bakPath, bak.text);

      // Wipe customTasks, feeStatus, hidden, stars and reload
      await page.evaluate(() => {
        localStorage.setItem("atlas2-custom-tasks", "{}");
        localStorage.setItem("atlas2-fee-status", "{}");
        localStorage.setItem("atlas2-hidden", "[]");
        localStorage.setItem("atlas2-stars", "[]");
        localStorage.setItem("atlas2-done", "{}");
      });
      await page.reload();
      await ready(page);
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "0");

      await page.setInputFiles("#restoreFile", bakPath);
      await page.waitForSelector("#restoreDlg[open]");
      await page.locator('#restoreDlg input[name="rMode"][value="replace"]').check();
      await page.locator("#rApply").click();
      await page.waitForSelector("#planMsg.ok");

      const restoredCard = page.locator(`.todo[data-pid="${sample.paid1.id}"]`);
      const restoredCustom = restoredCard.locator("ul li", { hasText: "Email Prof. Turing about fall funding" });
      assert.strictEqual(await restoredCustom.count(), 1, "Restore reinstated customTasks");
      assert.strictEqual(await restoredCustom.locator('input[type="checkbox"]').isChecked(), true,
        "Restore reinstated custom task done state");
      assert.strictEqual((await restoredCard.locator(".fee-st").innerText()).trim(), "Fee: Waived",
        "Restore reinstated feeStatus");
      const restoredHidden = await page.evaluate(() => JSON.parse(localStorage.getItem("atlas2-hidden") || "[]"));
      assert.ok(restoredHidden.includes(sample.hideableOther.id), "Restore reinstated hidden IDs");

      // Verify hidden pill reflected in Find tab too
      await page.locator("#tab-find").click();
      assert.strictEqual(await page.locator(".hidden-pill").isVisible(), true, "Restored hidden ID shown in .hidden-pill");
      await page.locator("#tab-plan").click();

      // 7e. Compare saved button opens #compareDlg
      const cmpSavedBtn = page.locator(".plan-actions button", { hasText: "Compare saved" });
      assert.strictEqual(await cmpSavedBtn.isVisible(), true, "'Compare saved' button visible when >= 2 saved");
      await cmpSavedBtn.click();
      await page.waitForSelector("#compareDlg[open]", { timeout: 5000 });
      assert.ok((await page.locator("#compareDlg thead th").count()) >= 3, "Compare dialog opened with saved programs");

      // --- 8. Compare modal upgrades (#cmpExpandBtn, #cmpExportCsvBtn, #cmpCopyMdBtn) ---
      const totalCells = await page.locator("#compareDlg .cmp-cell").count();
      assert.ok(totalCells > 0, "Compare cells rendered");
      assert.strictEqual(await page.locator('#compareDlg .cmp-cell[aria-expanded="true"]').count(), 0,
        "Quotes initially collapsed");
      assert.strictEqual((await page.locator("#cmpExpandBtn").innerText()).trim(), "Expand quotes");

      await page.locator("#cmpExpandBtn").click();
      assert.strictEqual((await page.locator("#cmpExpandBtn").innerText()).trim(), "Collapse quotes");
      assert.strictEqual(await page.locator('#compareDlg .cmp-cell[aria-expanded="true"]').count(), totalCells,
        "#cmpExpandBtn expands ALL .cmp-cell quotes");
      assert.strictEqual(await page.locator("#compareDlg .cmp-ev[hidden]").count(), 0,
        "All .cmp-ev panels visible when expanded");

      await page.locator("#cmpExpandBtn").click();
      assert.strictEqual((await page.locator("#cmpExpandBtn").innerText()).trim(), "Expand quotes");
      assert.strictEqual(await page.locator('#compareDlg .cmp-cell[aria-expanded="true"]').count(), 0,
        "#cmpExpandBtn collapses ALL quotes back");
      assert.strictEqual(await page.locator("#compareDlg .cmp-ev:not([hidden])").count(), 0,
        "All .cmp-ev panels hidden when collapsed");

      const cmpCsv = await waitDownload(page, () => page.locator("#cmpExportCsvBtn").click());
      assert.ok(/^phd-comparison-\d{4}-\d{2}-\d{2}\.csv$/.test(cmpCsv.name), `Compare CSV filename: ${cmpCsv.name}`);
      const cmpCsvLines = cmpCsv.text.trim().split("\r\n");
      assert.ok(cmpCsvLines.length >= 5 && cmpCsvLines[0].includes("Criterion"),
        `Compare CSV non-empty with Criterion header (${cmpCsvLines.length} lines)`);

      await page.locator("#cmpCopyMdBtn").click();
      const cmpToast = await waitToast(page, /Comparison table copied/i);
      assert.ok(/Comparison table copied/i.test(cmpToast), `Copy table toast: ${cmpToast}`);

      await page.locator("#cClose").click();
      assert.strictEqual(await page.locator("#compareDlg[open]").count(), 0);

      results.planAndCompare = {
        status: "passed",
        calEvCount,
        kpiPending,
        kpiWaived,
        cmpCells: totalCells,
        cmpCsvLines: cmpCsvLines.length
      };
      await ctx.close();
    }

    // 9 & 10. Guide interactive upgrades & Keyboard shortcuts
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // --- 9. Guide interactive upgrades ---
      await page.locator("#tab-guide").click();
      await page.waitForSelector("#g-sources", { timeout: 5000 });
      await page.waitForTimeout(150);

      // #g-sources stays highlighted at y=0 and has .cov-grid live coverage bars
      const guideTopState = await page.evaluate(() => ({
        scrollY: window.scrollY,
        onIds: [...document.querySelectorAll("#guideBody .toc a.on")].map((a) => a.dataset.toc),
        curIds: [...document.querySelectorAll('#guideBody .toc a[aria-current="true"]')].map((a) => a.dataset.toc)
      }));
      assert.strictEqual(guideTopState.scrollY, 0, "Guide opens at y=0");
      assert.deepStrictEqual(guideTopState.onIds, ["g-sources"], "#g-sources highlighted at y=0");
      assert.deepStrictEqual(guideTopState.curIds, ["g-sources"], "#g-sources has aria-current at y=0");
      assert.strictEqual(await page.locator("#g-sources .cov-grid").isVisible(), true, "#g-sources .cov-grid visible");
      const covBars = await page.locator("#g-sources .cov-grid .bar-row, #g-sources .cov-grid .cov-box").count();
      assert.ok(covBars >= 2, `Live coverage bars rendered inside #g-sources .cov-grid (${covBars})`);

      // #g-fx interactive currency converter (.fx-conv -> .fx-eq updates live)
      const fxConv = page.locator("#g-fx .fx-conv");
      assert.strictEqual(await fxConv.isVisible(), true, "#g-fx .fx-conv visible");
      const fxEq = fxConv.locator(".fx-eq");
      const eqBefore = (await fxEq.innerText()).trim();
      assert.ok(eqBefore.length > 0, `Initial .fx-eq rendered: ${eqBefore}`);

      await fxConv.locator("input").fill("250");
      const eqAfterAmt = (await fxEq.innerText()).trim();
      assert.notStrictEqual(eqAfterAmt, eqBefore, `.fx-eq updated when amount changed (${eqBefore} -> ${eqAfterAmt})`);

      const fxSels = fxConv.locator("select");
      assert.strictEqual(await fxSels.count(), 2, ".fx-conv has from & to currency selects");
      const fromVal = await fxSels.nth(0).inputValue();
      const nextFrom = fromVal === "EUR" ? "GBP" : "EUR";
      await fxSels.nth(0).selectOption(nextFrom);
      const eqAfterCur = (await fxEq.innerText()).trim();
      assert.notStrictEqual(eqAfterCur, eqAfterAmt, `.fx-eq updated when currency changed (${eqAfterAmt} -> ${eqAfterCur})`);

      // #g-tests TOEFL 1-6 / 0-120 / IELTS reference table
      const gTests = page.locator("#g-tests");
      assert.strictEqual(await gTests.isVisible(), true, "#g-tests section visible");
      const refTbl = gTests.locator("table.ref-tbl");
      assert.strictEqual(await refTbl.isVisible(), true, "#g-tests table.ref-tbl visible");
      assert.ok((await refTbl.locator("tbody tr").count()) >= 4, "TOEFL/IELTS table has >= 4 mapping rows");
      const testsText = await refTbl.innerText();
      assert.ok(/TOEFL/i.test(testsText) && /IELTS/i.test(testsText) && /1[–-]6/.test(testsText) && /120/.test(testsText) && /6\.5|7\.0/.test(testsText),
        `#g-tests table covers TOEFL 1-6, 0-120, and IELTS: ${testsText.slice(0, 140)}`);

      results.guideUpgrades = { status: "passed", covBars, eqBefore, eqAfterAmt, eqAfterCur };

      // --- 10. Keyboard shortcuts (?, Esc, 1/2/3, j + s) ---
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.keyboard.press("1");
      assert.strictEqual(await page.locator("#view-find").isVisible(), true, "'1' switches to Programs tab");
      assert.strictEqual(await page.locator("#tab-find").getAttribute("aria-selected"), "true");

      await page.keyboard.press("2");
      assert.strictEqual(await page.locator("#view-plan").isVisible(), true, "'2' switches to My Plan tab");
      assert.strictEqual(await page.locator("#tab-plan").getAttribute("aria-selected"), "true");

      await page.keyboard.press("3");
      assert.strictEqual(await page.locator("#view-guide").isVisible(), true, "'3' switches to Guide tab");
      assert.strictEqual(await page.locator("#tab-guide").getAttribute("aria-selected"), "true");

      await page.keyboard.press("1");
      assert.strictEqual(await page.locator("#view-find").isVisible(), true, "'1' returns to Programs tab");

      // '?' opens #kbdDlg, 'Esc' closes it
      await page.keyboard.press("?");
      await page.waitForSelector("#kbdDlg[open]", { timeout: 5000 });
      assert.strictEqual(await page.locator("#kbdDlg").isVisible(), true, "'?' opens #kbdDlg");
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#kbdDlg[open]").count(), 0, "'Esc' closes #kbdDlg");

      // 'j' focuses first card, 's' stars it
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "0");
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.keyboard.press("j");
      const focusedPid = await page.evaluate(() => {
        const card = document.activeElement && document.activeElement.closest(".card[data-pid]");
        return card ? card.getAttribute("data-pid") : null;
      });
      assert.ok(focusedPid, "'j' focuses a program card");
      await page.keyboard.press("s");
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "1", "'s' stars focused card");
      assert.strictEqual(await page.locator(`.card[data-pid="${focusedPid}"] .star`).getAttribute("aria-pressed"), "true",
        "Focused card star button reflects aria-pressed=true after 's'");
      await page.keyboard.press("s");
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "0", "Second 's' unstars focused card");

      results.keyboardShortcuts = { status: "passed", focusedPid };
      await ctx.close();
    }

    // 11. Zero horizontal overflow across 360px, 390px, 768px, 1280px, 1440px
    //     across Universities, Insights, Plan Board, Plan Calendar, and Guide
    results.responsiveOverflow = {};
    const viewports = [
      { width: 360, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      { width: 768, height: 1024, isMobile: false, hasTouch: true, deviceScaleFactor: 1 },
      { width: 1280, height: 800, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
      { width: 1440, height: 900, isMobile: false, hasTouch: false, deviceScaleFactor: 1 }
    ];
    const seedIds = [sample.paid1.id, sample.paid2.id, sample.datedUpcoming.id]
      .filter((v, i, a) => v && a.indexOf(v) === i);

    for (const vp of viewports) {
      const { ctx, page } = await open(browser, {
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: vp.deviceScaleFactor
      }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await page.evaluate((ids) => {
        localStorage.clear();
        localStorage.setItem("atlas2-stars", JSON.stringify(ids));
      }, seedIds);
      await page.reload();
      await ready(page);

      const ov = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

      // Universities (with first university expanded)
      await page.locator("#vUnis").click();
      await page.waitForSelector(".uni-card", { timeout: 5000 });
      const uHead = page.locator(".uni-card .uni-head").first();
      if ((await uHead.getAttribute("aria-expanded")) !== "true") await uHead.click();
      const ovUnis = await ov();

      // Insights
      await page.locator("#vInsights").click();
      await page.waitForSelector(".ins-kpis", { timeout: 5000 });
      const ovInsights = await ov();

      // Plan Board
      await page.locator("#tab-plan").click();
      await page.waitForSelector("#planViewSeg", { timeout: 5000 });
      await page.locator('#planViewSeg button[data-pview="board"]').click();
      await page.waitForSelector(".board .board-col", { timeout: 5000 });
      const ovPlanBoard = await ov();

      // Plan Calendar
      await page.locator('#planViewSeg button[data-pview="calendar"]').click();
      await page.waitForSelector(".cal-grid", { timeout: 5000 });
      const ovPlanCal = await ov();

      // Guide
      await page.locator("#tab-guide").click();
      await page.waitForSelector("#g-tests", { timeout: 5000 });
      await page.waitForTimeout(150);
      const ovGuide = await ov();

      assert.strictEqual(ovUnis, 0, `Universities overflow at ${vp.width}px: ${ovUnis}`);
      assert.strictEqual(ovInsights, 0, `Insights overflow at ${vp.width}px: ${ovInsights}`);
      assert.strictEqual(ovPlanBoard, 0, `Plan Board overflow at ${vp.width}px: ${ovPlanBoard}`);
      assert.strictEqual(ovPlanCal, 0, `Plan Calendar overflow at ${vp.width}px: ${ovPlanCal}`);
      assert.strictEqual(ovGuide, 0, `Guide overflow at ${vp.width}px: ${ovGuide}`);

      results.responsiveOverflow[vp.width] = {
        unis: ovUnis,
        insights: ovInsights,
        planBoard: ovPlanBoard,
        planCal: ovPlanCal,
        guide: ovGuide
      };
      await ctx.close();
    }

    assert.deepStrictEqual(errors, [], `Zero console/page errors, got: ${JSON.stringify(errors)}`);
    assert.deepStrictEqual(requests, [], `Zero external network requests, got: ${JSON.stringify(requests)}`);
    console.log(JSON.stringify({ ok: true, results, errors, requests }, null, 2));
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
