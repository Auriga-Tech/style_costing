// Copyright (c) 2022, Auriga and contributors
// For license information, please see license.txt
//
// Shared form logic for Style Master and Style Costing.
// Ported from cmv_erp_style_master_addon (Frappe v13) -> Frappe v16.
//
// Changes from v13:
//   * the jQuery tab overlay (setupTabView) is gone - the DocTypes now use
//     native `Tab Break` fields
//   * child-table handlers register once instead of on every form load
//   * one implementation instead of three near-identical copies

frappe.provide("style_costing");

// v13 called frappe.ui.form.on() for child DocTypes from inside the parent's
// onload, so handlers accumulated with every form load. Register once.
style_costing._child_handlers = {};
style_costing.on_child = function (doctype, handlers) {
	if (style_costing._child_handlers[doctype]) return;
	style_costing._child_handlers[doctype] = true;
	frappe.ui.form.on(doctype, handlers);
};

// The Fabric and Trims tables on the BOM tab are Frappe's own child tables.
// These say what differs between the two, and which entries move which figures.
const BOM_TABLES = {
	fabric: {
		table: 'fabric_table',
		item: 'fabric_name',
		item_name: 'fabric_data_name',
		composition: 'composition',
		source: 'fabric_type',
		pieces: 'garment_qty',
		calculate_qty: 'calulateFabricTableTotalRowQty',
		calculate_amount: 'calculateFabricTableTotalRow',
		process_route: (frm) => frm.setupFabricProcessRoute(frm),
	},
	trims: {
		table: 'trims_table',
		item: 'trim_name',
		item_name: 'trim_data_name',
		composition: 'trim_composition',
		source: 'trims_type',
		pieces: 'trims_qty',
		calculate_qty: 'calulateTrimsTableTotalRowQty',
		calculate_amount: 'calculateTrimsTableTotalRow',
		process_route: (frm) => setupTrimProcessRoute(frm),
	},
};
const BOM_QTY_FIELDS = ['garment_qty', 'trims_qty', 'consumption', 'consumption_buyer', 'purchase_extra',
	'production_extra', 'garment_wastage', 'trims_wastage', 'sample_qty'];
// the amount also follows pieces per garment (trims) and the source, which
// decides whether import charges apply
const BOM_PRICE_FIELDS = ['rate_our', 'rate_buyer', 'insurance_amt', 'freight_based_on', 'freight_with_gst',
	'import_duty', 'handling_charges', 'gst_percent', 'per_garment', 'fabric_type', 'trims_type'];
const BOM_RESULT_FIELDS = ['total_req_qty', 'total_req_qty_buyer', 'total_reqd_qty_buyer', 'amount_our',
	'amount_buyer', 'freight_amt', 'import_duty_amt', 'gst_amt', 'total_amt', 'total_amt_buyer',
	'per_piece_value', 'per_piece_value_buyer'];

function bomRowHandlers(bom){
	const handlers = {
		form_render: function(frm){
			frm.trigger('loadComponentSelectOptions');
			frm.trigger('loadPanelSelectOptions');
		},
		[`${bom.table}_add`]: (frm, cdt, cdn) => startBomRow(frm, bom, cdt, cdn),
		[`${bom.table}_remove`]: (frm) => bomRowsChanged(frm),
		[bom.item]: (frm, cdt, cdn) => fillBomItemDetails(frm, bom, cdt, cdn),
	};
	BOM_QTY_FIELDS.forEach((field) => {
		handlers[field] = (frm, cdt, cdn) => recalculateBomRow(frm, bom, cdt, cdn, true);
	});
	BOM_PRICE_FIELDS.forEach((field) => {
		handlers[field] = (frm, cdt, cdn) => recalculateBomRow(frm, bom, cdt, cdn, false);
	});
	handlers[bom.source] = (frm, cdt, cdn) => {
		recalculateBomRow(frm, bom, cdt, cdn, false);
		bom.process_route(frm);
	};
	return handlers;
}

function refreshBomCells(frm, bom, cdn, fields){
	const grid_row = frm.fields_dict[bom.table].grid.grid_rows_by_docname[cdn];
	if(grid_row) fields.forEach((field) => grid_row.refresh_field(field));
}

// A new row starts empty, not undefined, so the arithmetic reads a blank as
// zero, and takes the style's garment quantity.
function startBomRow(frm, bom, cdt, cdn){
	const row = locals[cdt][cdn];
	frappe.get_meta(cdt).fields.forEach((df) => {
		if(df.in_list_view && !df.hidden && row[df.fieldname] === undefined) row[df.fieldname] = null;
	});
	if(!row[bom.pieces]) row[bom.pieces] = frm.doc.garment_qty;
	refreshBomCells(frm, bom, cdn, [bom.pieces]);
	frm.trigger('loadComponentSelectOptions');
	frm.trigger('loadPanelSelectOptions');
	// a duplicated row arrives filled in
	if(row[bom.item]) bomRowsChanged(frm);
}

function bomRowsChanged(frm){
	syncLabTemplateRows(frm);
	frm.getCostingTable(frm);
}

function recalculateBomRow(frm, bom, cdt, cdn, quantity_changed){
	const row = locals[cdt][cdn];
	if(quantity_changed) frm[bom.calculate_qty](row);
	frm[bom.calculate_amount](row);
	refreshBomCells(frm, bom, cdn, BOM_RESULT_FIELDS);
	frm.getCostingTable(frm);
}

function fillBomItemDetails(frm, bom, cdt, cdn){
	const code = locals[cdt][cdn][bom.item];
	bomRowsChanged(frm);
	if(!code) return;
	const picked_doc = frm.docname;
	frappe.db.get_doc('Item', code).then((item) => {
		// the style or the pick may have changed while the item was on its way
		const row = (locals[cdt] || {})[cdn];
		if(frm.docname !== picked_doc || !row || row[bom.item] !== code) return;
		const values = {
			[bom.item_name]: item.item_name,
			category: item.item_group,
			description: item[bom.composition],
			unit: item.stock_uom,
		};
		if(item.is_nominated == 1){
			values.nominated_or_self = 'Nominated';
			if(bom.table === 'fabric_table' && (item.supplier_items || []).length){
				values.fabric_supplier_name = item.supplier_items[0].supplier;
			}
		}
		frappe.model.set_value(cdt, cdn, values);
	});
}

// The Panel column is only there for a style that is made in panels. The field
// is hidden on this style's own copy, which also carries its dropdown choices.
// Redrawing a table throws away the cell being edited, so only do it when the
// style or the answer changes.
function showPanelColumn(frm, tables){
	const hidden = frm.doc.is_panel ? 0 : 1;
	const state = `${frm.docname}:${hidden}`;
	tables.forEach((table) => {
		const grid = frm.fields_dict[table].grid;
		grid.get_docfield('panel').hidden = hidden;
		if(grid.panel_column_state !== state){
			grid.panel_column_state = state;
			grid.reset_grid();
		}
	});
}

// Which department usually fills in which field of a fabric or trim row. It is
// only a guide, shown by the ? button above each table.
const FIELD_OWNERS = {
	Fabric: [
		['Merchandiser', ['fabric_name', 'panel', 'classification', 'remarks', 'component', 'required_for',
			'position', 'garment_qty', 'purchase_extra', 'production_extra', 'garment_wastage', 'transport_mode']],
		['CAD', ['consumption', 'unit', 'item_size']],
		['Fabric Team / Purchase', ['fabric_type', 'nominated_or_self', 'fabric_supplier_name', 'rate_our', 'amount_our']],
		['T&A', ['fabric_require_date']],
		['Logistics', ['insurance_amt', 'freight_based_on', 'freight_with_gst', 'import_duty', 'handling_charges']],
		['Tax', ['gst_percent']],
	],
	Trims: [
		['Merchandiser', ['trim_name', 'remarks', 'component', 'required_for', 'panel', 'trims_qty', 'item_color',
			'per_garment', 'purchase_extra', 'production_extra', 'trims_wastage', 'transport_mode']],
		['CAD', ['consumption', 'unit', 'item_size']],
		['Fabric Team / Purchase', ['trims_type', 'nominated_or_self', 'trims_supplier_name', 'rate_our', 'amount_our']],
		['T&A', ['trims_required_date']],
		['Logistics', ['insurance_amt', 'freight_based_on', 'freight_with_gst', 'import_duty', 'handling_charges']],
		['Tax', ['gst_percent']],
	],
};

function addFieldGuides(frm){
	[['fabric_html_guidelines', 'Fabric'], ['trims_html_guidelines', 'Trims']].forEach(([fieldname, doctype]) => {
		const title = __('Who fills which field');
		const $button = $(`<button type="button" class="btn btn-xs btn-default">
				${frappe.utils.icon('circle-question-mark', 'sm')}
			</button>`)
			.attr({title: title, 'aria-label': title})
			.on('click', () => showFieldGuide(doctype));
		frm.get_field(fieldname).$wrapper.empty().append($('<div class="smc-column-guide"></div>').append($button));
	});
}

function showFieldGuide(doctype){
	const cell = (tag, value) => `<${tag}>${frappe.utils.escape_html(value)}</${tag}>`;
	const rows = FIELD_OWNERS[doctype].map(([department, fields]) => {
		const labels = fields.map((field) => frappe.meta.get_docfield(doctype, field))
			.filter((df) => df && !df.hidden)
			.map((df) => __(df.label));
		return `<tr>${cell('td', __(department))}${cell('td', labels.join(', '))}</tr>`;
	});
	frappe.msgprint({
		title: __('Who fills which field'),
		wide: true,
		message: `<table class="table table-bordered">
				<thead><tr>${cell('th', __('Department'))}${cell('th', __('Fields'))}</tr></thead>
				<tbody>${rows.join('')}</tbody>
			</table>`,
	});
}

style_costing.style_form = {
	refresh:function(frm){
		if(!frm.is_new() && frm.doc.docstatus < 2){
			frm.add_custom_button(__('BOMs'), function(){
				frappe.call({
					method: "style_costing.bom.generate_boms",
					args: {style: frm.doc.name},
					freeze: true,
					callback: function(r){
						let res = r.message || {};
						let lines = [];
						if((res.created || []).length) lines.push(__('Created: {0}', [res.created.join(', ')]));
						if((res.updated || []).length) lines.push(__('Updated: {0}', [res.updated.join(', ')]));
						if((res.skipped || []).length) lines.push(__('Left alone, already has a submitted BOM: {0}', [res.skipped.join(', ')]));
						frappe.msgprint({title: __('BOMs'), message: lines.join('<br>'), indicator: 'green'});
					}
				});
			}, __('Create'));
			frm.add_custom_button(__('BOM Costing Reconciliation'), function(){
				frappe.set_route('query-report', 'BOM Costing Reconciliation', {style: frm.doc.name});
			}, __('View'));
		}
		cur_frm.get_field('size').grid.grid_buttons.css({'visibility':'hidden'});
		cur_frm.fields_dict['size'].grid.wrapper.find('.btn-open-row').hide();

		cur_frm.fields_dict["process_route_table"].grid.add_custom_button(__('Save Process Route'), 
			function(frm) {
				saveProcessRoute(frm);
        });
        cur_frm.fields_dict["process_route_table"].grid.grid_buttons.find('.btn-custom').removeClass('btn-default').addClass('btn-primary');

		frm.setupFabricProcessRoute(frm);

		cur_frm.fields_dict["trims_process_route_table"].grid.add_custom_button(__('Save Process Route'), 
			function(frm) {
				saveTrimProcessRoute(frm);
        });
        cur_frm.fields_dict["trims_process_route_table"].grid.grid_buttons.find('.btn-custom').removeClass('btn-default').addClass('btn-primary');

		cur_frm.fields_dict['template_table'].grid.grid_buttons.hide(); // lab template table hide add or delete button
		showLabTests(frm, null); // the list belongs to the style shown before
		setupTrimProcessRoute(frm);
		frm.getCostingTable(frm);
		hideTechpackEdit(frm);
		if(typeof frm.is_new() == 'undefined' && frm.is_new() == 'undefined'){			
			if(frm.doc.techpack_table.length > 0){
				let techpackData = frm.doc.techpack_table[frm.doc.techpack_table.length-1];
				loadTechpack(frm, techpackData);
			}
		}

		cur_frm.fields_dict["smv_table"].grid.add_custom_button(__('Sync SMV'), 
			function(frm) {
				cur_frm.trigger('syncSmvPrice');
        });
		cur_frm.fields_dict["smv_table"].grid.grid_buttons.find('.btn-custom').removeClass('btn-default').addClass('btn-primary');

		// loadTechpack(frm); // load techpack when refresh or when load
		// loadFabricTable(frm);

		frm.trigger('loadComponentSelectOptions');
		frm.trigger('loadPanelSelectOptions');
		addFieldGuides(frm);
	},
	onload: function(frm) {
		frm.roundDecimal = (num, decimalPlaces = 0) => {
            num = Math.round(num + "e" + decimalPlaces);
            return Number(num + "e" + -decimalPlaces);
        }
		frm.trigger('loadStyleDefaults');
		frm.set_query("fabric_name","fabric_table", function(doc, cdt, cdn){
			return {
				"query":"style_costing.queries.fabric_item_group_wise_items"
				// "filters":[
				// 	["Item Group","is_item_fabric","=",1]
				// ]
			}
		});

		frm.set_query("fabric","value_addition", function(doc, cdt, cdn){
			let fabrics = [];
			cur_frm.doc.fabric_table.forEach(function(prs){
				fabrics.push(prs.fabric_name);
			});
			return {
				"query":"style_costing.queries.value_addition_fabric",
				"filters":{
					'fabrics':fabrics
				}
			}
		});

		frm.set_query("lab_testing_template","template_table", function(doc, cdt, cdn){
			return {
				"query":"style_costing.queries.buyer_lab_testing_template",
				"filters":{
					'customer':frm.doc.customer
				}
			}
		});

		

		frm.set_query("trim_name","trims_table", function(){
			return {
				"query":"style_costing.queries.trims_item_group_wise_items"
				// filters:{
				// 	'item_group':'Trims'
				// }
			}
		});

        /**
         * function to calculate the total amount on row basis data
         */
         frm.calculateFabricTableTotalRow = function(row){
            

            let total_amt = 0;
            let total_amt_buyer = 0;
            let total_req_qty = 0;
            let total_reqd_qty_buyer = 0;
            let insurance_amt = 0;
            let rate_our = 0;
            let amount_our = 0;
            let rate_buyer = 0;
            let amount_buyer = 0;

            if(row.total_req_qty > 0){
                total_req_qty = row.total_req_qty;
            }
            if(row.total_reqd_qty_buyer > 0){
                total_reqd_qty_buyer = row.total_reqd_qty_buyer;
            }
            if(row.rate_our > 0){
                rate_our = row.rate_our;
            }
            if(row.rate_buyer > 0){
                rate_buyer = row.rate_buyer;
            }

            amount_our = (rate_our * total_req_qty);
            row.amount_our = frm.round(amount_our,2);

            amount_buyer = (rate_buyer * total_reqd_qty_buyer);
            row.amount_buyer = frm.round(amount_buyer,2);

            if(row.insurance_amt > 0){
                insurance_amt = row.insurance_amt;
                amount_our = amount_our + insurance_amt;
                amount_buyer = amount_buyer + insurance_amt;
            }

            let freight_with_gst_our = row.freight_with_gst > 0 ? row.freight_with_gst : 0;
            let freight_with_gst_buyer = row.freight_with_gst > 0 ? row.freight_with_gst : 0;

            if(row.freight_based_on == 'Percentage'){
                freight_with_gst_our = ((amount_our*row.freight_with_gst)/100);
                freight_with_gst_buyer = ((amount_buyer*row.freight_with_gst)/100);
            }

            let freight_amt = freight_with_gst_our;

            amount_our = amount_our + freight_with_gst_our;
            amount_buyer = amount_buyer + freight_with_gst_buyer
            row.freight_amt = frm.round(freight_amt,2);

            if(row.fabric_type == 'Import' && row.import_duty > 0){
                let import_duty = ((amount_our * row.import_duty)/100);
                let import_duty_buyer = ((amount_buyer * row.import_duty)/100);
                amount_our = amount_our + import_duty;
                amount_buyer = amount_buyer + import_duty_buyer;
                row.import_duty_amt = frm.round(import_duty,2);
            }

            if(row.fabric_type == 'Import' && row.handling_charges > 0){
                let handling_charges = row.handling_charges;
                amount_our = amount_our + handling_charges;
                amount_buyer = amount_buyer + handling_charges;
            }
            if(row.gst_percent > 0){
                let gst_percent = row.gst_percent;
                let gst_amt_our = ((amount_our*gst_percent)/100);
                let gst_amt_buyer = ((amount_buyer*gst_percent)/100);

                row.gst_amt = frm.round(gst_amt_our, 2);

                amount_our = amount_our + gst_amt_our;
                amount_buyer = amount_buyer + gst_amt_buyer;
            }

            total_amt = amount_our;
            total_amt_buyer = amount_buyer;

            row.total_amt = frm.round(total_amt, 2);
            row.total_amt_buyer = frm.round(total_amt_buyer, 2);

            let per_piece_value = (total_amt / row.garment_qty);

            row.per_piece_value = frm.round(per_piece_value, 2);
            let per_piece_value_buyer = (total_amt_buyer / row.garment_qty);

            row.per_piece_value_buyer = frm.round(per_piece_value_buyer, 2);

        }
        /**
        * function to calculate total qty on row basis data
        */
        frm.calulateFabricTableTotalRowQty = function(rowData){
            let total_req_qty = 0;
            let total_reqd_qty_buyer = 0;
            let garment_qty = 0;
            let consumption = 0;
            let consumption_buyer = rowData.consumption_buyer > 0 ? rowData.consumption_buyer : 0;
            let purchase_extra = 0;
            let production_extra = 0;
            let garment_wastage = 0;
            let sample_qty = 0;
            if(rowData.garment_qty > 0){
                garment_qty = rowData.garment_qty;
            }
            if(rowData.consumption > 0){
                consumption = rowData.consumption;
            }
            if(rowData.purchase_extra > 0 && garment_qty > 0){
                purchase_extra = ((garment_qty*rowData.purchase_extra)/100);
            }
            if(rowData.production_extra > 0 && garment_qty > 0){
                production_extra = ((garment_qty*rowData.production_extra)/100);
            }
            if(rowData.garment_wastage > 0 && garment_qty > 0){
                garment_wastage = ((garment_qty*rowData.garment_wastage)/100);
            }
            if(rowData.sample_qty > 0){
                sample_qty = row.sample_qty;
            }

            total_req_qty = (((garment_qty + purchase_extra + production_extra + garment_wastage) * consumption) + sample_qty);
            total_reqd_qty_buyer = (((garment_qty + purchase_extra + production_extra + garment_wastage) * consumption_buyer) + sample_qty);

            rowData.total_req_qty = frm.round(total_req_qty, 2);
            if(typeof rowData.total_reqd_qty_buyer !== 'undefined')
                rowData.total_reqd_qty_buyer = frm.round(total_reqd_qty_buyer, 2);
        }

        /**
 * For Trims Table
 * function to calculate the total amount on row basis data
 */
  frm.calculateTrimsTableTotalRow = (row) => {
	// let row = locals[cdt][cdn];

	let total_amt = 0;
	let total_amt_buyer = 0;
	let total_req_qty = 0;
	let total_req_qty_buyer = 0;
	let insurance_amt = 0;
	let rate_our = 0;
	let rate_buyer = 0;
	let amount_our = 0;
	let amount_buyer = 0;

	if(row.total_req_qty > 0){
		total_req_qty = row.total_req_qty;
	}
	if(row.total_req_qty_buyer > 0){
		total_req_qty_buyer = row.total_req_qty_buyer;
	}
	if(row.rate_our > 0){
		rate_our = row.rate_our;
	}
	if(row.rate_buyer > 0){
		rate_buyer = row.rate_buyer;
	}

	amount_our = (row.per_garment * (rate_our * total_req_qty));
	row.amount_our = frm.round(amount_our, 2);

	amount_buyer = (row.per_garment * (rate_buyer * total_req_qty_buyer));
	row.amount_buyer = frm.round(amount_buyer, 2);

	if(row.insurance_amt > 0){
		insurance_amt = row.insurance_amt;
		amount_our = amount_our + insurance_amt;
		amount_buyer = amount_buyer + insurance_amt;
	}

	let freight_with_gst_our = row.freight_with_gst > 0 ? row.freight_with_gst : 0;
	let freight_with_gst_buyer = row.freight_with_gst > 0 ? row.freight_with_gst : 0;

	if(row.freight_based_on == 'Percentage'){
		freight_with_gst_our = ((amount_our*row.freight_with_gst)/100);
		freight_with_gst_buyer = ((amount_buyer*row.freight_with_gst)/100);
	}

	let freight_amt_our = freight_with_gst_our;

	amount_our = amount_our + freight_with_gst_our;
	amount_buyer = amount_buyer + freight_with_gst_buyer;
	row.freight_amt = frm.round(freight_amt_our, 2);

	if(row.trims_type == 'Import' && row.import_duty > 0){
		let import_duty_our = ((amount_our * row.import_duty)/100);
		amount_our = amount_our + import_duty_our;
		let import_duty_buyer = ((amount_buyer * row.import_duty)/100);
		amount_buyer = amount_buyer + import_duty_buyer;
		row.import_duty_amt = frm.round(import_duty_our, 2);
	}

	if(row.trims_type == 'Import' && row.handling_charges > 0){
		let handling_charges = row.handling_charges;
		amount_our = amount_our + handling_charges;
		amount_buyer = amount_buyer + handling_charges;
	}
	if(row.gst_percent > 0){
		let gst_percent = row.gst_percent;
		let gst_amt_our = ((amount_our*gst_percent)/100);
		let gst_amt_buyer = ((amount_buyer*gst_percent)/100);

		row.gst_amt = frm.round(gst_amt_our, 2);

		amount_our = amount_our + gst_amt_our;
		amount_buyer = amount_buyer + gst_amt_buyer;
	}

	total_amt = amount_our;
	total_amt_buyer = amount_buyer;

	row.total_amt = frm.round(total_amt, 2);
	row.total_amt_buyer = frm.round(total_amt_buyer, 2);

	let per_piece_value_our = (total_amt / row.trims_qty);

	row.per_piece_value = frm.round(per_piece_value_our, 2);

	let per_piece_value_buyer = (total_amt_buyer / row.trims_qty);

	row.per_piece_value_buyer = frm.round(per_piece_value_buyer, 2);
}
/**
 * For Trims table
 * function to calculate total qty on row basis data
 */
frm.calulateTrimsTableTotalRowQty = (row) => {
	// let row = locals[cdt][cdn];
	let total_req_qty = 0;
	let total_req_qty_buyer = 0;
	let trims_qty = 0;
	let consumption = 0;
	let consumption_buyer = 0;
	let purchase_extra = 0;
	let production_extra = 0;
	let trims_wastage = 0;
	let sample_qty = 0;
	if(row.trims_qty > 0){
		trims_qty = row.trims_qty;
	}
	if(row.consumption > 0){
		consumption = row.consumption;
	}
	consumption_buyer = (row.consumption_buyer > 0) ? row.consumption_buyer : 0;
	if(row.purchase_extra > 0 && trims_qty > 0){
		purchase_extra = ((trims_qty*row.purchase_extra)/100);
	}
	if(row.production_extra > 0 && trims_qty > 0){
		production_extra = ((trims_qty*row.production_extra)/100);
	}
	if(row.trims_wastage > 0 && trims_qty > 0){
		trims_wastage = ((trims_qty*row.trims_wastage)/100);
	}
	if(row.sample_qty > 0){
		sample_qty = row.sample_qty;
	}

	total_req_qty = (((trims_qty + purchase_extra + production_extra + trims_wastage) * consumption) + sample_qty);
	total_req_qty_buyer = (((trims_qty + purchase_extra + production_extra + trims_wastage) * consumption_buyer) + sample_qty);

	row.total_req_qty = frm.round(total_req_qty, 2);
	row.total_req_qty_buyer = frm.round(total_req_qty_buyer, 2);
}

		
       frm.round = (num, decimalPlaces = 0) => {
            num = Math.round(num + "e" + decimalPlaces);
            return Number(num + "e" + -decimalPlaces);
        }

		frm.showTrimsProcessRoute = (frm) => {
			if(frm.doc.trims_for_process !== 'undefined' || frm.doc.trims_for_process !== ''){
				frm.clear_table('trims_process_route_table')
				frappe.db.get_list('Trims Process Route',{
					// a child table can only be listed through its parent
					parent_doctype:'Style Master',
					filters:{
						"trim_name":frm.doc.trims_for_process,
						"parent":frm.doc.name
					},
					fields:["*"],
					// fields:['fabric_name','process_name','cost_price'],
					order_by:'creation'
				}).then(res=>{
					for(let key in res){
						let cols = Object.keys(res[key]);
						let colobj = {}
						for(let i = 0;i<cols.length;i++){
							colobj[cols[i]] = res[key][cols[i]];
						}
						let row = frm.add_child('trims_process_route_table', colobj);		
					}	
					frm.refresh_field('trims_process_route_table');	
				})
			}
		}

		frm.showProcessRoute = (frm) => {
			if(frm.doc.fabric_for_process !== 'undefined' || frm.doc.fabric_for_process !== ''){
				frm.clear_table('process_route_table')
				// console.log("Enter process route");
				frappe.db.get_list('Fabric Process Route',{
					// a child table can only be listed through its parent
					parent_doctype:'Style Master',
					filters:{
						"fabric_name":frm.doc.fabric_for_process,
						"parent":frm.doc.name
					},
					fields:["*"],
					// fields:['fabric_name','process_name','cost_price'],
					order_by:'creation'
				}).then(res=>{
					for(let key in res){
						let cols = Object.keys(res[key]);
						let colobj = {}
						for(let i = 0;i<cols.length;i++){
							colobj[cols[i]] = res[key][cols[i]];
						}
						let row = frm.add_child('process_route_table', colobj);		
					}	
					frm.refresh_field('process_route_table');	
				})
			}
		}
		frm.setupFabricProcessRoute = (frm) => {
			let fabrics = [];
			let readonly = 1;
			// console.log("In process route table");
			if(typeof frm.doc.fabric_table !== 'undefined'){
				frm.clear_table('process_route_table');
				frm.doc.fabric_table.forEach(function(prs){
					// console.log(prs.fabric_type);
					if(prs.fabric_type == 'Process'){
						readonly = 0;
						fabrics.push(prs.fabric_name);
					}
				});
				// console.log(frm.doc.fabric_table);
				// console.log(fabrics);
				frm.showProcessRoute(frm);
				frm.set_df_property('fabric_for_process', 'options', [""].concat(fabrics));
				frm.set_df_property('fabric_for_process', 'read_only', readonly);
			}
			// console.log("Exit process route");
			frm.toggle_display('fabric_process_route_details', readonly == 0);
			frm.refresh_field('process_route_table');
		}
		frm.getCostingTable = (frm)=>{
			let total_cost = calculateTotalcost(frm);
		
			let currency_val = frm.doc.currency;
			// frm.clear_table('style_costing');
			let table_heading = [
				'Cost Head',
				'% of Cost',
				'Rs.',
				// 'Rs. (buyer)'
			];
		
			if(currency_val !== 'INR'){
				table_heading.push(currency_val);
				// table_heading.push(currency_val + ' (buyer)');
			}
		
			let data = {
				'heading':table_heading,
				'col_data':total_cost,
				'bold_heads':['Total Cost(A)','Sales Price Target(B)']
			}
		
			// if (!cur_frm.doc.__islocal) {
			$(cur_frm.fields_dict['costing_table'].wrapper).html(frappe.render_template("costing_table", {'data':data}));
			// }
			cur_frm.refresh_field('costing_table');
			var total_cost_percent = 0;
			var total_final_cost = flt($($($('#fixed-table tbody').find('tr')[6]).find('td')[2]).find('div').text());
			frm.doc.cost_price_our = !isNaN(total_final_cost) ? total_final_cost : 0;
			frm.refresh_field('cost_price_our');
			$('#fixed-table tbody').find('tr').each(function(index, val){
				if(index < 6){
					let calculate_cost_percent = 0;
					let elem_cost = flt($($(val).find('td')[2]).find('div').text());
					calculate_cost_percent = ((elem_cost/total_final_cost)*100);
					if(!isNaN(calculate_cost_percent))
						calculate_cost_percent = frm.roundDecimal(calculate_cost_percent,2)
					else
						calculate_cost_percent = 0;
					
					total_cost_percent += calculate_cost_percent;
					$($(val).find('td')[1]).text(calculate_cost_percent);
				}
				if(index == 6){
					$($(val).find('td')[1]).text(Math.round(total_cost_percent));
				}
			});

			update_markup_table(frm); // update markup table as well
			cur_frm.refresh_field('costing_table');
		}
		
		// display none when is_set checkbox have uncheck
		frm.toggle_display('style_component', frm.doc.is_set > 0);
		frm.toggle_display('panel_table', frm.doc.is_panel > 0);
		frm.toggle_display('pcs_per_pack', frm.doc.is_pack > 0);
	
		style_costing.on_child("Fabric", bomRowHandlers(BOM_TABLES.fabric));
		style_costing.on_child("Trims", bomRowHandlers(BOM_TABLES.trims));
		// a new row can arrive already holding a name, so watch the rows as well
		style_costing.on_child("Panel", {
			panel_name: (frm) => frm.trigger('loadPanelSelectOptions'),
			panel_table_add: (frm) => frm.trigger('loadPanelSelectOptions'),
			panel_table_remove: (frm) => frm.trigger('loadPanelSelectOptions'),
		});
		style_costing.on_child("Style Component", {
			component_name: (frm) => frm.trigger('loadComponentSelectOptions'),
			style_component_add: (frm) => frm.trigger('loadComponentSelectOptions'),
			style_component_remove: (frm) => frm.trigger('loadComponentSelectOptions'),
		});

		  style_costing.on_child('Marker Table',{
			// Same as the Techpack table: View shows that row's file below the
			// table, and pressing it again on the same row closes the preview.
			view_file:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				if(!row.marker){
					frappe.show_alert({message: __('Attach a file to this row first.'), indicator: 'orange'});
					return;
				}
				if(frm.marker_shown === row.name){
					frm.marker_shown = null;
					loadMarkerView(frm, null);
					return;
				}
				frm.marker_shown = row.name;
				loadMarkerView(frm, row);
			},
		  });
		  style_costing.on_child('Style Lab Template',{
			// View lists that row's tests; pressing it again closes the list.
			view_lab_data:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				if(!row.lab_testing_template){
					frappe.show_alert({message: __('Choose a Lab Testing Template first.'), indicator: 'orange'});
					return;
				}
				showLabTests(frm, frm.lab_tests_shown === row.name ? null : row);
			},
			lab_testing_template:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				if(frm.lab_tests_shown === row.name){
					showLabTests(frm, row.lab_testing_template ? row : null);
				}
			},
		  });
		  style_costing.on_child('Techpack Table',{
			form_render:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				// frm.trigger('loadTechpack');	
				// loadTechpack(frm, row);
			},
			techpack_table_add:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				hideTechpackEdit(frm);
				// frm.trigger('loadTechpack');	
				// loadTechpack(frm, row);
			},
			techpack_file:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				// frm.trigger('loadTechpack');	
				// loadTechpack(frm, row);		  
			    // cur_frm.refresh_field('techpack_table');
			},
			// The View button shows that row's file below the table; pressing
			// it again on the same row closes the preview.
			view_file:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				if(!row.techpack_file){
					frappe.show_alert({message: __('Attach a file to this row first.'), indicator: 'orange'});
					return;
				}
				if(frm.techpack_shown === row.name){
					frm.techpack_shown = null;
					loadTechpack(frm, null);
					return;
				}
				frm.techpack_shown = row.name;
				loadTechpack(frm, row);
			},
		  });
		  style_costing.on_child("SMV Table",{
			process_name: function(frm, cdt, cdn){
				// frm.doc.manufacturing_cost.forEach(function(cst){
				// 	cost.mf_cost_our += cst.amount_our;
				// 	cost.mf_cost_buyer += cst.amount_buyer;
				// });
				// set_final_mf_rate(frm,cdt, cdn);
			},
			smv_cost: function(frm, cdt, cdn){
				// set_final_mf_rate(frm,cdt, cdn);
			},
			smv_table_add: function(frm, cdt, cdn){
				let efficiency = (frm.style_defaults || {}).efficiency;
				if(efficiency){
					locals[cdt][cdn].efficiency_cost = efficiency;
					frm.refresh_field('smv_table');
				}
			}
		  });

		  style_costing.on_child('Value Addition Style', {
			form_render:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				frm.trigger('loadComponentSelectOptions');	
				frm.trigger('loadPanelSelectOptions');		
			},
			value_addition_add:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				row.garment_qty = frm.doc.garment_qty;
				frm.trigger('loadComponentSelectOptions');
				frm.trigger('loadPanelSelectOptions');
				cur_frm.refresh_field('value_addition');
			},
		  });
		style_costing.on_child('Manufacturing Cost', {
				form_render:function(frm, cdt, cdn){
					let row = locals[cdt][cdn];
					frm.trigger('loadComponentSelectOptions');					
				},
				manufacturing_cost_remove:function(frm){
					frm.getCostingTable(frm);
				},
				manufacturing_cost_add:function(frm){
					frm.trigger('loadComponentSelectOptions');
				},
				based_on:function(frm, cdt, cdn){
					// var row = locals[cdt][cdn];
					// var df = frappe.meta.get_docfield("Manufacturing Cost","rate_our", cur_frm.doc.name);
					// df.read_only = 0;
					// if(row.based_on == 'SMV'){
					// 	df.read_only = 1;
					// }
					let mf_row = locals[cdt][cdn];
					let style_rate = (frm.style_defaults || {}).style_rate;
					if(mf_row.based_on == 'SMV' && style_rate && !mf_row.rate_our){
						mf_row.rate_our = style_rate;
					}
					set_final_mf_rate(frm,cdt, cdn);
					frm.getCostingTable(frm);
					frm.refresh_field('manufacturing_cost');
					// frm.refresh_field('manufacturing_cost');
				},
				rate_our:function(frm, cdt, cdn){
					set_final_mf_rate(frm,cdt, cdn);
					frm.getCostingTable(frm);
					// update_stylecosting_table(frm);
					frm.refresh_field('manufacturing_cost');
				},
				rate_buyer:function(frm, cdt, cdn){
					set_final_mf_rate(frm,cdt, cdn);
					frm.getCostingTable(frm);
					// update_stylecosting_table(frm);
					frm.refresh_field('manufacturing_cost');
				},
				percent_extra:function(frm, cdt, cdn){
					set_final_mf_rate(frm,cdt, cdn);
					frm.getCostingTable(frm);
					// update_stylecosting_table(frm);
					frm.refresh_field('manufacturing_cost');
				},
				process_area:function(frm, cdt, cdn){
					let readonly = 1;
					let hidden = 1;
					let row = locals[cdt][cdn];
					if(row.process_area == 'External'){
						readonly = 0;
						hidden = 0;
					}
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('supplier','read_only',readonly);
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('gst_percent','read_only',readonly);
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('gst_amt_our','read_only',readonly);
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('gst_amt_buyer','read_only',readonly);
					
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('supplier','hidden',hidden);
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('gst_percent','hidden',hidden);
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('gst_amt_our','hidden',hidden);
					cur_frm.fields_dict.manufacturing_cost.grid.update_docfield_property('gst_amt_buyer','hidden',hidden);
					frm.refresh_field('manufacturing_cost');
				},
				gst_percent:function(frm, cdt, cdn){
					set_final_mf_rate(frm,cdt, cdn)
				}
				
			// }
		});
		style_costing.on_child('Other Cost', {
			form_render:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				frm.trigger('loadComponentSelectOptions');				
			},
			other_cost_remove:function(frm){
				frm.getCostingTable(frm);
			},
			other_cost_add:function(frm){
				frm.trigger('loadComponentSelectOptions');
			},
			percent_our:function(frm, cdt, cdn){
				update_rate_our_oc(frm,cdt, cdn);
				frm.getCostingTable(frm);
			},
			percent_buyer:function(frm, cdt, cdn){
				update_rate_buyer_oc(frm,cdt, cdn);
				frm.getCostingTable(frm);
			},
			rate_our: function(frm, cdt, cdn) {
				frm.getCostingTable(frm);
				// update_stylecosting_table(frm);
				frm.refresh_field('other_cost');
			},
			rate_buyer: function(frm, cdt, cdn) {
				frm.getCostingTable(frm);
				// update_stylecosting_table(frm);
				frm.refresh_field('other_cost');
			}
		});
		style_costing.on_child('Incentive Cost', {
			incentive_cost_remove:function(frm){
				frm.getCostingTable(frm);
			},
			percent:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				row.amount = frm.doc.sales_price_target*row.percent/100;
				frm.getCostingTable(frm);
				frm.refresh_field('incentive_cost');
			  },
			amount: function(frm, cdt, cdn) {
				frm.getCostingTable(frm);
				// update_stylecosting_table(frm);
				frm.refresh_field('incentive_cost');
			}
		});

		style_costing.on_child('Size Data', {
			consumption:function(frm, cdt,cdn){
				calculateAverageSize(frm, cdt,cdn);
			}
		});

		style_costing.on_child('Fabric Process Route',{
			process_route_table_add: function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				row.fabric_name = frm.doc.fabric_for_process;

				frm.doc.fabric_table.forEach(function(fb){
					if(fb.fabric_name == row.fabric_name && fb.fabric_type == 'Process'){
						row.finished_cons = fb.consumption;
						row.finished_rate = fb.rate_our;
						row.finish_reqd_qty = fb.total_req_qty;
					}
				});
				frm.refresh_field('process_route_table')
			},
			loss_percent:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				let loss_percent = row.loss_percent;
				let reqd_input_qty = 0;
				let finish_reqd_qty = row.finish_reqd_qty;

				if(finish_reqd_qty > 0){
					reqd_input_qty = (finish_reqd_qty/((100 - row.loss_percent)/100));
					row.reqd_input_qty = reqd_input_qty;
				}
				frm.refresh_field('process_route_table');
			},
			process_rate:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				let total_input_rate = 0;
				let process_rate = row.process_rate;
				let reqd_input_qty = row.reqd_input_qty;
				let finish_reqd_qty = row.finish_reqd_qty;
				let calculated_rate = 0;
				if(process_rate > 0){
					calculated_rate = (reqd_input_qty * process_rate);
					total_input_rate = (calculated_rate / finish_reqd_qty)
				}
				row.total_input_rate = total_input_rate;
				frm.refresh_field('process_route_table');
			},
			item_rate:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				let total_input_rate = 0;
				let item_rate = row.item_rate;
				let reqd_input_qty = row.reqd_input_qty;
				let finish_reqd_qty = row.finish_reqd_qty;
				let calculated_rate = 0;
				if(item_rate > 0){
					calculated_rate = (reqd_input_qty * item_rate);
					total_input_rate = (calculated_rate / finish_reqd_qty)
				}
				row.total_input_rate = total_input_rate;
				frm.refresh_field('process_route_table');
			}
		});

		

		style_costing.on_child('Trims Process Route',{
			trims_process_route_table_add: function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				row.trim_name = frm.doc.trims_for_process;

				frm.doc.trims_table.forEach(function(fb){
					if(fb.trim_name == row.trim_name && fb.trims_type == 'Process'){
						row.finished_cons = fb.consumption;
						row.finished_rate = fb.rate_our;
						row.finish_reqd_qty = fb.total_req_qty;
					}
				});
				frm.refresh_field('trims_process_route_table')
			},
			loss_percent:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				let loss_percent = row.loss_percent;
				let reqd_input_qty = 0;
				let finish_reqd_qty = row.finish_reqd_qty;

				if(finish_reqd_qty > 0){
					reqd_input_qty = (finish_reqd_qty/((100 - row.loss_percent)/100));
					row.reqd_input_qty = reqd_input_qty;
				}
				frm.refresh_field('trims_process_route_table');
			},
			process_rate:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				let total_input_rate = 0;
				let process_rate = row.process_rate;
				let reqd_input_qty = row.reqd_input_qty;
				let finish_reqd_qty = row.finish_reqd_qty;
				let calculated_rate = 0;
				if(process_rate > 0){
					calculated_rate = (reqd_input_qty * process_rate);
					total_input_rate = (calculated_rate / finish_reqd_qty)
				}
				row.total_input_rate = total_input_rate;
				frm.refresh_field('trims_process_route_table');
			},
			item_rate:function(frm, cdt, cdn){
				let row = locals[cdt][cdn];
				let total_input_rate = 0;
				let item_rate = row.item_rate;
				let reqd_input_qty = row.reqd_input_qty;
				let finish_reqd_qty = row.finish_reqd_qty;
				let calculated_rate = 0;
				if(item_rate > 0){
					calculated_rate = (reqd_input_qty * item_rate);
					total_input_rate = (calculated_rate / finish_reqd_qty)
				}
				row.total_input_rate = total_input_rate;
				frm.refresh_field('trims_process_route_table');
			}
		});
		
	},
	// techpack:function(frm){
	// 	loadTechpack(frm);	
	// },
	// production_process:function(frm){
	// 	frappe.db.get_doc('Production Process', frm.doc.production_process).then(doc=>{
	// 		frm.set_value('process_description',doc.process_description);
	// 	});
	// },
	// style_costing:function(frm){
	// 	// console.log("In Style Costing.");
	// },
	is_set:function(frm){
		frm.toggle_display('style_component', frm.doc.is_set > 0);
		frm.trigger('loadComponentSelectOptions');
	},
	is_panel:function(frm){
		frm.toggle_display('panel_table', frm.doc.is_panel > 0);
		frm.trigger('loadPanelSelectOptions');
	},
	is_pack:function(frm){
		frm.toggle_display('pcs_per_pack', frm.doc.is_pack > 0);
	},
	setup(frm) {
		frm.set_query('item', function() {
			return { query: "style_costing.queries.garment_items" };
		});
		frm.fields_dict['merchandiser'].get_query = function(doc) {
			return {
                query:
                    "style_costing.queries.get_merchandisers",
            }; 
			};
	},
	sales_price_our:function(frm){
		frm.getCostingTable(frm);
	},
	sales_price_buyer:function(frm){
		frm.getCostingTable(frm);
	},
	sales_price_target:function(frm){
		update_sales_price_target_dependencies(frm);
	},
	markup:function(frm){
		update_markup_table(frm);
	},
	increment_by:function(frm){
		update_markup_table(frm);
	},
	currency:function(frm){
		if(frm.doc.currency !== 'INR'){
			frappe.db.get_doc('Currency Exchange',null,{
				from_currency:'INR',
				to_currency:frm.doc.currency
			}).then(doc => {
				frm.set_value('exchange_rate',doc.exchange_rate)
			});		
		}
		frm.getCostingTable(frm);
	},
	size_series:function(frm){
		if(frm.doc.size_series !== ''){
			cur_frm.get_field('size').grid.grid_buttons.css({'visibility':'hidden'});			
			cur_frm.clear_table('size');
			let sizes = frappe.db.get_doc('Size Series',frm.doc.size_series);
			const sizes_promise = Promise.resolve(sizes);
			sizes_promise.then((sizeseries)=>{
				if(sizeseries.size_table.length > 0){
					sizeseries.size_table.forEach(function(size_val){
						let row = cur_frm.add_child('size', {							
							size:size_val.size							
						});
						cur_frm.refresh_field('size');
					});
					if(typeof cur_frm.doc.size !== 'undefined'){
						let row = cur_frm.add_child('size', {							
							size:'Average',
							consumption:0							
						});
						cur_frm.fields_dict.size.grid.wrapper.find('.grid-body').find('.btn-open-row').css({'visibility':'hidden'});
						
						cur_frm.refresh_field('size');
					}
				}
			});
			
		}
	},
	merchandiser:function(frm){				
		frappe.db.get_doc('Employee', frm.doc.merchandiser).then(doc=>{
			frm.set_value('merchandiser_name',doc.first_name);
		});
		frm.refresh_field('merchandiser_name');
	},
	fabric_for_process:function(frm){
		frm.showProcessRoute(frm);
	},
	// Defaults from Style Costing Settings: new rows read them off
	// frm.style_defaults, and a new style starts with the default cost heads.
	loadStyleDefaults:function(frm){
		frm.style_defaults = {};
		frappe.call({
			method: "style_costing.style_costing.doctype.style_costing_settings.style_costing_settings.get_style_defaults",
			callback: function(r){
				frm.style_defaults = r.message || {};
				let cost_heads = frm.style_defaults.cost_heads || [];
				if(frm.is_new() && !(frm.doc.other_cost || []).length && cost_heads.length){
					cost_heads.forEach(function(row){
						frm.add_child('other_cost', row);
					});
					frm.refresh_field('other_cost');
					if(frm.getCostingTable){
						frm.getCostingTable(frm);
					}
				}
			}
		});
	},
	// Copies each section's total SMV and machine count from the style's
	// Operation Bulletin into the SMV table.
	syncSmvPrice:function(frm){
		if(frm.is_new()){
			frappe.msgprint(__("Please save the style master first."));
			return;
		}
		frappe.db.get_list('Operation Bulletin', {
			fields: ['name', 'operation_bulletin_data'],
			filters: {style_no: frm.docname},
			order_by: 'modified desc',
			limit: 1,
		}).then(([bulletin]) => {
			if(!bulletin){
				frappe.msgprint(__("There is no Operation Bulletin for this style yet. Create one and choose this style in its Style No."));
				return;
			}
			const totals = JSON.parse(bulletin.operation_bulletin_data || '[]').filter((row) => row.category == 'Total');
			if(!totals.length){
				frappe.msgprint(__("Operation Bulletin {0} has no operations to copy. The SMV table is unchanged.", [bulletin.name]));
				return;
			}
			frm.clear_table('smv_table');
			totals.forEach((row) => {
				frm.add_child('smv_table', {
					process_name: row.parent,
					smv_cost: row.smv,
					no_of_machines: row.no_of_machines
				});
			});
			frm.refresh_field('smv_table');
			frm.dirty();
			frappe.show_alert({message: __("SMV copied from {0}", [bulletin.name]), indicator: 'green'});
		});
	},
	loadPanelSelectOptions:function(frm){
		let table_arr = ['fabric_table','trims_table'];
		showPanelColumn(frm, table_arr);

		if(typeof table_arr !== 'undefined'){
			let panel = [];
			if(typeof frm.doc.panel_table !== 'undefined' && frm.doc.panel_table !== 'undefined'){
				frm.doc.panel_table.forEach(function(cmt){
					panel.push(cmt.panel_name);
				});
			}
			// return panel;
			for(let key in table_arr){
				
				let table_name = table_arr[key];
				// console.log(table_name);
				if(typeof cur_frm.fields_dict[table_name] !== 'undefined'){
					cur_frm.fields_dict[table_name].grid.update_docfield_property('panel','read_only',1);
					cur_frm.fields_dict[table_name].grid.update_docfield_property('panel','options',[""]);
					if(frm.doc.is_panel > 0){							
						if(panel.length > 0){
							cur_frm.fields_dict[table_name].grid.update_docfield_property('panel','options',[""].concat(panel));
							cur_frm.fields_dict[table_name].grid.update_docfield_property('panel','read_only',0);
						}
					}
					cur_frm.refresh_field(table_name);
				}
			}
		}
	},
	loadComponentSelectOptions:function(frm){
		// console.log(frm);
		// let table_name = frm.cur_grid.doc.parentfield;
		let table_arr = ['fabric_table','trims_table','manufacturing_cost','other_cost','value_addition'];

		if(typeof table_arr !== 'undefined'){
			let component = [];
			if(typeof frm.doc.style_component !== 'undefined' && frm.doc.style_component !== 'undefined'){
				frm.doc.style_component.forEach(function(cmt){
					component.push(cmt.component_name);
				});
			}
			// return component;
			for(let key in table_arr){
				
				let table_name = table_arr[key];
				// console.log(table_name);
				if(typeof cur_frm.fields_dict[table_name] !== 'undefined'){
					cur_frm.fields_dict[table_name].grid.update_docfield_property('component','read_only',1);
					cur_frm.fields_dict[table_name].grid.update_docfield_property('component','options',[""]);
					if(frm.doc.is_set > 0){							
						if(component.length > 0){
							cur_frm.fields_dict[table_name].grid.update_docfield_property('component','options',[""].concat(component));
							cur_frm.fields_dict[table_name].grid.update_docfield_property('component','read_only',0);
						}
					}
					cur_frm.refresh_field(table_name);
				}
			}
		}
	},
	
};


function loadMarkerView(frm, markerrow){
	showFilePreview(frm.get_field("marker_preview").$wrapper, markerrow && markerrow.marker);
}

// Show an attached file in a frame, or clear the preview when there is none.
function showFilePreview(wrapper, fileurl){
	wrapper.empty();
	if(fileurl){
		$('<iframe width="100%" height="600" style="border: 1px solid var(--border-color); border-radius: var(--border-radius);"></iframe>')
			.attr('src', fileurl)
			.appendTo(wrapper);
	}
}

function loadTechpack(frm, techpackrow){
	showFilePreview(frm.get_field("techpack_preview").$wrapper, techpackrow && techpackrow.techpack_file);
}
function calculateAverageSize(frm, cdt,cdn){
	let avgCons = 0;
	let avgCount = 0;
	let result = 0;
	frm.doc.size.forEach(function(allcons){
		if(allcons.size !== 'Average'){
			avgCons += allcons.consumption
			avgCount += 1;
		}
	});
	if(frm.doc.size[avgCount].size == 'Average'){
		result = avgCons / avgCount;
		frm.doc.size[avgCount].consumption = result;
	}
	cur_frm.refresh_field('size');
} 





function calculateMfcost(frm){
	let mf_cost = 0;
	frm.doc.manufacturing_cost.forEach(function(mc){
		mf_cost += mc.rate_our;
	});
	return mf_cost;
}

function setupTableJson(dataList, frm){
	if(typeof dataList != 'undefined' && dataList.length > 0){
		let costhead_fields = [
			'cost_head',
			'cost_percent',
			'cost_our',
			'cost_buyer',
			'is_bold'
		];

		let currency_val = frm.doc.currency;

		if(currency_val !== 'INR'){
			costhead_fields.push('currency_our');
			costhead_fields.push('currency_buyer');
		}

		let costhead_json = {}
		if(costhead_fields.length == dataList.length){
			for(let i = 0; i<costhead_fields.length;i++){
				if(['cost_head','cost_percent','is_bold'].indexOf(costhead_fields[i]) == -1)
					costhead_json[costhead_fields[i]] = isNaN(dataList[i]) ? 0 : frappe.format(dataList[i],{fieldtype:"Float",precision:2});
				else
					costhead_json[costhead_fields[i]] = dataList[i];
			}
			return costhead_json;
		}
		else{
			frappe.throw(__('Invalid data in calculation.'))			
		}

	}
}

function calculateTotalcost(frm){
	let cost = {
		'fb_cost_our_local':0,
		'fb_cost_our_import':0,
		'fb_cost_buyer_local':0,
		'fb_cost_buyer_import':0,
		'tr_cost_our_local':0,
		'tr_cost_our_import':0,
		'tr_cost_buyer_local':0,
		'tr_cost_buyer_import':0,
		'mf_cost_our':0,
		'mf_cost_buyer':0,
		'ot_cost_our':0,
		'ot_cost_buyer':0,
		'in_cost_our':0,
		'in_cost_buyer':0,
		'all_total_our':0,
		'all_total_buyer':0,
		'sales_price_buyer':0,
		'sales_price_our':0,
		'incentive_total':0,
	}
	let dataJson = [];

	var currency_val = frm.doc.currency;
	let all_total_our = 0;
	let all_total_buyer = 0;
	cost.sales_price_buyer = frm.doc.sales_price_target;
	cost.sales_price_our = frm.doc.sales_price_target;
	if(typeof frm.doc.fabric_table !== 'undefined' && frm.doc.fabric_table !== 'undefined'){
		frm.doc.fabric_table.forEach(function(cst){
			if(cst.fabric_type == "Import"){
				cost.fb_cost_our_import += flt(cst.per_piece_value);
				cost.fb_cost_buyer_import += flt(cst.per_piece_value_buyer);
			}
			else{
				cost.fb_cost_our_local += flt(cst.per_piece_value);
				cost.fb_cost_buyer_local += flt(cst.per_piece_value_buyer);
			}			
		});
		all_total_our += (cost.fb_cost_our_local + cost.fb_cost_our_import);
		all_total_buyer += (cost.fb_cost_buyer_local + cost.fb_cost_buyer_import);
		let post_local = ['Fabric Cost Local', 0, cost.fb_cost_our_local, cost.fb_cost_buyer_local, false];
		let post_import = ['Fabric Cost Import', 0, cost.fb_cost_our_import, cost.fb_cost_buyer_import, false];

		if(currency_val !== 'INR'){
			post_local.push((cost.fb_cost_our_local/frm.doc.exchange_rate));
			post_local.push((cost.fb_cost_buyer_local/frm.doc.exchange_rate));

			post_import.push((cost.fb_cost_our_import/frm.doc.exchange_rate));
			post_import.push((cost.fb_cost_buyer_import/frm.doc.exchange_rate));
		}

		dataJson.push(setupTableJson(post_local, frm));
		dataJson.push(setupTableJson(post_import, frm));
	}
	// console.log(dataJson);

	if(typeof frm.doc.trims_table !== 'undefined' && frm.doc.trims_table !== 'undefined'){
		frm.doc.trims_table.forEach(function(cst){
			if(cst.trims_type == "Import"){				
				cost.tr_cost_our_import += flt(cst.per_piece_value);
				cost.tr_cost_buyer_import += flt(cst.per_piece_value_buyer);
			}
			else{
				cost.tr_cost_our_local += flt(cst.per_piece_value);
				cost.tr_cost_buyer_local += flt(cst.per_piece_value_buyer);
			}			
		});
		all_total_our += (cost.tr_cost_our_local + cost.tr_cost_our_import);
		all_total_buyer += (cost.tr_cost_buyer_local + cost.tr_cost_buyer_import);

		let post_local = ['Trims Cost Local', 0, cost.tr_cost_our_local, cost.tr_cost_buyer_local, false];
		let post_import = ['Trims Cost Import', 0, cost.tr_cost_our_import, cost.tr_cost_buyer_import, false];

		if(currency_val !== 'INR'){
			post_local.push((cost.tr_cost_our_local/frm.doc.exchange_rate));
			post_local.push((cost.tr_cost_buyer_local/frm.doc.exchange_rate));

			post_import.push((cost.tr_cost_our_import/frm.doc.exchange_rate));
			post_import.push((cost.tr_cost_buyer_import/frm.doc.exchange_rate));
		}

		dataJson.push(setupTableJson(post_local, frm));
		dataJson.push(setupTableJson(post_import, frm));
	}

	if(typeof frm.doc.manufacturing_cost !== 'undefined' && frm.doc.manufacturing_cost !== 'undefined'){
		frm.doc.manufacturing_cost.forEach(function(cst){
			cost.mf_cost_our += flt(cst.amount_our);
			cost.mf_cost_buyer += flt(cst.amount_buyer);
		});
		all_total_our += cost.mf_cost_our;
		all_total_buyer += cost.mf_cost_buyer;

		let post_data = ['Manufacturing Cost', 0, cost.mf_cost_our, cost.mf_cost_buyer, false];
		
		if(currency_val !== 'INR'){
			post_data.push((cost.mf_cost_our/frm.doc.exchange_rate));
			post_data.push((cost.mf_cost_buyer/frm.doc.exchange_rate));
		}

		dataJson.push(setupTableJson(post_data, frm));
	}
	
	if(typeof frm.doc.other_cost !== 'undefined' && frm.doc.other_cost !== 'undefined'){
		frm.doc.other_cost.forEach(function(cst){
			cost.ot_cost_our += flt(cst.rate_our);
			cost.ot_cost_buyer += flt(cst.rate_buyer);
		});
		all_total_our += cost.ot_cost_our;
		all_total_buyer += cost.ot_cost_buyer;

		let post_data = ['Other Cost', 0, cost.ot_cost_our, cost.ot_cost_buyer, false];
		
		if(currency_val !== 'INR'){
			post_data.push((cost.ot_cost_our/frm.doc.exchange_rate));
			post_data.push((cost.ot_cost_buyer/frm.doc.exchange_rate));
		}

		dataJson.push(setupTableJson(post_data, frm));
	}

	if(dataJson.length > 0){
		cost.all_total_our = all_total_our;
		cost.all_total_buyer = all_total_buyer;
		// Total Cost
		let post_data = ['Total Cost(A)', 0, cost.all_total_our, cost.all_total_buyer, true];

		if(currency_val !== 'INR'){
			post_data.push((cost.all_total_our/frm.doc.exchange_rate));
			post_data.push((cost.all_total_buyer/frm.doc.exchange_rate));
		}

		dataJson.push(setupTableJson(post_data, frm));

		// Sales Proce Target
		let post_sales = ['Sales Price Target(B)', '-', cost.sales_price_our, cost.sales_price_buyer, true];

		if(currency_val !== 'INR'){
			post_sales.push((cost.sales_price_our/frm.doc.exchange_rate));
			post_sales.push((cost.sales_price_buyer/frm.doc.exchange_rate));
		}

		dataJson.push(setupTableJson(post_sales, frm));

		// Difference ( b-a)
		let diff_our = (cost.sales_price_our-cost.all_total_our);
		let diff_buyer = (cost.sales_price_buyer-cost.all_total_buyer);
		let post_diff = ['Difference(B-A)', '-', diff_our, diff_buyer, false];

		if(currency_val !== 'INR'){
			post_diff.push((diff_our/frm.doc.exchange_rate));
			post_diff.push((diff_buyer/frm.doc.exchange_rate));
		}
		dataJson.push(setupTableJson(post_diff, frm));
		
		// Incentive
		if(typeof frm.doc.incentive_cost !== 'undefined' && frm.doc.incentive_cost !== 'undefined'){
			frm.doc.incentive_cost.forEach(function(cst){
				cost.incentive_total += flt(cst.amount);
			});
			
		}

		let post_incent = ['Incentive(C)', '-', cost.incentive_total, cost.incentive_total, false];

		if(currency_val !== 'INR'){
			post_incent.push((cost.incentive_total/frm.doc.exchange_rate));
			post_incent.push((cost.incentive_total/frm.doc.exchange_rate));
		}
		dataJson.push(setupTableJson(post_incent, frm));
		
		// Difference with Incentive
		let incent_our = ((cost.sales_price_our-cost.all_total_our) + cost.incentive_total); // (cost.incentive_total-cost.all_total_our);
		let incent_buyer = (cost.incentive_total-cost.all_total_buyer);
		let post_incent_diff = ['Difference with Incentive((B-A)+C)', '-', incent_our, incent_buyer, false];

		if(currency_val !== 'INR'){
			post_incent_diff.push((incent_our/frm.doc.exchange_rate));
			post_incent_diff.push((incent_buyer/frm.doc.exchange_rate));
		}
		dataJson.push(setupTableJson(post_incent_diff, frm));
	}

	return dataJson;
	// return cost;
}

function  update_sales_price_target_dependencies(frm){
	// Update incentives
	frm.get_field("incentive_cost").grid.grid_rows.forEach(function(inc){
		inc.doc.amount = frm.doc.sales_price_target*inc.doc.percent/100;
		inc.refresh_field("amount");
	})

	
	//Update Commission 
	frm.get_field("other_cost").grid.grid_rows.forEach(function(oc){
		if(oc.doc.cost_head=="COMMISSION"){
			oc.doc.rate_our = frm.doc.sales_price_target*oc.doc.percent_our/100;
			oc.doc.rate_buyer = frm.doc.sales_price_target*oc.doc.percent_buyer/100;
			oc.refresh_field("rate_our");
			oc.refresh_field("rate_buyer");
		}	
	})

}
// frappe.ui.form.on('Manufacturing Cost', {
	
// });

function set_final_mf_rate(frm,cdt, cdn){
	let row = locals[cdt][cdn];
	let ro = 0;
	let rb = 0;
	// console.log(row);
	ro = row.rate_our;
	rb = row.rate_buyer;
	let is_smv = 0; // no smv selected in based on
	if(row.based_on=="SMV"){
		is_smv = 1; // smv selected in based on
		frm.get_field("smv_table").grid.grid_rows.forEach(function(st){
			// console.log(st.doc.process_name);
			// console.log(row.order_type);
			if(st.doc.process_name == row.order_type){
				is_smv = 2; // smv process compare and found
				ro = row.rate_our*st.doc.smv_cost;
				rb = row.rate_buyer*st.doc.smv_cost;
			}
		});

		if(is_smv == 1){
			frappe.throw("SMV price not set for "+row.order_type+". Please check and try again later.");
		}
		// ro = row.rate_our*frm.doc.style_smv_costing;
		// rb = row.rate_buyer*frm.doc.style_smv_costing;
	}
	let gst_amt_our = 0;
	let gst_amt_buyer = 0;
	if(row.process_area == 'External' && row.gst_percent > 0){
		gst_amt_our = (ro*row.gst_percent)/100;
		gst_amt_buyer = (rb*row.gst_percent)/100;
	}
	
	let final_rate_our = ro + ro*row.percent_extra/100;
	row.amount_our = (final_rate_our + gst_amt_our);
	let final_rate_buyer = rb + rb*row.percent_extra/100;
	row.amount_buyer = (final_rate_buyer + gst_amt_buyer);
	frm.refresh_field('manufacturing_cost');
}

function update_rate_our_oc(frm, cdt, cdn){
	let row = locals[cdt][cdn];
	if(row.cost_head=="COMMISSION"){
		row.rate_our = frm.doc.sales_price_target*row.percent_our/100;		
	}
	frm.refresh_field('other_cost');
}
function update_rate_buyer_oc(frm, cdt, cdn){
	let row = locals[cdt][cdn];
	if(row.cost_head=="COMMISSION"){
		row.rate_buyer = frm.doc.sales_price_target*row.percent_buyer/100;		
	}
	frm.refresh_field('other_cost');
}

function update_markup_table(frm){
	let markup = frm.doc.markup;
	let increment_by = frm.doc.increment_by;
	let buyer_price = 0;
	let cost_data = calculateTotalcost(frm);
	// console.log(cost_data);
	if(typeof cost_data !== 'undefined' && cost_data.length > 0){
		for(let datakey in cost_data){
			if(cost_data[datakey]['cost_head'] == 'Total Cost(A)'){
				buyer_price = cost_data[datakey]['cost_our']; // cost_buyer
				buyer_price = flt($(buyer_price).text());
			}
		}
	
	
	// console.log("buyer_price",parseFloat($(buyer_price).text().replace(',','')));
		frm.clear_table('markup_differences');
		let i =0;
		while(i<5){
			let percent_markup = buyer_price*markup/100;
			frm.add_child('markup_differences', {
				percent_markup:markup,
				rate_in_rupees:buyer_price+percent_markup,
				diff_in_rs: percent_markup
			});
			markup+=increment_by;
			i+=1;
		}
	}
	frm.refresh_field('markup_differences');
}





function setupTrimProcessRoute(frm){
	let trims = [];
	let readonly = 1;
	if(typeof frm.doc.trims_table !== 'undefined'){
		frm.clear_table('trims_process_route_table');
		frm.doc.trims_table.forEach(function(prs){
			if(prs.trims_type == 'Process'){
				readonly = 0;
				trims.push(prs.trim_name);
			}
		});
		frm.showTrimsProcessRoute(frm);
		frm.set_df_property('trims_for_process', 'options', [""].concat(trims));
		frm.set_df_property('trims_for_process', 'read_only', readonly);
	}
	frm.toggle_display('trims_process_route_details', readonly == 0);
	frm.refresh_field('trims_process_route_table');
}

function saveTrimProcessRoute(frm){
	if(typeof cur_frm.is_new() !== 'undefined'){
		frappe.throw("Please save the style master first.");
	}
	else if(typeof cur_frm.doc.trims_for_process ==  'undefined' || cur_frm.doc.trims_for_process == 'undefined' || cur_frm.doc.trims_for_process == ''){
		frappe.throw('Please select trims.');
	}
	else if(cur_frm.doc.trims_process_route_table.length <= 0){
		frappe.throw("Atleast one record must be added in Trims Process Route.");
	}
	else{
		frappe.call({
			method: "style_costing.style_costing.doctype.trims_process_route.trims_process_route.saveProcessRoute",
			args: {
				'stylemaster':cur_frm.doc.name,
				'trim_name':cur_frm.doc.trims_for_process,
				'process_route':cur_frm.doc.trims_process_route_table
			},
			callback: function(r) {
				frappe.msgprint("Saved successfully.")
			}
		});
	}
}

function saveProcessRoute(frm){
	if(typeof cur_frm.is_new() !== 'undefined'){
		frappe.throw("Please save the style master first.");
	}
	else if(typeof cur_frm.doc.fabric_for_process ==  'undefined' || cur_frm.doc.fabric_for_process == 'undefined' || cur_frm.doc.fabric_for_process == ''){
		frappe.throw('Please select fabric.');
	}
	else if(cur_frm.doc.process_route_table.length <= 0){
		frappe.throw("Atleast one record must be added in Process Route.");
	}
	else{
		frappe.call({
			method: "style_costing.style_costing.doctype.fabric_process_route.fabric_process_route.saveProcessRoute",
			args: {
				'stylemaster':cur_frm.doc.name,
				'fabric_name':cur_frm.doc.fabric_for_process,
				'process_route':cur_frm.doc.process_route_table
			},
			callback: function(r) {
				// if(r.message){
				frappe.msgprint("Saved successfully.")
				// }
			}
		});
	}
}

function hideTechpackEdit(frm){
	if(frm.fields_dict['techpack_table'].grid.grid_rows.length > 1){
		for(let i = 0; i < (cur_frm.fields_dict['techpack_table'].grid.grid_rows.length -1); i++){
			cur_frm.fields_dict['techpack_table'].grid.grid_rows[i].open_form_button.hide();
		}
	}
}


// The Lab Test tab holds one row for each fabric and trim on the style. A row
// keeps its chosen template for as long as its material stays on the style.
function syncLabTemplateRows(frm){
	const key = (item_type, code) => JSON.stringify([item_type, code]);
	const materials = new Map();
	[['Fabric', 'fabric_table', 'fabric_name'], ['Trims', 'trims_table', 'trim_name']].forEach(([item_type, table, field]) => {
		(frm.doc[table] || []).forEach((row) => {
			if(row[field]) materials.set(key(item_type, row[field]), {item_type: item_type, code: row[field]});
		});
	});

	const current = frm.doc.template_table || [];
	const kept = new Map();
	current.forEach((row) => {
		const k = key(row.item_type, row.code);
		// of two rows for one material, keep the one with a template chosen
		if(materials.has(k) && (!kept.has(k) || !kept.get(k).lab_testing_template)) kept.set(k, row);
	});
	const rows = current.filter((row) => kept.get(key(row.item_type, row.code)) === row);
	const added = [...materials.keys()].filter((k) => !kept.has(k));
	if(rows.length === current.length && !added.length) return;

	current.filter((row) => !rows.includes(row)).forEach((row) => {
		if(frm.lab_tests_shown === row.name) showLabTests(frm, null);
		frappe.model.clear_doc(row.doctype, row.name);
	});
	rows.forEach((row, i) => { row.idx = i + 1; });
	frm.doc.template_table = rows;
	added.forEach((k) => frm.add_child('template_table', materials.get(k)));
	frm.refresh_field('template_table');
}

// Lists the tests of the row's Lab Testing Template below the Lab Test table;
// without a row it clears the list.
function showLabTests(frm, row){
	const wrapper = frm.get_field('lab_tests_preview').$wrapper;
	wrapper.empty();
	frm.lab_tests_shown = row ? row.name : null;
	if(!row) return;

	frappe.db.get_doc('Lab Testing Template', row.lab_testing_template).then((template) => {
		// the list may have been closed or moved to another row meanwhile
		if(frm.lab_tests_shown !== row.name) return;
		const cell = (tag, value) => `<${tag}>${frappe.utils.escape_html(value || '')}</${tag}>`;
		const line = (tag, values) => `<tr>${values.map((value) => cell(tag, value)).join('')}</tr>`;
		const tests = template.lab_test_table || [];
		const body = tests.length
			? `<table class="table table-bordered">
					<thead>${line('th', [__('Lab Test'), __('Type'), __('Category')])}</thead>
					<tbody>${tests.map((t) => line('td', [t.lab_test, t.lab_testing_type, t.lab_testing_category])).join('')}</tbody>
				</table>`
			: `<p class="text-muted">${__('This template lists no tests.')}</p>`;
		wrapper.empty().append(`<h5>${frappe.utils.escape_html(`${row.code} — ${template.name}`)}</h5>${body}`);
	});
}