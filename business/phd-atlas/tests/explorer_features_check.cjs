// End-to-end Playwright verification of STEM PhD Atlas 2027 Explorer Features 1–5.
// Usage: NODE_PATH=$(npm root -g) node tests/explorer_features_check.cjs <path-to-Atlas.html>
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

async function openSec(page, id) {
  const b = page.locator(id);
  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
}
async function quickTap(page, key) {
  const fb = page.locator("#filtersBtn");
  if (await fb.isVisible()) {
    await fb.click();
    await page.waitForSelector("#rail.sheet-open");
    await page.locator('.sheet-tabs button[data-sec="quick"]').click();
    await page.locator(`#quickPanel button[data-quick="${key}"]`).click();
    await page.locator("#sheetShow").click();
  } else {
    await page.locator(`#quickPanel button[data-quick="${key}"]`).click();
  }
}
async function ready(page) {
  await page.waitForFunction(() => window.ATLAS_READY === true, null, { timeout: 20000 });
}

async function waitDownload(page, triggerFn) {
  const [dl] = await Promise.all([page.waitForEvent("download"), triggerFn()]);
  return { name: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), "utf8") };
}

(async () => {
  const file = pathToFileURL(path.resolve(process.argv[2])).href;
  const errors = [];
  const requests = [];
  const results = {};
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-feat-"));
  const browser = await chromium.launch();

  try {
    // 1. Discover representative real program IDs from the built Atlas
    const probe = await open(browser, { viewport: { width: 1366, height: 900 } }, errors, requests);
    await probe.page.goto(file, { waitUntil: "load" });
    await ready(probe.page);
    const sample = await probe.page.evaluate(() => {
      const progs = window.atlasTest.programs;
      const now = new Date();
      const todayIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const todayMs = new Date(todayIso + "T00:00:00").getTime();
      const dLeft = (iso) => Math.round((new Date(iso + "T00:00:00").getTime() - todayMs) / 86400000);
      const isD = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

      const hasSoonTs = (p) => {
        const dl = p.f.deadline;
        const fts = isD(dl.time_sensitive) && dl.time_sensitive !== dl.code ? dl.time_sensitive : (isD(p.f.funding.time_sensitive) ? p.f.funding.time_sensitive : null);
        const wts = isD(p.f.fee_waiver.time_sensitive) ? p.f.fee_waiver.time_sensitive : (isD(p.f.app_fee.time_sensitive) ? p.f.app_fee.time_sensitive : null);
        return [fts, wts].some(ts => ts && dLeft(ts) >= 0 && dLeft(ts) <= 21);
      };
      const hasAnyFutureEvent = (p) => {
        if (isD(p.f.deadline.code) && dLeft(p.f.deadline.code) >= 0) return true;
        return Object.values(p.f).some(f => f && isD(f.time_sensitive) && dLeft(f.time_sensitive) >= 0);
      };
      const notPassed = (p) => !(isD(p.f.deadline.code) && dLeft(p.f.deadline.code) < 0);

      const overdue = progs.find(p => isD(p.f.deadline.code) && !p.f.deadline.inferred && !p.f.deadline.conflict && dLeft(p.f.deadline.code) < 0 && !hasSoonTs(p));
      const urgent7 = progs.find(p => isD(p.f.deadline.code) && !p.f.deadline.inferred && !p.f.deadline.conflict && dLeft(p.f.deadline.code) >= 0 && dLeft(p.f.deadline.code) <= 7);
      const soon21 = progs.find(p => isD(p.f.deadline.code) && !p.f.deadline.inferred && !p.f.deadline.conflict && dLeft(p.f.deadline.code) > 7 && dLeft(p.f.deadline.code) <= 21);
      const upcoming = progs.find(p => isD(p.f.deadline.code) && !p.f.deadline.inferred && !p.f.deadline.conflict && dLeft(p.f.deadline.code) > 21);
      const inferred = progs.find(p => isD(p.f.deadline.code) && p.f.deadline.inferred && dLeft(p.f.deadline.code) > 21 && !hasSoonTs(p));
      const passedInferred = progs.find(p => isD(p.f.deadline.code) && p.f.deadline.inferred && dLeft(p.f.deadline.code) < 0 && !hasSoonTs(p));
      const conflict = progs.find(p => p.f.deadline.conflict);
      const rolling = progs.find(p => p.f.deadline.code === "Rolling" && !p.f.deadline.time_sensitive);
      const notStated = progs.find(p => p.f.deadline.code === "Not stated" && !p.f.deadline.time_sensitive);
      const zeroIcsPast = progs.find(p => isD(p.f.deadline.code) && dLeft(p.f.deadline.code) < 0 && !hasAnyFutureEvent(p));
      const zeroIcsUndated = progs.find(p => !isD(p.f.deadline.code) && !hasAnyFutureEvent(p));
      const withFundingTs = progs.find(p => isD(p.f.deadline.time_sensitive) && p.f.deadline.time_sensitive !== p.f.deadline.code && dLeft(p.f.deadline.time_sensitive) >= 0);
      const withWaiverTs = progs.find(p => isD(p.f.fee_waiver.time_sensitive));
      const withTz = progs.find(p => p.id === "berkeley--cs") || progs.find(p => p.id === "bostonu--biology") || upcoming;

      // Exact baseline waterloo count using original fields only
      const baseWaterloo = progs.filter(p => [p.label, p.u.n, p.dept, p.u.r, p.country, p.fname, p.pname, p.notes, p.also.join(" ")].join(" ").toLowerCase().includes("waterloo")).length;

      // Overhaul samples: paid USD (prefer waivable), paid non-USD/non-EUR/non-INR (e.g. CAD/GBP), paid no-waiver
      const paidUsd = progs.find(p => /^\d+(?:\.\d+)? USD\b/.test(p.f.app_fee.code) && p.f.fee_waiver.code === "Available" && p.inr && p.usd)
        || progs.find(p => /^\d+(?:\.\d+)? USD\b/.test(p.f.app_fee.code) && p.inr && p.usd);
      const paidNonUsd = progs.find(p => /^\d+(?:\.\d+)? (CAD|GBP|AUD|CHF|SGD|HKD)\b/.test(p.f.app_fee.code) && p.inr && p.usd && (!paidUsd || p.id !== paidUsd.id));
      const paidNoWaiver = progs.find(p => /^\d+(?:\.\d+)? USD\b/.test(p.f.app_fee.code) && (p.f.fee_waiver.code === "None" || p.f.fee_waiver.code === "Domestic only") && p.inr && p.usd);

      // PR #4 English test samples
      const NEW_TOEFL_RX = /^(\d(?:\.\d)?)\s*\(new scale\)/i;
      const toeflNewScale = progs.find(p => notPassed(p) && /^4\.5\s*\(new scale\)/i.test(p.f.toefl_min.code))
        || progs.find(p => notPassed(p) && NEW_TOEFL_RX.test(p.f.toefl_min.code));
      const toeflPbt = progs.find(p => /^\d{3}$/.test(p.f.toefl_min.code) && parseFloat(p.f.toefl_min.code) > 120);
      const toeflAndIelts = progs.find(p => notPassed(p) && /^\d{2,3}$/.test(p.f.toefl_min.code) && parseFloat(p.f.toefl_min.code) <= 120 && /^\d(?:\.\d)?$/.test(p.f.ielts_min.code));
      const toeflNewAndIelts = progs.find(p => notPassed(p) && NEW_TOEFL_RX.test(p.f.toefl_min.code) && /^\d(?:\.\d)?$/.test(p.f.ielts_min.code));
      const toeflNotReq = progs.find(p => notPassed(p) && (p.f.toefl_min.code === "Not required" || p.f.ielts_min.code === "Not required"));

      const NO_GRE_GEN = new Set(["Not required", "Not considered", "Optional"]);
      const NO_GRE_SUB = new Set(["No subject test", "Not required", "Not considered", "Optional"]);
      const feeIsZero = p => p.f.app_fee.code.startsWith("0");
      const passedCount = progs.filter(p => isD(p.f.deadline.code) && dLeft(p.f.deadline.code) < 0).length;
      const japanCount = progs.filter(p => p.country === "Japan").length;
      const germanyCount = progs.filter(p => p.country === "Germany").length;
      const noGreCount = progs.filter(p => NO_GRE_GEN.has(p.f.gre_general.code) && NO_GRE_SUB.has(p.f.gre_subject.code)).length;
      const engWaiverCount = progs.filter(p => p.f.english_waiver.code === "Yes" || p.f.english_waiver.code === "Conditional").length;
      const fundedNoGreCount = progs.filter(p => p.f.funding.code === "Guaranteed" && NO_GRE_GEN.has(p.f.gre_general.code) && NO_GRE_SUB.has(p.f.gre_subject.code)).length;
      const noFeeEngWaiverCount = progs.filter(p => (feeIsZero(p) || p.f.fee_waiver.code === "Available" || p.f.fee_waiver.code === "Limited" || p.f.fee_waiver.code === "No fee") && (p.f.english_waiver.code === "Yes" || p.f.english_waiver.code === "Conditional")).length;

      return {
        total: progs.length,
        passedCount,
        overdue: overdue && overdue.id,
        urgent7: urgent7 && urgent7.id,
        soon21: soon21 && soon21.id,
        upcoming: upcoming && upcoming.id,
        inferred: inferred && inferred.id,
        passedInferred: passedInferred && passedInferred.id,
        conflict: conflict && conflict.id,
        rolling: rolling && rolling.id,
        notStated: notStated && notStated.id,
        zeroIcsIds: [zeroIcsPast && zeroIcsPast.id, zeroIcsUndated && zeroIcsUndated.id].filter(Boolean),
        withFundingTs: withFundingTs && withFundingTs.id,
        withWaiverTs: withWaiverTs && withWaiverTs.id,
        withTz: withTz && withTz.id,
        p0: progs[0].id,
        p1: progs[1].id,
        p2: progs[2].id,
        p3: progs[3].id,
        baseWaterloo,
        paidUsd: paidUsd && { id: paidUsd.id, origCode: paidUsd.f.app_fee.code, inr: paidUsd.inr, usd: paidUsd.usd },
        paidNonUsd: paidNonUsd && { id: paidNonUsd.id, origCode: paidNonUsd.f.app_fee.code, cur: paidNonUsd.f.app_fee.code.split(" ")[1], inr: paidNonUsd.inr, usd: paidNonUsd.usd },
        paidNoWaiver: paidNoWaiver && { id: paidNoWaiver.id, origCode: paidNoWaiver.f.app_fee.code },
        toeflNewScale: toeflNewScale && { id: toeflNewScale.id, code: toeflNewScale.f.toefl_min.code, min: parseFloat(NEW_TOEFL_RX.exec(toeflNewScale.f.toefl_min.code)[1]) },
        toeflPbt: toeflPbt && { id: toeflPbt.id, code: toeflPbt.f.toefl_min.code },
        toeflAndIelts: toeflAndIelts && { id: toeflAndIelts.id, toefl: parseFloat(toeflAndIelts.f.toefl_min.code), ielts: parseFloat(toeflAndIelts.f.ielts_min.code) },
        toeflNewAndIelts: toeflNewAndIelts && { id: toeflNewAndIelts.id, toeflCode: toeflNewAndIelts.f.toefl_min.code, toeflMin: parseFloat(NEW_TOEFL_RX.exec(toeflNewAndIelts.f.toefl_min.code)[1]), ielts: parseFloat(toeflNewAndIelts.f.ielts_min.code) },
        toeflNotReq: toeflNotReq && { id: toeflNotReq.id },
        japanCount,
        germanyCount,
        noGreCount,
        engWaiverCount,
        fundedNoGreCount,
        noFeeEngWaiverCount
      };
    });
    await probe.ctx.close();

    // 2. Feature 1: Legacy localStorage migration + Stage/Note + Backup/Restore (incl. currency & countries) + Saved Searches roundtrip
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1366, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await page.evaluate(({ p0, p1 }) => {
        localStorage.clear();
        localStorage.setItem("atlas2-stars", JSON.stringify([p0, p1]));
        localStorage.setItem("atlas2-done", JSON.stringify({ [p0 + ":letters"]: 1 }));
        localStorage.setItem("atlas2-profile", JSON.stringify({ degree: "bachelor", fees: "free" }));
        localStorage.setItem("atlas2-theme", JSON.stringify("dark"));
        localStorage.setItem("atlas2-view", JSON.stringify("cards"));
        localStorage.setItem("atlas2-tab", JSON.stringify("plan"));
      }, sample);
      await page.reload();
      await ready(page);

      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "2", "legacy stars loaded");
      assert.strictEqual(await page.locator("#view-plan").isVisible(), true, "legacy tab restored");
      assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.theme), "dark", "legacy theme restored");
      assert.strictEqual(await page.locator("#currencySel").inputValue(), "INR", "default currency INR after legacy migration");

      const card0 = page.locator(`.todo[data-pid="${sample.p0}"]`);
      assert.strictEqual(await card0.locator(".plan-stage").inputValue(), "Researching", "default migrated stage");
      assert.strictEqual(await card0.locator(".plan-note").inputValue(), "", "default migrated note");

      await card0.locator(".plan-stage").selectOption("Drafting");
      await card0.locator(".plan-note").fill("Emailed advisor, waiting reply");
      await page.reload();
      await ready(page);
      const card0After = page.locator(`.todo[data-pid="${sample.p0}"]`);
      assert.strictEqual(await card0After.locator(".plan-stage").inputValue(), "Drafting", "stage persisted");
      assert.strictEqual(await card0After.locator(".plan-note").inputValue(), "Emailed advisor, waiting reply", "note persisted");

      const csv = await waitDownload(page, () => page.locator("button", { hasText: "Spreadsheet" }).first().click());
      assert.strictEqual(csv.name, "my-phd-plan.csv");
      const csvLines = csv.text.trim().split("\r\n");
      assert.strictEqual(csvLines.length, 3, "CSV has header + 2 rows");
      assert.ok(csvLines[0].includes('"Stage"') && csvLines[0].includes('"Notes"'), "CSV header includes Stage & Notes");
      assert.ok(csv.text.includes("Drafting") && csv.text.includes("Emailed advisor, waiting reply"), "CSV includes stage & note values");

      const bak = await waitDownload(page, () => page.locator("#planBackupBtn").click());
      assert.ok(/^my-phd-plan-backup-\d{4}-\d{2}-\d{2}\.json$/.test(bak.name), "backup filename dated");
      const bakJson = JSON.parse(bak.text);
      assert.strictEqual(bakJson.schemaVersion, 1);
      assert.strictEqual(bakJson.app, "stem-phd-atlas-2027");
      assert.ok(bakJson.exportedAt && bakJson.atlasVersion && bakJson.atlasChecked);
      assert.deepStrictEqual(bakJson.data.stars.sort(), [sample.p0, sample.p1].sort());
      assert.strictEqual(bakJson.data.planMeta[sample.p0].stage, "Drafting");
      assert.strictEqual(bakJson.data.planMeta[sample.p0].note, "Emailed advisor, waiting reply");
      assert.strictEqual(bakJson.data.preferences.theme, "dark");
      assert.strictEqual(bakJson.data.preferences.currency, "INR");
      assert.ok(Array.isArray(bakJson.data.profile.countries), "backup includes profile.countries array");

      // Corrupt & bad-schema JSON rejected without touching localStorage
      const beforeLs = await page.evaluate(() => ({
        stars: localStorage.getItem("atlas2-stars"),
        meta: localStorage.getItem("atlas2-plan-meta"),
        done: localStorage.getItem("atlas2-done")
      }));
      const badFile = path.join(tmpDir, "bad.json");
      fs.writeFileSync(badFile, "{not valid json!!!");
      await page.setInputFiles("#restoreFile", badFile);
      await page.waitForSelector("#planMsg.err");
      assert.strictEqual(await page.locator("#restoreDlg[open]").count(), 0, "corrupt file does not open dialog");
      const badVerFile = path.join(tmpDir, "badver.json");
      fs.writeFileSync(badVerFile, JSON.stringify({ schemaVersion: 99, app: "stem-phd-atlas-2027", data: { stars: [] } }));
      await page.setInputFiles("#restoreFile", badVerFile);
      await page.waitForSelector("#planMsg.err");
      const afterBadLs = await page.evaluate(() => ({
        stars: localStorage.getItem("atlas2-stars"),
        meta: localStorage.getItem("atlas2-plan-meta"),
        done: localStorage.getItem("atlas2-done")
      }));
      assert.deepStrictEqual(afterBadLs, beforeLs, "corrupt files never touch localStorage");

      // Valid restore with retired IDs + savedSearches + preferences.currency + profile.countries
      const restorePayload = {
        schemaVersion: 1,
        app: "stem-phd-atlas-2027",
        exportedAt: "2026-11-20T12:00:00.000Z",
        atlasVersion: "1.9",
        atlasChecked: "2026-11-15",
        data: {
          stars: [sample.p0, sample.p2, "retired-uni--physics", "renamed-inst--cs"],
          done: { [sample.p0 + ":sop"]: 1, [sample.p2 + ":letters"]: 1, "retired-uni--physics:sop": 1 },
          planMeta: {
            [sample.p0]: { stage: "Submitted", note: "Backup note" },
            [sample.p2]: { stage: "Interview", note: "Jan interview" },
            "retired-uni--physics": { stage: "Drafting", note: "Keep this note" }
          },
          profile: { degree: "master", fees: "free", fields: [], regions: [], countries: ["Germany"] },
          preferences: { theme: "light", view: "cards", sort: "deadline", currency: "EUR" },
          savedSearches: [{ name: "EU ML Funded", q: "ml", fields: ["datasci"], regions: ["Europe"], countries: ["Germany"], quick: ["funded"], sort: "deadline" }]
        }
      };
      const goodFile = path.join(tmpDir, "good.json");
      fs.writeFileSync(goodFile, JSON.stringify(restorePayload));
      await page.setInputFiles("#restoreFile", goodFile);
      await page.waitForSelector("#restoreDlg[open]");

      const duringPreviewLs = await page.evaluate(() => JSON.parse(localStorage.getItem("atlas2-stars")));
      assert.strictEqual(duringPreviewLs.length, 2, "localStorage untouched while preview dialog open");
      const dlgText = await page.locator("#restoreDlg").innerText();
      assert.ok(dlgText.includes("retired-uni--physics") && dlgText.includes("renamed-inst--cs"), "retired IDs shown in preview");
      assert.ok(dlgText.toLowerCase().includes("removed or renamed"), "retired IDs explanation shown");
      assert.ok(dlgText.includes("1 saved search"), "saved search count shown in preview");
      assert.ok(dlgText.includes("EUR currency"), "currency shown in restore preview");
      assert.ok(dlgText.includes("1 countries"), "countries count shown in restore preview");

      // Copy retired IDs button + Download list button
      const copyBtn = page.locator("#restoreDlg .retired-actions button").first();
      assert.strictEqual((await copyBtn.innerText()).trim(), "Copy retired IDs");
      await copyBtn.click();
      await page.waitForTimeout(50);
      const copyBtnText = (await copyBtn.innerText()).trim();
      assert.ok(copyBtnText === "Copied" || copyBtnText === "Copy unavailable", `Copy retired IDs gave feedback: ${copyBtnText}`);

      const retiredDl = await waitDownload(page, () => page.locator("#restoreDlg button", { hasText: "Download list" }).click());
      assert.strictEqual(retiredDl.name, "retired-program-ids.txt");
      assert.ok(retiredDl.text.includes("retired-uni--physics") && retiredDl.text.includes("Keep this note") && retiredDl.text.includes("renamed-inst--cs"));

      // Cancel does not write
      await page.locator("#restoreDlg button", { hasText: "Cancel" }).click();
      assert.strictEqual(await page.locator("#restoreDlg[open]").count(), 0);
      assert.strictEqual((await page.evaluate(() => JSON.parse(localStorage.getItem("atlas2-stars")))).length, 2, "Cancel left localStorage unchanged");

      // Merge mode (default)
      await page.setInputFiles("#restoreFile", goodFile);
      await page.waitForSelector("#restoreDlg[open]");
      await page.locator("#rApply").click();
      await page.waitForSelector("#planMsg.ok");
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "3", "Merge kept 2 + added 1 active, skipped 2 retired");
      assert.strictEqual(await page.locator(`.todo[data-pid="${sample.p2}"] .plan-stage`).inputValue(), "Interview");
      assert.strictEqual(await page.locator(`.todo[data-pid="${sample.p2}"] .plan-note`).inputValue(), "Jan interview");
      assert.strictEqual(await page.locator(`.todo[data-pid="${sample.p0}"] .plan-stage`).inputValue(), "Drafting");
      assert.strictEqual(await page.evaluate((id) => JSON.parse(localStorage.getItem("atlas2-done"))[id + ":sop"], sample.p0), 1);
      assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.theme), "light", "theme restored");
      assert.strictEqual(await page.locator("#currencySel").inputValue(), "EUR", "currency restored from backup");
      assert.strictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("atlas2-currency"))), "EUR", "currency persisted in localStorage after restore");
      const restoredProf = await page.evaluate(() => JSON.parse(localStorage.getItem("atlas2-profile")));
      assert.deepStrictEqual(restoredProf.countries, ["Germany"], "profile.countries restored from backup");
      const restoredSaved = await page.evaluate(() => JSON.parse(localStorage.getItem("atlas2-saved-searches")));
      assert.strictEqual(restoredSaved.length, 1);
      assert.strictEqual(restoredSaved[0].name, "EU ML Funded");
      assert.deepStrictEqual(restoredSaved[0].countries, ["Germany"], "savedSearches.countries restored from backup");

      // Replace mode
      await page.setInputFiles("#restoreFile", goodFile);
      await page.waitForSelector("#restoreDlg[open]");
      await page.locator('#restoreDlg input[name="rMode"][value="replace"]').check();
      await page.locator("#rApply").click();
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "2", "Replace left only 2 active backup programs");
      assert.strictEqual(await page.locator(`.todo[data-pid="${sample.p0}"] .plan-stage`).inputValue(), "Submitted");

      // Empty My plan Restore backup button + Escape focus return on #restoreDlg
      await page.evaluate(() => { localStorage.setItem("atlas2-stars", "[]"); });
      await page.reload();
      await ready(page);
      const emptyRestoreBtn = page.locator("#planRestoreBtn");
      assert.ok(await emptyRestoreBtn.isVisible(), "Restore backup shown in empty state");
      assert.ok(!(await page.locator("#view-plan").innerText()).includes("null"), "no literal 'null' text in empty My plan");
      await emptyRestoreBtn.focus();
      await page.setInputFiles("#restoreFile", goodFile);
      await page.waitForSelector("#restoreDlg[open]");
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#restoreDlg[open]").count(), 0, "Escape closes restoreDlg");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), "planRestoreBtn", "focus returned to #planRestoreBtn");

      results.feature1 = { status: "passed", copyBtnFeedback: copyBtnText };
      await ctx.close();
    }

    // 3. Feature 2: Deadline Triage + Dec 17 fixes + funding/waiver chips + provenance + timezone + .ics + checkbox focus
    {
      const triageIds = [
        sample.overdue, sample.urgent7, sample.soon21, sample.upcoming,
        sample.inferred, sample.passedInferred, sample.conflict, sample.rolling, sample.notStated,
        sample.withFundingTs, sample.withWaiverTs, sample.withTz
      ].filter((v, i, a) => v && a.indexOf(v) === i);

      const { ctx, page } = await open(browser, { viewport: { width: 1366, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await page.evaluate((ids) => {
        localStorage.clear();
        localStorage.setItem("atlas2-stars", JSON.stringify(ids));
        localStorage.setItem("atlas2-tab", JSON.stringify("plan"));
      }, triageIds);
      await page.reload();
      await ready(page);
      await page.waitForTimeout(250);

      if (sample.overdue) assert.strictEqual(await page.locator(`.todo[data-pid="${sample.overdue}"]`).getAttribute("data-bucket"), "overdue");
      if (sample.urgent7) {
        const c = page.locator(`.todo[data-pid="${sample.urgent7}"]`);
        assert.strictEqual(await c.getAttribute("data-bucket"), "soon");
        assert.ok((await c.getAttribute("class")).includes("t-urgent"), "<=7d highlighted urgent");
      }
      if (sample.upcoming) assert.strictEqual(await page.locator(`.todo[data-pid="${sample.upcoming}"]`).getAttribute("data-bucket"), "upcoming");
      if (sample.inferred) {
        const c = page.locator(`.todo[data-pid="${sample.inferred}"]`);
        assert.strictEqual(await c.getAttribute("data-bucket"), "unconfirmed");
        assert.ok((await c.innerText()).includes("Year inferred"));
      }
      // Passed inferred deadlines must triage to overdue (not unconfirmed) while retaining provenance badge
      if (sample.passedInferred) {
        const c = page.locator(`.todo[data-pid="${sample.passedInferred}"]`);
        assert.strictEqual(await c.getAttribute("data-bucket"), "overdue", "passed inferred deadline triages to overdue, not unconfirmed");
        assert.ok((await c.innerText()).includes("Year inferred"), "passed inferred deadline keeps Year inferred badge");
      }
      if (sample.conflict) assert.ok((await page.locator(`.todo[data-pid="${sample.conflict}"]`).innerText()).includes("Sources conflict"));
      if (sample.withFundingTs) assert.ok((await page.locator(`.todo[data-pid="${sample.withFundingTs}"]`).innerText()).includes("Priority / funding"));
      if (sample.withWaiverTs) assert.ok((await page.locator(`.todo[data-pid="${sample.withWaiverTs}"]`).innerText()).includes("Fee waiver"));
      if (sample.withTz) assert.ok((await page.locator(`.todo[data-pid="${sample.withTz}"] .dchip.tz`).count()) >= 1, "timezone badge surfaced");

      // Submitted / Interview / Decision stages are NEVER flagged Overdue even on passed deadlines
      if (sample.overdue) {
        for (const doneStage of ["Submitted", "Interview", "Decision"]) {
          await page.locator(`.todo[data-pid="${sample.overdue}"] .plan-stage`).selectOption(doneStage);
          const ovCard = page.locator(`.todo[data-pid="${sample.overdue}"]`);
          assert.strictEqual(await ovCard.getAttribute("data-bucket"), "done", `${doneStage} stage moves passed program to done bucket`);
          const cls = await ovCard.getAttribute("class");
          assert.ok(cls.includes("t-done") && !cls.includes("t-overdue"), `${doneStage} stage never styled as t-overdue: ${cls}`);
          const badge = (await ovCard.locator(".tbadge").innerText()).trim();
          assert.strictEqual(badge, doneStage, `${doneStage} badge shows stage instead of Overdue`);
          assert.notStrictEqual(badge, "Overdue", `${doneStage} stage is never flagged Overdue`);
        }
        await page.locator(`.todo[data-pid="${sample.overdue}"] .plan-stage`).selectOption("Researching");
        assert.strictEqual(await page.locator(`.todo[data-pid="${sample.overdue}"]`).getAttribute("data-bucket"), "overdue", "reverting to Researching returns passed deadline to overdue");
      }

      await page.locator('.triage-bar button[data-triage="unconfirmed"]').click();
      const visibleBuckets = await page.locator(".todo").evaluateAll(els => [...new Set(els.map(e => e.getAttribute("data-bucket")))]);
      assert.deepStrictEqual(visibleBuckets, ["unconfirmed"]);
      await page.locator('.triage-bar button[data-triage="all"]').click();

      // Toggling a My plan checkbox updates Next action in place AND preserves exact DOM focus
      const firstCard = page.locator(".todo").first();
      const nextBefore = await firstCard.locator(".next-act").innerText();
      const firstCb = firstCard.locator('input[type="checkbox"]').first();
      await firstCb.evaluate((el) => { window.__planCb = el; el.focus(); });
      await page.keyboard.press("Space");
      assert.strictEqual(await firstCb.isChecked(), true, "Space toggled My plan checkbox");
      assert.strictEqual(await page.evaluate(() => document.activeElement === window.__planCb && window.__planCb.isConnected), true, "toggling My plan checkbox preserves exact DOM focus");
      const nextAfter = await page.locator(".todo").first().locator(".next-act").innerText();
      assert.notStrictEqual(nextBefore, nextAfter, "Next action updates");

      const ics = await waitDownload(page, () => page.locator("button", { hasText: "calendar" }).first().click());
      assert.strictEqual(ics.name, "my-phd-deadlines.ics");
      const icsLines = ics.text.split("\r\n");
      assert.strictEqual(icsLines[0], "BEGIN:VCALENDAR");
      assert.strictEqual(icsLines[icsLines.length - 2], "END:VCALENDAR");
      assert.ok(icsLines.every(l => Buffer.byteLength(l, "utf8") <= 75), "ICS folded <= 75 bytes");
      if (sample.withFundingTs) assert.ok(ics.text.includes("Priority / funding date"));

      // 0-event .ics download is guarded cleanly with inline #planMsg.err (no empty file downloaded)
      assert.ok(sample.zeroIcsIds && sample.zeroIcsIds.length >= 1, "found passed/undated program with 0 upcoming ICS events");
      await page.evaluate((ids) => {
        localStorage.setItem("atlas2-stars", JSON.stringify(ids));
        localStorage.setItem("atlas2-tab", JSON.stringify("plan"));
      }, sample.zeroIcsIds);
      await page.reload();
      await ready(page);
      const zeroEventsCount = await page.evaluate((ids) => {
        const set = new Set(ids);
        return window.atlasTest.buildIcs(window.atlasTest.programs.filter(p => set.has(p.id))).events;
      }, sample.zeroIcsIds);
      assert.strictEqual(zeroEventsCount, 0, "selected passed/undated programs yield 0 ICS events");
      let unexpectedDownload = false;
      const onDl = () => { unexpectedDownload = true; };
      page.on("download", onDl);
      await page.locator("button", { hasText: "calendar" }).first().click();
      await page.waitForSelector("#planMsg.err");
      await page.waitForTimeout(150);
      page.off("download", onDl);
      assert.strictEqual(unexpectedDownload, false, "0-event .ics guard blocks empty download");
      assert.ok(/no upcoming dated deadlines/i.test(await page.locator("#planMsg.err").innerText()), "0-event .ics shows inline error notice");

      results.feature2 = { status: "passed", triageCount: triageIds.length, zeroIcsGuarded: true };
      await ctx.close();
    }

    // 4. Feature 3 (Saved Searches + Active Chips), Feature 4 (Evidence Comparison), Feature 5 (Aliases + Keyboard + Focus Return)
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1366, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // --- Feature 3: Saved Searches & Active Criteria Chips (rail sections) ---
      await page.fill("#q", "uk");
      // Rail section header toggles collapse/expand of its panel
      assert.strictEqual(await page.locator("#fieldBtn").getAttribute("aria-expanded"), "true", "field rail section open by default");
      await page.locator("#fieldBtn").click();
      assert.strictEqual(await page.locator("#fieldBtn").getAttribute("aria-expanded"), "false", "field section header collapses section");
      assert.strictEqual(await page.locator("#fieldPanel").isVisible(), false, "collapsed field panel hidden");
      await page.locator("#fieldBtn").click();
      assert.strictEqual(await page.locator("#fieldBtn").getAttribute("aria-expanded"), "true", "field section header re-expands section");
      await page.locator("#fieldPanel label", { hasText: "Computer Science" }).first().click();
      assert.ok((await page.locator("#fieldBtn").innerText()).includes("Computer Science"), "field section header shows selected field");

      await page.locator('#quickPanel button[data-quick="funded"]').click();
      await page.selectOption("#sort", "deadline");
      assert.ok(await page.locator("#activeChips").isVisible(), "active chips shown");
      assert.ok((await page.locator("#activeChips .achip").count()) >= 4, "chips for q, field, quick, sort");

      // Save preset
      await page.fill("#saveSearchName", "UK CS Funded");
      await page.locator("#saveSearchBtn").click();
      assert.strictEqual(await page.locator('#savedPanel .ss-item[data-saved="UK CS Funded"]').count(), 1);
      assert.ok((await page.locator("#savedBtn").innerText()).includes("1"), "saved section header shows count");

      // Remove individual chip
      await page.locator('#activeChips button[data-chip="q"]').click();
      assert.strictEqual(await page.locator("#q").inputValue(), "", "individual q chip removed");
      assert.ok(await page.locator('#activeChips button[data-chip="field:cs"]').isVisible(), "other chips kept");

      // Reset all
      await page.locator("#resetAllFilters").click();
      assert.strictEqual(await page.locator("#activeChips").isHidden(), true, "Reset all hides activeChips");
      assert.strictEqual(await page.locator("#sort").inputValue(), "fit", "Reset all resets sort");

      // Reload & apply saved search from localStorage
      await page.reload();
      await ready(page);
      assert.ok((await page.locator("#savedBtn").innerText()).includes("1"), "saved search count persisted");
      await page.locator('#savedPanel .ss-item[data-saved="UK CS Funded"] .ss-apply').click();
      assert.strictEqual(await page.locator("#q").inputValue(), "uk");
      assert.strictEqual(await page.locator("#sort").inputValue(), "deadline");
      assert.strictEqual(await page.locator('#quickPanel button[data-quick="funded"]').getAttribute("aria-pressed"), "true");
      assert.ok((await page.locator("#fieldBtn").innerText()).includes("Computer Science"));
      await page.locator("#resetAllFilters").click();

      results.feature3 = "passed";

      // --- Feature 4: Evidence Comparison (cards + table + max 4 + tray + dialog + Differences only + quotes/sources + focus return) ---
      const cmpBtns = page.locator(".card .cmp-btn");
      await cmpBtns.nth(0).click();
      await cmpBtns.nth(1).click();
      await cmpBtns.nth(2).click();
      assert.ok(await page.locator("#compareTray").isVisible(), "compare tray visible");
      assert.ok(!(await page.locator("#compareTray").innerText()).includes("null"), "no literal 'null' text in compare tray");
      assert.ok((await page.locator("#openCompareBtn").innerText()).includes("3"));

      // Toggle 4th from Table view & verify 5th hits max-4 cap
      await page.locator("#vTable").click();
      const tblCmp = page.locator("table.grid .cmp-tbtn");
      assert.strictEqual(await tblCmp.nth(0).getAttribute("aria-pressed"), "true", "table row reflects compare state");
      await tblCmp.nth(3).click();
      assert.ok((await page.locator("#openCompareBtn").innerText()).includes("4"));
      await tblCmp.nth(4).click();
      assert.ok((await page.locator("#compareTray").innerText()).includes("Max 4"), "max 4 enforced");

      // Switch back to cards and open Compare dialog
      await page.locator("#vCards").click();
      await page.locator("#openCompareBtn").click();
      await page.waitForSelector("#compareDlg[open]");
      assert.strictEqual(await page.locator('#compareDlg tr[data-cmp-row="checked"]').count(), 1, "Checked dates row visible");
      const allRowsCount = await page.locator("#compareDlg tbody tr[data-cmp-row]").count();

      // Toggle Differences only
      await page.locator("#cmpDiffOnly").check();
      assert.strictEqual(await page.locator('#compareDlg tr[data-cmp-row="checked"]').count(), 1, "Checked dates row stays visible in Differences only");
      const diffRowsCount = await page.locator("#compareDlg tbody tr[data-cmp-row]").count();
      assert.ok(diffRowsCount <= allRowsCount, "Differences only hides identical rows");
      await page.locator("#cmpDiffOnly").uncheck();

      // Click a cell to expand verbatim official quote + clickable Source link
      const firstCell = page.locator("#compareDlg .cmp-cell").first();
      await firstCell.click();
      assert.strictEqual(await firstCell.getAttribute("aria-expanded"), "true");
      const evPanel = firstCell.locator("xpath=following-sibling::div[contains(@class,'cmp-ev')]");
      assert.ok(await evPanel.isVisible(), "evidence panel expanded");
      const srcHref = await evPanel.locator("a", { hasText: "Source" }).first().getAttribute("href");
      assert.ok(srcHref && srcHref.startsWith("https://"), "clickable https Source link in evidence panel");

      // Toggle Save inside Compare dialog: preserves exact focus AND does not collapse expanded quote cell
      const cmpStarBtn = page.locator("#compareDlg thead .cmp-col-acts button").first();
      assert.strictEqual((await cmpStarBtn.innerText()).trim(), "☆ Save");
      await cmpStarBtn.evaluate((el) => { window.__cmpStarBtn = el; el.focus(); });
      await page.keyboard.press("Enter");
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "1", "starCount updated inside compareDlg");
      assert.strictEqual((await cmpStarBtn.innerText()).trim(), "★ In plan", "compare star button label updated in place");
      assert.strictEqual(await cmpStarBtn.getAttribute("aria-pressed"), "true", "compare star button aria-pressed updated in place");
      assert.strictEqual(await page.evaluate(() => document.activeElement === window.__cmpStarBtn && window.__cmpStarBtn.isConnected), true, "starring in Compare preserves exact DOM focus");
      assert.strictEqual(await firstCell.getAttribute("aria-expanded"), "true", "starring in Compare keeps expanded cell expanded");
      assert.ok(await evPanel.isVisible(), "starring in Compare does not collapse expanded evidence panel");

      // Close Compare dialog via Escape and verify focus returns to #openCompareBtn and card .star synced
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#compareDlg[open]").count(), 0);
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), "openCompareBtn", "focus returned to #openCompareBtn");
      assert.strictEqual(await page.locator(".card .star").first().getAttribute("aria-pressed"), "true", "card .star synced after starring inside compareDlg");
      await page.locator(".card .star").first().click();
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "0");
      await page.locator("#clearCompareBtn").click();
      assert.strictEqual(await page.locator("#compareTray").isHidden(), true);

      results.feature4 = { status: "passed", allRowsCount, diffRowsCount };

      // --- Feature 5: Search Aliases & Accessibility ---
      // Verify "waterloo" count is 100% identical to baseline
      await page.fill("#q", "waterloo");
      const waterlooCards = await page.locator(".card").count();
      assert.strictEqual(waterlooCards, sample.baseWaterloo, `waterloo hits (${waterlooCards}) must equal baseline (${sample.baseWaterloo})`);

      const aliasChecks = {};
      for (const q of ["uk", "usa", "united states", "holland", "korea", "hk", "ml", "ai", "cse", "ece", "chemeng", "bme", "matsci", "astro", "biostats"]) {
        await page.fill("#q", q);
        const cnt = await page.locator("#summary b").innerText();
        const num = parseInt(cnt.replace(/,/g, ""), 10);
        assert.ok(num > 0, `Alias "${q}" returned ${num} matches`);
        aliasChecks[q] = num;
      }
      await page.fill("#q", "");

      // Detail dialog focus return to exact Details trigger button
      const firstDetailBtn = page.locator(".card button", { hasText: "Details" }).first();
      const firstPid = await firstDetailBtn.getAttribute("data-detail");
      await firstDetailBtn.click();
      await page.waitForSelector("#detail[open]");
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#detail[open]").count(), 0);
      const focusedAfterDetail = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-detail"));
      assert.strictEqual(focusedAfterDetail, firstPid, "focus returned to triggering Details button");

      // Keyboard navigation on tabs (ArrowRight / ArrowLeft / Home / End)
      await page.locator("#tab-find").focus();
      await page.keyboard.press("ArrowRight");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), "tab-plan");
      assert.strictEqual(await page.locator("#view-plan").isVisible(), true);
      await page.keyboard.press("End");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), "tab-guide");
      assert.strictEqual(await page.locator("#view-guide").isVisible(), true);
      await page.keyboard.press("ArrowLeft");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), "tab-plan");
      await page.keyboard.press("Home");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), "tab-find");
      assert.strictEqual(await page.locator("#view-find").isVisible(), true);

      results.feature5 = { status: "passed", waterlooCards, aliasCount: Object.keys(aliasChecks).length };
      await ctx.close();
    }

    // 5. Overhaul Feature A: Live Currency Switcher (INR -> USD -> EUR -> Local -> INR)
    {
      assert.ok(sample.paidUsd && sample.paidNonUsd, "found paid USD and paid non-USD sample programs");
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // Star paidUsd + paidNonUsd (+ paidNoWaiver if distinct) and isolate with "In my plan" chip
      const curIds = [sample.paidUsd.id, sample.paidNonUsd.id, sample.paidNoWaiver && sample.paidNoWaiver.id]
        .filter((v, i, a) => v && a.indexOf(v) === i);
      await page.evaluate((ids) => {
        localStorage.clear();
        localStorage.setItem("atlas2-stars", JSON.stringify(ids));
      }, curIds);
      await page.reload();
      await ready(page);
      await page.locator('#quickPanel button[data-quick="starred"]').click();

      const usdCardFee = page.locator(`.card[data-pid="${sample.paidUsd.id}"] .c-facts .key`).nth(1).locator("b");
      const nonUsdCardFee = page.locator(`.card[data-pid="${sample.paidNonUsd.id}"] .c-facts .key`).nth(1).locator("b");

      // Cards view: INR -> USD -> EUR -> LOCAL -> INR
      assert.strictEqual(await page.locator("#currencySel").inputValue(), "INR");
      const cardUsdInr = (await usdCardFee.innerText()).trim();
      const cardNonUsdInr = (await nonUsdCardFee.innerText()).trim();
      assert.ok(cardUsdInr.startsWith("₹"), `card USD program starts with ₹ in INR: ${cardUsdInr}`);
      assert.ok(cardNonUsdInr.startsWith("₹"), `card non-USD program starts with ₹ in INR: ${cardNonUsdInr}`);

      await page.selectOption("#currencySel", "USD");
      const cardUsdUsd = (await usdCardFee.innerText()).trim();
      const cardNonUsdUsd = (await nonUsdCardFee.innerText()).trim();
      assert.ok(cardUsdUsd.startsWith("$"), `card USD program starts with $ in USD: ${cardUsdUsd}`);
      assert.ok(cardNonUsdUsd.startsWith("$"), `card non-USD program starts with $ in USD: ${cardNonUsdUsd}`);

      // Table view live update
      await page.locator("#vTable").click();
      const tblUsdFee = page.locator(`table.grid tr[data-pid="${sample.paidUsd.id}"] td`).nth(4).locator(".cellbtn");
      assert.ok((await tblUsdFee.innerText()).trim().startsWith("$"), "table fee cell uses $ in USD");
      await page.selectOption("#currencySel", "EUR");
      assert.ok((await tblUsdFee.innerText()).trim().startsWith("€"), "table fee cell updates live to € in EUR");
      await page.locator("#vCards").click();

      const cardUsdEur = (await usdCardFee.innerText()).trim();
      const cardNonUsdEur = (await nonUsdCardFee.innerText()).trim();
      assert.ok(cardUsdEur.startsWith("€"), `card USD program starts with € in EUR: ${cardUsdEur}`);
      assert.ok(cardNonUsdEur.startsWith("€"), `card non-USD program starts with € in EUR: ${cardNonUsdEur}`);

      await page.selectOption("#currencySel", "LOCAL");
      assert.strictEqual((await usdCardFee.innerText()).trim(), sample.paidUsd.origCode, "card USD program shows original code in LOCAL");
      assert.strictEqual((await nonUsdCardFee.innerText()).trim(), sample.paidNonUsd.origCode, "card non-USD program shows original code in LOCAL");

      await page.selectOption("#currencySel", "INR");
      assert.strictEqual((await usdCardFee.innerText()).trim(), cardUsdInr, "card USD program restored to INR");
      assert.strictEqual((await nonUsdCardFee.innerText()).trim(), cardNonUsdInr, "card non-USD program restored to INR");

      // Evidence Drawer live currency updates (INR -> USD -> EUR -> LOCAL -> INR)
      await page.locator(`.card[data-pid="${sample.paidNonUsd.id}"] button[data-detail]`).click();
      await page.waitForSelector("#detail[open]");
      const drawerFeeRow = page.locator("#dBody .row", { hasText: "Application fee" }).first();
      const drawerPill = drawerFeeRow.locator(".pill");
      const drawerOrig = drawerFeeRow.locator(".hint.mono");

      assert.ok((await drawerPill.innerText()).trim().startsWith("₹"), "drawer fee pill in INR");
      assert.strictEqual((await drawerOrig.innerText()).trim(), sample.paidNonUsd.origCode, "drawer shows original currency tag when converted to INR");

      await page.evaluate(() => window.atlasTest.setCurrency("USD"));
      assert.ok((await drawerPill.innerText()).trim().startsWith("$"), "drawer fee pill updates live to USD");
      assert.strictEqual((await drawerOrig.innerText()).trim(), sample.paidNonUsd.origCode, "drawer shows original currency tag when converted to USD");

      await page.evaluate(() => window.atlasTest.setCurrency("EUR"));
      assert.ok((await drawerPill.innerText()).trim().startsWith("€"), "drawer fee pill updates live to EUR");
      assert.strictEqual((await drawerOrig.innerText()).trim(), sample.paidNonUsd.origCode, "drawer shows original currency tag when converted to EUR");

      await page.evaluate(() => window.atlasTest.setCurrency("LOCAL"));
      assert.strictEqual((await drawerPill.innerText()).trim(), sample.paidNonUsd.origCode, "drawer fee pill shows exact local fee in LOCAL");
      assert.strictEqual(await drawerOrig.count(), 0, "drawer hides duplicate original hint in LOCAL");

      await page.evaluate(() => window.atlasTest.setCurrency("INR"));
      assert.ok((await drawerPill.innerText()).trim().startsWith("₹"), "drawer fee pill returns to INR");
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#detail[open]").count(), 0);

      // Comparison Table live currency updates (INR -> USD -> EUR -> LOCAL -> INR)
      await page.locator(`.card[data-pid="${sample.paidUsd.id}"] .cmp-btn`).click();
      await page.locator(`.card[data-pid="${sample.paidNonUsd.id}"] .cmp-btn`).click();
      await page.locator("#openCompareBtn").click();
      await page.waitForSelector("#compareDlg[open]");
      const cmpFeeRow = page.locator('#compareDlg tr[data-cmp-row="app_fee"]');

      assert.ok((await cmpFeeRow.innerText()).includes("₹"), "compare table app_fee in INR");
      await page.evaluate(() => window.atlasTest.setCurrency("USD"));
      const cmpUsdText = await cmpFeeRow.innerText();
      assert.ok(cmpUsdText.includes("$") && cmpUsdText.includes(sample.paidNonUsd.origCode), `compare table app_fee in USD: ${cmpUsdText}`);
      await page.evaluate(() => window.atlasTest.setCurrency("EUR"));
      assert.ok((await cmpFeeRow.innerText()).includes("€"), "compare table app_fee in EUR");
      await page.evaluate(() => window.atlasTest.setCurrency("LOCAL"));
      const cmpLocText = await cmpFeeRow.innerText();
      assert.ok(cmpLocText.includes(sample.paidUsd.origCode) && cmpLocText.includes(sample.paidNonUsd.origCode), `compare table app_fee in LOCAL: ${cmpLocText}`);
      await page.evaluate(() => window.atlasTest.setCurrency("INR"));
      assert.ok((await cmpFeeRow.innerText()).includes("₹"), "compare table app_fee back to INR");
      await page.keyboard.press("Escape");
      await page.locator("#clearCompareBtn").click();

      // My plan fee KPI + checklist fee task (INR -> USD -> EUR -> LOCAL -> INR)
      await page.locator("#tab-plan").click();
      const kpiMain = page.locator("#planFeeKpi b");
      const kpiSub = page.locator("#planFeeKpi span");
      const feeTaskText = () => page.locator(`.todo[data-pid="${sample.paidUsd.id}"] li`, { hasText: "Pay the application fee" }).innerText();

      const planInr = (await kpiMain.innerText()).trim();
      assert.ok(planInr.startsWith("₹"), `My plan KPI in INR: ${planInr}`);
      assert.ok((await kpiSub.innerText()).includes("₹"), "My plan waivable subtotal in INR");
      assert.ok((await feeTaskText()).includes("₹"), "checklist fee task in INR");

      await page.selectOption("#currencySel", "USD");
      const planUsd = (await kpiMain.innerText()).trim();
      assert.ok(planUsd.startsWith("$"), `My plan KPI in USD: ${planUsd}`);
      assert.ok((await kpiSub.innerText()).includes("$"), "My plan waivable subtotal in USD");
      assert.ok((await feeTaskText()).includes("$"), "checklist fee task in USD");

      await page.selectOption("#currencySel", "EUR");
      const planEur = (await kpiMain.innerText()).trim();
      assert.ok(planEur.startsWith("€"), `My plan KPI in EUR: ${planEur}`);
      assert.ok((await kpiSub.innerText()).includes("€"), "My plan waivable subtotal in EUR");
      assert.ok((await feeTaskText()).includes("€"), "checklist fee task in EUR");

      await page.selectOption("#currencySel", "LOCAL");
      const planLocal = (await kpiMain.innerText()).trim();
      assert.ok(planLocal.includes("USD") && planLocal.includes(sample.paidNonUsd.cur), `My plan KPI in LOCAL splits currencies: ${planLocal}`);
      assert.ok((await feeTaskText()).includes(sample.paidUsd.origCode), "checklist fee task in LOCAL");

      await page.selectOption("#currencySel", "INR");
      assert.strictEqual((await kpiMain.innerText()).trim(), planInr, "My plan KPI returned to exact INR total");

      // Persistence across reload
      await page.selectOption("#currencySel", "EUR");
      await page.reload();
      await ready(page);
      assert.strictEqual(await page.locator("#currencySel").inputValue(), "EUR", "EUR persisted across reload");
      assert.strictEqual((await page.locator("#planFeeKpi b").innerText()).trim(), planEur, "My plan KPI stayed in EUR after reload");

      // Backup & Restore round-trip of preferences.currency
      const curBak = await waitDownload(page, () => page.locator("#planBackupBtn").click());
      const curBakJson = JSON.parse(curBak.text);
      assert.strictEqual(curBakJson.data.preferences.currency, "EUR", "exported backup captures EUR currency");
      const curBakFile = path.join(tmpDir, "currency-roundtrip.json");
      fs.writeFileSync(curBakFile, curBak.text);

      await page.selectOption("#currencySel", "GBP");
      assert.ok((await page.locator("#planFeeKpi b").innerText()).trim().startsWith("£"), "switched temporarily to GBP");
      await page.setInputFiles("#restoreFile", curBakFile);
      await page.waitForSelector("#restoreDlg[open]");
      await page.locator("#rApply").click();
      await page.waitForSelector("#planMsg.ok");
      assert.strictEqual(await page.locator("#currencySel").inputValue(), "EUR", "restore round-trip restored EUR currency");
      assert.strictEqual((await page.locator("#planFeeKpi b").innerText()).trim(), planEur, "My plan KPI updated back to EUR after restore");

      results.currencySwitcher = { status: "passed", kpi: { INR: planInr, USD: planUsd, EUR: planEur, LOCAL: planLocal } };
      await ctx.close();
    }

    // 6. Overhaul Feature B: Country Multi-Select Filter + Active Chips + Saved Searches + Backup/Restore
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // Select Japan in #pop-region
      await openSec(page, "#regionBtn");
      await page.locator('#regionPanel label[data-country="Japan"]').click();

      assert.ok((await page.locator("#regionBtn").innerText()).includes("Japan"), "regionBtn label shows Japan");
      const japanSummary = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(japanSummary, sample.japanCount, `Japan summary (${japanSummary}) matches exact count (${sample.japanCount})`);

      const japanCardCountries = await page.evaluate(() => {
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p.country]));
        return [...document.querySelectorAll(".card[data-pid]")].map(c => byId[c.getAttribute("data-pid")]);
      });
      assert.ok(japanCardCountries.length > 0 && japanCardCountries.every(c => c === "Japan"), "every visible card is strictly Japan");
      assert.ok(await page.locator('#activeChips button[data-chip="country:Japan"]').isVisible(), "Japan active chip visible");

      // Multi-select a 2nd country (Germany) in the same popover session
      await openSec(page, "#regionBtn");
      await page.locator('#regionPanel label[data-country="Germany"]').click();

      const twoSummary = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(twoSummary, sample.japanCount + sample.germanyCount, "Japan + Germany union count exact");
      const twoCardCountries = await page.evaluate(() => {
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p.country]));
        return [...document.querySelectorAll(".card[data-pid]")].map(c => byId[c.getAttribute("data-pid")]);
      });
      assert.ok(twoCardCountries.length > 0 && twoCardCountries.every(c => c === "Japan" || c === "Germany"), "every visible card is Japan or Germany");
      assert.ok(await page.locator('#activeChips button[data-chip="country:Japan"]').isVisible());
      assert.ok(await page.locator('#activeChips button[data-chip="country:Germany"]').isVisible());

      // Save preset with countries
      await openSec(page, "#savedBtn");
      await page.fill("#saveSearchName", "Japan & Germany");
      await page.locator("#saveSearchBtn").click();
      assert.strictEqual(await page.locator('#savedPanel .ss-item[data-saved="Japan & Germany"]').count(), 1);

      // Remove individual Japan chip -> only Germany remains
      await page.locator('#activeChips button[data-chip="country:Japan"]').click();
      assert.strictEqual(await page.locator('#activeChips button[data-chip="country:Japan"]').count(), 0, "Japan chip removed");
      assert.ok(await page.locator('#activeChips button[data-chip="country:Germany"]').isVisible(), "Germany chip remains");
      const gerSummary = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(gerSummary, sample.germanyCount, `Germany summary (${gerSummary}) matches exact count (${sample.germanyCount})`);
      const gerCardCountries = await page.evaluate(() => {
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p.country]));
        return [...document.querySelectorAll(".card[data-pid]")].map(c => byId[c.getAttribute("data-pid")]);
      });
      assert.ok(gerCardCountries.length > 0 && gerCardCountries.every(c => c === "Germany"), "every visible card is strictly Germany");

      // Reset, reload, apply Saved Search and verify countries restored
      await page.locator("#resetAllFilters").click();
      await page.reload();
      await ready(page);
      await openSec(page, "#savedBtn");
      await page.locator('#savedPanel .ss-item[data-saved="Japan & Germany"] .ss-apply').click();
      const restoredTwoSummary = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(restoredTwoSummary, sample.japanCount + sample.germanyCount, "Saved Search restored both countries");
      assert.ok(await page.locator('#activeChips button[data-chip="country:Japan"]').isVisible());
      assert.ok(await page.locator('#activeChips button[data-chip="country:Germany"]').isVisible());

      // Backup & Restore round-trip of profile.countries and savedSearches[].countries
      await page.locator(".card .star").first().click();
      await page.locator("#tab-plan").click();
      const cBak = await waitDownload(page, () => page.locator("#planBackupBtn").click());
      const cBakJson = JSON.parse(cBak.text);
      assert.deepStrictEqual(cBakJson.data.profile.countries.slice().sort(), ["Germany", "Japan"], "backup stores profile.countries");
      const savedEntry = cBakJson.data.savedSearches.find(s => s.name === "Japan & Germany");
      assert.ok(savedEntry && savedEntry.countries.includes("Japan") && savedEntry.countries.includes("Germany"), "backup stores savedSearches.countries");
      const cBakFile = path.join(tmpDir, "country-roundtrip.json");
      fs.writeFileSync(cBakFile, cBak.text);

      await page.evaluate(() => {
        localStorage.setItem("atlas2-profile", JSON.stringify({ fields: [], regions: [], countries: [] }));
        localStorage.setItem("atlas2-saved-searches", "[]");
      });
      await page.reload();
      await ready(page);
      await page.setInputFiles("#restoreFile", cBakFile);
      await page.waitForSelector("#restoreDlg[open]");
      await page.locator('#restoreDlg input[name="rMode"][value="replace"]').check();
      await page.locator("#rApply").click();
      await page.waitForSelector("#planMsg.ok");

      await page.locator("#tab-find").click();
      const postRestoreCount = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(postRestoreCount, sample.japanCount + sample.germanyCount, "Restore reinstated country filter live");
      assert.ok(await page.locator('#activeChips button[data-chip="country:Japan"]').isVisible());
      assert.ok(await page.locator('#activeChips button[data-chip="country:Germany"]').isVisible());

      results.countryFilter = { status: "passed", japanCount: sample.japanCount, germanyCount: sample.germanyCount };
      await ctx.close();
    }

    // 7. Overhaul Feature C: Slide-Over Evidence Drawer (no 480px void, full-width Table, right-docked geometry, inline stage selector, focus return)
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // No permanent 480px empty void when #detail is closed; results use full remaining width
      const closedLayout = await page.evaluate(() => ({
        hasEmptyPane: Boolean(document.querySelector(".pane-empty")),
        docked: document.body.classList.contains("detail-docked"),
        resRect: document.querySelector(".results-col").getBoundingClientRect().toJSON(),
        vw: window.innerWidth
      }));
      assert.strictEqual(closedLayout.hasEmptyPane, false, "no permanent empty right pane");
      assert.strictEqual(closedLayout.docked, false, "detail-docked class off when #detail closed");
      assert.ok(closedLayout.resRect.width >= 1050 && closedLayout.resRect.right >= closedLayout.vw - 2,
        `results column uses full width when #detail closed (width=${closedLayout.resRect.width}, right=${closedLayout.resRect.right})`);

      // Table view uses full width (no 480px void) and opens #detail as modal
      await page.locator("#vTable").click();
      const tblGeom = await page.evaluate(() => ({
        docked: document.body.classList.contains("detail-docked"),
        wrapRect: document.querySelector(".tablewrap").getBoundingClientRect().toJSON(),
        vw: window.innerWidth
      }));
      assert.strictEqual(tblGeom.docked, false, "Table view never reserves docked right pane");
      assert.ok(tblGeom.wrapRect.width >= 1050 && tblGeom.wrapRect.right >= tblGeom.vw - 24,
        `Table view uses full width (width=${tblGeom.wrapRect.width}, right=${tblGeom.wrapRect.right})`);
      await page.locator("table.grid .cellbtn").first().click();
      await page.waitForSelector("#detail[open]");
      assert.strictEqual(await page.evaluate(() => document.getElementById("detail").matches(":modal")), true, "Table view opens #detail as modal");
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#detail[open]").count(), 0);
      await page.locator("#vCards").click();

      const firstDetailBtn = page.locator(".card button[data-detail]").first();
      const pid = await firstDetailBtn.getAttribute("data-detail");
      await firstDetailBtn.click();
      await page.waitForSelector("#detail[open]");
      await page.waitForTimeout(250);

      // Right-docked full-height geometry check on desktop
      const geom = await page.evaluate(() => {
        const rect = document.getElementById("detail").getBoundingClientRect();
        return { right: rect.right, left: rect.left, top: rect.top, height: rect.height, width: rect.width, vw: window.innerWidth, vh: window.innerHeight };
      });
      assert.ok(geom.right >= geom.vw - 2, `drawer right (${geom.right}) docked to viewport right (${geom.vw})`);
      assert.ok(geom.top + geom.height >= geom.vh - 2, `detail pane bottom (${geom.top + geom.height}) reaches viewport bottom (${geom.vh})`);
      assert.ok(geom.top <= 80, `detail pane top (${geom.top}) docked under the top bar`);
      assert.strictEqual(await page.evaluate(() => document.getElementById("detail").matches(":modal")), false, "desktop detail pane is non-modal");
      // Clicking another row updates the docked pane in place (wait for async detail shard)
      const secondBtn = page.locator(".card button[data-detail]").nth(1);
      const pid2 = await secondBtn.getAttribute("data-detail");
      await secondBtn.click();
      await page.waitForSelector(`.card.sel[data-pid="${pid2}"]`, { timeout: 5000 });
      assert.strictEqual(await page.locator("#detail[open]").count(), 1, "pane stays open on row switch");
      assert.ok(await page.locator(`.card.sel[data-pid="${pid2}"]`).count() === 1, "second row marked selected");
      await firstDetailBtn.click();
      await page.waitForSelector(`.card.sel[data-pid="${pid}"]`, { timeout: 5000 });
      assert.ok(geom.width <= 644 && geom.width >= 400, `drawer width (${geom.width}) is right slide-over panel`);

      // Unstarred: no inline stage selector yet (and no literal "null" text node)
      assert.strictEqual(await page.locator("#detailStage").count(), 0, "inline stage selector hidden when unstarred");
      assert.ok(!(await page.locator("#dActions").innerText()).includes("null"), "no literal 'null' text in unstarred drawer actions");

      // Star inside drawer -> inline stage selector appears immediately
      await page.locator("#dActions button", { hasText: "Add to My plan" }).click();
      assert.strictEqual(await page.locator("#detailStage").count(), 1, "inline stage selector appears when starred");
      assert.strictEqual(await page.locator("#detailStage").inputValue(), "Researching");
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "1");

      // Update stage inside drawer
      await page.selectOption("#detailStage", "Contacting");
      assert.strictEqual(await page.locator("#detailStage").inputValue(), "Contacting");

      // Close via Escape -> focus returns cleanly + card star synced
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#detail[open]").count(), 0);
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-detail")), pid, "Escape returned focus to exact Details button");
      assert.strictEqual(await page.locator(`.card[data-pid="${pid}"] .star`).getAttribute("aria-pressed"), "true", "card star synced");

      // Switch to My plan -> stage synced, open drawer from My plan, update stage again, close via #dClose
      await page.locator("#tab-plan").click();
      assert.strictEqual(await page.locator(`.todo[data-pid="${pid}"] .plan-stage`).inputValue(), "Contacting", "drawer stage synced to My plan");
      await page.locator(`.todo[data-pid="${pid}"] button[data-detail="${pid}"]`).click();
      await page.waitForSelector("#detail[open]");
      assert.strictEqual(await page.locator("#detailStage").inputValue(), "Contacting", "re-opened drawer shows Contacting");
      await page.selectOption("#detailStage", "Interview");
      await page.locator("#dClose").click();
      assert.strictEqual(await page.locator("#detail[open]").count(), 0);
      assert.strictEqual(await page.locator(`.todo[data-pid="${pid}"] .plan-stage`).inputValue(), "Interview", "My plan stage updated immediately after closing drawer");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-detail")), pid, "Close button returned focus cleanly to My plan Details button");

      results.evidenceDrawer = { status: "passed", geom: { width: Math.round(geom.width), height: Math.round(geom.height), right: Math.round(geom.right), vw: geom.vw, vh: geom.vh } };
      await ctx.close();
    }

    // 8. Overhaul Feature D: Quick Filters (Hide passed, No GRE & English waiver alongside existing chips)
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // "Hide passed" quick filter hides passed deadlines even with blank Situation (0 answered)
      assert.strictEqual(await page.locator('#sitBody button[aria-pressed="true"]').count(), 0, "Situation starts blank");
      const hidePassedBtn = page.locator('#quickPanel button[data-quick="open"]');
      assert.strictEqual((await hidePassedBtn.innerText()).trim(), "Hide passed");
      await hidePassedBtn.click();
      assert.strictEqual(await hidePassedBtn.getAttribute("aria-pressed"), "true");
      assert.ok(await page.locator('#activeChips button[data-chip="quick:open"]').isVisible(), "Hide passed active chip shown");
      const openGot = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(openGot, sample.total - sample.passedCount, `Hide passed count (${openGot}) === expected (${sample.total - sample.passedCount})`);
      if (sample.passedCount > 0) assert.ok(openGot < sample.total, "Hide passed actually removes passed deadlines with blank Situation");
      const noPassedVisible = await page.evaluate(() => {
        const now = new Date();
        const todayIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p]));
        const pids = [...document.querySelectorAll(".card[data-pid]")].map(c => c.getAttribute("data-pid"));
        return pids.length > 0 && pids.every(id => {
          const dl = byId[id].f.deadline.code;
          return !(/^\d{4}-\d{2}-\d{2}$/.test(dl) && dl < todayIso);
        });
      });
      assert.strictEqual(noPassedVisible, true, "every visible card under Hide passed has non-passed deadline");
      await page.locator('#activeChips button[data-chip="quick:open"]').click();
      assert.strictEqual(parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10), sample.total, "clearing Hide passed restores full count");

      // No GRE chip
      await page.locator('#quickPanel button[data-quick="nogre"]').click();
      assert.strictEqual(await page.locator('#quickPanel button[data-quick="nogre"]').getAttribute("aria-pressed"), "true");
      assert.ok(await page.locator('#activeChips button[data-chip="quick:nogre"]').isVisible(), "No GRE active chip shown");
      const noGreGot = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(noGreGot, sample.noGreCount, `No GRE count (${noGreGot}) === expected (${sample.noGreCount})`);
      const noGreAllValid = await page.evaluate(() => {
        const gOk = new Set(["Not required", "Not considered", "Optional"]);
        const sOk = new Set(["No subject test", "Not required", "Not considered", "Optional"]);
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p]));
        const pids = [...document.querySelectorAll(".card[data-pid]")].map(c => c.getAttribute("data-pid"));
        return pids.length > 0 && pids.every(id => gOk.has(byId[id].f.gre_general.code) && sOk.has(byId[id].f.gre_subject.code));
      });
      assert.strictEqual(noGreAllValid, true, "every visible No GRE card satisfies GRE General + Subject rules");

      // Combine No GRE + Fully funded
      await page.locator('#quickPanel button[data-quick="funded"]').click();
      const fundedNoGreGot = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(fundedNoGreGot, sample.fundedNoGreCount, `Fully funded + No GRE (${fundedNoGreGot}) === expected (${sample.fundedNoGreCount})`);

      // Remove No GRE via active chip & toggle off funded
      await page.locator('#activeChips button[data-chip="quick:nogre"]').click();
      assert.strictEqual(await page.locator('#quickPanel button[data-quick="nogre"]').getAttribute("aria-pressed"), "false");
      await page.locator('#quickPanel button[data-quick="funded"]').click();

      // English waiver chip
      await page.locator('#quickPanel button[data-quick="engwaiver"]').click();
      assert.strictEqual(await page.locator('#quickPanel button[data-quick="engwaiver"]').getAttribute("aria-pressed"), "true");
      assert.ok(await page.locator('#activeChips button[data-chip="quick:engwaiver"]').isVisible(), "English waiver active chip shown");
      const engWGot = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(engWGot, sample.engWaiverCount, `English waiver count (${engWGot}) === expected (${sample.engWaiverCount})`);
      const engWAllValid = await page.evaluate(() => {
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p]));
        const pids = [...document.querySelectorAll(".card[data-pid]")].map(c => c.getAttribute("data-pid"));
        return pids.length > 0 && pids.every(id => byId[id].f.english_waiver.code === "Yes" || byId[id].f.english_waiver.code === "Conditional");
      });
      assert.strictEqual(engWAllValid, true, "every visible English waiver card is Yes or Conditional");

      // Combine English waiver + No fee or waiver
      await page.locator('#quickPanel button[data-quick="nofee"]').click();
      const noFeeEngWGot = parseInt((await page.locator("#summary b").innerText()).replace(/,/g, ""), 10);
      assert.strictEqual(noFeeEngWGot, sample.noFeeEngWaiverCount, `No fee + English waiver (${noFeeEngWGot}) === expected (${sample.noFeeEngWaiverCount})`);

      await page.locator("#resetAllFilters").click();
      assert.strictEqual(await page.locator("#activeChips").isHidden(), true);

      results.quickFilters = { status: "passed", openCount: openGot, noGreCount: noGreGot, fundedNoGreCount: fundedNoGreGot, engWaiverCount: engWGot, noFeeEngWaiverCount: noFeeEngWGot };
      await ctx.close();
    }

    // 9. Responsive 0px overflow + 0 deadline .key truncation across 360/390/768/1280/1440px + 1280px modal + Guide TOC at y=0
    results.responsiveOverflow = {};
    const viewports = [
      { width: 360, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      { width: 768, height: 1024, isMobile: false, hasTouch: true, deviceScaleFactor: 1 },
      { width: 1280, height: 800, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
      { width: 1440, height: 900, isMobile: false, hasTouch: false, deviceScaleFactor: 1 }
    ];
    const findDeadlineTruncations = (page) => page.evaluate(() => {
      const bad = [];
      for (const key of document.querySelectorAll('.card .key[data-k="deadline"]')) {
        for (const el of key.querySelectorAll("b, span")) {
          const cs = getComputedStyle(el);
          if (cs.display === "none" || el.clientWidth === 0) continue;
          if (el.scrollWidth > el.clientWidth) {
            bad.push({ tag: el.tagName, text: el.textContent, sw: el.scrollWidth, cw: el.clientWidth });
          }
        }
      }
      return bad;
    });
    for (const vp of viewports) {
      const { ctx, page } = await open(browser, { viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await page.evaluate(({ upcoming, inferred, withFundingTs }) => {
        localStorage.clear();
        localStorage.setItem("atlas2-stars", JSON.stringify([upcoming, inferred, withFundingTs].filter(Boolean)));
      }, sample);
      await page.reload();
      await ready(page);

      const ov = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const ovFind = await ov();
      const truncClosed = await findDeadlineTruncations(page);
      assert.deepStrictEqual(truncClosed, [], `zero .key deadline truncation at ${vp.width}px: ${JSON.stringify(truncClosed.slice(0, 3))}`);

      // Activate quick chips + country filter + compare tray
      await quickTap(page, "funded");
      await quickTap(page, "nogre");
      await page.locator(".card .cmp-btn").nth(0).click();
      await page.locator(".card .cmp-btn").nth(1).click();
      const ovFindBusy = await ov();

      // Slide-over Evidence Drawer open
      await page.locator(".card button[data-detail]").first().click();
      await page.waitForSelector("#detail[open]");
      const ovDetailDlg = await ov();
      if (vp.width === 1280) {
        assert.strictEqual(await page.evaluate(() => document.getElementById("detail").matches(":modal")), true, "1280px #detail opens as modal");
        assert.strictEqual(await page.evaluate(() => document.body.classList.contains("detail-docked")), false, "1280px #detail does not dock");
      }
      if (vp.width === 1440) {
        const truncDocked = await findDeadlineTruncations(page);
        assert.deepStrictEqual(truncDocked, [], `zero .key deadline truncation at 1440px docked: ${JSON.stringify(truncDocked.slice(0, 3))}`);
      }
      await page.locator("#dClose").click();

      // Compare dialog open
      await page.locator("#openCompareBtn").click();
      await page.waitForSelector("#compareDlg[open]");
      const ovCompareDlg = await ov();
      await page.locator("#cClose").click();
      await page.locator("#clearCompareBtn").click();

      await page.locator("#tab-plan").click();
      await page.waitForTimeout(150);
      const ovPlan = await ov();

      await page.locator("#tab-guide").click();
      await page.waitForTimeout(150);
      const ovGuide = await ov();
      if (vp.width === 1440) {
        const guideState = await page.evaluate(() => ({
          scrollY: window.scrollY,
          onIds: [...document.querySelectorAll("#guideBody .toc a.on")].map(a => a.dataset.toc),
          curIds: [...document.querySelectorAll('#guideBody .toc a[aria-current="true"]')].map(a => a.dataset.toc)
        }));
        assert.strictEqual(guideState.scrollY, 0, "Guide starts at y=0");
        assert.deepStrictEqual(guideState.onIds, ["g-sources"], "Guide TOC highlights g-sources at y=0");
        assert.deepStrictEqual(guideState.curIds, ["g-sources"], "Guide TOC sets aria-current on g-sources at y=0");
      }

      assert.strictEqual(ovFind, 0, `Programs overflow at ${vp.width}px: ${ovFind}`);
      assert.strictEqual(ovFindBusy, 0, `Programs+chips+tray overflow at ${vp.width}px: ${ovFindBusy}`);
      assert.strictEqual(ovDetailDlg, 0, `Evidence Drawer overflow at ${vp.width}px: ${ovDetailDlg}`);
      assert.strictEqual(ovCompareDlg, 0, `Compare dialog overflow at ${vp.width}px: ${ovCompareDlg}`);
      assert.strictEqual(ovPlan, 0, `My plan overflow at ${vp.width}px: ${ovPlan}`);
      assert.strictEqual(ovGuide, 0, `Guide overflow at ${vp.width}px: ${ovGuide}`);
      results.responsiveOverflow[vp.width] = { find: ovFind, findBusy: ovFindBusy, detailDlg: ovDetailDlg, compareDlg: ovCompareDlg, plan: ovPlan, guide: ovGuide, truncations: truncClosed.length };
      await ctx.close();
    }

    // 10. Overhaul v2: rail collapse persistence, mobile Filters sheet, mobile detail sheet, legacy state migration
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await page.locator("#railCollapse").click();
      assert.ok(await page.locator("#findLayout.rail-collapsed").count() === 1, "rail collapses");
      await page.reload();
      await ready(page);
      assert.ok(await page.locator("#findLayout.rail-collapsed").count() === 1, "rail collapse persisted");
      assert.strictEqual(JSON.parse(await page.evaluate(() => localStorage.getItem("atlas2-rail"))).collapsed, true);
      await page.locator("#railCollapse").click();
      assert.ok(await page.locator("#findLayout.rail-collapsed").count() === 0, "rail re-expands");
      await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, errors, requests);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      await page.locator("#filtersBtn").click();
      await page.waitForSelector("#rail.sheet-open");
      assert.ok(await page.evaluate(() => document.documentElement.classList.contains("locked")), "page scroll locked under sheet");
      await page.locator('.sheet-tabs button[data-sec="quick"]').click();
      await page.locator('#quickPanel button[data-quick="funded"]').click();
      const showTxt = (await page.locator("#sheetShow").innerText()).trim();
      assert.ok(/^Show [\d,]+ programs?$/.test(showTxt), `sheet footer: ${showTxt}`);
      assert.strictEqual((await page.locator("#filterCount").innerText()).trim(), "1", "filter badge counts quick filter");
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#rail.sheet-open").count(), 0, "Esc closes sheet");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), "filtersBtn", "focus returns to Filters");
      await page.locator("#filtersBtn").click();
      await page.locator("#sheetReset").click();
      await page.locator("#sheetShow").click();
      assert.strictEqual(await page.locator("#rail.sheet-open").count(), 0, "Show N closes sheet");
      const expectedTotalPrefix = await page.evaluate(() => window.atlasTest.programs.length.toLocaleString("en-IN") + " of");
      assert.ok((await page.locator("#summary").innerText()).startsWith(expectedTotalPrefix), `reset restores full list (${expectedTotalPrefix})`);
      // Mobile detail as modal bottom sheet
      const btn = page.locator(".card button[data-detail]").first();
      const pid = await btn.getAttribute("data-detail");
      await btn.click();
      await page.waitForSelector("#detail[open]");
      assert.strictEqual(await page.evaluate(() => document.getElementById("detail").matches(":modal")), true, "mobile detail is modal sheet");
      await page.keyboard.press("Escape");
      assert.strictEqual(await page.locator("#detail[open]").count(), 0, "Esc closes detail sheet");
      assert.strictEqual(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-detail")), pid, "focus returns to Details");
      await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      const legacyPid = sample.upcoming;
      await page.addInitScript((pid) => {
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("atlas2-profile", JSON.stringify({ fields: [], regions: [], countries: ["Japan"] }));
        localStorage.setItem("atlas2-stars", JSON.stringify([pid]));
        localStorage.setItem("atlas2-done", JSON.stringify({}));
        localStorage.setItem("atlas2-plan-meta", JSON.stringify({ [pid]: { stage: "Contacting", note: "legacy note" } }));
        localStorage.setItem("atlas2-saved-searches", JSON.stringify([{ name: "Legacy", fields: [], regions: [], countries: ["Japan"], quick: [] }]));
        localStorage.setItem("atlas2-currency", JSON.stringify("USD"));
        localStorage.setItem("atlas2-tab", JSON.stringify("plan"));
      }, legacyPid);
      await page.goto(file, { waitUntil: "load" });
      await ready(page);
      assert.strictEqual(await page.locator("#view-plan").isVisible(), true, "legacy tab restored");
      assert.strictEqual((await page.locator("#starCount").innerText()).trim(), "1", "legacy stars restored");
      assert.strictEqual(await page.locator(`.todo[data-pid="${legacyPid}"] .plan-stage`).inputValue(), "Contacting", "legacy stage restored");
      await page.locator("#tab-find").click();
      assert.strictEqual(await page.locator("#currencySel").inputValue(), "USD", "legacy currency restored");
      assert.ok(await page.locator('#activeChips button[data-chip="country:Japan"]').isVisible(), "legacy country filter restored");
      results.overhaulV2 = { status: "passed" };
      await ctx.close();
    }

    // 11. Codex PR #4 Fit Engine (english: "test" — new-scale TOEFL, PBT 550, TOEFL-or-IELTS alternative) & sanitizeProfile
    {
      const { ctx, page } = await open(browser, { viewport: { width: 1440, height: 900 } }, errors, requests);
      await page.addInitScript(() => {
        if (sessionStorage.getItem("seeded_invalid_prof")) return;
        sessionStorage.setItem("seeded_invalid_prof", "1");
        localStorage.setItem("atlas2-profile", JSON.stringify({
          degree: "bogus", sgre: "maybe", ggre: "123", english: "invalid",
          fees: "free", funding: "nope", supervisor: "idk", fields: [], regions: [], countries: []
        }));
      });
      await page.goto(file, { waitUntil: "load" });
      await ready(page);

      // sanitizeProfile strips invalid stored enum values so only valid fees:"free" counts (1/7)
      assert.strictEqual(await page.locator('#sitBody button[aria-pressed="true"]').count(), 1, "sanitizeProfile strips invalid stored enum strings");
      assert.strictEqual((await page.locator("#sitCount").innerText()).trim(), "1/7", `answered meter reflects only valid enums: ${await page.locator("#sitCount").innerText()}`);

      // Evaluate PR #4 english:"test" rules via window.atlasTest
      const fitChecks = await page.evaluate((s) => {
        const byId = Object.fromEntries(window.atlasTest.programs.map(p => [p.id, p]));
        const blank = { degree: "", sgre: "", ggre: "", english: "test", fees: "", funding: "", supervisor: "", toefl: "", ielts: "" };
        const run = (prof, prog) => {
          window.atlasTest.setProfile(Object.assign({}, blank, prof));
          return window.atlasTest.fit(prog);
        };
        const out = {};

        // 1) TOEFL <n> (new scale): pass/fail with 1-6 score AND warning with 0-120 score
        if (s.toeflNewScale) {
          const p = byId[s.toeflNewScale.id];
          const min = s.toeflNewScale.min;
          out.newPass = run({ toefl: String(Math.min(6, min + 0.5)) }, p);
          out.newFail = run({ toefl: String(Math.max(1, min - 0.5)) }, p);
          out.newOldScaleWarn = run({ toefl: "100" }, p);
        }

        // 2) PBT 550 warning (real record if present + non-passed clone)
        if (s.toeflPbt) {
          out.pbtReal = run({ toefl: "100" }, byId[s.toeflPbt.id]);
        }
        const baseProg = byId[(s.toeflAndIelts && s.toeflAndIelts.id) || s.upcoming || s.p0];
        const pbtClone = Object.assign({}, baseProg, {
          f: Object.assign({}, baseProg.f, {
            deadline: { code: "Rolling" },
            toefl_min: { code: "550" },
            ielts_min: { code: "Not stated" }
          })
        });
        out.pbtClone = run({ toefl: "100" }, pbtClone);

        // 3) TOEFL-or-IELTS alternative (old-scale + IELTS)
        if (s.toeflAndIelts) {
          const p = byId[s.toeflAndIelts.id];
          const lowT = String(Math.max(20, s.toeflAndIelts.toefl - 20));
          const hiT = String(Math.min(120, s.toeflAndIelts.toefl + 15));
          const lowI = String(Math.max(4.0, s.toeflAndIelts.ielts - 1.5));
          const hiI = String(Math.min(9.0, s.toeflAndIelts.ielts + 1.0));
          out.oldScaleWithNewScoreWarn = run({ toefl: "5" }, p);
          out.failToeflPassIelts = run({ toefl: lowT, ielts: hiI }, p);
          out.passToeflFailIelts = run({ toefl: hiT, ielts: lowI }, p);
          out.failBoth = run({ toefl: lowT, ielts: lowI }, p);
          out.warnToeflFailIelts = run({ toefl: "5", ielts: lowI }, p);
        }

        // 4) TOEFL-or-IELTS alternative (new-scale + IELTS)
        if (s.toeflNewAndIelts) {
          const p = byId[s.toeflNewAndIelts.id];
          const lowT = String(Math.max(1, s.toeflNewAndIelts.toeflMin - 1.0));
          const hiT = String(Math.min(6, s.toeflNewAndIelts.toeflMin + 0.5));
          const lowI = String(Math.max(4.0, s.toeflNewAndIelts.ielts - 1.5));
          const hiI = String(Math.min(9.0, s.toeflNewAndIelts.ielts + 1.0));
          out.newFailToeflPassIelts = run({ toefl: lowT, ielts: hiI }, p);
          out.newPassToeflFailIelts = run({ toefl: hiT, ielts: lowI }, p);
          out.newWarnToeflFailIelts = run({ toefl: "100", ielts: lowI }, p);
          out.newWarnToeflPassIelts = run({ toefl: "100", ielts: hiI }, p);
        }

        // 5) Not required
        if (s.toeflNotReq) {
          out.notReq = run({ toefl: "50", ielts: "4.0" }, byId[s.toeflNotReq.id]);
        }

        return out;
      }, sample);

      assert.ok(fitChecks.newPass && fitChecks.newFail && fitChecks.newOldScaleWarn, "tested new-scale TOEFL program");
      assert.strictEqual(fitChecks.newPass.status, "match", "new-scale TOEFL passing score => match");
      assert.ok(fitChecks.newPass.reasons.some(r => r.tone === "good" && /new scale/i.test(r.text)), "new-scale pass reason is good");
      assert.strictEqual(fitChecks.newFail.status, "obstacle", "new-scale TOEFL failing score => obstacle");
      assert.ok(fitChecks.newFail.reasons.some(r => r.tone === "bad" && /new scale/i.test(r.text)), "new-scale fail reason is bad");
      assert.strictEqual(fitChecks.newOldScaleWarn.status, "check", "0-120 score vs 1-6 new-scale program => check (warn)");
      assert.ok(fitChecks.newOldScaleWarn.reasons.some(r => r.tone === "warn" && /1–6 scale/i.test(r.text)), "0-120 score vs new-scale emits warn reason");
      assert.strictEqual(fitChecks.newOldScaleWarn.reasons.some(r => r.tone === "bad"), false, "0-120 score vs new-scale is not bad");

      assert.strictEqual(fitChecks.pbtClone.status, "check", "PBT 550 with 100 score => check (warn)");
      assert.ok(fitChecks.pbtClone.reasons.some(r => r.tone === "warn" && /paper-based TOEFL 550/i.test(r.text)), "PBT 550 emits paper-based warn reason");
      assert.strictEqual(fitChecks.pbtClone.reasons.some(r => r.tone === "bad"), false, "PBT 550 does not emit bad reason");
      if (fitChecks.pbtReal) {
        assert.ok(fitChecks.pbtReal.reasons.some(r => r.tone === "warn" && /paper-based TOEFL 550/i.test(r.text)), "real PBT program emits paper-based TOEFL 550 warn");
        assert.strictEqual(fitChecks.pbtReal.reasons.some(r => r.tone === "bad" && /TOEFL/i.test(r.text)), false, "real PBT program never emits bad TOEFL reason");
      }

      assert.ok(fitChecks.failToeflPassIelts && fitChecks.passToeflFailIelts, "tested TOEFL-or-IELTS alternative");
      assert.strictEqual(fitChecks.oldScaleWithNewScoreWarn.status, "check", "1-6 score vs old-scale TOEFL => check (warn)");
      assert.strictEqual(fitChecks.failToeflPassIelts.status, "match", "failing TOEFL + passing IELTS => match (NOT obstacle)");
      assert.ok(fitChecks.failToeflPassIelts.reasons.length >= 1 && fitChecks.failToeflPassIelts.reasons.every(r => r.tone === "good"), "failing TOEFL + passing IELTS emits only good reason");
      assert.strictEqual(fitChecks.passToeflFailIelts.status, "match", "passing TOEFL + failing IELTS => match (NOT obstacle)");
      assert.ok(fitChecks.passToeflFailIelts.reasons.length >= 1 && fitChecks.passToeflFailIelts.reasons.every(r => r.tone === "good"), "passing TOEFL + failing IELTS emits only good reason");
      assert.strictEqual(fitChecks.failBoth.status, "obstacle", "failing both TOEFL and IELTS => obstacle");
      assert.strictEqual(fitChecks.warnToeflFailIelts.status, "check", "warned TOEFL + failing IELTS => check (NOT obstacle)");

      if (fitChecks.newFailToeflPassIelts) {
        assert.strictEqual(fitChecks.newFailToeflPassIelts.status, "match", "failing new-scale TOEFL + passing IELTS => match");
        assert.strictEqual(fitChecks.newPassToeflFailIelts.status, "match", "passing new-scale TOEFL + failing IELTS => match");
        assert.strictEqual(fitChecks.newWarnToeflFailIelts.status, "check", "warned new-scale TOEFL + failing IELTS => check");
        assert.strictEqual(fitChecks.newWarnToeflPassIelts.status, "match", "warned new-scale TOEFL + passing IELTS => match");
      }
      if (fitChecks.notReq) {
        assert.strictEqual(fitChecks.notReq.status, "match", "Not required English test => match even with low scores");
        assert.ok(fitChecks.notReq.reasons.some(r => r.tone === "good" && /No English test required/i.test(r.text)));
      }

      results.pr4FitAndSanitize = { status: "passed" };
      await ctx.close();
    }

    assert.deepStrictEqual(errors, [], "Zero console/page errors");
    assert.deepStrictEqual(requests, [], "Zero external network requests");
    console.log(JSON.stringify({ ok: true, results, errors, requests }, null, 2));
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
