# Copyright (c) 2026, Auriga and contributors
# For license information, please see license.txt
"""Prepare a site for the test suite (the `before_tests` hook)."""

import frappe
from frappe.utils import getdate


def before_tests():
	"""Complete ERPNext's setup wizard on a site that has not had it, such as a
	CI server's: until then there is no company, root Item Group or UOM for the
	tests to build on. A site with a company is left exactly as it is."""
	if frappe.db.a_row_exists("Company"):
		return

	from frappe.desk.page.setup_wizard.setup_wizard import setup_complete

	year = getdate().year
	setup_complete(
		{
			"language": "English",
			"country": "India",
			"timezone": "Asia/Kolkata",
			"currency": "INR",
			"company_name": "Style Costing Test Company",
			"company_abbr": "SCTC",
			"chart_of_accounts": "Standard",
			"fy_start_date": f"{year}-01-01",
			"fy_end_date": f"{year}-12-31",
		}
	)
	frappe.db.commit()
