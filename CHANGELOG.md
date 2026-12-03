# Changelog

All notable changes to Style Costing. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Fixed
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
