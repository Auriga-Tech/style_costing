# Copyright (c) 2022, Auriga and contributors
# See license.txt
"""End-to-end checks for the v13 -> v16 port of Style Master."""

import json
import re
import os

import frappe
from frappe.desk.search import search_link
from frappe.model.workflow import apply_workflow
from frappe.tests import IntegrationTestCase
from frappe.utils import flt

from style_costing import approval, bom, demo, item_types, queries, setup
from style_costing.docevents.sales_order import style_for_item
from style_costing.style_costing.doctype.fabric_process_route import (
	fabric_process_route as fpr,
)

from style_costing.style_costing.report.bom_costing_reconciliation.bom_costing_reconciliation import (
	execute as reconciliation,
)
from style_costing.style_costing.report.fabric_and_trim_consumption.fabric_and_trim_consumption import (
	execute as consumption,
)
from style_costing.style_costing.report.style_order_tracking.style_order_tracking import (
	execute as order_tracking,
)
from style_costing.style_costing.report.style_costing_summary.style_costing_summary import (
	execute as costing_summary,
)
from style_costing.style_costing.page.style_costing_dashboard import style_costing_dashboard as dashboard
from style_costing.style_costing.doctype.style_costing_settings.style_costing_settings import (
	get_style_defaults,
)

LINK_QUERY_ARGS = {"txt": "", "searchfield": "name", "start": 0, "page_len": 20}

# The suite builds exactly the records it needs rather than pulling in
# ERPNext's shared test records.
EXTRA_TEST_RECORD_DEPENDENCIES = []


class TestStyleMaster(IntegrationTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.fabric_group = _mk(
			"Item Group",
			item_group_name="SMC Test Fabric",
			parent_item_group="All Item Groups",
			is_group=0,
		)
		cls.trims_group = _mk(
			"Item Group",
			item_group_name="SMC Test Trims",
			parent_item_group="All Item Groups",
			is_group=0,
		)
		cls.garment_group = _mk(
			"Item Group",
			item_group_name="SMC Test Garment",
			parent_item_group="All Item Groups",
			is_group=0,
		)
		_list_item_groups(
			{cls.fabric_group: "Fabric", cls.trims_group: "Trims", cls.garment_group: "Finished Goods"}
		)
		cls.fabric_item = _mk(
			"Item",
			item_code="SMC-TEST-POPLIN",
			item_name="SMC Test Poplin",
			item_group=cls.fabric_group,
			stock_uom="Meter",
			is_stock_item=0,
			composition="100% Cotton",
		)
		cls.trim_item = _mk(
			"Item",
			item_code="SMC-TEST-BUTTON",
			item_name="SMC Test Button",
			item_group=cls.trims_group,
			stock_uom="Nos",
			is_stock_item=0,
			composition="Polyester",
		)
		cls.customer = _mk("Customer", customer_name="SMC Test Buyer")
		cls.garment_item = _mk(
			"Item",
			item_code="SMC-TEST-SHIRT",
			item_name="SMC Test Shirt",
			item_group=cls.garment_group,
			stock_uom="Nos",
			is_stock_item=0,
			composition="100% Cotton",
		)

	# --- Item and Item Group are left alone ------------------------------
	def test_items_keep_the_code_they_are_given(self):
		self.assertEqual(self.fabric_item, "SMC-TEST-POPLIN")
		self.assertNotIn("Item", frappe.get_hooks("override_doctype_class"))

	def test_nothing_is_added_to_item_group(self):
		self.assertFalse(frappe.get_meta("Item Group").has_field("group_category"))
		self.assertFalse(frappe.get_meta("Brand").has_field("is_customer_brand"))
		for fieldname in ("style_master", "qr_code", "item_sub_group"):
			self.assertFalse(frappe.get_meta("Item").has_field(fieldname), fieldname)
		# the standard Item sections this app used to hide are back
		for fieldname in ("variants_section", "item_code", "reorder_section"):
			self.assertFalse(frappe.get_meta("Item").get_field(fieldname).hidden, fieldname)

	def test_item_type_comes_from_the_listed_item_groups(self):
		self.assertEqual(item_types.get_item_type(self.fabric_group), "Fabric")
		self.assertEqual(frappe.db.get_value("Item", self.trim_item, "item_group_category"), "Trims")
		self.assertIsNone(item_types.get_item_type("All Item Groups"))

	def test_a_listed_item_group_covers_the_groups_beneath_it(self):
		parent = _mk("Item Group", item_group_name="SMC Test Raw", parent_item_group="All Item Groups", is_group=1)
		child = _mk("Item Group", item_group_name="SMC Test Lining", parent_item_group=parent, is_group=0)
		nested = _mk("Item Group", item_group_name="SMC Test Zips", parent_item_group=parent, is_group=0)
		_list_item_groups({parent: "Fabric", nested: "Trims"})
		self.assertEqual(item_types.get_item_type(child), "Fabric")
		# the nearer listing wins
		self.assertEqual(item_types.get_item_type(nested), "Trims")

	def test_settings_warn_about_an_item_type_with_no_group(self):
		self.assertEqual(setup.setup_warnings(), [])
		settings = frappe.get_doc("Style Costing Settings")
		kept = [row.as_dict() for row in settings.item_groups]
		self.addCleanup(_replace_item_groups, kept)
		_replace_item_groups([row for row in kept if row["item_type"] != "Finished Goods"])
		self.assertIn("Finished Goods", setup.setup_warnings()[0])

	def test_order_lines_find_the_style_costed_for_their_item(self):
		style = self._build("Style Master")
		self.assertEqual(style_for_item(self.garment_item), style.name)
		self.assertIsNone(style_for_item(self.fabric_item))

	# --- the style DocType ------------------------------------------------
	def test_style_master_lifecycle(self):
		doc = self._build("Style Master")
		self.assertEqual(len(doc.fabric_table), 1)
		self.assertEqual(len(doc.trims_table), 1)
		doc.submit()
		self.assertEqual(doc.docstatus, 1)
		doc.cancel()
		self.assertEqual(doc.docstatus, 2)

		amended = frappe.copy_doc(doc)
		amended.amended_from = doc.name
		amended.docstatus = 0
		amended.insert()
		self.assertEqual(amended.amended_from, doc.name)

	def test_style_master_uses_native_tabs(self):
		"""The v13 jQuery tab overlay is replaced by real Tab Break fields."""
		tabs = [f.label for f in frappe.get_meta("Style Master").fields if f.fieldtype == "Tab Break"]
		self.assertEqual(len(tabs), 7, f"{tabs}")
		self.assertEqual(tabs[0], "Style Details")

	def test_amended_from_points_at_own_doctype(self):
		"""v13 pointed Style Costing's amended_from at Style Master."""
		df = frappe.get_meta("Style Master").get_field("amended_from")
		self.assertEqual(df.options, "Style Master")

	def test_style_details_tab_carries_the_header_fields(self):
		"""The header fields belong on Style Details, not scattered across later tabs."""
		meta = frappe.get_meta("Style Master")
		order = [f.fieldname for f in meta.fields]
		tab_idx = [i for i, f in enumerate(meta.fields) if f.fieldtype == "Tab Break"]
		first_tab = set(order[tab_idx[0]:tab_idx[1]])
		for fieldname in ("customer", "item", "naming_series", "style_number", "merchandiser", "season", "segment"):
			self.assertIn(fieldname, first_tab, f"{fieldname} is not on the Style Details tab")

	# --- whitelisted endpoints the client script calls -------------------
	def test_link_queries(self):
		self.assertTrue(queries.fabric_item_group_wise_items(doctype="Item", filters=None, **LINK_QUERY_ARGS))
		self.assertTrue(queries.trims_item_group_wise_items(doctype="Item", filters=None, **LINK_QUERY_ARGS))
		self.assertTrue(
			queries.value_addition_fabric(
				doctype="Item", filters={"fabrics": [self.fabric_item]}, **LINK_QUERY_ARGS
			)
		)
		# a fabric filter that matches nothing must not leak every fabric
		self.assertFalse(
			queries.value_addition_fabric(
				doctype="Item", filters={"fabrics": ["does-not-exist"]}, **LINK_QUERY_ARGS
			)
		)

	def test_get_doc_wise_columns_reads_live_meta(self):
		"""v13 read the DocType JSON off disk, ignoring Customize Form changes."""
		fields = queries.get_doc_wise_columns("fabric")["fields"]
		self.assertTrue(any(f["fieldname"] == "fabric_name" for f in fields))

	# --- process route ---------------------------------------------------
	def test_save_process_route_replaces_rows(self):
		style = self._build("Style Master")
		fpr.saveProcessRoute(
			stylemaster=style.name,
			fabric_name=self.fabric_item,
			process_route=[{"fabric_name": self.fabric_item, "process_type": "Dyeing"}],
		)
		fpr.saveProcessRoute(
			stylemaster=style.name,
			fabric_name=self.fabric_item,
			process_route=[{"fabric_name": self.fabric_item, "process_type": "Washing"}],
		)
		rows = frappe.get_all("Fabric Process Route", filters={"parent": style.name}, pluck="process_type")
		self.assertEqual(rows, ["Washing"])

	def test_save_process_route_rejects_unknown_parent(self):
		"""v13 interpolated `stylemaster` straight into a DELETE statement."""
		with self.assertRaises(frappe.ValidationError):
			fpr.saveProcessRoute(
				stylemaster="x' OR '1'='1",
				fabric_name=self.fabric_item,
				process_route=[{"process_type": "X"}],
			)

	# --- operation bulletin ----------------------------------------------
	def test_operation_bulletin_scaffold(self):
		rows = frappe.new_doc("Operation Bulletin").load_category()
		blocks = [r["category"] for r in rows if r.get("lock_row") and r["category"] != "Total"]
		self.assertEqual(blocks[:4], ["Cutting", "Sewing", "Finishing", "Packing"])
		self.assertEqual(len(rows) % 3, 0)
		self.assertTrue(any(r["category"] == "Total" for r in rows))

	# --- settings ---------------------------------------------------------
	def test_style_is_named_from_the_neutral_default_series(self):
		self.assertTrue(self._build("Style Master").name.startswith("STY-"))

	def test_settings_series_names_new_styles(self):
		settings = frappe.get_doc("Style Costing Settings")
		self.addCleanup(_set_series, settings.style_naming_series)
		_set_series("SMCT-.####")
		name = self._build("Style Master").name
		self.assertTrue(name.startswith("SMCT-"), name)

	def test_settings_reject_an_invalid_series(self):
		settings = frappe.get_doc("Style Costing Settings")
		settings.style_naming_series = "NO DOT ####"
		self.assertRaises(frappe.ValidationError, settings.save)

	def test_style_defaults_come_from_settings(self):
		settings = frappe.get_doc("Style Costing Settings")
		settings.default_style_rate = 2.5
		settings.default_efficiency = 60
		settings.set("default_cost_heads", [{"cost_head": "COMMISSION", "based_on": "Rate", "rate_our": 10}])
		settings.save()
		defaults = get_style_defaults()
		self.assertEqual((defaults["style_rate"], defaults["efficiency"]), (2.5, 60))
		self.assertEqual([row["cost_head"] for row in defaults["cost_heads"]], ["COMMISSION"])
		self.assertEqual(defaults["cost_heads"][0]["rate_our"], 10)

	# --- charts, notifications, onboarding --------------------------------
	def test_standard_records_are_installed(self):
		for doctype, name in (
			("Dashboard Chart", "Styles by Buyer"),
			("Dashboard Chart", "Styles by Season"),
			("Dashboard Chart", "Styles by Merchandiser"),
			("Notification", "Style Awaiting Approval"),
			("Notification", "Style Approved"),
			("Module Onboarding", "Style Costing Onboarding"),
			("Onboarding Step", "Tag Item Groups"),
			("Number Card", "Styles in Progress"),
		):
			self.assertTrue(frappe.db.exists(doctype, name), f"{doctype} {name}")

	def test_disabled_masters_are_not_offered(self):
		for doctype, values in (
			("Season", {"name1": "SMC Off Season"}),
			("Segment", {"name1": "SMC Off Segment"}),
			("Size Series", {"series_name": "SMC Off Sizes"}),
			("Position", {"position_name": "SMC Off Position"}),
			("Component", {"component_name": "SMC Off Component"}),
			("Fabric Content", {"fabric_content_name": "SMC Off Fibre"}),
			("Weave Structure", {"structure_name": "SMC Off Weave"}),
			("Fabric Construction", {"construction": "SMC Off Knit"}),
			("Classification", {"classification_name": "SMC Off Class"}),
		):
			name = _mk(doctype, **values)
			offered = lambda: [r["value"] for r in search_link(doctype, "SMC Off")]
			self.assertIn(name, offered(), doctype)
			frappe.db.set_value(doctype, name, "disabled", 1)
			self.assertNotIn(name, offered(), doctype)

	def test_a_disabled_season_stays_disabled_through_an_upgrade(self):
		# migrate re-imports every file in fixtures/, so these must not be there.
		# (Running that import here would commit the test records to the site.)
		for filename in setup.DEFAULT_RECORDS:
			self.assertFalse(os.path.exists(frappe.get_app_path("style_costing", "fixtures", filename)))

		self.addCleanup(frappe.db.set_value, "Season", "Winter", "disabled", 0)
		frappe.db.set_value("Season", "Winter", "disabled", 1)
		setup.create_default_records()
		self.assertEqual(frappe.db.get_value("Season", "Winter", "disabled"), 1)
		self.assertTrue(frappe.db.exists("Segment", "Knit"))

	def test_fabric_values_are_added_once_and_can_be_deleted(self):
		setup.create_default_records()
		for doctype, count, sample in (
			("Fabric Content", 31, "Elastane"),
			("Weave Structure", 21, "2/1 Twill"),
			("Fabric Construction", 21, "Single Jersey"),
		):
			with open(frappe.get_app_path("style_costing", "defaults", frappe.scrub(doctype) + ".json")) as f:
				self.assertEqual(len(json.load(f)), count, doctype)
			self.assertTrue(frappe.db.exists(doctype, sample), sample)

		# nothing brings a deleted value back short of installing again
		frappe.delete_doc("Weave Structure", "Leno")
		self.assertFalse(frappe.db.exists("Weave Structure", "Leno"))

	def test_style_masters_start_with_values(self):
		setup.create_default_records()
		for doctype, count, sample in (
			("Size Series", 8, "XS-XXL"),
			("Classification", 9, "Shell"),
			("Position", 18, "Collar"),
			("Component", 17, "Bottom"),
		):
			with open(frappe.get_app_path("style_costing", "defaults", frappe.scrub(doctype) + ".json")) as f:
				self.assertEqual(len(json.load(f)), count, doctype)
			self.assertTrue(frappe.db.exists(doctype, sample), sample)

		series = frappe.get_doc("Size Series", "XS-XXL")
		self.assertEqual([row.size for row in series.size_table], ["XS", "S", "M", "L", "XL", "XXL"])
		# left as drafts, so a site can change the sizes or delete the series
		self.assertEqual(series.docstatus, 0)

	def test_style_details_sections_are_laid_out_in_columns(self):
		fields = frappe.get_meta("Style Master").fields
		order = [f.fieldname for f in fields]

		def section(start):
			rest = fields[order.index(start) + 1 :]
			end = next(i for i, f in enumerate(rest) if f.fieldtype in ("Section Break", "Tab Break"))
			return [(f.fieldname, f.fieldtype) for f in rest[:end]]

		# panels beside components, in one section
		self.assertEqual(
			section("panel_details"),
			[("panel_table", "Table"), ("style_component_details", "Column Break"), ("style_component", "Table")],
		)
		self.assertEqual(
			sum(kind == "Column Break" for _name, kind in section("sales_target_details_section")), 2
		)
		# the size table does not repeat its section heading
		meta = frappe.get_meta("Style Master")
		self.assertEqual(meta.get_field("size_details").label, "Size Details")
		self.assertFalse(meta.get_field("size").label)

	def test_fabric_and_trims_use_the_standard_grid(self):
		meta = frappe.get_meta("Style Master")
		for table, first, code in (
			("fabric_table", ["fabric_name", "fabric_data_name", "panel"], "fabric_name"),
			("trims_table", ["trim_name", "trim_data_name", "category"], "trim_name"),
		):
			self.assertFalse(meta.get_field(table).hidden)
			child = frappe.get_meta(meta.get_field(table).options)
			self.assertTrue(child.editable_grid)
			columns = [f for f in child.fields if f.in_list_view and not f.hidden]
			self.assertEqual([f.fieldname for f in columns[:3]], first)
			# only the item code stays fixed while the table scrolls sideways
			self.assertEqual([f.fieldname for f in columns if f.sticky], [code])
			self.assertTrue(all(f.width for f in columns))
			for fieldname in ("consumption", "rate_our"):
				self.assertEqual(child.get_field(fieldname).precision, "4")
			self.assertEqual(
				[f.label for f in child.fields if f.fieldtype == "Section Break"],
				["Material", "Quantity", "Purchase", "Logistics", "Tax and Totals"],
			)
			# a description would show under the field on the row form
			self.assertFalse([f.fieldname for f in child.fields if f.description])

	def test_fabric_row_layout(self):
		fabric = frappe.get_meta("Fabric")
		order = [f.fieldname for f in fabric.fields if not f.hidden]
		def section(start, end):
			return order[order.index(start) + 1 : order.index(end)]

		# what the fabric is: its role and width sit with it
		self.assertEqual(
			section("material_section", "quantity_section"),
			["fabric_name", "fabric_data_name", "panel", "description", "material_column_1",
				"classification", "item_size", "remarks", "material_column_2",
				"component", "required_for", "position", "item_color"],
		)
		self.assertEqual(
			section("quantity_section", "purchase_section"),
			["garment_qty", "unit", "quantity_column_1", "consumption", "production_extra", "quantity_column_2",
				"garment_wastage", "purchase_extra", "total_req_qty"],
		)
		for doctype in ("Fabric", "Trims"):
			self.assertEqual(frappe.get_meta(doctype).get_field("unit").label, "Consumption UOM")
		# on the row form, not in the table
		for fieldname in ("fabric_supplier_name", "fabric_require_date"):
			self.assertIn(fieldname, order)
			self.assertFalse(fabric.get_field(fieldname).in_list_view)
		for doctype in ("Fabric", "Trims"):
			self.assertFalse(frappe.get_meta(doctype).get_field("hs_code"))

	def test_field_guide_names_only_fields_that_exist(self):
		with open(frappe.get_app_path("style_costing", "public", "js", "style_form.js")) as f:
			guide = f.read().split("const FIELD_OWNERS = {", 1)[1].split("\n};", 1)[0]
		for doctype, block in zip(("Fabric", "Trims"), guide.split("Trims: [")):
			meta = frappe.get_meta(doctype)
			fieldnames = [name for name in re.findall(r"'([a-z_]+)'", block)]
			self.assertIn("consumption", fieldnames)
			self.assertEqual([name for name in fieldnames if not meta.get_field(name)], [], doctype)
		# the colour key is gone from the form
		for fieldname in ("fabric_html_guidelines", "trims_html_guidelines"):
			self.assertFalse(frappe.get_meta("Style Master").get_field(fieldname).options)

	def test_cost_rows_open_in_three_columns(self):
		for doctype in ("Manufacturing Cost", "Other Cost"):
			columns = [[]]
			for field in frappe.get_meta(doctype).fields:
				if field.fieldtype == "Column Break":
					columns.append([])
				elif not field.hidden:
					columns[-1].append(field.fieldname)
			self.assertEqual(len(columns), 3, doctype)
			self.assertTrue(all(columns), f"{doctype}: {columns}")

	def test_costed_style_notifies_the_costing_manager(self):
		self.addCleanup(_set_setting, "enable_approval_workflow", 0)
		_set_setting("enable_approval_workflow", 1)
		manager = _mk_user("smc-costing-manager@example.com", "Costing Manager")
		style = self._build("Style Master")
		apply_workflow(style, "Mark Costed")
		logs = frappe.get_all(
			"Notification Log", filters={"document_name": style.name, "for_user": manager}, pluck="subject"
		)
		self.assertTrue(any("awaiting approval" in (s or "") for s in logs), logs)

	# --- desk app ---------------------------------------------------------
	def test_app_is_registered_on_the_desk(self):
		tile = frappe.get_hooks("add_to_apps_screen", app_name="style_costing")[0]
		self.assertEqual(tile["route"], "/app/style-costing")
		self.assertTrue(tile["logo"].endswith("style-costing-logo.svg"))
		self.assertEqual(frappe.db.get_value("Workspace", "Style Costing", ["module", "standard"]), ("Style Costing", 1))

	def test_sidebar_is_installed_and_every_link_exists(self):
		if not frappe.db.exists("DocType", "Sidebar"):
			self.skipTest("this Frappe version still uses Workspace Sidebar")
		sidebar = frappe.get_doc("Sidebar", "Style Costing")
		links = [item for item in sidebar.items if item.type == "Link"]
		for item in links:
			self.assertTrue(frappe.db.exists(item.link_type, item.link_to), item.link_to)
		targets = {item.link_to for item in links}
		for expected in ("Style Master", "Operation Bulletin", "Style Costing Settings"):
			self.assertIn(expected, targets)

	def test_dock_lists_style_costing_and_erpnext_modules(self):
		from frappe.apps import get_apps
		from frappe.desk.doctype.dock.dock import get_app_dock, get_app_entry_set, mounted_apps

		entries = [row["link_to"] for row in get_app_entry_set("style_costing")]
		self.assertEqual(entries[0], "Style Costing")
		for module in ("Accounts", "Selling", "Buying", "Stock", "Manufacturing"):
			self.assertIn(module, entries)
		# every module ERPNext puts on its own rail is on ours too
		self.assertLessEqual({row["link_to"] for row in get_app_dock("erpnext")}, set(entries))
		# not mounted on ERPNext, which would take the app off the home screen
		self.assertNotIn("style_costing", mounted_apps())
		self.assertIn("style_costing", [app["name"] for app in get_apps()])

	def test_older_sidebar_file_lists_the_same_links(self):
		"""Sites still on the icon grid read the older fixture; keep the two in step."""

		def links(*path):
			with open(frappe.get_app_path("style_costing", *path)) as f:
				return [i["link_to"] for i in json.load(f)["items"] if i["type"] == "Link"]

		self.assertEqual(
			links("workspace_sidebar", "style_costing.json"),
			links("style_costing", "sidebar", "style_costing", "style_costing.json"),
		)

	def test_app_tile_is_only_for_people_with_a_role_in_the_app(self):
		self.assertTrue(setup.has_app_permission())
		outsider = _mk_user("smc-outsider@example.com", "Desk User")
		with self.set_user(outsider):
			self.assertFalse(setup.has_app_permission())

	def test_time_and_action_is_left_to_a_planning_app(self):
		self.assertFalse(frappe.db.exists("DocType", "Time and action"))
		meta = frappe.get_meta("Style Master")
		for fieldname in ("time_and_action", "activity_table"):
			self.assertFalse(meta.has_field(fieldname), fieldname)

	def test_merchandiser_is_a_role_and_no_longer_a_master(self):
		self.assertFalse(frappe.db.exists("DocType", "Merchandiser"))
		self.assertTrue(frappe.db.exists("Role", "Merchandiser"))

	def test_demo_removal_skips_records_of_a_dropped_doctype(self):
		self.addCleanup(frappe.db.set_single_value, "Style Costing Settings", "demo_records", None)
		frappe.db.set_single_value(
			"Style Costing Settings", "demo_records", '[["Merchandiser", "Demo Merchandiser 1"]]'
		)
		self.assertEqual(demo.remove(), [])

	# --- roles ------------------------------------------------------------
	def test_roles_and_change_tracking(self):
		meta = frappe.get_meta("Style Master")
		self.assertTrue(meta.track_changes)
		self.assertTrue(frappe.get_meta("Operation Bulletin").track_changes)
		by_role = {p.role: p for p in meta.permissions}
		self.assertTrue(by_role["Costing Manager"].submit)
		self.assertTrue(by_role["Merchandiser"].write)
		self.assertFalse(by_role["Merchandiser"].submit)
		self.assertFalse(by_role["Production Planner"].write)
		for role in ("Costing Manager", "Merchandiser", "Production Planner"):
			self.assertTrue(frappe.db.exists("Role", role), role)

	def test_style_master_has_a_company(self):
		self.assertEqual(frappe.get_meta("Style Master").get_field("company").options, "Company")

	# --- approval workflow ------------------------------------------------
	def test_approval_workflow_is_off_until_enabled(self):
		self.assertFalse(frappe.db.get_value("Workflow", approval.WORKFLOW, "is_active"))

	def test_approval_workflow_runs_draft_to_quoted(self):
		self.addCleanup(_set_setting, "enable_approval_workflow", 0)
		_set_setting("enable_approval_workflow", 1)
		style = self._build("Style Master")
		self.assertEqual(style.workflow_state, "Draft")
		for action, state, docstatus in (
			("Mark Costed", "Costed", 0),
			("Send Back", "Draft", 0),
			("Mark Costed", "Costed", 0),
			("Approve", "Approved", 1),
			("Mark Quoted", "Quoted", 1),
			("Cancel", "Cancelled", 2),
		):
			style = apply_workflow(style, action)
			self.assertEqual((style.workflow_state, style.docstatus), (state, docstatus))

		_set_setting("enable_approval_workflow", 0)
		self.assertFalse(frappe.db.get_value("Workflow", approval.WORKFLOW, "is_active"))

	def test_merchandiser_cannot_approve(self):
		allowed = {
			(t.action, t.allowed) for t in frappe.get_doc(_workflow_doc()).transitions
		}
		self.assertIn(("Mark Costed", "Merchandiser"), allowed)
		self.assertNotIn(("Approve", "Merchandiser"), allowed)

	# --- buyer cost sheet -------------------------------------------------
	def test_buyer_cost_sheet_shows_no_company_figures(self):
		style = self._build("Style Master")
		style.fabric_table[0].db_set({"rate_buyer": 131.25, "total_amt_buyer": 987.65})
		html = frappe.get_print("Style Master", style.name, print_format="Buyer Cost Sheet")
		self.assertIn("131.25", html)
		self.assertIn("987.65", html)
		# our fabric rate and amount from _build, whatever the number format
		self.assertNotIn("120.00", html)
		self.assertNotIn("89,000", html)

	# --- demo data --------------------------------------------------------
	def test_demo_data_installs_and_removes_cleanly(self):
		if frappe.db.get_single_value("Style Costing Settings", "demo_records") not in (None, "", "[]"):
			self.skipTest("demo data is installed on this site")
		self.assertGreater(demo.install(), 0)
		fabric = "DEMO-FABRIC-POPLIN"
		self.assertTrue(frappe.db.exists("Item", fabric))
		self.assertEqual(item_types.get_item_type("Demo Fabric"), "Fabric")
		self.assertRaises(frappe.ValidationError, demo.install)

		styles = []
		for number in ("DM-SHIRT-01", "DM-TEE-01"):
			name = frappe.db.get_value("Style Master", {"style_number": number})
			style = frappe.get_doc("Style Master", name)
			styles.append(style)
			self._assert_demo_style_ties_out(style)

		self.assertEqual(demo.remove(), [])
		self.assertFalse(frappe.db.exists("Item", fabric))
		self.assertFalse(frappe.db.exists("Item Group", "Demo Fabric"))
		self.assertFalse(any(frappe.db.exists("Style Master", s.name) for s in styles))
		self.assertFalse(frappe.db.exists("Operation Bulletin", "DEMO-OB-SHIRT"))
		self.assertIsNone(item_types.get_item_type("Demo Fabric"))

	def _assert_demo_style_ties_out(self, style):
		"""Bulletin -> SMV table -> manufacturing lines -> total cost."""
		bulletin = frappe.get_doc("Operation Bulletin", {"style_no": style.name})
		rows = json.loads(bulletin.operation_bulletin_data)
		minutes = {r["parent"]: flt(r["smv"]) for r in rows if r["category"] == "Total"}
		for section, total in minutes.items():
			operations = [r for r in rows if r["parent"] == section and not r["lock_row"]]
			self.assertAlmostEqual(sum(flt(r["smv"]) for r in operations), total, places=2, msg=section)
		self.assertAlmostEqual(bulletin.gmt_smv, sum(minutes.values()), places=2)

		self.assertEqual({r.process_name: r.smv_cost for r in style.smv_table}, minutes)
		for line in style.manufacturing_cost:
			self.assertEqual(line.based_on, "SMV")
			self.assertAlmostEqual(line.amount_our, line.rate_our * minutes[line.order_type], places=2)

		materials = [*style.fabric_table, *style.trims_table]
		total = (
			sum(r.per_piece_value for r in materials)
			+ sum(r.amount_our for r in style.manufacturing_cost)
			+ sum(r.rate_our for r in style.other_cost)
		)
		self.assertAlmostEqual(style.cost_price_our, total, places=2, msg=style.style_number)
		self.assertGreater(style.sales_price_target, style.cost_price_our)

	# --- style and item ---------------------------------------------------
	def test_style_is_named_after_its_item_and_takes_its_group(self):
		style = self._build("Style Master")
		self.assertEqual(style.style_master_name, "SMC Test Shirt")
		self.assertEqual(style.style_category, self.garment_group)

	def test_garment_item_query_offers_garments_only(self):
		args = {**LINK_QUERY_ARGS, "txt": "SMC Test"}
		names = [row[0] for row in queries.garment_items(doctype="Item", filters=None, **args)]
		self.assertEqual(names, [self.garment_item])

	# --- BOM generation ---------------------------------------------------
	def test_boms_are_generated_and_reconcile(self):
		style = self._build("Style Master")
		garment = frappe._dict(name=self.garment_item)

		created = bom.generate_boms(style.name)["created"]
		self.assertEqual(len(created), 1)
		doc = frappe.get_doc("BOM", created[0])
		self.assertEqual((doc.item, doc.docstatus), (garment.name, 0))
		self.assertEqual(
			{row.item_code: row.qty for row in doc.items},
			{self.fabric_item: 1.5, self.trim_item: 8},
		)

		# a second run refreshes the draft instead of adding another BOM
		self.assertEqual(bom.generate_boms(style.name), {"created": [], "updated": created, "skipped": []})

		_columns, data = reconciliation({"style": style.name})
		self.assertEqual({r["status"] for r in data}, {"Match"})

		doc.reload()
		doc.items[0].qty = 1.6
		doc.remove(doc.items[1])
		doc.save()
		_columns, data = reconciliation({"style": style.name, "differences_only": 1})
		self.assertEqual(
			{r["material"]: r["status"] for r in data},
			{self.fabric_item: "Quantity differs", self.trim_item: "Only in costing"},
		)

		doc.submit()
		self.assertEqual(bom.generate_boms(style.name)["skipped"], [garment.name])

	def test_costing_sheet_prints_without_template_errors(self):
		style = self._build("Style Master")
		html = frappe.get_print("Style Master", style.name, print_format="Style Costing Sheet")
		self.assertNotIn("no such element", html)
		self.assertIn("SMC Test Shirt", html)

	# --- lab testing ------------------------------------------------------
	def test_lab_test_rows_open_their_tests(self):
		field = frappe.get_meta("Style Lab Template").get_field("view_lab_data")
		self.assertEqual(field.fieldtype, "Button")
		self.assertEqual(frappe.get_meta("Style Master").get_field("lab_tests_preview").fieldtype, "HTML")

	def test_costing_sheet_lists_the_required_lab_tests(self):
		category = _mk("Lab Testing Category", lab_testing_category_name="SMC Physical")
		tests = [
			_mk("Lab Tests", lab_test_name=name, lab_testing_category=category)
			for name in ("SMC Shrinkage", "SMC Colour Fastness")
		]
		template = _mk(
			"Lab Testing Template",
			template_name="SMC Fabric Tests",
			lab_test_table=[{"lab_test": name} for name in tests],
		)
		style = self._build("Style Master")
		html = frappe.get_print("Style Master", style.name, print_format="Style Costing Sheet")
		self.assertNotIn("Lab Tests Required", html)

		style.append(
			"template_table",
			{"code": self.fabric_item, "item_type": "Fabric", "lab_testing_template": template},
		)
		# a material with no template chosen is left off the sheet
		style.append("template_table", {"code": "SMC-NO-TEMPLATE", "item_type": "Trims"})
		style.save()
		html = frappe.get_print("Style Master", style.name, print_format="Style Costing Sheet")
		section = html.split("Lab Tests Required", 1)[1]
		self.assertIn("SMC Shrinkage,", section)
		self.assertIn("SMC Colour Fastness", section)
		self.assertNotIn("SMC-NO-TEMPLATE", section)

	# --- operation bulletin -----------------------------------------------
	def test_operation_bulletin_uses_erpnext_workstation_types(self):
		self.assertFalse(frappe.db.exists("DocType", "Machine Type"))
		self.assertTrue(frappe.db.exists("DocType", "Workstation Type"))

	def test_operation_bulletin_sheet_prints_the_saved_rows(self):
		numbers = {"ssv": 45, "smv": "0.75", "no_of_machines": 2, "allocated_manpower": 3}
		rows = [
			{"category": "SMC Sewing", "parent": "SMC Sewing", "lock_row": 1},
			{
				"category": "SMC Side Seam",
				"parent": "SMC Sewing",
				"lock_row": 0,
				"workstation_type": "SMC Overlock",
				"oper_grade": "<b>A</b>",
				**numbers,
			},
			# an operation nobody filled in is left off the sheet
			{"category": " ", "parent": "SMC Sewing", "lock_row": 0, "workstation_type": "SMC Unused"},
			{"category": "Total", "parent": "SMC Sewing", "lock_row": 1, **numbers},
		]
		doc = frappe.get_doc(
			{
				"doctype": "Operation Bulletin",
				"operation_bulletin_name": "SMC-OB-1",
				"operation_bulletin_data": json.dumps(rows),
			}
		).insert()
		html = frappe.get_print("Operation Bulletin", doc.name, print_format="Operation Bulletin Sheet")
		for expected in ("SMC Sewing", "SMC Side Seam", "SMC Overlock", "0.75"):
			self.assertIn(expected, html)
		self.assertNotIn("SMC Unused", html)
		self.assertNotIn("<b>A</b>", html)

	# --- style details ----------------------------------------------------
	def test_lead_days_is_a_number_on_the_style(self):
		self.assertEqual(frappe.get_meta("Style Master").get_field("lead_time_days").fieldtype, "Int")
		self.assertFalse(frappe.db.exists("DocType", "Style Lead Days"))
		style = self._build("Style Master")
		style.lead_time_days = 90
		style.save()
		self.assertEqual(frappe.db.get_value("Style Master", style.name, "lead_time_days"), 90)
		html = frappe.get_print("Style Master", style.name, print_format="Style Costing Sheet")
		self.assertIn("90", html.split("Lead Days:", 1)[1].split("Size Series:", 1)[0])

	def test_style_master_tabs(self):
		fields = frappe.get_meta("Style Master").fields
		self.assertEqual(
			[f.label for f in fields if f.fieldtype == "Tab Break"],
			["Style Details", "BOM", "Production & Incentives", "Sales Price Markup", "Techpack", "Marker", "Lab Test"],
		)
		order = [f.fieldname for f in fields]
		# the three merged tables sit on the one tab, ahead of the markup tab
		tab = order[order.index("smv_tab") : order.index("markup_tab")]
		for table in ("smv_table", "value_addition", "incentive_cost"):
			self.assertIn(table, tab)
		# Markup and Increment By share a row; the table below keeps the full width
		start = order.index("markup")
		self.assertEqual(
			order[start : start + 5],
			["markup", "column_break_markup", "increment_by", "markup_differences_section", "markup_differences"],
		)

	def test_buyer_instruction_sits_above_the_tech_pack(self):
		order = [f.fieldname for f in frappe.get_meta("Style Master").fields]
		self.assertEqual(
			order[order.index("techpack_tab") + 2 : order.index("techpack_tab") + 4],
			["buyer_instruction", "techpack_table"],
		)
		self.assertNotIn("instructions_tab", order)

	# --- fabric and trim details on Item -----------------------------------
	def test_item_form_is_left_plain_until_the_setting_is_ticked(self):
		field = frappe.get_meta("Style Costing Settings").get_field("show_item_details")
		self.assertEqual((field.fieldtype, field.default), ("Check", "0"))
		self.addCleanup(frappe.db.set_single_value, "Style Costing Settings", "show_item_details", 0)
		self.addCleanup(frappe.db.set_single_value, "Style Costing Settings", "show_item_references", 0)
		references = frappe.get_meta("Style Costing Settings").get_field("show_item_references")
		self.assertEqual((references.default, references.depends_on), ("0", "show_item_details"))
		# on its own the reference setting shows nothing
		frappe.db.set_single_value("Style Costing Settings", "show_item_references", 1)

		frappe.db.set_single_value("Style Costing Settings", "show_item_details", 0)
		self.assertEqual(
			item_types.get_item_form_details(self.fabric_group),
			{"show": 0, "type": None, "references": 0, "process_route": 0},
		)
		# the lists on a style do not depend on the setting
		self.assertEqual(item_types.get_item_type(self.fabric_group), "Fabric")

		frappe.db.set_single_value("Style Costing Settings", "show_item_details", 1)
		self.assertEqual(
			item_types.get_item_form_details(self.fabric_group),
			{"show": 1, "type": "Fabric", "references": 1, "process_route": 0},
		)
		frappe.db.set_single_value("Style Costing Settings", "show_item_references", 0)
		self.assertEqual(item_types.get_item_form_details(self.fabric_group)["references"], 0)

		self.addCleanup(frappe.db.set_single_value, "Style Costing Settings", "show_item_process_route", 0)
		route = frappe.get_meta("Style Costing Settings").get_field("show_item_process_route")
		self.assertEqual((route.default, route.depends_on), ("0", "show_item_details"))
		frappe.db.set_single_value("Style Costing Settings", "show_item_process_route", 1)
		self.assertEqual(item_types.get_item_form_details(self.fabric_group)["process_route"], 1)

		meta = frappe.get_meta("Item")
		for fieldname in ("fabric_details", "trim_details", "item_reference", "buyer", "is_nominated"):
			self.assertTrue(meta.get_field(fieldname).hidden, fieldname)

	def test_item_sections_are_laid_out_in_columns(self):
		fields = frappe.get_meta("Item").fields
		order = [f.fieldname for f in fields]

		def section(start):
			block = [f for f in fields[order.index(start) + 1 :]]
			end = next(i for i, f in enumerate(block) if f.fieldtype == "Section Break")
			return block[:end]

		details = section("fabric_details")
		self.assertEqual(sum(f.fieldtype == "Column Break" for f in details), 2)

		# composition and the item references share one section, with no heading
		self.assertFalse(frappe.get_meta("Item").get_field("fabric_composition_sec").label)
		self.assertEqual(
			[(f.fieldname, f.fieldtype) for f in section("fabric_composition_sec")],
			[
				("fabric_composition", "Table"),
				("item_reference_details", "Column Break"),
				("item_reference", "Table"),
			],
		)

	def test_item_fields_carry_no_translation_icon(self):
		with open(frappe.get_app_path("style_costing", "style_costing", "custom", "item.json")) as f:
			ours = {field["fieldname"] for field in json.load(f)["custom_fields"]}
		translatable = [
			f.fieldname for f in frappe.get_meta("Item").fields if f.fieldname in ours and f.translatable
		]
		self.assertEqual(translatable, [])

	def test_composition_percentage_is_a_number(self):
		self.assertFalse(frappe.db.exists("DocType", "Percentage"))
		self.assertEqual(frappe.get_meta("Fabric Composition").get_field("percentage").fieldtype, "Percent")

	def test_fabric_description_shows_on_the_style(self):
		for doctype in ("Fabric", "Trims"):
			field = frappe.get_meta(doctype).get_field("description")
			self.assertEqual((field.hidden, field.in_list_view), (0, 1), doctype)
		self.assertEqual(frappe.get_meta("Item").get_field("construction").label, "Knit Construction")
		self.assertEqual(frappe.get_meta("Item").get_field("weave_structure").label, "Weave (Woven)")

	# --- dashboard --------------------------------------------------------
	def _dashboard_styles(self):
		"""Four styles of one buyer: moderate, low, loss and not costed."""
		buyer = _mk("Customer", customer_name="SMC Dashboard Buyer", customer_type="Company")
		styles = {}
		for key, cost in (("moderate", 400), ("low", 480), ("loss", 600), ("uncosted", 0)):
			style = self._build("Style Master")
			style.db_set({"customer": buyer, "cost_price_our": cost, "sales_price_target": 500})
			styles[key] = style.name
		return buyer, styles

	def test_dashboard_figures_add_up_and_match_the_reports(self):
		buyer, names = self._dashboard_styles()
		data = dashboard.get_data({"customer": buyer})
		rows = {s.name: s for s in data["styles"]}
		self.assertEqual(set(rows), set(names.values()))
		self.assertEqual(
			{key: rows[name].band for key, name in names.items()},
			{"moderate": "Moderate", "low": "Low", "loss": "Loss", "uncosted": "Not Fully Costed"},
		)

		moderate = rows[names["moderate"]]
		self.assertEqual((moderate.value, moderate.cost_value, moderate.margin_value), (500000, 400000, 100000))
		uncosted = rows[names["uncosted"]]
		self.assertEqual((uncosted.value, uncosted.margin_value, sum(uncosted.cost_by_group.values())), (0, 0, 0))

		# the cost groups always add back to the cost
		for style in data["styles"]:
			self.assertAlmostEqual(sum(style.cost_by_group.values()), style.cost_value, places=2)
		self.assertEqual(moderate.cost_by_group["Fabric"], 189000)

		# same margin as the Style Costing Summary report
		_columns, summary = costing_summary({"customer": buyer})
		for row in summary:
			if rows[row.name].costed:
				self.assertEqual(
					(rows[row.name].margin, rows[row.name].margin_percent), (row.margin, row.margin_percent)
				)

		# same materials as the Fabric and Trim Consumption report
		_columns, used = consumption({"customer": buyer})
		self.assertEqual(
			sorted((m["style"], m["item"], m["qty"]) for m in data["materials"]),
			sorted((r["style"], r["item"], r["total_req_qty"]) for r in used),
		)

	def test_dashboard_filters(self):
		buyer, names = self._dashboard_styles()
		# a threshold of 0 leaves nothing "low": anything not a loss is above it
		bands = {s.name: s.band for s in dashboard.get_data({"customer": buyer, "low_margin": 0})["styles"]}
		self.assertEqual(bands[names["low"]], "Moderate")
		strict = dashboard.get_data({"customer": buyer, "low_margin": 30})
		self.assertEqual({s.name: s.band for s in strict["styles"]}[names["moderate"]], "Low")

		self.assertEqual(dashboard.get_data({"customer": buyer, "status": "Submitted"})["styles"], [])
		self.assertEqual(dashboard.get_data({"customer": buyer, "to_date": "2000-01-01"})["styles"], [])
		today = frappe.utils.today()
		self.assertEqual(
			len(dashboard.get_data({"customer": buyer, "from_date": today, "to_date": today})["styles"]), 4
		)

		frappe.get_doc("Style Master", names["loss"]).db_set("docstatus", 2)
		self.assertNotIn(names["loss"], [s.name for s in dashboard.get_data({"customer": buyer})["styles"]])

	def test_dashboard_is_reachable_and_guarded(self):
		self.assertTrue(frappe.db.exists("Page", "style-costing-dashboard"))
		workspace = frappe.get_doc("Workspace", "Style Costing")
		self.assertIn("style-costing-dashboard", [s.link_to for s in workspace.shortcuts])

		dashboard.export("Styles", '["Style", "Value"]', '[["=1+1", 5]]')
		self.assertEqual(frappe.response["filename"], "styles.xlsx")
		self.assertTrue(frappe.response["filecontent"])

		with self.set_user("Guest"):
			self.assertRaises(frappe.PermissionError, dashboard.get_data)

	# --- reports ----------------------------------------------------------
	def test_style_costing_summary_report(self):
		style = self._build("Style Master")
		style.db_set("cost_price_our", 400)
		_columns, data = costing_summary({"customer": self.customer})
		row = next(r for r in data if r.name == style.name)
		self.assertEqual((row.margin, row.margin_percent), (100, 20))

	def test_fabric_and_trim_consumption_report(self):
		style = self._build("Style Master")
		_columns, data = consumption({"style": style.name})
		self.assertEqual(
			[(r["material"], r["item"], r["total_req_qty"]) for r in data],
			[("Fabric", self.fabric_item, 1500), ("Trims", self.trim_item, 8000)],
		)
		_columns, data = consumption({"style": style.name, "material": "Trims"})
		self.assertEqual([r["item"] for r in data], [self.trim_item])

	def test_style_order_tracking_report(self):
		style = self._build("Style Master")
		_columns, data = order_tracking({"customer": self.customer})
		row = next(r for r in data if r.name == style.name)
		self.assertEqual((row.status, row.sales_orders), ("Not Ordered", 0))
		_columns, data = order_tracking({"customer": self.customer, "status": "Ordered"})
		self.assertNotIn(style.name, [r.name for r in data])

	def test_role_profiles_pair_app_and_erpnext_roles(self):
		for profile, roles in setup.ROLE_PROFILES.items():
			saved = {r.role for r in frappe.get_doc("Role Profile", profile).roles}
			self.assertEqual(saved, set(roles), profile)

	# --- helpers ----------------------------------------------------------
	def _build(self, doctype):
		return frappe.get_doc(
			{
				"doctype": doctype,
				"style_master_name": f"TEST-{doctype}",
				"customer": self.customer,
				"item": self.garment_item,
				"style_number": "ST-TEST",
				"currency": "INR",
				"garment_qty": 1000,
				"quote_for": "Company",
				"priority": "Medium",
				"sales_price_target": 500,
				"fabric_table": [
					{
						"fabric_name": self.fabric_item,
						"fabric_type": "Local",
						"unit": "Meter",
						"garment_qty": 1000,
						"consumption": 1.5,
						"rate_our": 120,
						"total_req_qty": 1500,
						"amount_our": 180000,
						"gst_percent": 5,
						"total_amt": 189000,
						"per_piece_value": 189,
					}
				],
				"trims_table": [
					{
						"trim_name": self.trim_item,
						"trims_type": "Local",
						"unit": "Nos",
						"trims_qty": 1000,
						"consumption": 8,
						"rate_our": 2,
						"total_req_qty": 8000,
						"amount_our": 16000,
						"gst_percent": 5,
						"total_amt": 16800,
						"per_piece_value": 16.8,
					}
				],
				"manufacturing_cost": [{"cost_head": "CMT", "rate_our": 45, "based_on": "Qty"}],
				"other_cost": [{"cost_head": "COMMISSION", "rate_our": 10}],
				"size": [{"size": "M"}, {"size": "L"}],
			}
		).insert()


def _mk_user(email, role):
	if not frappe.db.exists("User", email):
		user = frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": "SMC Test", "send_welcome_email": 0}
		).insert()
		user.add_roles(role)
	return email


def _workflow_doc():
	"""The workflow as it would be created, without touching the site."""
	return {
		"doctype": "Workflow",
		"transitions": [
			{"state": s, "action": a, "next_state": n, "allowed": r} for s, a, n, r in approval.TRANSITIONS
		],
	}


def _list_item_groups(types):
	"""List Item Groups in Style Costing Settings, replacing any earlier entry."""
	settings = frappe.get_doc("Style Costing Settings")
	rows = [row.as_dict() for row in settings.item_groups if row.item_group not in types]
	rows += [{"item_group": group, "item_type": item_type} for group, item_type in types.items()]
	_replace_item_groups(rows)


def _replace_item_groups(rows):
	settings = frappe.get_doc("Style Costing Settings")
	settings.set(
		"item_groups", [{"item_group": r["item_group"], "item_type": r["item_type"]} for r in rows]
	)
	settings.save()


def _set_series(series):
	_set_setting("style_naming_series", series)


def _set_setting(fieldname, value):
	settings = frappe.get_doc("Style Costing Settings")
	settings.set(fieldname, value)
	settings.save()


def _mk(doctype, **kwargs):
	doc = frappe.get_doc({"doctype": doctype, **kwargs})
	doc.insert(ignore_if_duplicate=True)
	return doc.name
