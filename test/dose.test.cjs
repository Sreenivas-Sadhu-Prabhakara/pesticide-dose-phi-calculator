"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../assets/dose.js");

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// The worked example on the page and in the README (illustrative numbers, not a real label).
function exampleRaw(over) {
  return Object.assign({
    crop: "Example crop", pest: "Example pest", product: "Example product",
    regNo: "", country: "IN", unit: "ml", basis: "area", per: "acre",
    dose: "200", water: "200", phiDays: "7", reiHours: "24", maxApps: "2", ai: "5", aiUnit: "pct", notes: ""
  }, over || {});
}
function entry(over) {
  const v = D.validateEntry(exampleRaw(over));
  assert.deepEqual(v.errors, []);
  return v.entry;
}
const field = (over) => Object.assign({
  area: "2.5", areaUnit: "acre", tankL: "16", sprayDate: "2026-12-10", sprayTime: "07:30",
  harvestDate: "", buyerPhiDays: "", appsDone: "0"
}, over || {});

test("parseNum is strict", () => {
  assert.equal(D.parseNum("12.5"), 12.5);
  assert.equal(D.parseNum("1,000"), 1000);
  assert.equal(D.parseNum(".5"), 0.5);
  assert.equal(D.parseNum(""), null);
  assert.ok(Number.isNaN(D.parseNum("-1")));
  assert.ok(Number.isNaN(D.parseNum("1e3")));
  assert.ok(Number.isNaN(D.parseNum("abc")));
});

test("date helpers do calendar arithmetic in UTC", () => {
  assert.equal(D.addDays("2026-12-10", 7), "2026-12-17");
  assert.equal(D.addDays("2026-12-28", 7), "2027-01-04");
  assert.equal(D.addDays("2028-02-25", 7), "2028-03-03"); // leap year
  assert.equal(D.addDays("2027-02-25", 7), "2027-03-04");
  assert.equal(D.addDays("2026-12-10", 0), "2026-12-10");
  assert.equal(D.addHours("2026-12-31", "22:00", 4), "2027-01-01 02:00");
  assert.equal(D.addHours("2026-12-10", "07:30", 12.5), "2026-12-10 20:00");
  assert.equal(D.daysBetween("2026-12-15", "2026-12-20"), 5);
  assert.ok(D.isDate("2028-02-29"));
  assert.ok(!D.isDate("2027-02-29"));
  assert.ok(D.isTime("23:59") && !D.isTime("24:00"));
});

test("validateEntry requires the label essentials", () => {
  const v = D.validateEntry({ crop: "", pest: "", product: "", dose: "-1", water: "0", phiDays: "2.5" });
  assert.ok(v.errors.some((e) => /Crop/.test(e)));
  assert.ok(v.errors.some((e) => /Pest/.test(e)));
  assert.ok(v.errors.some((e) => /Product/.test(e)));
  assert.ok(v.errors.some((e) => /Label dose must be a plain number/.test(e)));
  assert.ok(v.errors.some((e) => /Spray volume.*more than zero/.test(e)));
  assert.ok(v.errors.some((e) => /PHI.*whole number/.test(e)));
  assert.deepEqual(D.validateEntry(exampleRaw({ ai: "120" })).errors, ["Active ingredient content must be at most 100."]);
  assert.deepEqual(D.validateEntry(exampleRaw({ phiDays: "0", reiHours: "", maxApps: "", ai: "" })).errors, []);
});

test("per-area label dose: worked example", () => {
  const r = D.plan(entry(), field());
  assert.deepEqual(r.errors, []);
  near(r.perL, 1);                       // 200 ml in 200 L
  near(r.perTank, 16);
  near(r.productPerAcre, 200);
  near(r.waterPerAcre, 200);
  near(r.productPerHa, 200 / 0.40468564224);
  near(r.totalWater, 500);
  near(r.totalProduct, 500);
  assert.equal(r.fullTanks, 31);
  assert.equal(r.tanks, 32);
  near(r.lastTankWater, 4, 1e-6);
  near(r.lastTankProduct, 4, 1e-6);
  near(r.aiPerHa, 0.05 * 200 / 0.40468564224); // 5% w/v -> g a.i./ha
  assert.equal(r.safeHarvest, "2026-12-17");
  assert.equal(r.reEntry, "2026-12-11 07:30");
  assert.equal(r.appNo, 1);
});

test("concentration (ml per litre) label dose in hectares", () => {
  const e = entry({ basis: "conc", per: "ha", dose: "2", water: "500", ai: "250", aiUnit: "gpl" });
  const r = D.plan(e, field({ area: "1", areaUnit: "ha", tankL: "15" }));
  near(r.productPerHa, 1000);
  near(r.productPerAcre, 404.68564224);
  near(r.perTank, 30);
  near(r.totalWater, 500);
  assert.equal(r.fullTanks, 33);
  near(r.lastTankWater, 5);
  near(r.lastTankProduct, 10);
  near(r.aiPerHa, 250);                  // 1 L of a 250 g/L product
});

test("acre/ha conversion float noise never creates a phantom tank", () => {
  const r = D.plan(entry({ per: "ha", water: "160", dose: "160" }), field({ area: "1", areaUnit: "ha", tankL: "16" }));
  assert.equal(r.tanks, 10);
  assert.equal(r.fullTanks, 10);
  assert.equal(r.lastTankWater, 0);
  // 200 L/acre goes acre -> ha -> acre; 0.4 acre must still be exactly 4 tanks of 20 L.
  const r2 = D.plan(entry(), field({ area: "0.4", tankL: "20" }));
  assert.equal(r2.tanks, 4);
  assert.equal(r2.lastTankWater, 0);
  const r3 = D.plan(entry(), field({ area: "4000", areaUnit: "m2", tankL: "16" }));
  near(r3.fieldAcre, 4000 / 4046.8564224);
});

test("buyer PHI longer than label PHI wins; early harvest is flagged", () => {
  const r = D.plan(entry(), field({ buyerPhiDays: "10", harvestDate: "2026-12-15" }));
  assert.equal(r.phiUsed, 10);
  assert.equal(r.safeHarvest, "2026-12-20");
  assert.deepEqual(r.harvestCheck, { ok: false, shortBy: 5 });
  assert.ok(r.warnings.some((w) => /longer than the label PHI/.test(w)));
  assert.ok(r.warnings.some((w) => /5 days before the safe-harvest date 2026-12-20/.test(w)));

  const ok = D.plan(entry(), field({ buyerPhiDays: "3", harvestDate: "2026-12-17" }));
  assert.equal(ok.phiUsed, 7);
  assert.deepEqual(ok.harvestCheck, { ok: true, spare: 0 });
});

test("max applications and missing REI / spray time warnings", () => {
  const r = D.plan(entry(), field({ appsDone: "2" }));
  assert.equal(r.appNo, 3);
  assert.ok(r.warnings.some((w) => /spray no\. 3.*at most 2/.test(w)));
  const n = D.plan(entry({ reiHours: "" }), field({ sprayTime: "" }));
  assert.equal(n.reEntry, null);
  assert.ok(n.warnings.some((w) => /No re-entry interval/.test(w)));
  const t = D.plan(entry(), field({ sprayTime: "" }));
  assert.equal(t.reEntry, "2026-12-11 00:00");
  assert.ok(t.warnings.some((w) => /No spray time/.test(w)));
  const nd = D.plan(entry(), field({ sprayDate: "" }));
  assert.equal(nd.safeHarvest, null);
});

test("plan rejects bad field input", () => {
  assert.ok(D.plan(entry(), field({ area: "0" })).errors.length);
  assert.ok(D.plan(entry(), field({ tankL: "" })).errors.length);
  assert.ok(D.plan(entry(), field({ sprayDate: "2026-02-30" })).errors.length);
  assert.ok(D.plan(entry(), field({ buyerPhiDays: "2.5" })).errors.length);
  assert.ok(D.plan(null, field()).errors.length);
});

test("library lookups and sanitizing imported JSON", () => {
  const raw = [
    exampleRaw({ id: "a", crop: "Okra", pest: "Shoot borer", product: "P1" }),
    exampleRaw({ id: "a", crop: "okra", pest: "Whitefly", product: "P2" }), // duplicate id, same crop other case
    exampleRaw({ crop: "Rice", pest: "Stem borer", product: "P3", dose: "12" }),
    { crop: "Bad", dose: "x" },
    "junk", null
  ];
  const s = D.sanitizeLibrary({ entries: raw });
  assert.equal(s.lib.length, 3);
  assert.equal(s.skipped, 3);
  const ids = s.lib.map((e) => e.id);
  assert.equal(new Set(ids).size, 3);
  assert.equal(ids[0], "a");
  assert.deepEqual(D.crops(s.lib), ["Okra", "Rice"]);
  assert.deepEqual(D.pests(s.lib, "Okra"), ["Shoot borer"]);
  assert.equal(D.products(s.lib, "Rice", "Stem borer")[0].product, "P3");
  assert.equal(D.sanitizeLibrary("nope"), null);
  // toRaw round-trips through validateEntry
  const back = D.validateEntry(D.toRaw(s.lib[2]));
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.entry, s.lib[2]);
});

test("formatting", () => {
  assert.equal(D.fmt(16), "16");
  assert.equal(D.fmt(494.2108, 1), "494.2");
  assert.equal(D.fmtQty(1500, "ml"), "1.5 L");
  assert.equal(D.fmtQty(2500, "g"), "2.5 kg");
  assert.equal(D.fmtQty(4.0001, "ml"), "4 ml");
  assert.equal(D.fmtQty(NaN, "ml"), "—");
  assert.equal(D.fmtL(3.25), "3.25 L");
});

test("advisory slip carries the numbers a sprayer needs", () => {
  const e = entry({ regNo: "CIR-XXXX", notes: "Spray at pest ETL" });
  const f = field({ harvestDate: "2026-12-15", buyerPhiDays: "10" });
  const r = D.plan(e, f);
  const s = D.slipText(e, f, r, { dealer: "Agro Kendra", farmer: "R. Kumar" });
  assert.match(s, /Advised by: Agro Kendra/);
  assert.match(s, /CIB&RC reg\. no\. CIR-XXXX/);
  assert.match(s, /Per tank \(16 L water\): 16 ml/);
  assert.match(s, /Tanks: 32 \(31 full × 16 ml, last tank 4 L water \+ 4 ml\)/);
  assert.match(s, /Safe to harvest from: 2026-12-20/);
  assert.match(s, /buyer\/export; label says 7/);
  assert.match(s, /Re-entry: 24 h — not before 2026-12-11 07:30/);
  assert.match(s, /TOO EARLY by 5 days/);
  assert.match(s, /Label notes: Spray at pest ETL/);
  const ph = D.slipText(entry({ country: "PH", regNo: "123" }), field(), D.plan(entry(), field()), {});
  assert.match(ph, /FPA reg\. no\. 123/);
});
