// Copyright (c) 2022, Sourabh and contributors
// For license information, please see license.txt

const BLANK_OPERATION = {
	lock_row: 0,
	smv: 0.0,
	ssv: 0.0,
	h_target_hr: 0.0,
	s_target_hr: 0.0,
	day_target: 0.0,
	grade_value: 0.0,
	no_of_machines: 0.0,
	allocated_manpower: 0.0,
	total_grade: 0.0,
	rate_per_piece: 0.0,
};

// the header, one empty operation and the total of a section being added
function new_section(name){
	return [
		{category: name, parent: name, lock_row: 1},
		{...BLANK_OPERATION, category: " ", parent: name},
		{...BLANK_OPERATION, category: "Total", parent: name, lock_row: 1},
	];
}

frappe.ui.form.on('Operation Bulletin', {

	validate: function(frm){
		frm.set_value(
			"operation_bulletin_data",
			JSON.stringify(frm.datatable.datamanager.data)
		);
		frm.set_value("removed_items", JSON.stringify(frm.removed_cat_array))
		if(frm.ob_order){
			frm.set_value("ob_order", JSON.stringify(frm.ob_order))
		}
		frm.set_value("exi_cat", JSON.stringify(frm.exi_cat))
		frm.set_value("row_values", JSON.stringify(frm.row_values))
	},
	update_table: function(frm){
		// the rows of each section as they are on screen, in their order
		const blocks = new Map();
		frm.datatable.datamanager.data.forEach((row) => {
			if(!blocks.has(row.parent)) blocks.set(row.parent, []);
			blocks.get(row.parent).push(row);
		});
		frappe.db.get_list('Production Category', {fields: ['name'], order_by: 'creation asc', limit: 500}).then((res) => {
			const names = [...blocks.keys(), ...res.map((r) => r.name).filter((name) => !blocks.has(name))];
			const sections = names.map((label, idx) => ({idx: idx, label: label, default: blocks.has(label) ? 1 : 0}));
			frm.rand_id = Math.floor(Math.random() * 1000000000 + 1);
			const dialog = new frappe.ui.Dialog({
				title: __('Update Table'),
				fields: [{
					fieldname: 'ob_cat',
					fieldtype: 'HTML',
					options: frappe.render_template('operation_bulletin', {data: sections, rand_id: frm.rand_id}),
				}],
				primary_action_label: __('Apply'),
				primary_action() {
					frm.update_html_tbl(); // read the ticks and the order from the dialog
					const chosen = frm.temp_html_tab.filter((s) => s.check_value == 1).map((s) => s.operation);
					if(!chosen.length){
						frappe.msgprint(__('Keep at least one section.'));
						return;
					}
					const rows = [];
					chosen.forEach((name) => rows.push(...(blocks.get(name) || new_section(name))));
					frm.record = false;
					frm.exi_cat = chosen;
					frm.removed_cat_array = frm.temp_html_tab.filter((s) => s.check_value != 1).map((s) => s.operation);
					frm.removed_cat_array.forEach((name) => { frm.row_values[name] = []; });
					frm.ob_order = frm.temp_html_tab.map((s) => ({
						fieldtype: 'Check',
						fieldname: s.operation.toLowerCase().replace(" ", "_"),
						label: s.operation,
						default: s.check_value,
					}));
					frm.load_datatable(rows);
					frm.dirty();
					dialog.hide();
				}
			});
			dialog.show();
		});
	},
	onload: function (frm) {
		frm.data_table_fields = []
		frm.ob_order = []
		frm.row_values = {}
		frm.record = true
		if(frm.doc.exi_cat){
			frm.exi_cat =  JSON.parse(frm.doc.exi_cat)
		}else{
			frm.exi_cat = []
		}
		frm.get_ob_details = function(tbl_data){
			if(frm.record){
				frm.ob_order = []
				tbl_data.forEach((row)=>{
					if(row.lock_row == 1 && row.category == "Total"){
						frm.ob_order.push({
							default: 1,
							fieldname: row.parent.toLowerCase().replace(" ", "_"),
							fieldtype: "Check",
							label: row.parent
						})
						frm.exi_cat.push(row.parent)
					}
				})
			}
		}
		frm.update_html_tbl = function(idx_ = false){
			frm.temp_html_tab = []
			frm.tes_dic = {}
			var myTab = document.getElementById('ob_table_'+frm.rand_id).rows
			var grid = document.getElementById('ob_table_'+frm.rand_id);
			var checkBoxes = grid.getElementsByTagName("INPUT");
			frm.removed_cat_array = []
			for(var i=0; i<myTab.length; i++){

				var ob_operation = document.getElementById('ob_table_'+frm.rand_id).rows[i].textContent.trim()
				frm.tes_dic[ob_operation] = checkBoxes[i].checked ? 1:0
				frm.temp_html_tab.push({
					"operation": ob_operation,
					"check_value": checkBoxes[i].checked ? 1:0,
					"idx_" : idx_
				})
				if(!checkBoxes[i].checked){
					frm.removed_cat_array.push(ob_operation)
				}	
			}
		}
		var row
		frm.start = function (){  
			row = event.target; 
		  }
		frm.dragover = function (){
			var e = event;
			e.preventDefault(); 
			let children= Array.from(e.target.parentNode.parentNode.children);
			if(children.indexOf(e.target.parentNode)>children.indexOf(row))
			  e.target.parentNode.after(row);
			else
			  e.target.parentNode.before(row);
			frm.update_html_tbl(true)
		}
		let sidebar_toggle = $('.page-head').find('.sidebar-toggle-btn');
		sidebar_toggle.click(()=>{
			frm.datatable.refresh(frm.datatable.datamanager.data);
		})
		frm.removed_cat_array = []
		frm.avl_cat = []

		frm.calculate_total = function(rowData, rowIndex, cat){
			frm.row_values[cat] = []
			var smv_total = 0.0;
			var ssv_total = 0.0;
			var h_target_hr_total = 0.0;
			var s_target_hr_total = 0.0;
			var day_target_total = 0.0;
			var grade_value_total = 0.0;
			var no_of_machines_total = 0.0;
			var allocated_manpower_total = 0.0;
			var total_grade_total = 0.0;
			var rate_per_piece_total = 0;
			while(true){
				if(rowData[rowIndex - 1].lock_row && rowData[rowIndex - 1].lock_row == 1){
					break;
				}
				rowIndex = rowIndex -1
			}
			for (var i =rowIndex; i<rowData.length; i++){
				if(rowData[i].lock_row == 0 && rowData[i].category !== "Total"){
					frm.row_values[rowData[i].parent].push(
						[
							rowData[i].category, rowData[i].workstation_type, rowData[i].smv, rowData[i].ssv, rowData[i].h_target_hr, rowData[i].s_target_hr, 
							rowData[i].day_target, rowData[i].grade_value, rowData[i].no_of_machines, rowData[i].allocated_manpower, rowData[i].total_grade, 
							rowData[i].rate_per_piece
						]
						)
				}
				if(rowData[i].category == "Total"){
					var temp_smv = rowData[i].smv
					var temp_manpower = rowData[i].allocated_manpower
					var temp_h_target_hr = rowData[i].h_target_hr
					var temp_s_target_hr = rowData[i].s_target_hr
					var temp_total_rate = rowData[i].rate_per_piece

					rowData[i].smv = smv_total.toPrecision(2);
					rowData[i].ssv = ssv_total;;
					rowData[i].h_target_hr = h_target_hr_total;
					rowData[i].s_target_hr = s_target_hr_total;
					rowData[i].day_target = day_target_total;
					rowData[i].grade_value = grade_value_total;
					rowData[i].no_of_machines = no_of_machines_total;
					rowData[i].allocated_manpower = allocated_manpower_total;
					rowData[i].total_grade = total_grade_total;
					rowData[i].rate_per_piece = rate_per_piece_total.toPrecision(2);

					if(rowData[i].allocated_manpower > 0){
						if(rowData[i].no_of_machines > rowData[i].allocated_manpower){
							rowData[i-1].allocated_manpower = 0
							rowData[i].allocated_manpower = 0
							frm.datatable.refresh(frm.datatable.datamanager.data);
							frappe.throw(" Total number of machines should not exceed total number of allocated manpower")
						}
					}
					frm.row_values[rowData[i].parent].push(
						[
							rowData[i].category, rowData[i].workstation_type, rowData[i].smv, rowData[i].ssv, rowData[i].h_target_hr, rowData[i].s_target_hr, 
							rowData[i].day_target, rowData[i].grade_value, rowData[i].no_of_machines, rowData[i].allocated_manpower, rowData[i].total_grade, 
							rowData[i].rate_per_piece
						]
						)
					
					frm.doc.gmt_smv = ((frm.doc.gmt_smv - temp_smv) + parseFloat(rowData[i].smv))
					frm.doc.total_manpower =  parseFloat(rowData[i].allocated_manpower)
					frm.doc.h_target__hour = ((frm.doc.h_target__hour - temp_h_target_hr) + parseFloat(rowData[i].h_target_hr))
					frm.doc.s_target__hour = ((frm.doc.s_target__hour - temp_s_target_hr) + parseFloat(rowData[i].s_target_hr))
					frm.doc.total_rate = ((frm.doc.total_rate - temp_total_rate) + parseFloat(rowData[i].rate_per_piece))

					frm.refresh_field("gmt_smv")
					frm.refresh_field("total_manpower")
					frm.refresh_field("h_target__hour")
					frm.refresh_field("s_target__hour")
					frm.refresh_field("total_rate")
					break
				}
				smv_total = smv_total + parseFloat(rowData[i].smv)
				ssv_total = ssv_total + parseFloat(rowData[i].ssv)
				h_target_hr_total = h_target_hr_total + parseFloat(rowData[i].h_target_hr)
				s_target_hr_total = s_target_hr_total + parseFloat(rowData[i].s_target_hr)
				day_target_total = day_target_total + parseFloat(rowData[i].day_target)
				grade_value_total = grade_value_total + parseFloat(rowData[i].grade_value)
				no_of_machines_total = no_of_machines_total + parseFloat(rowData[i].no_of_machines)
				allocated_manpower_total = allocated_manpower_total + parseFloat(rowData[i].allocated_manpower)
				total_grade_total = total_grade_total + parseFloat(rowData[i].total_grade)
				rate_per_piece_total = rate_per_piece_total + parseFloat(rowData[i].rate_per_piece)
				
			}
			frm.datatable.refresh(frm.datatable.datamanager.data);
		}
		frm.lock_category_rows = function(tbl_data){
			var idx = 0
			frm.doc.gmt_smv = 0
			frm.doc.total_manpower = 0
			frm.doc.h_target__hour = 0
			frm.doc.s_target__hour = 0
			frm.doc.total_rate = 0
			tbl_data.forEach((row, index) => {
				if(row.lock_row == 1 || row.category == "Total"){
					if(row.category !== "Total"){
						row.row_idx = index
					}
					if(row.category == "Total"){
						frm.doc.gmt_smv += parseFloat(row.smv)
						frm.doc.total_manpower += parseFloat(row.allocated_manpower)
						frm.doc.h_target__hour += parseFloat(row.h_target_hr)
						frm.doc.s_target__hour += parseFloat(row.s_target_hr)
						frm.doc.total_rate += parseFloat(row.rate_per_piece)
					}
					let row_classes = frm.datatable
					.getRows()
					.filter((row) => frm.check_row_closed(row))
					.map((row) => row.meta.rowIndex)
					.map((i) => `.dt-row-${index} .dt-cell`)
					.join(",");
					frm.datatable.style.setStyle(row_classes, {
						pointerEvents: "none",
						backgroundColor: frappe.ui.color.get_color_shade("#e9e9e9", "extra-light"),
						color:frappe.ui.color.get_color_shade("Black", "extra-light"),
						bold: true,
						fontSize: "12px",
						fontWeight: "bold"
					});
				}else{
					let row_classes = frm.datatable
					.getRows()
					.filter((row) => frm.check_row_closed(row))
					.map((row) => row.meta.rowIndex)
					.map((i) => `.dt-row-${index} .dt-cell`)
					.join(",");
					frm.datatable.style.setStyle(row_classes, {
						pointerEvents: "auto",
						backgroundColor: frappe.ui.color.get_color_shade(null),
						color:frappe.ui.color.get_color_shade(null, "extra-light"),
						bold: false,
						fontSize: "12px",
						fontWeight: "normal"
					});
					idx ++
					row.idx = idx
				}
			})
			$(`.${frm.datatable.style.scopeClass} .dt-scrollable`).css(
				"max-height",
				"none"
			  );
			  frm.fields_dict.operation_bulletin_table.$wrapper.find(".dt-scrollable").css("overflow", "")
			frm.datatable.refresh(frm.datatable.datamanager.data);
			frm.refresh_field("gmt_smv")
			frm.refresh_field("total_manpower")
			frm.refresh_field("h_target__hour")
			frm.refresh_field("s_target__hour")
			frm.refresh_field("total_rate")
		}
		frm.unlock_rows = function(tbl_data){
			tbl_data.forEach((row, index) => {
				let row_classes = frm.datatable
				.getRows()
				.filter((row) => frm.check_row_closed(row))
				.map((row) => row.meta.rowIndex)
				.map((i) => `.dt-row-${index} .dt-cell`)
				.join(",");
				frm.datatable.style.setStyle(row_classes, {
					pointerEvents: "auto",
					backgroundColor: frappe.ui.color.get_color_shade(null),
				});				
			})
			frm.fields_dict.operation_bulletin_table.$wrapper.find(".dt-scrollable").css("overflow", "")
			frm.datatable.refresh(frm.datatable.datamanager.data);
		}
		frm.check_row_closed = function (row) {
			let current_row = frm.datatable.datamanager.getData(row.meta.rowIndex);
			if (current_row.qty == current_row.received_qty) {
			  return true;
			} else {
			  return false;
			}
		  };
		frm.load_datatable = function (data, attempt) {
		  frm.$child_wrapper = frm.fields_dict.operation_bulletin_table.$wrapper;
		  // The table sizes itself from its container when it is drawn. A saved
		  // bulletin reaches here while the form is still hidden, the container
		  // measures zero, and no row is ever drawn - so wait until it shows.
		  attempt = attempt || 0;
		  if (!frm.$child_wrapper.is(":visible") && attempt < 50) {
			setTimeout(function () { frm.load_datatable(data, attempt + 1); }, 100);
			return;
		  }
		  frm.$child_wrapper.empty();
		  let random_id = Math.floor(Math.random() * 1000000000 + 1);
		  let $datatable_wrapper = $(
			`<div class="datatable-wrapper" id="${random_id}">`
		  );
		  frm.$child_wrapper.append($datatable_wrapper);
		  frm.datatable = new frappe.DataTable($datatable_wrapper.get(0), {
			columns: frm.make_columns(),
			data: data,
			getEditor: frm.get_editing_object.bind(frm),
			cellHeight: 35,
			width: "auto",
			layout: 'fixed', // fixed, fluid, ratio
			// inlineFilters: true,
			serialNoColumn: false,
			// checkboxColumn: true,
			noDataMessage: __("No Data"),
			disableReorderColumn: true,
			dynamicRowHeight: false,
			freezeMessage: 'updating...',
		});
		  frm.set_action_buttons(frm.datatable.datamanager.getRows());
		  frm.set_listeners();
		  frm.lock_category_rows(frm.datatable.datamanager.data)
		  if(frm.doc.__islocal){
			frm.get_ob_details(frm.datatable.datamanager.data)
			
		  }
		  frm.fields_dict.operation_bulletin_table.$wrapper.find(".dt-scrollable").css("overflow", "")
		};
		frm.set_listeners = function () {
		  $(`.${frm.datatable.style.scopeClass} .dt-scrollable`).on("click", `.act-btn`, function () {
			const row_id = parseInt($(this).attr("data-name"));
			const current_row = frm.datatable.datamanager.getData(row_id);
			const data = frm.datatable.datamanager.data;
			const redraw = () => {
				frm.datatable.refresh(data);
				frm.set_action_buttons(frm.datatable.datamanager.getRows());
				frm.dirty();
			};

			if ($(this).attr("data-btn-type") == "add-row") {
				// below the section's last operation, above its Total
				let at = row_id + 1;
				while (at < data.length && data[at].parent === current_row.parent && data[at].category !== "Total") at++;
				data.splice(at, 0, {...BLANK_OPERATION, parent: current_row.parent});
				redraw();
				frm.lock_category_rows(frm.datatable.datamanager.data);
			} else {
				frappe.confirm(__("Delete this operation?"), () => {
					data.splice(row_id, 1);
					redraw();
					try {
						frm.calculate_total(frm.datatable.datamanager.data, row_id, current_row.parent);
					} finally {
						frm.lock_category_rows(frm.datatable.datamanager.data);
					}
				});
			}
			return true;
		  });
		};
		// A section header adds operations, an operation can be deleted, and a
		// Total row has no button.
		frm.set_action_buttons = function (rows) {
		  rows.forEach((row) => {
			const row_data = frm.datatable.datamanager.getData(row.meta.rowIndex);
			const button = (type, label) => `<button type="button" class="btn btn-default btn-xs act-btn"
				data-name="${row.meta.rowIndex}" data-btn-type="${type}">${label}</button>`;
			if (row_data.category === "Total") {
				row_data.temp_button = "";
			} else if (row_data.lock_row == 1) {
				row_data.temp_button = button("add-row", __("+ Add Operation"));
			} else {
				row_data.temp_button = button("delete", __("Delete"));
			}
		  });
		  frm.datatable.refresh(frm.datatable.datamanager.data);
		};
		frm.datatable_columns = [
			{
			fieldname: "idx",
			label: "No.",
			fieldtype: "Int",
			editable: false,
			bold:1,
			align: 'center'
			},
			{
			fieldname: "category",
			label: "Operation",
			fieldtype: "Link",
			options: "Operation",
			editable: true,
			bold:1,
			align: 'left',
			width: 150,
			},
		  {
			fieldname: "workstation_type",
			label: "Workstation Type",
			fieldtype: "Link",
			options: "Workstation Type",
			editable: true,
			align: 'left',
			width: 150,
		  },
		  {
			fieldname: "ssv",
			label: "SSV (Sec)",
			fieldtype: "Float",
			default:0.0,
			precision:3,
			editable: true,
			align: 'center',
		  },
		  {
			fieldname: "smv",
			label: "SMV (Min)",
			fieldtype: "Float",
			precision:3,
			editable: false,
			align: 'center',
		  },
		  
		  {
			fieldname: "h_target_hr",
			label: "100% Target/Hr",
			fieldtype: "Float",
			precision:3,
			default:0,
			editable: false,
			align: 'center',
		  },
		  {
			fieldname: "s_target_hr",
			label: "70% Target/Hr",
			fieldtype: "Int",
			default:0,
			editable: false,
			align: 'center',
		  },
		  {
			fieldname: "day_target",
			label: "Day Target(8Hrs)",
			fieldtype: "Int",
			default:0,
			editable: false,
			align: 'center',
		  },
		  {
			fieldname: "oper_grade",
			label: "Operator Grade",
			fieldtype: "Data",
			editable: true,
			align: 'left',
		  },
		  {
			fieldname: "grade_value",
			label: "Ind'l Grade Value(in INR)",
			fieldtype: "Float",
			default:0.0,
			editable: true,
			align: 'center',
		  },
		  {
			fieldname: "no_of_machines",
			label: "No of Machines",
			fieldtype: "Int",
			default:0,
			editable: true,
			align: 'center',
		  },
		  {
			fieldname: "allocated_manpower",
			label: "Allocated Manpower",
			fieldtype: "Float",
			default:0,
			editable: true,
			align: 'center',
		  },
		  {
			fieldname: "total_grade",
			label: "Total Grade Value(in INR)",
			fieldtype: "Float",
			default:0.0,
			editable: false,
			align: 'center',
		  },
		  {
			fieldname: "rate_per_piece",
			label: "Rate per Piece",
			fieldtype: "Float",
			default:0,
			precision:2,
			editable: false,
			align: 'center',
		  },
		];
		frm.make_columns = function () {
		  let columns = [];
		  columns.push({
			id: "temp_button",
			name: __("Actions"),
			editable: false,
			sortable: false,
			focusable: false,
			dropdown: false,
			align: "center",
			width: 165,
		  })
		  frm.datatable_columns.forEach((column) => {
			columns.push({
			  id: column.fieldname,
			  name: column.label,
			  dropdown: false,
			  align: column.align,
			  width: column.width,
			  docfield: column,
			  editable: column.editable,
			  overflow:null,
			  precision: column.precision,
			  focusable: column.fieldtype=='HTML' ? false : true
			});
		  });
		  return columns;
		};
		frm.render_editing_input = function (colIndex, value, parent) {
		  const col = frm.datatable.getColumn(colIndex);
		  let control = null;
	
		  if (col.docfield.fieldtype === "Text Editor") {
			const d = new frappe.ui.Dialog({
			  title: __("Edit {0}", [col.docfield.label]),
			  fields: [col.docfield],
			  primary_action: () => {
				frm.datatable.cellmanager.submitEditing();
				frm.datatable.cellmanager.deactivateEditing();
				d.hide();
			  },
			});
			d.show();
			control = d.fields_dict[col.docfield.fieldname];
		  } else {
			// make control
			control = frappe.ui.form.make_control({
			  df: col.docfield,
			  parent: parent,
			  render_input: true,
			});
			control.set_value(value);
			control.toggle_label(false);
			control.toggle_description(false);
		  }
	
		  return control;
		};
		frm.get_editing_object = function (colIndex, rowIndex, value, parent) {
		  const control = frm.render_editing_input(colIndex, value, parent);
		  if (!control) return false;
	
		  control.df.change = () => control.set_focus();
	
		  return {
			initValue: (value) => {
			  // ready to type as soon as the cell opens
			  setTimeout(() => control.$input && control.$input.trigger("focus"), 50);
			  return control.set_value(value);
			},
			setValue: (value) => {
			  const cell = frm.datatable.getCell(colIndex, rowIndex);
			  if (value != cell.content) {
				let row_data = frm.datatable.datamanager.getData(rowIndex);
				row_data[cell.column.id] = value;
				row_data.is_edited = 1;
				row_data.is_splited = 0;
				if (row_data.ssv){
					row_data.h_target_hr = Math.floor( Math.round (3600 / row_data.ssv));
					row_data.smv = (row_data.ssv / 60).toPrecision(2)
					
					row_data.s_target_hr = Math.floor(  Math.round(row_data.h_target_hr * 0.75));
					row_data.day_target = Math.floor(  Math.round(row_data.s_target_hr * 8));
				}
				if (row_data.grade_value && row_data.allocated_manpower){
					row_data.total_grade = Math.floor( Math.round(row_data.grade_value * row_data.allocated_manpower));
				}
				if(row_data.s_target_hr && row_data.grade_value){
					row_data.rate_per_piece = (row_data.s_target_hr / row_data.grade_value).toPrecision(2);
					frm.datatable.refresh(frm.datatable.datamanager.data);
				}
				
				var cat = frm.datatable.datamanager.data[rowIndex].parent
				
				
				frm.calculate_total(frm.datatable.datamanager.data, rowIndex, cat)
				// frm.store_row_value(frm.datatable.datamanager.data)
			  }
			  frm.datatable.refresh(frm.datatable.datamanager.data);
			  frm.dirty();
			  frm.fields_dict.operation_bulletin_table.$wrapper.find(".dt-scrollable").css("overflow", "")
			  return control.set_value(value);
			},
			getValue: () => {
			  return control.get_value();
			},
		  };
		};
	  },
	  refresh: function (frm) {
		// A bulletin saved before any Production Category existed holds an
		// empty table; build it afresh rather than showing nothing.
		let saved_rows = frm.doc.operation_bulletin_data ? JSON.parse(frm.doc.operation_bulletin_data) : [];
		if (saved_rows.length) {
			frm.record = false
		  frm.load_datatable(saved_rows);
		}
		else{
			get_operation_details(frm)
		}
		if(frm.doc.ob_order){
			frm.ob_order =  JSON.parse(frm.doc.ob_order)
		}
		if(frm.doc.row_values){
			frm.row_values = JSON.parse(frm.doc.row_values)
		}
	  },
  });
  
  function get_operation_details(frm){
		  frappe.call({
			  doc: frm.doc,
			  method: "load_category",
			  callback: function (r) {
				  // the table is one block of rows per Production Category, each
				  // adding its own operations - so with no categories there is
				  // nothing to add a row to
				  if (r.message && r.message.length){
					frm.load_datatable(r.message)
				  }
				  else{
					  frm.load_datatable([])
					  frm.set_intro(__("This table is built from your Production Categories (for example Cutting, Sewing, Finishing) and there are none yet. {0}, then reload this page.", ['<a href="/desk/production-category/new">' + __("Add a Production Category") + '</a>']), "orange");
				  }
			  },
		  })
	  
  };
  

	
