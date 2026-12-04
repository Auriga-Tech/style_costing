// Copyright (c) 2026, Auriga and contributors
// For license information, please see license.txt

// Every card, chart and table is derived from the two lists the server sends
// (styles and their materials), so a figure and its drill-down count the same rows.

frappe.pages["style-costing-dashboard"].on_page_load = (wrapper) => {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("Style Costing Dashboard"),
		single_column: true,
	});
	$(wrapper).addClass("sc-dash-page");
	wrapper.dashboard = new StyleCostingDashboard(page);
};

frappe.pages["style-costing-dashboard"].on_page_show = (wrapper) => {
	wrapper.dashboard && wrapper.dashboard.refresh();
};

const SC_METHOD =
	"style_costing.style_costing.page.style_costing_dashboard.style_costing_dashboard.";
const SC_STAGES = [
	["Draft", "var(--sc-amber)"],
	["Costed", "var(--sc-blue)"],
	["Submitted", "var(--sc-blue)"],
	["Approved", "var(--sc-green)"],
	["Quoted", "var(--sc-violet)"],
];
const SC_BANDS = [
	["Loss", "var(--sc-red)"],
	["Low", "var(--sc-amber)"],
	["Moderate", "var(--sc-blue)"],
	["Healthy", "var(--sc-green)"],
	["Not Fully Costed", "var(--sc-grey)"],
];
const SC_GROUP_COLOR = {
	Fabric: "var(--sc-blue)",
	Trims: "var(--sc-orange)",
	Manufacturing: "var(--sc-aqua)",
	Other: "var(--sc-violet)",
	"Not In Breakdown": "var(--sc-grey)",
};

class StyleCostingDashboard {
	constructor(page) {
		this.page = page;
		this.$root = $('<div class="sc-dash"></div>').appendTo(page.body);
		this.make_filters();
		page.set_primary_action(__("Refresh"), () => this.refresh(), "refresh");
		page.add_inner_button(__("New Style"), () => frappe.new_doc("Style Master"));
		this.$root.on("click", "[data-drill]", (e) => {
			e.preventDefault();
			this.open_drill(this.drills[$(e.currentTarget).attr("data-drill")]);
		});
		this.$root.on("click", "[data-export]", (e) => {
			this.export(this.drills[$(e.currentTarget).attr("data-export")]);
		});
		this.$root.on("click", ".sc-drawer-mask, [data-close]", () => this.close_drill());
		$(document).on("keydown.style_costing_dashboard", (e) => e.key === "Escape" && this.close_drill());
		this.refresh();
	}

	make_filters() {
		const change = () => this.ready && this.refresh();
		const add = (df) => this.page.add_field({ ...df, change });
		const link = (fieldname, options, label) => add({ fieldname, fieldtype: "Link", options, label });
		this.fields = {
			status: add({
				fieldname: "status",
				fieldtype: "Select",
				label: __("Status"),
				options: ["", "Draft", "Submitted"],
			}),
			company: link("company", "Company", __("Company")),
			customer: link("customer", "Customer", __("Buyer")),
			season: link("season", "Season", __("Season")),
			segment: link("segment", "Segment", __("Segment")),
			merchandiser: link("merchandiser", "Employee", __("Merchandiser")),
			from_date: add({ fieldname: "from_date", fieldtype: "Date", label: __("Created From") }),
			to_date: add({ fieldname: "to_date", fieldtype: "Date", label: __("Created To") }),
			low_margin: add({ fieldname: "low_margin", fieldtype: "Float", label: __("Low Margin Below %") }),
		};
		this.ready = true;
	}

	refresh() {
		const filters = {};
		Object.entries(this.fields).forEach(([key, field]) => {
			const value = field.get_value();
			// 0 is a real answer for the margin threshold
			if (value || (key === "low_margin" && value === 0)) filters[key] = value;
		});
		const ticket = (this.ticket = (this.ticket || 0) + 1);
		frappe.call({ method: SC_METHOD + "get_data", args: { filters } }).then(({ message }) => {
			// a newer filter change wins over a slower earlier response
			if (ticket !== this.ticket || !message) return;
			this.data = message;
			this.render();
		});
	}

	// ------------------------------------------------------------------ helpers
	esc(value) {
		return frappe.utils.escape_html(String(value ?? ""));
	}
	num(value, decimals = 0) {
		return format_number(value || 0, null, decimals);
	}
	money(value) {
		return format_currency(value || 0, this.data.currency);
	}
	short_money(value) {
		const size = Math.abs(value || 0);
		const units =
			this.data.currency === "INR"
				? [[1e7, "Cr"], [1e5, "L"]]
				: [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
		const unit = units.find(([limit]) => size >= limit);
		if (!unit) return this.money(value);
		const symbol = get_currency_symbol(this.data.currency) || this.data.currency;
		return `${value < 0 ? "-" : ""}${symbol} ${(size / unit[0]).toFixed(2)} ${unit[1]}`;
	}
	percent(part, whole) {
		return whole ? `${this.num((part / whole) * 100, 1)}%` : "–";
	}
	date(value) {
		return value ? frappe.datetime.str_to_user(value) : "";
	}
	sum(rows, value) {
		const read = typeof value === "function" ? value : (row) => row[value];
		return rows.reduce((total, row) => total + (read(row) || 0), 0);
	}
	group_by(rows, key) {
		const out = new Map();
		rows.forEach((row) => {
			const k = key(row);
			if (!out.has(k)) out.set(k, []);
			out.get(k).push(row);
		});
		return out;
	}
	doc_link(doctype, name, text) {
		return name
			? `<a href="${frappe.utils.get_form_link(doctype, name)}">${this.esc(text || name)}</a>`
			: "";
	}
	dot(label, color) {
		return `<span class="sc-badge"><span class="sc-dot" style="background:${color}"></span>${this.esc(
			label
		)}</span>`;
	}
	stage_color(stage) {
		return (SC_STAGES.find(([name]) => name === stage) || [null, "var(--sc-grey)"])[1];
	}
	band_label(band) {
		const { low_margin: low, healthy_margin: healthy } = this.data;
		return {
			Loss: __("Loss"),
			Low: __("Below {0}%", [low]),
			Moderate: __("{0}% to {1}%", [low, healthy]),
			Healthy: __("{0}% and above", [healthy]),
			"Not Fully Costed": __("Not Fully Costed"),
		}[band];
	}
	reasons(style) {
		const out = [];
		if (style.band === "Loss") out.push(__("Cost above target price"));
		if (style.band === "Low") out.push(this.band_label("Low"));
		if (style.band === "Not Fully Costed") out.push(__("No cost or no target price"));
		if (style.waiting) out.push(__("Not submitted for {0} days", [style.age_days]));
		return out.join(", ");
	}
	drill(title, kind, rows) {
		const id = `d${Object.keys(this.drills).length}`;
		this.drills[id] = { title, kind, rows };
		return id;
	}
	figure(title, kind, rows, text) {
		return `<button class="sc-link" data-drill="${this.drill(title, kind, rows)}">${
			text ?? this.num(rows.length)
		}</button>`;
	}

	// ------------------------------------------------------------------ columns
	// each column: label, html(row), value(row) for Excel, and total(rows) for the foot
	columns(kind) {
		const text = (label, field) => ({
			label,
			html: (r) => this.esc(r[field]),
			value: (r) => r[field] || "",
		});
		const link = (label, doctype, field) => ({
			label,
			html: (r) => this.doc_link(doctype, r[field]),
			value: (r) => r[field] || "",
		});
		const date = (label, field) => ({
			label,
			html: (r) => this.date(r[field]),
			value: (r) => r[field] || "",
		});
		const number = (label, value, { decimals = 0, total = true, money = false } = {}) => {
			const read = typeof value === "function" ? value : (r) => r[value];
			const show = (n) => (money ? this.money(n) : this.num(n, decimals));
			return {
				label,
				num: true,
				html: (r) => show(read(r)),
				value: (r) => read(r) || 0,
				total: total ? (rows) => show(this.sum(rows, read)) : null,
			};
		};
		const money = (label, value, options) => number(label, value, { ...options, money: true });
		const costed = (r) => (r.costed ? this.num(r.margin_percent, 1) + "%" : "–");

		if (kind.startsWith("group:")) {
			const group = kind.slice(6);
			return [
				link(__("Style"), "Style Master", "name"),
				text(__("Buyer"), "customer"),
				text(__("Stage"), "stage"),
				date(__("Created"), "created"),
				number(__("Pieces"), "qty"),
				money(__("{0} Cost Per Piece", [__(group)]), (r) => (r.qty ? r.cost_by_group[group] / r.qty : 0), {
					total: false,
				}),
				money(__("{0} Cost Value", [__(group)]), (r) => r.cost_by_group[group]),
			];
		}
		if (kind === "summary") {
			const figure = (label, field) => ({
				label,
				num: true,
				html: (r) => this.figure(`${r.key}: ${label}`, "styles", r[field]),
				value: (r) => r[field].length,
				total: (rows) =>
					this.figure(`${__("All")}: ${label}`, "styles", rows.flatMap((r) => r[field])),
			});
			return [
				{ label: __("Name"), html: (r) => this.esc(r.key), value: (r) => r.key },
				figure(__("Styles"), "styles"),
				figure(__("Not Submitted"), "open"),
				number(__("Pieces"), "pieces"),
				money(__("Value At Target"), "value"),
				money(__("Expected Margin"), "margin_value"),
				{
					label: __("Margin %"),
					num: true,
					html: (r) => this.percent(r.margin_value, r.value),
					value: (r) => (r.value ? (r.margin_value / r.value) * 100 : 0),
					total: (rows) => this.percent(this.sum(rows, "margin_value"), this.sum(rows, "value")),
				},
				figure(__("Loss Or Low"), "weak"),
				figure(__("Not Fully Costed"), "uncosted"),
				figure(__("Styles With Orders"), "ordered"),
				money(__("Ordered Amount"), "ordered_amount"),
			];
		}
		if (kind === "materials") {
			return [
				text(__("Material"), "material"),
				link(__("Item"), "Item", "item"),
				text(__("Item Name"), "item_name"),
				text(__("Supplier"), "suppliers"),
				text(__("Unit"), "unit"),
				{
					label: __("Styles"),
					num: true,
					html: (r) => this.figure(`${r.item}: ${__("Styles")}`, "material_rows", r.rows),
					value: (r) => r.rows.length,
				},
				// units differ from item to item, so quantities are not added up
				number(__("Required Qty"), "qty", { decimals: 2, total: false }),
				money(__("Amount"), "amount"),
			];
		}
		if (kind === "material_rows") {
			return [
				link(__("Style"), "Style Master", "style"),
				text(__("Buyer"), "customer"),
				link(__("Item"), "Item", "item"),
				text(__("Supplier"), "supplier"),
				text(__("Unit"), "unit"),
				number(__("Required Qty"), "qty", { decimals: 2 }),
				money(__("Amount"), "amount"),
			];
		}
		const attention = {
			label: __("Needs Attention"),
			html: (r) => this.esc(this.reasons(r)),
			value: (r) => this.reasons(r),
		};
		const all = [
			link(__("Style"), "Style Master", "name"),
			text(__("Style Name"), "style_master_name"),
			text(__("Buyer"), "customer"),
			text(__("Company"), "company"),
			text(__("Merchandiser"), "merchandiser_label"),
			text(__("Season"), "season"),
			{
				label: __("Stage"),
				html: (r) => this.dot(__(r.stage), this.stage_color(r.stage)),
				value: (r) => r.stage,
			},
			date(__("Created"), "created"),
			date(__("Quote Date"), "quote_date"),
			number(__("Pieces"), "qty"),
			money(__("Cost Per Piece"), "cost", { total: false }),
			money(__("Target Price"), "target", { total: false }),
			money(__("Margin Per Piece"), "margin", { total: false }),
			{
				label: __("Margin %"),
				num: true,
				html: costed,
				value: (r) => (r.costed ? r.margin_percent : ""),
				total: (rows) => this.percent(this.sum(rows, "margin_value"), this.sum(rows, "value")),
			},
			money(__("Value At Target"), "value"),
			money(__("Expected Margin"), "margin_value"),
			money(__("Ordered Amount"), "ordered_amount"),
			attention,
		];
		// on the attention list the reason is what is being looked for, so it comes first
		return kind === "attention" ? [all[0], attention, ...all.slice(1, -1)] : all;
	}

	table(kind, rows) {
		if (!rows.length) return `<div class="sc-empty">${__("Nothing to show for these filters.")}</div>`;
		const columns = this.columns(kind);
		const cells = (tag, content) =>
			columns.map((c, i) => `<${tag} class="${c.num ? "sc-num" : ""}">${content(c, i)}</${tag}>`).join("");
		const head = cells("th", (c) => c.label);
		const body = rows.map((r) => `<tr>${cells("td", (c) => c.html(r))}</tr>`).join("");
		const foot = cells("td", (c, i) => {
			if (i === 0) return `${__("Total")} (${this.num(rows.length)})`;
			return c.total ? c.total(rows) : "";
		});
		return `<div class="sc-scroll"><table class="sc-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody><tfoot><tr>${foot}</tr></tfoot></table></div>`;
	}

	panel(title, subtitle, body, { wide, kind, rows } = {}) {
		const exporter =
			rows && rows.length && frappe.model.can_export("Style Master")
				? `<button class="btn btn-xs btn-default" data-export="${this.drill(title, kind, rows)}">${__(
						"Export Excel"
				  )}</button>`
				: "";
		return `<section class="sc-panel ${wide ? "sc-wide" : ""}">
			<div class="sc-panel-head"><div><h3 class="sc-title">${title}</h3><div class="sc-sub">${subtitle}</div></div>${exporter}</div>
			${body}
		</section>`;
	}

	// ------------------------------------------------------------------ render
	summary(styles, key) {
		return [...this.group_by(styles, (s) => s[key] || __("Unassigned"))]
			.map(([name, rows]) => ({
				key: name,
				styles: rows,
				open: rows.filter((s) => !s.submitted),
				pieces: this.sum(rows, "qty"),
				value: this.sum(rows, "value"),
				margin_value: this.sum(rows, "margin_value"),
				weak: rows.filter((s) => s.band === "Loss" || s.band === "Low"),
				uncosted: rows.filter((s) => !s.costed),
				ordered: rows.filter((s) => s.sales_orders),
				ordered_amount: this.sum(rows, "ordered_amount"),
			}))
			.sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
	}

	material_summary(materials) {
		const key = (m) => JSON.stringify([m.material, m.item || "", m.unit || ""]);
		return [...this.group_by(materials, key).values()]
			.map((rows) => ({
				material: rows[0].material,
				item: rows[0].item,
				item_name: rows[0].item_name,
				unit: rows[0].unit,
				suppliers: [...new Set(rows.map((r) => r.supplier).filter(Boolean))].join(", ") || __("Unassigned"),
				qty: this.sum(rows, "qty"),
				amount: this.sum(rows, "amount"),
				rows,
			}))
			.sort((a, b) => b.amount - a.amount);
	}

	render() {
		const { styles, materials } = this.data;
		this.drills = {};
		const open = styles.filter((s) => !s.submitted);
		const waiting = open.filter((s) => s.waiting);
		const submitted = styles.filter((s) => s.submitted);
		const ordered = submitted.filter((s) => s.sales_orders);
		const costed = styles.filter((s) => s.costed);
		const band = (name) => styles.filter((s) => s.band === name);
		const value = this.sum(costed, "value");
		const margin = this.sum(costed, "margin_value");

		const kpi = (label, figure, sub, accent, ink, rows) =>
			`<button class="sc-kpi" style="--accent:${accent};--accent-ink:${ink}" data-drill="${this.drill(
				label,
				"styles",
				rows
			)}">
				<div class="sc-kpi-label">${label}</div><div class="sc-kpi-value">${figure}</div><div class="sc-kpi-sub">${sub}</div>
			</button>`;

		const kpis = [
			kpi(
				__("Styles"),
				this.num(styles.length),
				__("{0} pieces", [this.num(this.sum(styles, "qty"))]),
				"var(--sc-blue)",
				"#1d5ba6",
				styles
			),
			kpi(
				__("Not Yet Submitted"),
				this.num(open.length),
				__("{0} created over {1} days ago", [this.num(waiting.length), this.data.waiting_days]),
				"var(--sc-amber)",
				"#8f6200",
				open
			),
			kpi(
				__("Value At Target Price"),
				this.short_money(value),
				__("{0} fully costed styles", [this.num(costed.length)]),
				"var(--sc-violet)",
				"#4a3aa7",
				costed
			),
			kpi(
				__("Expected Margin"),
				this.short_money(margin),
				__("{0} of value at target price", [this.percent(margin, value)]),
				"var(--sc-green)",
				"#087a08",
				costed
			),
			kpi(
				__("Loss-Making Styles"),
				this.num(band("Loss").length),
				__("cost above target price"),
				"var(--sc-red)",
				"#a92a2a",
				band("Loss")
			),
			kpi(
				__("Low Margin Styles"),
				this.num(band("Low").length),
				__("margin from 0% to below {0}%", [this.data.low_margin]),
				"var(--sc-orange)",
				"#a8461f",
				band("Low")
			),
			kpi(
				__("Not Fully Costed"),
				this.num(band("Not Fully Costed").length),
				__("left out of every money figure"),
				"var(--sc-grey)",
				"#52514e",
				band("Not Fully Costed")
			),
			kpi(
				__("Converted To Orders"),
				this.percent(ordered.length, submitted.length),
				__("{0} of {1} submitted styles · {2} ordered", [
					this.num(ordered.length),
					this.num(submitted.length),
					this.short_money(this.sum(styles, "ordered_amount")),
				]),
				"var(--sc-aqua)",
				"#0f7752",
				// a draft with an order is listed too, so the amount adds up
				styles.filter((s) => s.submitted || s.sales_orders)
			),
		].join("");

		const attention = styles
			.filter((s) => this.reasons(s))
			.sort((a, b) => this.band_rank(a) - this.band_rank(b) || b.age_days - a.age_days);
		const buyers = this.summary(styles, "customer");
		const merchandisers = this.summary(styles, "merchandiser_label");
		const items = this.material_summary(materials);

		const note = __(
			"As of {0}. Money is in {1}. Value, margin and cost cover fully costed styles only; materials and ordered amounts cover every style shown. Date filters use the day a style was created. Cancelled styles are left out. Click any figure to see the records behind it.",
			[this.date(this.data.as_of), this.data.currency]
		);
		const warning = this.data.mixed_currency
			? `<div class="sc-warning">${__(
					"These styles belong to companies with different currencies, so money totals mix them. Choose a Company."
			  )}</div>`
			: "";

		this.$root.html(`
			<div class="sc-note">${note}</div>${warning}
			<div class="sc-kpis">${kpis}</div>
			<div class="sc-grid">
				${this.panel(__("Styles By Stage"), __("Where each style stands"), this.donut(styles), {
					kind: "styles",
					rows: styles,
				})}
				${this.panel(
					__("Margin Spread"),
					__("Styles by margin as a share of target price"),
					this.band_chart(styles),
					{ kind: "styles", rows: styles }
				)}
				${this.panel(
					__("Where The Cost Goes"),
					__("Cost per piece x garment qty, fully costed styles"),
					this.group_chart(costed),
					{ kind: "styles", rows: costed }
				)}
				${this.panel(
					__("Styles Created By Month"),
					__("By the day each style was created, split by stage"),
					this.month_chart(styles),
					{ kind: "styles", rows: styles }
				)}
				${this.panel(
					__("Needs Attention"),
					__("Losses first, then low margin, missing figures and long-waiting styles"),
					this.table("attention", attention),
					{ wide: true, kind: "attention", rows: attention }
				)}
				${this.panel(__("Buyer Summary"), __("Largest value first"), this.table("summary", buyers), {
					wide: true,
					kind: "summary",
					rows: buyers,
				})}
				${this.panel(
					__("Merchandiser Summary"),
					__("Largest value first"),
					this.table("summary", merchandisers),
					{ wide: true, kind: "summary", rows: merchandisers }
				)}
				${this.panel(
					__("Materials Required"),
					__("Fabric and trims of these styles, with the quantity and amount stored on each style"),
					this.table("materials", items),
					{ wide: true, kind: "materials", rows: items }
				)}
				${this.panel(__("All Styles"), __("Newest first"), this.table("styles", styles), {
					wide: true,
					kind: "styles",
					rows: styles,
				})}
			</div>
		`);
	}

	band_rank(style) {
		const rank = SC_BANDS.findIndex(([name]) => name === style.band);
		// uncosted comes after low margin, healthy-but-waiting last
		return { 0: 0, 1: 1, 4: 2 }[rank] ?? 3;
	}

	empty() {
		return `<div class="sc-empty">${__("No styles for these filters.")}</div>`;
	}

	legend(items) {
		return `<div class="sc-legend">${items.map(([name, color]) => this.dot(__(name), color)).join("")}</div>`;
	}

	total_line(title, rows) {
		return `<div class="sc-sub">${__("Total")}: ${this.figure(title, "styles", rows)}</div>`;
	}

	stages_in(styles) {
		const known = SC_STAGES.filter(([name]) => styles.some((s) => s.stage === name));
		const others = [...new Set(styles.map((s) => s.stage))]
			.filter((stage) => !SC_STAGES.some(([name]) => name === stage))
			.map((stage) => [stage, "var(--sc-grey)"]);
		return [...known, ...others];
	}

	donut(styles) {
		if (!styles.length) return this.empty();
		const parts = this.stages_in(styles).map(([name, color]) => ({
			name,
			color,
			rows: styles.filter((s) => s.stage === name),
		}));
		let angle = -Math.PI / 2;
		const point = (r, a) => `${80 + r * Math.cos(a)} ${80 + r * Math.sin(a)}`;
		const arcs = parts
			.map((part) => {
				// a single full ring cannot be drawn as one arc
				const sweep = Math.min((part.rows.length / styles.length) * Math.PI * 2, Math.PI * 2 - 0.001);
				const start = angle;
				const end = (angle += sweep);
				const large = sweep > Math.PI ? 1 : 0;
				const d = `M ${point(72, start)} A 72 72 0 ${large} 1 ${point(72, end)} L ${point(
					48,
					end
				)} A 48 48 0 ${large} 0 ${point(48, start)} Z`;
				return `<path d="${d}" fill="${part.color}" stroke="#fff" stroke-width="2" data-drill="${this.drill(
					__(part.name),
					"styles",
					part.rows
				)}"><title>${this.esc(__(part.name))}: ${part.rows.length}</title></path>`;
			})
			.join("");
		const legend = parts
			.map(
				(p) =>
					`<div><span>${this.dot(__(p.name), p.color)}</span>${this.figure(__(p.name), "styles", p.rows)}</div>`
			)
			.join("");
		return `<div class="sc-donut">
			<svg width="160" height="160" viewBox="0 0 160 160" role="img" aria-label="${__("Styles by stage")}">${arcs}
				<text x="80" y="82" text-anchor="middle" font-size="26" font-weight="700" fill="var(--sc-ink)">${styles.length}</text>
				<text x="80" y="99" text-anchor="middle" font-size="11" fill="var(--sc-muted)">${__("styles")}</text>
			</svg>
			<div class="sc-donut-legend">${legend}<div class="sc-total"><span>${__("Total")}</span>${this.figure(
				__("All styles"),
				"styles",
				styles
			)}</div></div>
		</div>`;
	}

	bar_row(label, color, share, drill, title, figure) {
		const bar = share
			? `<button class="sc-seg" style="width:${share * 100}%;background:${color}" title="${this.esc(
					title
			  )}" aria-label="${this.esc(title)}" data-drill="${drill}"></button>`
			: "";
		return `<div class="sc-bar-row"><div class="sc-bar-label" title="${this.esc(label)}">${this.esc(
			label
		)}</div><div class="sc-bar">${bar}</div><div class="sc-bar-total">${figure}</div></div>`;
	}

	band_chart(styles) {
		if (!styles.length) return this.empty();
		const bands = SC_BANDS.map(([name, color]) => ({
			name,
			color,
			rows: styles.filter((s) => s.band === name),
		}))
			// with a threshold of 25% or more there is no room between low and healthy
			.filter((b) => b.name !== "Moderate" || this.data.low_margin < this.data.healthy_margin);
		const most = Math.max(...bands.map((b) => b.rows.length));
		return (
			bands
				.map((b) => {
					const label = this.band_label(b.name);
					return this.bar_row(
						label,
						b.color,
						b.rows.length / most,
						this.drill(label, "styles", b.rows),
						`${label}: ${b.rows.length}`,
						this.figure(label, "styles", b.rows)
					);
				})
				.join("") + this.total_line(__("All styles"), styles)
		);
	}

	group_chart(costed) {
		if (!costed.length) return `<div class="sc-empty">${__("No fully costed styles for these filters.")}</div>`;
		const groups = this.data.cost_groups
			.map((name) => {
				const rows = costed.filter((s) => s.cost_by_group[name]);
				return { name, rows, amount: this.sum(rows, (s) => s.cost_by_group[name]) };
			})
			.filter((g) => g.name !== "Not In Breakdown" || Math.abs(g.amount) >= 0.5);
		const total = this.sum(costed, "cost_value");
		const most = Math.max(...groups.map((g) => Math.abs(g.amount)), 1);
		return (
			groups
				.map((g) => {
					const label = __(g.name);
					const drill = this.drill(label, `group:${g.name}`, g.rows);
					return this.bar_row(
						label,
						SC_GROUP_COLOR[g.name],
						Math.abs(g.amount) / most,
						drill,
						`${label}: ${this.money(g.amount)}`,
						`<button class="sc-link" data-drill="${drill}">${this.short_money(g.amount)}</button>
						<span class="sc-share">${this.percent(g.amount, total)}</span>`
					);
				})
				.join("") +
			`<div class="sc-sub">${__("Total cost")}: ${this.figure(
				__("Cost of fully costed styles"),
				"styles",
				costed,
				this.money(total)
			)}</div>`
		);
	}

	month_chart(styles) {
		if (!styles.length) return this.empty();
		const months = [...this.group_by(styles, (s) => s.created.slice(0, 7))].sort();
		const most = Math.max(...months.map(([, rows]) => rows.length));
		const used = this.stages_in(styles);
		const columns = months
			.map(([month, rows]) => {
				const label = moment(`${month}-01`).format("MMM YY");
				const segments = used
					.map(([name, color]) => {
						const part = rows.filter((s) => s.stage === name);
						if (!part.length) return "";
						const title = `${label}: ${__(name)}`;
						return `<button class="sc-seg" style="height:${(part.length / most) * 120}px;background:${color}"
							title="${this.esc(title)} (${part.length})" aria-label="${this.esc(title)} ${part.length}"
							data-drill="${this.drill(title, "styles", part)}"></button>`;
					})
					.join("");
				return `<div class="sc-col"><div class="sc-col-value">${this.figure(
					label,
					"styles",
					rows
				)}</div><div class="sc-col-stack">${segments}</div><div class="sc-col-label">${label}</div></div>`;
			})
			.join("");
		return `<div class="sc-columns">${columns}</div>${this.legend(used)}${this.total_line(
			__("All styles"),
			styles
		)}`;
	}

	// ------------------------------------------------------------------ drill and export
	open_drill(drill) {
		if (!drill) return;
		this.close_drill();
		const id = this.drill(drill.title, drill.kind, drill.rows);
		const exporter =
			drill.rows.length && frappe.model.can_export("Style Master")
				? `<button class="btn btn-xs btn-default" data-export="${id}">${__("Export Excel")}</button>`
				: "";
		this.$root.append(`
			<div class="sc-drawer-mask"></div>
			<aside class="sc-drawer" role="dialog" aria-label="${this.esc(drill.title)}">
				<div class="sc-panel-head">
					<h3 class="sc-title">${this.esc(drill.title)}</h3>
					<div class="sc-drawer-actions">${exporter}
						<button class="btn btn-xs btn-default" data-close>${__("Close")}</button>
					</div>
				</div>
				<div class="sc-sub">${__("{0} records", [this.num(drill.rows.length)])}</div>
				${this.table(drill.kind, drill.rows)}
			</aside>`);
	}

	close_drill() {
		this.$root.find(".sc-drawer, .sc-drawer-mask").remove();
	}

	export(drill) {
		if (!drill) return;
		const columns = this.columns(drill.kind);
		open_url_post("/api/method/" + SC_METHOD + "export", {
			title: drill.title,
			columns: JSON.stringify(columns.map((c) => c.label)),
			rows: JSON.stringify(drill.rows.map((r) => columns.map((c) => c.value(r)))),
		});
	}
}
