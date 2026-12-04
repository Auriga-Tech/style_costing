# Copyright (c) 2026, Auriga and contributors
# For license information, please see license.txt
"""What "margin" means, in one place.

The Style Costing Summary report and the Style Costing Dashboard both use this,
so they cannot disagree. It only reads the totals the costing sheet stored.
"""

from frappe.utils import flt


def margin(cost, target):
	"""(Difference (B - A), the same as a percentage of the target price)."""
	difference = flt(target) - flt(cost)
	return difference, (difference / flt(target) * 100 if flt(target) else 0)
