# Style Costing — User Guide

This guide is for the people who use the app day to day: merchandisers, costing
managers and production planners. It assumes you can log in to ERPNext and
nothing else. For installation, see the [README](../README.md).

**Contents**

1. [What this app is for](#what-this-app-is-for)
2. [Words used in this guide](#words-used-in-this-guide)
3. [Set up (once)](#1-set-up-once)
4. [Cost your first style](#2-cost-your-first-style)
5. [Get the costing approved](#3-get-the-costing-approved)
6. [Quote the buyer](#4-quote-the-buyer)
7. [When the order comes in](#5-when-the-order-comes-in)
8. [Reports](#6-reports)
9. [Common problems](#common-problems)

---

## What this app is for

Before a buyer places an order, you have to tell them a price. To do that you
work out what one garment will cost you: so much fabric, so many buttons and
labels, so many minutes of sewing, plus overheads and commission. Then you add
your margin.

This app is where you do that working-out. You create one **Style Master** for
each garment design, fill in what goes into it, and the app shows you the cost
per piece and the price at different margins. When the buyer agrees, the same
style follows through to the quotation, the sales order and the production BOM.

Everything lives in the **Style Costing** app. Open it from the desk: click the
blue price-tag tile. The menu on the left then lists every document, report and
master, and the page itself has shortcuts, counts and charts.

The narrow bar of icons at the far left switches between Style Costing and the
ERPNext modules (Selling, Buying, Stock, Manufacturing and so on). Once you open
an ERPNext module the bar is ERPNext's own: click the logo at its top to go back
to the home screen and the price-tag tile.

You see the tile if you have one of the app's roles (Costing Manager,
Merchandiser, Production Planner) or are a System Manager.

## Words used in this guide

| Word | Meaning |
|---|---|
| **Style** | One garment design for one buyer, for example "Men's poplin shirt, Buyer X, Summer". |
| **Style Master** | The document that holds everything about a style, including its costing. |
| **Buyer** | Your customer. In ERPNext this is a *Customer*. |
| **Fabric / Trims** | The materials in the garment. Trims are everything that is not fabric: buttons, zips, labels, thread, packaging. |
| **Consumption** | How much of a material one garment uses, for example 1.5 metres of fabric. |
| **SMV** | Standard Minute Value: the minutes of work a garment needs. |
| **Costing sheet** | The summary table that adds everything up to a cost per piece. |
| **Our / Buyer columns** | Rows can hold two sets of figures: what it really costs you ("our") and what you show the buyer. Manufacturing and Other Cost rows have both. The Fabric and Trims grids currently show only "our" columns. |
| **Markup** | The percentage you add on top of cost to reach a selling price. |
| **BOM** | Bill of Materials: the list of materials ERPNext uses to plan production. |
| **Item Group** | ERPNext's folders for items. This app needs to know which folders hold fabric and which hold trims. |

---

## 1. Set up (once)

Someone with the **Costing Manager** or **System Manager** role does this once.
The Style Costing page shows a checklist for the same four steps.

### Step 1 — Open Style Costing Settings

Go to **Style Costing → Settings**.

If anything still needs attention, an orange message at the top of the page
tells you what. Work through the page from top to bottom:

| Setting | What it does | If unsure |
|---|---|---|
| **Style Naming Series** | The pattern for style numbers. `STY-.YYYY.-.####` gives `STY-2026-0001`. | Leave it. |
| **Enable Costing Approval Workflow** | Makes every style go through Draft → Costed → Approved → Quoted. | Leave it off to begin with. You can turn it on later. |
| **Item Groups** | Which of your Item Groups hold fabric, trims and finished goods. See Step 2. | Fill it in: the item lists on a style are empty without it. |
| **Default Style Rate / Default Efficiency** | Values filled in for you on new rows. | Leave them blank. |
| **Default Cost Heads** | Cost lines (overhead, commission, ...) added to every new style automatically. | Add the ones you charge on every style. |

Click **Save**.

### Step 2 — Tell the app where your fabric, trims and finished goods are

**This is the step people miss.** Every company arranges its Item Groups
differently: one has "Raw Material → Fabric" and "Raw Material → Trims", another
has "Fabrics", "Accessories" and "Finished Goods". The app does not guess. You
tell it once, in the settings.

In **Style Costing Settings**, under **Item Groups**, add one row for each:

| Item Group | Holds |
|---|---|
| your fabric group | Fabric |
| your trims group | Trims |
| your finished goods group | Finished Goods |

- A group covers **everything beneath it**. List "Raw Material → Fabric" and all
  its sub-groups count as fabric.
- You can list more than one group for the same type.
- Nothing is changed on your Item Groups themselves.

**Fabric and trim details on items (optional).** Tick **Show fabric and trim
details on Item** if you want to record composition, weave or knit
construction, GSM and so on against your fabric and trim items.

- **Fabric:** choose the **Fabric Structure** (Woven or Knit) first; the fields
  that apply then appear.
- **Composition:** add a row per fibre, with its **Content** and **Percentage**.
- The **Item Reference** table (your own labels, such as a mill or quality number),
  beside Composition, appears only if you also tick **Show Item Reference Details**. Create the
  **Reference Name** and **Reference Value** records first.
- **Fabric Process Route** on a fabric item appears only if you also tick
  **Show Fabric Process Route on Item**. The route on a style is not affected.
- A composition is copied to the **Description** column when you pick the item
  on a style, and prints on the Buyer Cost Sheet.
- With the box ticked, the **Item Name** of a fabric or trim is built from its
  details when you edit them, replacing the name you typed.

Left unticked, the Item form is unchanged, and the lists on a style still work.

**Why the app needs this.** You never pick a category on a style. You pick
items. But when you add a fabric row, the list should offer your fabrics, not
your whole catalogue; the same for trims; and **Style Name** should offer only
finished goods. This table is how the app knows which is which.

An orange message at the top of the settings page tells you if a type has no
group yet.

### Step 3 — Give people access

Go to **Users**, open a user, and choose a **Role Profile**:

| Role profile | For | They can |
|---|---|---|
| **Style Merchandiser** | Whoever builds styles and talks to buyers | Create and edit styles and most masters. They cannot submit a style or delete anything. |
| **Style Costing Manager** | Whoever signs off the price | Do everything: approve, submit, cancel and amend styles, and change the settings. |
| **Style Production Planner** | Production planning | Manage operation bulletins and production masters. They can read styles but not change them. |

Each profile already includes the ERPNext access that person needs for items,
buyers, quotations and BOMs.

### Step 4 — Fill in your masters

Under **Style Costing → Masters** you will find short lists the style form picks
from: Season, Segment, Size Series and others. Seasons,
segments, cost heads, cost types, production processes and value additions
arrive with a few generic entries. Add your own as you need them.

Before your first style you need at least:

- a **Buyer** (ERPNext *Customer*),
- the **garment Item** you are costing (for example "Men's Shirt"), in an Item
  Group you listed as *Finished Goods*,
- some **fabric and trim items** in the Item Groups you listed,
- if you want to record who handles each style, your merchandisers as
  **Employees** in a Department named **Merchandising**.

### Want to try it first? Use the demo data

In Style Costing Settings click **Install Demo Data**. You get a buyer,
suppliers, fabrics, trims and garments, and **two fully costed styles** with
their Operation Bulletins:

| Style | Total cost | Target price | Shows |
|---|---|---|---|
| Demo Mens Shirt | 353.16 | 450 | A healthy margin (21.5%) |
| Demo Mens T-Shirt | 182.75 | 195 | A low margin (6.3%) |

Open a style to follow the chain: the bulletin's minutes per section, copied by
**Sync SMV** into the SMV table, costed on the BOM tab at 4 per minute, and added
to materials and other costs to give the total.

When you are done, **Remove Demo Data** deletes what it created. Records the
site already had are never touched. Anything you have since used on a real
document, or submitted, is kept, and you are told which.

---

### Retiring a value

**Season, Segment, Size Series, Position, Component, Classification, Fabric
Content, Weave Structure** and **Fabric Construction** each have a **Disabled**
box. A disabled value is no longer offered when you choose one,
including in report and dashboard filters. Styles and items that already use it keep it.

The app starts you with common seasons, segments, size series, positions,
garment components, fabric classifications, fibres, weaves and knit
constructions. Disable or delete the ones you do not use, and add your own.

## 2. Cost your first style

Go to **Style Costing → Style Master → Add Style Master**. The form has seven tabs.
You do not need all of them: the first two are enough for a costing.

### Tab 1 — Style Details

Fill in who and what the style is for.

| Field | What to enter |
|---|---|
| **Buyer** | The customer. |
| **Style Name** *(required)* | The garment **Item** you are costing, for example "Men's Shirt". Only items in the Item Groups you listed as *Finished Goods* are shown. If the garment comes in sizes or colours, pick the template item, not a variant. Create the item first if it does not exist yet. |
| **Style Category** | Filled in for you: the Item Group of that item. |
| **Buyer Style Number** *(required)* | The buyer's own reference for the design. |
| **Company** | Your company. Filled in for you. |
| **Merchandiser Code** | Who is handling the style. The list shows **Employees whose Department is named "Merchandising"**, so your merchandisers must be set up as employees in that department. |
| **Season, Segment** | When it is for, and woven or knit. |
| **Currency / Exchange Rate** | The currency you are quoting in. If it is not your company's currency, enter the rate. |
| **Garment Qty** | The quantity you are costing for, for example 1,000 pieces. |
| **Size Series** | The size range, for example S–XL. |

Tick **Is Set**, **Is Panel** or **Is Pack** only if the style is a set of
several garments, is built from panels, or is sold in packs. Extra fields
appear when you do.

### Tab 2 — BOM (where the costing happens)

1. Enter the **Sales Price Target**: the price per piece you are aiming for.
2. In the **Fabric** table, add a row for each fabric: pick the fabric, enter the
   consumption per garment and the rate. Both are per the row's **Consumption
   UOM**, which comes from the Item. Extras, wastage, freight, duty and tax are
   optional columns on the same row.
3. In the **Trims** table, do the same for each trim.
4. In **Manufacturing Cost**, add your making costs, for example cutting,
   stitching and finishing.
5. In **Other Cost**, add overheads, commission and similar charges. Your
   default cost heads are already there.

**Working in the Fabric and Trims tables**

- The **Fabric Code** or **Trim Code** column stays in place while you scroll
  sideways.
- The **pencil** at the end of a row opens that row as a form, grouped into
  Material, Quantity, Purchase, Logistics, and Tax and Totals.
- Drag the edge of a column heading to make it wider or narrower. The **gear**
  above the pencils chooses columns. Both are remembered for you.
- The **?** button above each table lists which department usually fills in which
  field.
- The **Panel** column appears only when **Is Panel** is ticked on Style Details.
- Consumption and rate take up to four decimals.

As you type, the **costing sheet** at the bottom updates:

| Line | Meaning |
|---|---|
| Fabric cost (local / import) | Fabric per piece. |
| Trims cost (local / import) | Trims per piece. |
| Manufacturing cost | Making cost per piece. |
| Other cost | Overheads and charges per piece. |
| **Total Cost (A)** | What one piece costs you. |
| **Sales Price Target (B)** | The price you entered. |
| **Difference (B − A)** | Your margin per piece. |
| Incentive (C) | Any export incentive. |
| Difference with incentive | Margin including the incentive. |

Each cost line also shows its share of the total, so you can see at a glance
where the money goes.

### The other tabs

| Tab | Use it for |
|---|---|
| **Production & Incentives** | Three sections: sewing minutes per production category (**SMV**); embroidery, printing or dyeing (**Value Addition**: which fabric, where, and the artwork); and export incentives (**Incentive Cost**). |
| **Sales Price Markup** | Enter a starting **Markup** % and an **Increment By** %: the table shows the price at five margin levels. |
| **Techpack** | The buyer's instructions, and the tech pack files below them. |
| **Marker** | Design images and marker details (width, efficiency). |
| **Lab Test** | The lab tests each material needs. A row appears for every fabric and trim on the style: choose its **Lab Testing Template**, then press **View** to see the tests. A material's row goes when you remove the material. |

### Save

Click **Save**. The style gets its number, for example `STY-2026-0001`.

> **Always save after changing a style.** The figures are worked out on screen
> as you type and are only stored when you save.

Every change to a style is recorded. Scroll to the bottom of the form to see
who changed what, and when.

---

## 3. Get the costing approved

### If the approval workflow is off

A Costing Manager opens the style and clicks **Submit** when the costing is
agreed. A submitted style can no longer be edited. To change it, the Costing
Manager uses **Cancel** and then **Amend**, which makes a new copy to edit.

### If the approval workflow is on

The style moves through four stages. The button at the top right of the form
shows the next step you are allowed to take.

| Stage | What it means | Next step | Who |
|---|---|---|---|
| **Draft** | Still being worked on. | *Mark Costed* | Merchandiser |
| **Costed** | Ready to be checked. | *Approve*, or *Send Back* to Draft | Costing Manager |
| **Approved** | Price agreed internally. Locked. | *Mark Quoted* | Costing Manager |
| **Quoted** | Sent to the buyer. | *Cancel*, if it must be withdrawn | Costing Manager |

Costing Managers get a notification (the bell at the top of the screen) when a
style is marked Costed. The person who created the style gets one when it is
approved.

---

## 4. Quote the buyer

**Print the cost sheet.** Open the style, click the printer icon, and choose a
format:

| Format | Shows | For |
|---|---|---|
| **Buyer Cost Sheet** | The buyer's figures only. Fabric and trim amounts print as zero for now, because the buyer columns cannot be entered on the form. | Sending to the buyer, once that is resolved. |
| **Style Costing Sheet** | Your own costs, and the lab tests required for each material that has a template. | Internal use. Do not send this one out. |

**Make a quotation.** Create an ERPNext **Quotation** for the buyer and add your
styles in the **Styles** table. In this app a quotation lists styles, not items.

---

## 5. When the order comes in

### The garment item is already linked

You chose the garment Item as the **Style Name** when you created the style.
The app has marked that item, and every size or colour variant of it, with the
style. So every Sales Order line for the item shows which style it was costed
from, with nothing more to enter.

If the same item is costed again later, for another buyer or season, it stays
linked to the first style. To move it, change **Style Master** on the Item.

### Create the production BOMs

On the style, click **Create → BOMs**. The app drafts an ERPNext BOM for every
garment item of the style — the item itself, or each of its variants — using
the fabric and trims and their
consumption per garment.

- The BOMs are **drafts**. Someone in production reviews and submits them.
- Run it again after changing the style and the drafts are refreshed.
- A BOM that has already been submitted is never touched.
- Extras, wastage and samples are left out: a BOM is what one garment needs.

### Check the BOM still matches what you quoted

On the style, click **View → BOM Costing Reconciliation**. It lists every
material and tells you if it:

- **matches**,
- is **only in the costing** (quoted, but missing from the BOM),
- is **only in the BOM** (being used, but never quoted), or
- has a **different quantity**.

---

## 6. Reports

### The dashboard

Open **Style Costing → Dashboard** for the whole picture on one page.

| Card | What it counts |
|---|---|
| **Styles** | Every style that is not cancelled. |
| **Not Yet Submitted** | Drafts, and how many were created over 7 days ago. |
| **Value At Target Price** | Target price × garment quantity. |
| **Expected Margin** | (Target price − total cost) × garment quantity. |
| **Loss-Making Styles** | Cost is above the target price. |
| **Low Margin Styles** | Margin from 0% to below 10% of the target price. Change the 10 with the **Low Margin Below %** filter. |
| **Not Fully Costed** | No total cost or no target price. These are left out of value, margin and cost figures. |
| **Converted To Orders** | Submitted styles that have a submitted Sales Order. |

Below the cards are charts (stage, margin spread, where the cost goes, styles by
month) and tables: **Needs Attention**, buyer and merchandiser summaries,
**Materials Required** and all styles.

- **Click any card, bar or count** to see the records behind it.
- **Export Excel** is on each chart, table and list of records.
- Filter by status, company, buyer, season, segment, merchandiser and the date a
  style was created.
- Money is in your company currency. If you have companies in different
  currencies, filter by **Company**.
- It shows what is saved on each style: save a style after changing it.

### Reports

All four are under **Style Costing → Reports**.

| Report | Use it to answer |
|---|---|
| **Style Costing Summary** | What does each style cost, what is the target price, and what is the margin? Filter by buyer, season, segment or merchandiser. |
| **Fabric and Trim Consumption** | What materials does a style need, from which supplier, at what rate? |
| **BOM Costing Reconciliation** | Does the production BOM match the costing? |
| **Style Order Tracking** | Which styles turned into orders, and how much was ordered? |

The Style Costing page also shows how many styles are in progress and submitted,
and charts of styles by buyer, season and merchandiser.

---

## 7. Operation Bulletin (for production planning)

An Operation Bulletin lists a style's sewing-floor operations, section by
section (for example Cutting, Sewing, Finishing, Packing). The sections are your
**Production Categories**.

**Before you start:** add your kinds of machine under **Workstation Type** and
your operations under **Operation**. Both are standard ERPNext lists, and ERPNext
lets only manufacturing users open them: give whoever fills in bulletins the
**Style Production Planner** role profile.

1. Create an **Operation Bulletin**, name it and choose the **Style No**.
2. Press **+ Add Operation** on a section for each operation. Choose the
   **Operation** and **Workstation Type**, and enter **SSV (Sec)**: the SMV and
   targets fill in. Enter machines and manpower. **Delete** removes a row.
3. **Update Table** adds, removes or reorders whole sections. Removing a section
   removes its operations.
4. **Save**. The printer icon offers the **Operation Bulletin Sheet**.

To bring the figures into the style, open its **Production & Incentives** tab and
press **Sync SMV**. It copies each section's total SMV and machine count from the
style's most recently changed bulletin, replacing the rows there.

---

## Common problems

**The fabric (or trims) list is empty when I add a row.**
No Item Group is listed for that type, or the item is in a group that is not
under a listed one. See
[Step 2](#step-2--tell-the-app-where-your-fabric-trims-and-finished-goods-are).

**The Merchandiser Code list is empty.**
It lists Employees in a Department named "Merchandising". Create that
department and put your merchandisers in it.

**I cannot submit or approve a style.**
Only a Costing Manager can. Ask one, or ask your administrator for the *Style
Costing Manager* role profile.

**The Submit button has gone.**
The approval workflow is on. Use the workflow button at the top right instead.

**A style I imported has no cost.**
Costs are worked out when the style is open on screen. Open it and click Save.

**The Style Name list is empty.**
It shows Items in the Item Groups you listed as *Finished Goods* in Style Costing
Settings. List your finished-goods group there, and create the garment item
in it.

**The Item form shows no fabric fields, or shows them for one item and not another.**
They appear only when **Show fabric and trim details on Item** is ticked in
Style Costing Settings, and only for items in the Item Groups listed as Fabric
or Trims. Reload the Item after changing the setting.

**I want to get rid of the demo records.**
Style Costing Settings → **Remove Demo Data**.
