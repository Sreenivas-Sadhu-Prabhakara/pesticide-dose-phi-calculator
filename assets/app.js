/* Pesticide dose & PHI calculator — DOM wiring. All arithmetic lives in dose.js. No network. */
(function () {
  "use strict";
  var D = window.Dose;
  var LIB_KEY = "omsme-pesticide-library-v1", FIELD_KEY = "omsme-pesticide-field-v1";
  var $ = function (id) { return document.getElementById(id); };
  var FIELDS = ["area", "tankL", "appsDone", "sprayDate", "sprayTime", "harvestDate", "buyerPhiDays", "dealer", "farmer"];
  var EDIT = ["crop", "pest", "product", "country", "regNo", "unit", "basis", "per", "dose", "water", "phiDays", "reiHours", "maxApps", "ai", "aiUnit", "notes"];

  // Made-up example so the page is not empty. Not taken from any real label.
  var EXAMPLE = {
    id: "e1", crop: "Example crop", pest: "Example pest", product: "EXAMPLE product — replace with your label",
    regNo: "", country: "IN", unit: "ml", basis: "area", per: "acre", dose: "200", water: "200",
    phiDays: "7", reiHours: "24", maxApps: "2", ai: "5", aiUnit: "pct", notes: "Illustrative numbers only."
  };

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function fieldDefaults() {
    return { area: "1", areaUnit: "acre", tankL: "16", appsDone: "0", sprayDate: today(), sprayTime: "", harvestDate: "", buyerPhiDays: "", dealer: "", farmer: "" };
  }

  // ---------- state ----------
  function loadLib() {
    try {
      var s = D.sanitizeLibrary(JSON.parse(localStorage.getItem(LIB_KEY)));
      if (s) return s.lib;
    } catch (e) { /* nothing saved or unreadable: start from the example */ }
    return D.sanitizeLibrary([EXAMPLE]).lib;
  }
  function loadField() {
    var f = fieldDefaults();
    try {
      var s = JSON.parse(localStorage.getItem(FIELD_KEY));
      if (s && typeof s === "object") Object.keys(f).forEach(function (k) { if (typeof s[k] === "string") f[k] = s[k].slice(0, 160); });
    } catch (e) { /* use defaults */ }
    if (!D.AREA_HA[f.areaUnit]) f.areaUnit = "acre";
    return f;
  }
  var lib = loadLib(), F = loadField(), sel = { crop: "", pest: "", id: "" };
  function saveLib() { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib.map(D.toRaw))); } catch (e) { /* storage blocked: page still works */ } }
  function saveField() { try { localStorage.setItem(FIELD_KEY, JSON.stringify(F)); } catch (e) { /* storage blocked */ } }
  function current() { return lib.filter(function (e) { return e.id === sel.id; })[0] || null; }

  // ---------- pickers ----------
  function fill(select, items, value) {
    select.textContent = "";
    items.forEach(function (it) {
      var o = document.createElement("option");
      o.value = it.value; o.textContent = it.text; o.selected = it.value === value;
      select.appendChild(o);
    });
    select.disabled = items.length === 0;
  }
  function paintPickers() {
    var cs = D.crops(lib);
    if (cs.indexOf(sel.crop) < 0) sel.crop = cs[0] || "";
    fill($("crop"), cs.map(function (c) { return { value: c, text: c }; }), sel.crop);
    var ps = D.pests(lib, sel.crop);
    if (ps.indexOf(sel.pest) < 0) sel.pest = ps[0] || "";
    fill($("pest"), ps.map(function (p) { return { value: p, text: p }; }), sel.pest);
    var prs = D.products(lib, sel.crop, sel.pest);
    if (!prs.some(function (e) { return e.id === sel.id; })) sel.id = prs[0] ? prs[0].id : "";
    fill($("product"), prs.map(function (e) { return { value: e.id, text: e.product }; }), sel.id);
    $("edit-current").disabled = !sel.id;
  }
  $("crop").addEventListener("change", function () { sel.crop = this.value; sel.pest = ""; sel.id = ""; paintPickers(); update(); });
  $("pest").addEventListener("change", function () { sel.pest = this.value; sel.id = ""; paintPickers(); update(); });
  $("product").addEventListener("change", function () { sel.id = this.value; update(); });

  function doseText(e) {
    return e.basis === "conc"
      ? D.fmt(e.dose, 3) + " " + e.unit + "/L water, " + D.fmt(e.water, 1) + " L/" + e.per
      : D.fmt(e.dose, 3) + " " + e.unit + "/" + e.per + " in " + D.fmt(e.water, 1) + " L";
  }
  function summary(e) {
    if (!e) return "Your library is empty — add a label claim.";
    var reg = e.regNo ? (e.country === "PH" ? "FPA reg. no. " : "CIB&RC reg. no. ") + e.regNo + " · " : "";
    return reg + "Label: " + doseText(e) + " · PHI " + e.phiDays + " d · re-entry " + (e.reiHours == null ? "not stated" : D.fmt(e.reiHours, 1) + " h") +
      (e.maxApps != null ? " · max " + e.maxApps + " sprays" : "");
  }

  // ---------- field inputs ----------
  FIELDS.forEach(function (id) {
    var el = $(id);
    el.value = F[id];
    el.addEventListener("input", function () { F[id] = el.value; update(); });
  });
  var areaBtns = document.querySelectorAll("[data-area]");
  function paintArea() { areaBtns.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-area") === F.areaUnit ? "true" : "false"); }); }
  areaBtns.forEach(function (b) { b.addEventListener("click", function () { F.areaUnit = b.getAttribute("data-area"); paintArea(); update(); }); });

  // ---------- result ----------
  function list(node, items) {
    node.textContent = "";
    items.forEach(function (t) { var li = document.createElement("li"); li.textContent = t; node.appendChild(li); });
    node.hidden = items.length === 0;
  }
  function errBox(node, errors, head) {
    node.textContent = "";
    if (!errors.length) { node.hidden = true; return; }
    var ul = document.createElement("ul");
    list(ul, errors);
    node.appendChild(document.createTextNode(head || "Fix these to see the result:"));
    node.appendChild(ul);
    node.hidden = false;
  }
  var OUT = ["r-perL", "r-acre", "r-ha", "r-ai", "r-area", "r-total", "r-water", "r-tanks", "r-phi", "r-safe", "r-rei"];
  var lastSlip = "";

  function update() {
    saveField();
    var e = current();
    $("label-summary").textContent = summary(e);
    var r = D.plan(e, F);
    errBox($("errors"), r.errors);
    var v = $("verdict");
    if (r.errors.length) {
      OUT.forEach(function (id) { $(id).textContent = "—"; });
      $("per-tank").textContent = "—"; $("per-tank-sub").textContent = "—";
      list($("warnings"), []); v.hidden = true;
      $("slip").textContent = "—"; lastSlip = "";
      return;
    }
    var u = r.unit;
    $("per-tank").textContent = D.fmtQty(r.perTank, u);
    $("per-tank-sub").textContent = "in each " + D.fmt(r.tankL, 2) + " L tank · " + r.tanks + " tank load" + (r.tanks === 1 ? "" : "s") + " for this field";
    $("r-perL").textContent = D.fmtQty(r.perL, u) + "/L";
    $("r-acre").textContent = D.fmtQty(r.productPerAcre, u) + " in " + D.fmtL(r.waterPerAcre);
    $("r-ha").textContent = D.fmtQty(r.productPerHa, u) + " in " + D.fmtL(r.waterPerHa);
    $("r-ai").textContent = r.aiPerHa == null ? "not entered" : D.fmt(r.aiPerHa, 1) + " g a.i./ha";
    $("r-area").textContent = D.fmt(r.fieldAcre, 2) + " acre · " + D.fmt(r.fieldHa, 3) + " ha";
    $("r-total").textContent = D.fmtQty(r.totalProduct, u);
    $("r-water").textContent = D.fmtL(r.totalWater);
    $("r-tanks").textContent = r.lastTankWater > 0
      ? r.fullTanks + " full + last " + D.fmtL(r.lastTankWater) + " with " + D.fmtQty(r.lastTankProduct, u)
      : r.tanks + " full";
    $("r-phi").textContent = r.phiUsed + " days" + (r.phiBuyer != null && r.phiBuyer > r.phiLabel ? " (buyer)" : " (label)");
    $("r-safe").textContent = r.safeHarvest || "enter spray date";
    $("r-rei").textContent = e.reiHours == null ? "check label" : r.reEntry || "enter spray date";
    if (r.harvestCheck) {
      v.hidden = false;
      v.className = "verdict " + (r.harvestCheck.ok ? "ok" : "short");
      v.textContent = r.harvestCheck.ok
        ? "Planned harvest is on or after the safe date (" + r.harvestCheck.spare + " day" + (r.harvestCheck.spare === 1 ? "" : "s") + " to spare)."
        : "Planned harvest is " + r.harvestCheck.shortBy + " day" + (r.harvestCheck.shortBy === 1 ? "" : "s") + " too early for this product.";
    } else v.hidden = true;
    list($("warnings"), r.warnings);
    lastSlip = D.slipText(e, F, r, { dealer: F.dealer.trim(), farmer: F.farmer.trim() });
    $("slip").textContent = lastSlip;
  }

  function status(t) { $("status").textContent = t; }
  $("print").addEventListener("click", function () { window.print(); });
  $("copy").addEventListener("click", function () {
    if (!lastSlip) { status("Nothing to copy yet."); return; }
    if (!navigator.clipboard) { status("Copy is not available here — select the slip text below instead."); return; }
    navigator.clipboard.writeText(lastSlip).then(function () { status("Slip copied — paste it into WhatsApp or SMS."); },
      function () { status("Could not copy — select the slip text below instead."); });
  });

  // ---------- library table ----------
  function paintLib() {
    var tb = document.querySelector("#libtable tbody");
    tb.textContent = "";
    $("lib-count").textContent = "(" + lib.length + ")";
    lib.slice().sort(function (a, b) { return (a.crop + a.pest + a.product).localeCompare(b.crop + b.pest + b.product); }).forEach(function (e) {
      var tr = document.createElement("tr");
      [e.crop, e.pest, e.product, doseText(e), e.phiDays + " d", e.reiHours == null ? "—" : D.fmt(e.reiHours, 1) + " h"].forEach(function (t, i) {
        var td = document.createElement("td");
        td.textContent = t;
        if (i >= 3) td.className = "num";
        tr.appendChild(td);
      });
      var act = document.createElement("td"), b = document.createElement("button");
      b.type = "button"; b.className = "btn ghost small"; b.textContent = "Edit";
      b.setAttribute("aria-label", "Edit " + e.product + " on " + e.crop);
      b.addEventListener("click", function () { openEditor(e.id); });
      act.appendChild(b); tr.appendChild(act); tb.appendChild(tr);
    });
  }

  // ---------- editor ----------
  var editingId = null;
  function paintUnits() {
    var u = $("e-unit").value, per = $("e-per").value;
    $("e-dose-unit").textContent = $("e-basis").value === "conc" ? u + " per L of water" : u + " per " + per;
    $("e-water-unit").textContent = "L water per " + per;
  }
  ["e-unit", "e-per", "e-basis"].forEach(function (id) { $(id).addEventListener("change", paintUnits); });

  function openEditor(id) {
    var e = lib.filter(function (x) { return x.id === id; })[0];
    editingId = e ? e.id : null;
    var raw = e ? D.toRaw(e) : { country: "IN", unit: "ml", basis: "area", per: "acre", aiUnit: "pct" };
    EDIT.forEach(function (k) { $("e-" + k).value = raw[k] || ""; });
    ["country", "unit", "basis", "per", "aiUnit"].forEach(function (k) { if (!$("e-" + k).value) $("e-" + k).selectedIndex = 0; });
    $("editor-title").textContent = e ? "Edit label claim" : "New label claim";
    $("e-delete").hidden = !e;
    errBox($("editor-errors"), []);
    paintUnits();
    $("editor").hidden = false;
    $("e-crop").focus();
    $("editor").scrollIntoView({ block: "start" });
  }
  function closeEditor() { $("editor").hidden = true; editingId = null; }
  $("edit-current").addEventListener("click", function () { if (sel.id) openEditor(sel.id); });
  $("add-new").addEventListener("click", function () { openEditor(null); });
  $("add-new-2").addEventListener("click", function () { openEditor(null); });
  $("e-cancel").addEventListener("click", closeEditor);
  $("e-delete").addEventListener("click", function () {
    if (!editingId || !window.confirm("Delete this label claim from the library?")) return;
    lib = lib.filter(function (x) { return x.id !== editingId; });
    closeEditor(); saveLib(); paintLib(); paintPickers(); update();
  });
  $("editor").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var raw = {};
    EDIT.forEach(function (k) { raw[k] = $("e-" + k).value; });
    var v = D.validateEntry(raw);
    errBox($("editor-errors"), v.errors, "Not saved — fix these:");
    if (v.errors.length) return;
    var taken = {};
    lib.forEach(function (x) { taken[x.id] = 1; });
    v.entry.id = editingId || D.newId(taken);
    lib = lib.filter(function (x) { return x.id !== v.entry.id; }).concat([v.entry]);
    sel = { crop: v.entry.crop, pest: v.entry.pest, id: v.entry.id };
    closeEditor(); saveLib(); paintLib(); paintPickers(); update();
    status("Saved “" + v.entry.product + "”.");
    $("h-pick").scrollIntoView({ block: "start" });
  });

  // ---------- export / import ----------
  $("export").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify({ tool: "pesticide-dose-phi-calculator", version: 1, entries: lib.map(D.toRaw) }, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pesticide-label-library-" + today() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    status("Exported " + lib.length + " label claim" + (lib.length === 1 ? "" : "s") + ".");
  });
  $("import").addEventListener("change", function () {
    var file = this.files && this.files[0], input = this;
    if (!file) return;
    if (file.size > 2000000) { status("That file is too large for a label library."); input.value = ""; return; }
    var rd = new FileReader();
    rd.onload = function () {
      var s = null;
      try { s = D.sanitizeLibrary(JSON.parse(rd.result)); } catch (e) { s = null; }
      input.value = "";
      if (!s) { status("Not a label library file — nothing imported."); return; }
      // Merge: same crop + pest + product replaces the old entry; everything else is added.
      var key = function (e) { return (e.crop + "|" + e.pest + "|" + e.product).toLowerCase(); };
      var incoming = {};
      s.lib.forEach(function (e) { incoming[key(e)] = 1; });
      var kept = lib.filter(function (e) { return !incoming[key(e)]; }), taken = {};
      kept.forEach(function (e) { taken[e.id] = 1; });
      s.lib.forEach(function (e) { if (taken[e.id]) e.id = D.newId(taken); taken[e.id] = 1; });
      lib = kept.concat(s.lib);
      saveLib(); paintLib(); paintPickers(); update();
      status("Imported " + s.lib.length + " label claim" + (s.lib.length === 1 ? "" : "s") + (s.skipped ? "; skipped " + s.skipped + " incomplete" : "") + ".");
    };
    rd.onerror = function () { input.value = ""; status("Could not read that file."); };
    rd.readAsText(file);
  });

  paintArea(); paintLib(); paintPickers(); update();
})();
