# Copyright (c) 2026, Auriga and contributors
# For license information, please see license.txt

import json

import frappe
from frappe import _

from style_costing.item_types import ITEM_TYPES


# Role Profile -> roles. Each pairs one of this app's roles with the ERPNext
# roles that person needs for items, buyers, quotations and BOMs.
ROLE_PROFILES = {
	"Style Merchandiser": ("Merchandiser", "Sales User", "Item Manager"),
	"Style Costing Manager": ("Costing Manager", "Sales Manager", "Item Manager"),
	"Style Production Planner": ("Production Planner", "Manufacturing User"),
}


# who the Style Costing app tile on the desk is for
APP_ROLES = ("System Manager", "Costing Manager", "Merchandiser", "Production Planner")


def has_app_permission() -> bool:
	return bool(set(APP_ROLES) & set(frappe.get_roles()))


def after_install():
	create_role_profiles()
	create_default_records()


# file in style_costing/defaults -> the field each record is named after
DEFAULT_RECORDS = {
	"season.json": "name1",
	"segment.json": "name1",
	"fabric_content.json": "fabric_content_name",
	"weave_structure.json": "structure_name",
	"fabric_construction.json": "construction",
	"size_series.json": "series_name",
	"classification.json": "classification_name",
	"position.json": "position_name",
	"component.json": "component_name",
}


def create_default_records():
	"""The values a new site starts with, which it can then disable or delete.
	They are not fixtures: Frappe re-imports those on every migrate, which would
	switch a disabled value back on and recreate a deleted one. An existing record
	is left as the site has it."""
	for filename, name_field in DEFAULT_RECORDS.items():
		with open(frappe.get_app_path("style_costing", "defaults", filename)) as f:
			records = json.load(f)
		for record in records:
			if not frappe.db.exists(record["doctype"], record[name_field]):
				frappe.get_doc(record).insert(ignore_permissions=True)


def create_role_profiles():
	"""Add the role profiles that are missing. An existing one is left as the
	site has it, so an administrator's changes survive upgrades."""
	for profile, roles in ROLE_PROFILES.items():
		if frappe.db.exists("Role Profile", profile):
			continue
		frappe.get_doc(
			{
				"doctype": "Role Profile",
				"role_profile": profile,
				"roles": [{"role": role} for role in roles if frappe.db.exists("Role", role)],
			}
		).insert(ignore_permissions=True)


@frappe.whitelist()
def setup_warnings():
	"""What an administrator should know before the first style is built."""
	frappe.only_for(("System Manager", "Costing Manager"))
	listed = {row.item_type for row in frappe.get_cached_doc("Style Costing Settings").item_groups}
	missing = [item_type for item_type in ITEM_TYPES if item_type not in listed]
	if not missing:
		return []
	return [
		_(
			"No Item Group is listed for: {0}. Add it under Item Groups below, or the matching item lists on a style will be empty."
		).format(", ".join(missing))
	]
