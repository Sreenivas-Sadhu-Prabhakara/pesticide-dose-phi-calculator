# Pesticide dose & PHI calculator

A free, single-page tool for **input dealers and farmers**: pick the crop, the pest and the
registered product from your own label library, enter the field and the spray date, and get the
**label dose per tank and per acre**, the **spray volume**, the **number of tank loads**, the
**date it is safe to harvest (PHI)** and the **re-entry time** — on an **advisory slip** you can
print or paste into WhatsApp. Part of the **Open MSME** family of free tools for micro and small
businesses in **India and the Philippines**.

Live: <https://sreenivas-sadhu-prabhakara.github.io/pesticide-dose-phi-calculator/>

## What it does

- **Label library** — you save each *label claim* (crop × pest × product) once: registration
  number, whether the product is measured in ml or g, the dose as printed (per acre / per hectare,
  or per litre of water), the spray volume, PHI in days, re-entry interval in hours, maximum sprays
  per season, active-ingredient content and any label notes. Kept in the browser (`localStorage`);
  export/import as JSON to back up or share between counters.
- **Dose** — spray strength (`product ÷ water`), amount per tank for your sprayer size, per acre,
  per hectare, and grams of active ingredient per hectare.
- **This field** — total product to buy, total water, full tanks plus a part-filled last tank with
  its own smaller dose (so the last load is not mixed too strong). Area in acre, hectare or m².
- **Waiting periods** — safe-harvest date = spray date + PHI; if a buyer or export programme asks
  for a longer PHI, the longer one is used. Re-entry time = spray date and time + REI hours.
  Flags a planned harvest that is too early, and a spray beyond the label's maximum number.
- **Advisory slip** — one plain-text slip with all of the above, printable (only the slip prints)
  or copied to the clipboard.

Worked example (made-up numbers, also on the page and in the tests): a label of 200 ml per acre in
200 L water, PHI 7 days, REI 24 h; a 2.5 acre field and a 16 L knapsack → **16 ml per tank**,
500 ml in 500 L, 31 full tanks + a last tank of 4 L with 4 ml; sprayed 2026-12-10 07:30 → safe to
harvest from **2026-12-17**, re-entry from 2026-12-11 07:30; with a 10-day buyer PHI → 2026-12-20.

## Who it's for

Agro-input dealers who advise farmers across the counter, and farmers who want the dose and the
waiting periods in plain numbers instead of small print on the pack.

## The named rules it implements

The tool ships **no regulatory data**: no product list, no doses, no PHIs, no MRLs. It applies
the numbers *you* copy from the approved label. The rules below are why those numbers exist.

| Rule / body | Market | What the tool does with it |
|---|---|---|
| Insecticides Act, 1968 and Insecticides Rules, 1971 — labels and leaflets approved by the Central Insecticides Board & Registration Committee (CIB&RC) | India | Stores the CIB&RC registration number and the label's dose, spray volume, PHI and re-entry interval for each crop × pest claim, and prints them on the slip |
| Presidential Decree No. 1144 (1977) — Fertilizer and Pesticide Authority (FPA) product registration and labelling | Philippines | Same, with the FPA registration number |
| Codex Alimentarius maximum residue limits (MRLs); in India also the FSSAI Food Safety and Standards (Contaminants, Toxins and Residues) Regulations, 2011 | Both / export | Does not compute residues. The PHI is the label's way of meeting the MRL, so the tool turns it into a safe-harvest date and lets a stricter buyer/export PHI override it |

Check current rules: registrations, label claims and MRLs change. Always use the label and
leaflet on the pack you are selling or spraying.

## Install and run

Static page — no build step, no dependencies, no network calls. Serve the folder and open it:

```sh
python3 -m http.server 8137
```

then visit <http://localhost:8137/> (or open `index.html` directly).

Tests (pure logic in `assets/dose.js`, Node 18+):

```sh
node --test
```

## Scope and accuracy

- **No built-in label data.** The single entry shipped with the page is a made-up example and must
  be replaced. The tool cannot tell whether a product is registered, or approved for a given crop
  and pest; that is on the label.
- Doses and volumes are physical quantities computed in floating point and rounded only for
  display (no money is handled). 1 acre = 0.40468564224 ha.
- Where a label gives a range (for example 500–1000 L water/ha), save the value you actually spray.
- PHI counts whole calendar days from the spray date; for repeat sprays it runs from the *last*
  spray, so make a new slip each time. Re-entry is counted from 00:00 if no spray time is entered.
- It does not do tank-mix compatibility, resistance (mode-of-action) rotation, residue
  prediction, product pricing or stock.
- Data stays in your browser. Clearing site data deletes the library — export a copy.

MIT licensed · part of [Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/).
