/* Pesticide dose & PHI calculator — pure logic, no DOM, no network.
   Works as a browser global (window.Dose) and as a CommonJS module for node --test.
   Quantities (ml, g, litres, hectares) are physical amounts, not money: they are
   computed in floating point and rounded only for display. Dates are plain
   "YYYY-MM-DD" strings handled in UTC so a time zone can never shift a PHI day. */
(function (root) {
  "use strict";

  var HA_PER_ACRE = 0.40468564224; // international acre = 4046.8564224 m²
  var AREA_HA = { acre: HA_PER_ACRE, ha: 1, m2: 0.0001 };
  var UNITS = { ml: "ml", g: "g" };
  var MAX_LEN = 160, MAX_ENTRIES = 500;

  // ---------- parsing ----------
  // Non-negative decimal text -> number. "" -> null. Anything else (1e3, -5, abc) -> NaN.
  function parseNum(text) {
    var t = String(text == null ? "" : text).trim().replace(/,/g, "");
    if (t === "") return null;
    if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return NaN;
    return Number(t);
  }
  function isDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
    if (!m) return false;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  function isTime(s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || "")); }

  // ---------- dates (UTC calendar arithmetic) ----------
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function utc(iso, hhmm) {
    var p = iso.split("-"), t = (hhmm || "00:00").split(":");
    return Date.UTC(+p[0], +p[1] - 1, +p[2], +t[0], +t[1]);
  }
  function addDays(iso, n) { return ymd(new Date(utc(iso) + n * 86400000)); }
  function daysBetween(a, b) { return Math.round((utc(b) - utc(a)) / 86400000); }
  // Date + time + hours -> "YYYY-MM-DD HH:MM" (fractional hours allowed, rounded to the minute).
  function addHours(iso, hhmm, h) {
    var d = new Date(utc(iso, hhmm) + Math.round(h * 60) * 60000);
    return ymd(d) + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  }

  // ---------- formatting ----------
  // Up to dp decimals, trailing zeros trimmed, Indian-style grouping off (plain digits read best on a slip).
  function fmt(x, dp) {
    if (x == null || !isFinite(x)) return "—";
    var s = x.toFixed(dp == null ? 1 : dp);
    if (s.indexOf(".") >= 0) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s === "-0" ? "0" : s;
  }
  // Pick a sensible display unit: 1500 ml -> "1.5 L", 2500 g -> "2.5 kg".
  function fmtQty(x, unit) {
    if (x == null || !isFinite(x)) return "—";
    if (x >= 1000) return fmt(x / 1000, 2) + (unit === "g" ? " kg" : " L");
    return fmt(x, x < 10 ? 2 : 1) + " " + unit;
  }
  function fmtL(x) { return x == null || !isFinite(x) ? "—" : fmt(x, x < 10 ? 2 : 1) + " L"; }

  // ---------- library entries (one label claim = crop × pest × product) ----------
  function clip(v) { return String(v == null ? "" : v).slice(0, MAX_LEN).trim(); }

  // Raw form/JSON values -> { entry, errors }. entry holds numbers; strings are clipped.
  function validateEntry(raw) {
    var r = raw || {}, errors = [];
    var e = {
      id: clip(r.id) || "",
      crop: clip(r.crop), pest: clip(r.pest), product: clip(r.product),
      regNo: clip(r.regNo), country: r.country === "PH" ? "PH" : "IN",
      unit: UNITS[r.unit] ? r.unit : "ml",
      basis: r.basis === "conc" ? "conc" : "area",
      per: r.per === "ha" ? "ha" : "acre",
      aiUnit: r.aiUnit === "gpl" ? "gpl" : "pct",
      notes: clip(r.notes)
    };
    if (!e.crop) errors.push("Crop is required.");
    if (!e.pest) errors.push("Pest / disease / weed is required.");
    if (!e.product) errors.push("Product name is required.");

    function num(key, label, opts) {
      var v = parseNum(r[key]);
      if (v === null) { if (opts.required) errors.push(label + " is required."); return null; }
      if (isNaN(v)) { errors.push(label + " must be a plain number (no minus sign, no letters)."); return null; }
      if (opts.positive && v <= 0) { errors.push(label + " must be more than zero."); return null; }
      if (opts.integer && Math.floor(v) !== v) { errors.push(label + " must be a whole number."); return null; }
      if (opts.max != null && v > opts.max) { errors.push(label + " must be at most " + opts.max + "."); return null; }
      return v;
    }
    e.dose = num("dose", "Label dose", { required: true, positive: true });
    e.water = num("water", "Spray volume (water)", { required: true, positive: true });
    e.phiDays = num("phiDays", "PHI (days)", { required: true, integer: true, max: 3650 });
    e.reiHours = num("reiHours", "Re-entry interval (hours)", { max: 8760 });
    e.maxApps = num("maxApps", "Max applications", { integer: true, positive: true, max: 100 });
    e.ai = num("ai", "Active ingredient content", { positive: true, max: e.aiUnit === "pct" ? 100 : 2000 });
    return { entry: e, errors: errors };
  }

  // ---------- the calculation ----------
  // entry: a validated library entry. field: { area, areaUnit, tankL, sprayDate, sprayTime,
  // harvestDate, buyerPhiDays, appsDone } as raw strings. Returns { errors, warnings, ... }.
  function plan(entry, field) {
    var f = field || {}, errors = [], warnings = [];
    var area = parseNum(f.area), tankL = parseNum(f.tankL), buyerPhi = parseNum(f.buyerPhiDays), appsDone = parseNum(f.appsDone);
    var areaUnit = AREA_HA[f.areaUnit] ? f.areaUnit : "acre";
    if (area === null || isNaN(area) || area <= 0) errors.push("Enter the field area as a number more than zero.");
    if (tankL === null || isNaN(tankL) || tankL <= 0) errors.push("Enter the sprayer tank size in litres.");
    if (buyerPhi !== null && (isNaN(buyerPhi) || Math.floor(buyerPhi) !== buyerPhi)) errors.push("Buyer / export PHI must be a whole number of days.");
    if (appsDone !== null && (isNaN(appsDone) || Math.floor(appsDone) !== appsDone)) errors.push("Sprays already done must be a whole number.");
    if (f.sprayDate && !isDate(f.sprayDate)) errors.push("Spray date is not a valid date.");
    if (f.sprayTime && !isTime(f.sprayTime)) errors.push("Spray time must be HH:MM.");
    if (f.harvestDate && !isDate(f.harvestDate)) errors.push("Planned harvest date is not a valid date.");
    if (!entry) errors.push("Pick a crop, pest and product from your label library.");
    if (errors.length) return { errors: errors, warnings: warnings };

    var perHa = AREA_HA[entry.per];                  // hectares in one label "per" unit
    var waterPerHa = entry.water / perHa;            // L/ha
    var productPerHa = entry.basis === "conc"
      ? entry.dose * waterPerHa                      // (ml|g per L) × L/ha
      : entry.dose / perHa;                          // (ml|g per acre|ha) -> per ha
    var perL = productPerHa / waterPerHa;            // ml|g per litre of spray
    var fieldHa = area * AREA_HA[areaUnit];
    var totalWater = waterPerHa * fieldHa;
    var totalProduct = productPerHa * fieldHa;

    // Tank loads: full tanks plus one part-filled last tank. Remainders within a millionth
    // of a tank either side are float noise from the acre/ha conversion, not a real load.
    var full = Math.floor(totalWater / tankL), rem = totalWater - full * tankL, eps = tankL * 1e-6;
    if (rem < eps) rem = 0;
    else if (tankL - rem < eps) { full += 1; rem = 0; }
    var tanks = full + (rem > 0 ? 1 : 0);

    var aiPerHa = null;
    if (entry.ai != null) aiPerHa = entry.aiUnit === "pct" ? productPerHa * entry.ai / 100 : productPerHa * entry.ai / 1000;

    var phiUsed = Math.max(entry.phiDays, buyerPhi || 0);
    var out = {
      errors: errors, warnings: warnings, unit: entry.unit,
      productPerHa: productPerHa, productPerAcre: productPerHa * HA_PER_ACRE,
      waterPerHa: waterPerHa, waterPerAcre: waterPerHa * HA_PER_ACRE,
      perL: perL, perTank: perL * tankL, tankL: tankL,
      fieldHa: fieldHa, fieldAcre: fieldHa / HA_PER_ACRE,
      totalWater: totalWater, totalProduct: totalProduct,
      tanks: tanks, fullTanks: full, lastTankWater: rem, lastTankProduct: rem * perL,
      aiPerHa: aiPerHa, aiTotal: aiPerHa == null ? null : aiPerHa * fieldHa,
      phiLabel: entry.phiDays, phiBuyer: buyerPhi, phiUsed: phiUsed,
      safeHarvest: null, reEntry: null, harvestCheck: null, appNo: (appsDone || 0) + 1
    };
    if (buyerPhi != null && buyerPhi > entry.phiDays) warnings.push("Buyer / export PHI (" + buyerPhi + " d) is longer than the label PHI (" + entry.phiDays + " d) — the longer one is used.");

    if (f.sprayDate) {
      out.safeHarvest = addDays(f.sprayDate, phiUsed);
      if (entry.reiHours != null) out.reEntry = addHours(f.sprayDate, f.sprayTime || "00:00", entry.reiHours);
      if (entry.reiHours != null && !f.sprayTime) warnings.push("No spray time entered — re-entry is counted from 00:00 on the spray date; add the time for an exact re-entry time.");
      if (f.harvestDate) {
        var gap = daysBetween(f.harvestDate, out.safeHarvest); // >0 = harvest is too early by gap days
        out.harvestCheck = gap > 0 ? { ok: false, shortBy: gap } : { ok: true, spare: 0 - gap } // 0 - gap, not -gap: avoids -0;
        if (gap > 0) warnings.push("Planned harvest " + f.harvestDate + " is " + gap + " day" + (gap === 1 ? "" : "s") + " before the safe-harvest date " + out.safeHarvest + ". Do not spray this product now, or delay harvest.");
      }
    }
    if (entry.maxApps != null && out.appNo > entry.maxApps) warnings.push("This would be spray no. " + out.appNo + " but the label allows at most " + entry.maxApps + " per crop season.");
    if (entry.reiHours == null) warnings.push("No re-entry interval saved for this product — check the label / leaflet.");
    return out;
  }

  // ---------- library ----------
  function crops(lib) { return uniq(lib.map(function (e) { return e.crop; })); }
  function pests(lib, crop) { return uniq(lib.filter(function (e) { return e.crop === crop; }).map(function (e) { return e.pest; })); }
  function products(lib, crop, pest) { return lib.filter(function (e) { return e.crop === crop && e.pest === pest; }); }
  function uniq(a) {
    var seen = {}, out = [];
    a.forEach(function (x) { var k = x.toLowerCase(); if (!seen[k]) { seen[k] = 1; out.push(x); } });
    return out.sort(function (x, y) { return x.localeCompare(y); });
  }

  // Imported/stored JSON -> { lib, skipped }. Only entries that validate are kept; ids are made unique.
  function sanitizeLibrary(data) {
    var list = Array.isArray(data) ? data : data && Array.isArray(data.entries) ? data.entries : null;
    if (!list) return null;
    var lib = [], skipped = 0, ids = {};
    list.slice(0, MAX_ENTRIES).forEach(function (raw) {
      if (!raw || typeof raw !== "object") { skipped++; return; }
      var s = {};
      Object.keys(raw).forEach(function (k) { s[k] = raw[k] == null ? "" : String(raw[k]); });
      var v = validateEntry(s);
      if (v.errors.length) { skipped++; return; }
      var id = v.entry.id && !ids[v.entry.id] ? v.entry.id : newId(ids);
      ids[id] = 1; v.entry.id = id;
      lib.push(v.entry);
    });
    return { lib: lib, skipped: skipped + Math.max(0, list.length - MAX_ENTRIES) };
  }
  function newId(taken) {
    var i = 1;
    while (taken && taken["e" + i]) i++;
    return "e" + i;
  }
  // Entry -> the raw-string form used by the editor and export (round-trips through validateEntry).
  function toRaw(e) {
    var r = {};
    ["id", "crop", "pest", "product", "regNo", "country", "unit", "basis", "per", "aiUnit", "notes"].forEach(function (k) { r[k] = e[k] || ""; });
    ["dose", "water", "phiDays", "reiHours", "maxApps", "ai"].forEach(function (k) { r[k] = e[k] == null ? "" : String(e[k]); });
    return r;
  }

  // ---------- advisory slip (plain text: prints, and pastes into WhatsApp/SMS) ----------
  function slipText(entry, field, r, meta) {
    var m = meta || {}, f = field || {}, u = entry.unit, L = [];
    var reg = entry.country === "PH" ? "FPA reg. no." : "CIB&RC reg. no.";
    L.push("SPRAY ADVISORY SLIP");
    if (m.dealer) L.push("Advised by: " + m.dealer);
    if (m.farmer) L.push("Farmer: " + m.farmer);
    L.push("Crop: " + entry.crop + "   Target: " + entry.pest);
    L.push("Product: " + entry.product + (entry.regNo ? "   " + reg + " " + entry.regNo : ""));
    L.push("");
    L.push("DOSE");
    L.push("Per tank (" + fmt(r.tankL, 2) + " L water): " + fmtQty(r.perTank, u));
    L.push("Per litre of water: " + fmtQty(r.perL, u));
    L.push("Per acre: " + fmtQty(r.productPerAcre, u) + " in " + fmtL(r.waterPerAcre) + " water");
    L.push("Per hectare: " + fmtQty(r.productPerHa, u) + " in " + fmtL(r.waterPerHa) + " water");
    if (r.aiPerHa != null) L.push("Active ingredient: " + fmt(r.aiPerHa, 1) + " g a.i./ha");
    L.push("");
    L.push("THIS FIELD: " + fmt(r.fieldAcre, 2) + " acre (" + fmt(r.fieldHa, 3) + " ha)");
    L.push("Total product: " + fmtQty(r.totalProduct, u) + "   Total water: " + fmtL(r.totalWater));
    if (r.lastTankWater > 0) {
      L.push("Tanks: " + r.tanks + " (" + r.fullTanks + " full × " + fmtQty(r.perTank, u) + ", last tank " + fmtL(r.lastTankWater) + " water + " + fmtQty(r.lastTankProduct, u) + ")");
    } else {
      L.push("Tanks: " + r.tanks + " full × " + fmtQty(r.perTank, u));
    }
    L.push("");
    L.push("WAITING PERIODS");
    L.push("Spray date: " + (f.sprayDate ? f.sprayDate + (f.sprayTime ? " " + f.sprayTime : "") : "not entered") + "   (spray no. " + r.appNo + (entry.maxApps != null ? " of max " + entry.maxApps : "") + ")");
    L.push("PHI: " + r.phiUsed + " days" + (r.phiBuyer != null && r.phiBuyer > r.phiLabel ? " (buyer/export; label says " + r.phiLabel + ")" : " (label)"));
    L.push("Safe to harvest from: " + (r.safeHarvest || "enter spray date"));
    L.push("Re-entry: " + (entry.reiHours == null ? "check label" : fmt(entry.reiHours, 1) + " h" + (r.reEntry ? " — not before " + r.reEntry : "")));
    if (r.harvestCheck) L.push(r.harvestCheck.ok ? "Planned harvest " + f.harvestDate + ": OK" : "Planned harvest " + f.harvestDate + ": TOO EARLY by " + r.harvestCheck.shortBy + " days");
    if (r.warnings.length) {
      L.push("");
      r.warnings.forEach(function (w) { L.push("! " + w); });
    }
    if (entry.notes) { L.push(""); L.push("Label notes: " + entry.notes); }
    L.push("");
    L.push("Use only as per the label and leaflet on the pack. Wear protective clothing, do not spray against the wind, keep children and animals away, and keep people out of the field until the re-entry time.");
    L.push("Worked out with the Open MSME pesticide dose & PHI calculator from label data entered by the user.");
    return L.join("\n");
  }

  var api = {
    HA_PER_ACRE: HA_PER_ACRE, AREA_HA: AREA_HA,
    parseNum: parseNum, isDate: isDate, isTime: isTime,
    addDays: addDays, addHours: addHours, daysBetween: daysBetween,
    fmt: fmt, fmtQty: fmtQty, fmtL: fmtL,
    validateEntry: validateEntry, plan: plan, crops: crops, pests: pests, products: products,
    sanitizeLibrary: sanitizeLibrary, newId: newId, toRaw: toRaw, slipText: slipText
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Dose = api;
})(typeof window !== "undefined" ? window : this);
