# Changelog

All notable changes to Style Costing. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Changed
- Style Master: SMV, Value Addition and Incentive Cost share one **Production &
  Incentives** tab; Techpack and Marker follow Sales Price Markup; Markup and
  Increment By sit side by side.
- Manufacturing Cost and Other Cost rows open in three columns.
- The Panel column on the Fabric and Trims tables shows only for a style with
  **Is Panel** ticked.
- Fabric rows: Classification and Fabric Width are under Material, the Quantity
  fields are regrouped, and Supplier Name and Require Date are on the row form
  only. **Item UOM** (and **Unit** on trim rows) is renamed **Consumption UOM**.

### Removed
- HS Code on fabric and trim rows. The code stays on the Item.
- The department colours on the Fabric and Trims headings and their key. A **?**
  button above each table lists which department fills in which field.

### Added
- A bar of module icons (Frappe's Dock) inside Style Costing, listing Style
  Costing and the ERPNext modules. The home screen tile stays.

### Changed
- The Fabric and Trims tables on the BOM tab are now Frappe's own child tables:
  the item code column stays fixed, columns are wider and can be resized, and
  each row opens as a form. Needs Frappe 16.50 or newer.
- Consumption and rate on fabric and trim rows take four decimals.
- Demo data now includes two costed styles with their Operation Bulletins,
  suppliers, more materials, operations and a lab test template.
- Style Master: Panels and Style Component sit side by side in one section, and
  Sales Target Details is in three columns.

### Fixed
- Installing demo data failed where India Compliance requires HSN codes.

### Added
- A **Disabled** box on Season, Segment, Size Series, Position, Component,
  Fabric Content, Weave Structure and Fabric Construction.
- 31 fibres, 21 weaves and 21 knit constructions to start with.
- 8 size series, 9 fabric classifications, 18 positions and 17 garment
  components to start with, and a **Disabled** box on Classification.
- Seasons and segments are now created at install instead of re-imported on
  each migrate, so a disabled one stays disabled.
- The Size and Style Component tables no longer repeat their section heading.

### Changed
- On Item, Fabric Details is laid out in three columns of related fields, and
  Composition and Item Reference share one section without a heading.
- The translation icon no longer shows beside fabric and trim fields.

### Fixed
- The app no longer overwrites India Compliance's HSN/SAC field on Item, and no
  longer adds Is Nil Rated or Exempted or Is Non GST.

### Added
- A setting, **Show Item Reference Details**, off by default, for the Item
  Reference table on fabric and trim items.
- A setting, **Show Fabric Process Route on Item**, off by default.
- A **Style Costing Dashboard**: cards, charts and tables for value, margin,
  stage, cost by group, buyers, merchandisers and materials, with drill-down and
  Excel export. Linked from the sidebar and the workspace.
- A setting, **Show fabric and trim details on Item**, off by default. Without
  it the Item form stays as ERPNext ships it.
- A **View** button on each Lab Test row lists the tests of its template. It
  replaces a checkbox that did nothing.
- The Style Costing Sheet lists the lab tests required for each material.
- An **Operation Bulletin Sheet** print format.
- Operation Bulletin sections have an **Add Operation** button, and operations a
  **Delete** button, in place of the gear menu.

### Changed
- Composition percentages are numbers typed in the table. The Percentage master
  is gone.
- The fabric **Description** shows on a style's BOM tab.
- Item fields renamed **Knit Construction** and **Weave (Woven)**.
- Buyer and Is Nominated show only on fabric and trim items, with the setting on.
- **Lead Days** is a number typed on the style. It is a new field: a value
  chosen from the old list is not carried over (it stays in the database).
- The buyer's instruction is on the **Techpack** tab, above the files. The
  Instructions tab is gone.
- Operation Bulletin uses ERPNext's **Workstation Type** instead of the app's
  own Machine Type master.
- *Sync SMV Price* is now **Sync SMV** (it copies minutes). It says why when
  there is nothing to copy, and leaves the SMV table as it is.

### Removed
- **The Machine Type master**, replaced by ERPNext's Workstation Type.
- **The Style Lead Days master.**
- **Time and Action** — the template document, its activity table and the two
  fields on Style Master. It was a static checklist with no dates, owners or
  progress; use a Time & Action planning app, which works from the confirmed
  order. The tab is now **Value Addition**.
- **The Merchandiser master** — nothing linked to it; a style's merchandiser is
  an Employee. The Merchandiser *role* is unchanged.

### Fixed
- Lab Test rows follow the style's materials: picking one again no longer adds a
  duplicate, and removing or changing a material removes its row.
- Operation Bulletin: Delete did nothing; *Update Table* emptied the table if
  applied without changing a tick; rows could stay locked after adding one; its
  dialog restyled the whole page.
- Operator Grade linked to a master that exists only with the HR app. It is now
  plain text.
- A trim's composition now reaches the style.
- The item's name, category, HSN, description and unit were lost if a style was
  saved straight after picking it.
- A fabric item with no Fabric Structure raised an error and hid its sections.
- Unfilled counts and widths no longer print as 0 in the fabric description.
- Removing a composition row updates the composition.
- Cost totals no longer join as text when a grid has a blank row (45 + 10 showed
  as 4,510).
- The costing sheet refreshes on a new style, and after removing manufacturing,
  other cost or incentive rows.
- Changing consumption, pieces per garment or the source now recalculates the
  row's amount, not just its quantity.
- Deleting fabric or trim rows removes them from the style, not only from the
  grid, and deleting several removes the ones ticked.
- "% of cost" is right for figures of 1,000 and more.
- On Frappe 16.62 and later a fresh install had no curated sidebar: the app now
  ships a `Sidebar` record. The older files stay for sites still on the icon grid.
- A Quotation of styles could not be saved: ERPNext's blank row in the hidden
  Items table failed the mandatory check.
- The Style Costing Sheet printed a template error for Style Type, showed the
  document number as Garment, and printed "None" for empty fields.
- Empty Fabric and Trims grids no longer take up most of a screen.
- Developer notes no longer show under HSN/SAC on the Item form, and the
  onboarding step no longer mentions a removed setting.
- The test suite runs on a brand-new site, which is why CI had been failing.

## 1.0.0 — 2026-12-02

### Added
- **Style Costing Settings** — naming series, default style rate, default
  efficiency, default cost heads, the Item Groups table, and the costing
  approval workflow switch.
- **Roles** — Costing Manager, Merchandiser and Production Planner, with
  permissions on every DocType. Only a Costing Manager can submit a style.
- **Costing approval workflow** (optional) — Draft → Costed → Approved → Quoted.
- **Reports** — Style Costing Summary; Fabric and Trim Consumption; BOM Costing
  Reconciliation; Style Order Tracking.
- **Role profiles** — Style Merchandiser, Style Costing Manager and Style
  Production Planner, each with the ERPNext roles it needs.
- **Number cards** on the Style Costing workspace, and a user guide in `docs/`.
- **BOM generation** — Create → BOMs on a Style Master drafts an ERPNext BOM for
  each garment Item linked to the style.
- **Buyer Cost Sheet** print format — buyer columns only.
- **Dashboard charts** on the Style Costing workspace — styles by buyer, season and
  merchandiser.
- **Notifications** — to Costing Managers when a style is marked Costed, and to
  its owner when it is approved (in-app, with the approval workflow on).
- **Onboarding** — a four-step checklist, and a warning on the settings page
  when no Item Group is listed for fabric, trims or finished goods.
- **Demo data** — sample masters installed and removed from the settings page.
- `company` on Style Master; change tracking on Style Master and Operation Bulletin.
- CI running the test suite on Frappe and ERPNext v16.

### Changed
- Licence is GPL-3.0 (was declared MIT, with no licence text).
- Style Master is numbered `STY-.YYYY.-.####` (was `CMV-STYLE-.YYYY.-`).
- The Merchandiser fixture is no longer installed. Season `Autmn` is `Autumn`
  and Cost Head `GARMENT REJECTION` is `Garment Rejection`.

- **Style Name is now an Item and Style Category its Item Group.** The Product
  and Product Category masters, which duplicated them, are removed. Saving a
  style links its Item and that item's variants back to it.
- Opening a Style Master as any user other than Administrator failed with
  "Insufficient Permission for Trims Process Route"; fixed.

- **The app no longer customises Item or Item Group.** Removed: the Item
  controller override and its `F-`/`T-`/`G-` item codes, the QR code, the
  mandatory Group Category on Item Group, Item Sub Group and Item Category, the
  Style Master field on Item, and the property setters that hid standard Item
  sections (Variants, Barcodes, Reorder, UOM conversion and others). Which Item
  Groups hold fabric, trims and finished goods is now listed in Style Costing
  Settings. The fabric and
  trim specification fields stay on Item, shown only for items in those groups.
- **Production Category ships with defaults** — Cutting, Sewing, Finishing and
  Packing — so an Operation Bulletin has something to build its table from.
  A bulletin's table now draws on a saved document, and an empty Production
  Category master is explained instead of showing a blank table.
- **Style Costing is an app on the desk** — a tile with its own icon, a sidebar
  menu and a regrouped workspace (renamed from "Styling"). The tile shows to the
  app's roles and System Managers. An unused "Style Costing" child table is
  removed.
- **Design And Marker is removed.** It was a standalone document with no logic
  and no link to the Marker tab on a style. The Marker tab is unchanged.
- **Brand is no longer customised.** Is Customer Brand and Customer Name are
  removed, and the Brand lists on Style Master and Item show every brand.

### Not changed
- No costing calculation has been altered since the v16 port.

## 0.0.1

- Port of the v13 style master add-on to Frappe v16 / ERPNext v16. See the
  README for the port notes.
