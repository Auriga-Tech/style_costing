# Copyright (c) 2026, Auriga and contributors
# For license information, please see license.txt
"""Sample data for a trial site, installed and removed from Style Costing
Settings: masters (records.json), then two costed styles with their Operation
Bulletins (styles.json).

A style's figures are worked out on the form, not on the server, so styles.json
holds documents saved through the form itself; do not edit its figures by hand.
"""

import json
from pathlib import Path

import frappe
from frappe import _
from frappe.utils import cint, today
from frappe.utils.nestedset import get_root_of

SETTINGS = "Style Costing Settings"
# demo Item Group -> what Style Costing Settings should list it as
ITEM_GROUPS = {"Demo Fabric": "Fabric", "Demo Trims": "Trims", "Demo Finished Goods": "Finished Goods"}
ROLES = ("System Manager", "Costing Manager")


def _installed() -> list[list[str]]:
	return json.loads(frappe.db.get_single_value(SETTINGS, "demo_records") or "[]")


def _remember(records):
	frappe.db.set_single_value(SETTINGS, "demo_records", json.dumps(records))


@frappe.whitelist()
def install():
	"""Create what the site does not already have, and remember only that."""
	frappe.only_for(ROLES)
	if _installed():
		frappe.throw(_("Demo data is already installed."))

	company = frappe.defaults.get_global_default("company")
	values = {
		"@company": company,
		"@currency": company and frappe.get_cached_value("Company", company, "default_currency"),
		"@today": today(),
	}
	created = []
	for record in _read("records.json") + _read("styles.json"):
		key = record.pop("_key", None)
		name = record.pop("_name", None)
		hsn = record.pop("_hsn", None)
		if name and frappe.db.exists(record["doctype"], name):
			if key:
				values[key] = name
			continue

		record = _fill(record, values)
		if record["doctype"] == "Item Group":
			record["parent_item_group"] = get_root_of("Item Group")
		_localise(record, hsn, created)
		doc = frappe.get_doc(record).insert()
		created.append([doc.doctype, doc.name])
		if key:
			values[key] = doc.name
		if doc.doctype == "Item Group":
			_list_item_group(doc.name, ITEM_GROUPS[doc.name])
	_remember(created)
	return len(created)


def _read(filename):
	return json.loads(Path(__file__).with_name(filename).read_text())


def _fill(value, values):
	"""Put this site's company, date and style numbers where the records say."""
	if isinstance(value, dict):
		return {k: _fill(v, values) for k, v in value.items()}
	if isinstance(value, list):
		return [_fill(v, values) for v in value]
	if isinstance(value, str) and value.startswith("@"):
		return values.get(value)
	if isinstance(value, str) and "@style:" in value:
		for key, name in values.items():
			value = value.replace(key, str(name)) if key.startswith("@style:") else value
	return value


def _localise(record, hsn, created):
	"""What a localisation app makes mandatory, such as India Compliance."""
	meta = frappe.get_meta(record["doctype"])
	if record["doctype"] in ("Customer", "Supplier") and meta.has_field("gst_category"):
		record["gst_category"] = "Unregistered"
	if hsn and meta.has_field("gst_hsn_code"):
		record["gst_hsn_code"] = _hsn_code(hsn, record.get("item_name"), created)
	# a style carries its materials' HSN, as picking them on the form would
	for table, item_field in (("fabric_table", "fabric_name"), ("trims_table", "trim_name")):
		for row in record.get(table) or []:
			item = frappe.get_cached_doc("Item", row[item_field])
			row["hs_code"] = item.get("gst_hsn_code") or item.get("customs_tariff_number")


def _hsn_code(code, description, created):
	"""`code`, or the nearest code of the length the site requires. Where the site
	keeps an HSN master the code must be in it, so one is added if need be."""
	if not frappe.db.exists("DocType", "GST HSN Code"):
		return code
	digits = 6
	if frappe.db.exists("DocType", "GST Settings"):
		digits = cint(frappe.db.get_single_value("GST Settings", "min_hsn_digits")) or digits

	for prefix in (code, code[:4]):
		for name in frappe.get_all(
			"GST HSN Code", filters={"name": ("like", f"{prefix}%")}, pluck="name", order_by="name"
		):
			if len(name) >= digits:
				return name

	code = code.ljust(digits, "0")
	doc = frappe.get_doc({"doctype": "GST HSN Code", "hsn_code": code, "description": description}).insert()
	created.append([doc.doctype, doc.name])
	return code


def _list_item_group(item_group, item_type):
	settings = frappe.get_doc(SETTINGS)
	settings.append("item_groups", {"item_group": item_group, "item_type": item_type})
	settings.save()


def _unlist_item_groups():
	settings = frappe.get_doc(SETTINGS)
	settings.set("item_groups", [row for row in settings.item_groups if row.item_group not in ITEM_GROUPS])
	settings.save()


@frappe.whitelist()
def remove():
	"""Delete what `install` created, newest first. A record that has since
	been used elsewhere is left in place and reported."""
	frappe.only_for(ROLES)
	_unlist_item_groups()
	kept = []
	for doctype, name in reversed(_installed()):
		# skip what is already gone, including records of a DocType the app
		# has since dropped
		if not frappe.db.exists("DocType", doctype) or not frappe.db.exists(doctype, name):
			continue
		if frappe.get_meta(doctype).is_submittable and frappe.db.get_value(doctype, name, "docstatus") == 1:
			kept.append([doctype, name])
			continue
		try:
			frappe.delete_doc(doctype, name)
		except frappe.LinkExistsError:
			frappe.clear_last_message()
			kept.append([doctype, name])
	_remember(list(reversed(kept)))
	return kept
