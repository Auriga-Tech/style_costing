app_name = "style_costing"
app_title = "Style Costing"
app_publisher = "Auriga IT"
app_description = "Apparel style master and style costing for ERPNext"
app_email = "ajay@aurigait.com"
app_license = "gpl-3.0"
app_logo_url = "/assets/style_costing/images/style-costing-logo.svg"
app_home = "/app/style-costing"

add_to_apps_screen = [
	{
		"name": app_name,
		"logo": app_logo_url,
		"title": app_title,
		"route": app_home,
		"has_permission": "style_costing.setup.has_app_permission",
	}
]

# Apps
# ------------------

required_apps = ["erpnext"]

# Includes in <head>
# ------------------

# Shared Style Master / Style Costing form logic. In v13 this was three
# near-identical copies wired up through doctype_js; it is now one bundle.
app_include_js = "style_costing.bundle.js"
app_include_css = "style_costing.bundle.css"
app_include_icons = ["/assets/style_costing/icons/module-icons.svg"]

# include js in doctype views
doctype_js = {
	"Item": "public/js/item.js",
	"Quotation": "public/js/quotation.js",
}

# Installation
# ------------

after_install = "style_costing.setup.after_install"

# Testing
# -------

before_tests = "style_costing.tests.bootstrap.before_tests"

# Document Events
# ---------------
# Hook on document methods and events

doc_events = {
	"Quotation": {
		"validate": "style_costing.docevents.quotation.validate",
	},
	"Item": {
		"validate": "style_costing.docevents.item.validate",
	},
	"Sales Order": {
		"validate": "style_costing.docevents.sales_order.validate",
	},
}

# Fixtures
# --------
# Structural defaults only: generic garment-industry masters every install
# needs. Values a site can disable or delete (seasons, segments, sizes,
# fibres, weaves and the like) are not here: they are created once at install
# (style_costing/defaults, see setup.py). Site-specific data such as merchandisers is not shipped; sample
# records for trials live in style_costing/demo and install from the settings page. The v13 app also exported a
# site-wide dump of all 34 Workspaces, which would overwrite the standard
# ERPNext ones - the Style Costing workspace is a proper app workspace here instead.

fixtures = [
	{"dt": "Cost Head"},
	{"dt": "Cost Type"},
	{"dt": "Production Category"},
	{"dt": "Production Process"},
	{"dt": "Value Addition"},
]
