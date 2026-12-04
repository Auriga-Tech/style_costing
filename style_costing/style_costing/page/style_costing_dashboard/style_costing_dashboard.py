# Copyright (c) 2026, Auriga and contributors
# For license information, please see license.txt
"""Data for the Style Costing Dashboard page.

The page receives one list of styles and one list of their materials, and derives
every card, chart and table from those two lists, so a figure and its drill-down
always count the same rows. Nothing here recalculates a costing: it reads what
each style stored.

Definitions, each used once:

* A style is **fully costed** when it has both a total cost and a target price.
  Only fully costed styles carry value, margin and cost by group; materials and
  ordered amounts are shown for every style.
* **Value** = target price x garment qty; **margin value** = (target - cost) x
  garment qty, each rounded per style before being added up.
* **Margin** and margin % come from style_costing.margins, as in the Style
  Costing Summary report.
* **Ordered** comes from the Style Order Tracking report (submitted Sales Order
  lines), and **materials** from the Fabric and Trim Consumption report.
* Cancelled styles are left out everywhere.

Money is in the company's currency: the costing sheet stores it that way and
divides by the exchange rate only to show the buyer's currency.
"""

import frappe
from frappe import _
from frappe.utils import add_days, cint, date_diff, flt, getdate, today
from frappe.utils.xlsxutils import make_xlsx

from style_costing import approval
from style_costing.margins import margin
from style_costing.style_costing.report.fabric_and_trim_consumption.fabric_and_trim_consumption import (
	get_data as consumption_rows,
)
from style_costing.style_costing.report.style_order_tracking.style_order_tracking import (
	_orders_by_style,
)

LOW_MARGIN_PERCENT = 10
HEALTHY_MARGIN_PERCENT = 25
# a style not yet submitted after this many days needs a look
WAITING_DAYS = 7
LINK_FILTERS = ("company", "customer", "season", "segment", "merchandiser")
# cost group -> (child table, field holding its cost per garment)
COST_GROUPS = {
	"Fabric": ("Fabric", "per_piece_value"),
	"Trims": ("Trims", "per_piece_value"),
	"Manufacturing": ("Manufacturing Cost", "amount_our"),
	"Other": ("Other Cost", "rate_our"),
}


@frappe.whitelist()
def get_data(filters: str | dict | None = None):
	frappe.has_permission("Style Master", "read", throw=True)
	filters = frappe._dict(frappe.parse_json(filters) or {})
	low = filters.get("low_margin")
	low = LOW_MARGIN_PERCENT if low in (None, "") else flt(low)
	healthy = max(low, HEALTHY_MARGIN_PERCENT)

	styles = _styles(filters)
	_add_figures(styles, low, healthy)
	_add_cost_groups(styles)
	_add_orders(styles)

	currency, mixed = _currency(filters, styles)
	return {
		"as_of": today(),
		"currency": currency,
		"mixed_currency": mixed,
		"low_margin": low,
		"healthy_margin": healthy,
		"waiting_days": WAITING_DAYS,
		"cost_groups": [*COST_GROUPS, "Not In Breakdown"],
		"styles": styles,
		"materials": _materials(styles),
	}


def _styles(filters):
	conditions = [["docstatus", "<", 2]]
	for field in LINK_FILTERS:
		if filters.get(field):
			conditions.append([field, "=", filters.get(field)])
	if filters.get("status"):
		conditions.append(["docstatus", "=", 1 if filters.status == "Submitted" else 0])
	if filters.get("from_date"):
		conditions.append(["creation", ">=", getdate(filters.from_date)])
	if filters.get("to_date"):
		conditions.append(["creation", "<", add_days(getdate(filters.to_date), 1)])
	return frappe.get_list(
		"Style Master",
		filters=conditions,
		fields=[
			"name",
			"style_master_name",
			"style_number",
			"company",
			"customer",
			"season",
			"segment",
			"merchandiser",
			"merchandiser_name",
			"docstatus",
			"workflow_state",
			"creation",
			"quote_date",
			"garment_qty",
			"cost_price_our",
			"sales_price_target",
		],
		order_by="creation desc",
		limit_page_length=0,
	)


def _add_figures(styles, low, healthy):
	workflow = frappe.db.get_value("Workflow", approval.WORKFLOW, "is_active")
	for s in styles:
		submitted = s.docstatus == 1
		s.stage = (workflow and s.workflow_state) or ("Submitted" if submitted else "Draft")
		s.submitted = submitted
		s.created = str(getdate(s.creation))
		del s["creation"]
		s.age_days = date_diff(today(), s.created)
		s.waiting = not submitted and s.age_days > WAITING_DAYS
		s.qty = flt(s.garment_qty)
		s.cost = flt(s.cost_price_our)
		s.target = flt(s.sales_price_target)
		s.costed = s.cost > 0 and s.target > 0
		s.margin, s.margin_percent = margin(s.cost, s.target) if s.costed else (0, 0)
		s.value = flt(s.target * s.qty, 2) if s.costed else 0
		s.cost_value = flt(s.cost * s.qty, 2) if s.costed else 0
		s.margin_value = flt(s.value - s.cost_value, 2)
		s.band = _band(s, low, healthy)
		s.merchandiser_label = s.merchandiser_name or s.merchandiser


def _band(style, low, healthy):
	if not style.costed:
		return "Not Fully Costed"
	if style.margin < 0:
		return "Loss"
	if style.margin_percent < low:
		return "Low"
	if style.margin_percent < healthy:
		return "Moderate"
	return "Healthy"


def _add_cost_groups(styles):
	"""Each costed style's cost value split by group. What the rows do not
	explain of the stored total is shown as Not In Breakdown, so the groups
	always add up to the cost value."""
	per_piece = {s.name: dict.fromkeys(COST_GROUPS, 0.0) for s in styles}
	if per_piece:
		for group, (doctype, field) in COST_GROUPS.items():
			for row in frappe.get_all(
				doctype,
				filters={"parenttype": "Style Master", "parent": ("in", list(per_piece))},
				fields=["parent", field],
			):
				per_piece[row.parent][group] += flt(row[field])
	for s in styles:
		groups = {
			group: flt(amount * s.qty, 2) if s.costed else 0 for group, amount in per_piece[s.name].items()
		}
		groups["Not In Breakdown"] = flt(s.cost_value - sum(groups.values()), 2)
		s.cost_by_group = groups


def _add_orders(styles):
	orders = _orders_by_style([s.name for s in styles])
	for s in styles:
		order = orders.get(s.name) or {}
		s.sales_orders = cint(order.get("sales_orders"))
		s.ordered_qty = flt(order.get("ordered_qty"))
		s.ordered_amount = flt(order.get("ordered_amount"), 2)


def _materials(styles):
	if not styles:
		return []
	by_name = {s.name: s for s in styles}
	rows = [row for row in consumption_rows({}) if row["style"] in by_name]
	items = {row["item"] for row in rows if row["item"]}
	names = (
		dict(
			frappe.get_all(
				"Item", filters={"name": ("in", list(items))}, fields=["name", "item_name"], as_list=True
			)
		)
		if items
		else {}
	)
	return [
		{
			"style": row["style"],
			"customer": row["customer"],
			"material": row["material"],
			"item": row["item"],
			"item_name": names.get(row["item"]),
			"supplier": row["supplier"],
			"unit": row["unit"],
			"qty": flt(row["total_req_qty"], 3),
			"amount": flt(row["total_amt"], 2),
		}
		for row in rows
	]


def _currency(filters, styles):
	"""The currency money is shown in, and whether the styles shown belong to
	companies with different currencies, in which case totals mix them."""
	default_company = frappe.defaults.get_global_default("company")

	def of(company):
		return (company and frappe.get_cached_value("Company", company, "default_currency")) or (
			frappe.defaults.get_global_default("currency")
		)

	currency = of(filters.get("company") or default_company)
	return currency, len({of(s.company or default_company) for s in styles}) > 1


@frappe.whitelist(methods=["POST"])
def export(title: str, columns: str, rows: str):
	"""Excel file of exactly the rows the page is showing."""
	frappe.has_permission("Style Master", "export", throw=True)
	columns = frappe.parse_json(columns)
	rows = frappe.parse_json(rows)
	data = [[_cell(c) for c in columns]] + [[_cell(v) for v in row] for row in rows]
	name = frappe.scrub(title)[:60] or "style_costing_dashboard"
	frappe.response["filename"] = f"{name}.xlsx"
	frappe.response["filecontent"] = make_xlsx(data, _("Style Costing Dashboard")).getvalue()
	frappe.response["type"] = "binary"


def _cell(value):
	if isinstance(value, bool) or value is None:
		return "" if value is None else cint(value)
	if isinstance(value, int | float):
		return flt(value)
	text = str(value)
	# keep user text from being read as a spreadsheet formula
	return "'" + text if text[:1] in ("=", "+", "-", "@") else text
