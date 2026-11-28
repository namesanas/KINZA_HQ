-- v_production_jobs was created with j.* before design_version_id existed; a
-- view's column list is fixed at creation, so recreate it to include the new
-- column plus the design it belongs to.
drop view if exists public.v_production_jobs;
create view public.v_production_jobs with (security_invoker = true) as
select j.*, si.sku as output_sku, si.name as output_name, s.name as vendor_name, f.full_name as owner_name, l.name as wip_location_name,
       dv.design_id, dv.version_no as design_version_no, d.code as design_code, d.title as design_title,
       (select coalesce(sum(amount_paise), 0) from public.production_costs c where c.job_id = j.id) as extra_costs_paise,
       (select coalesce(sum(issued_value_paise), 0) from public.production_inputs i where i.job_id = j.id) as materials_value_paise,
       (select jsonb_agg(jsonb_build_object('stock_item_id', i.stock_item_id, 'sku', it.sku, 'issued', i.issued_qty, 'returned', i.returned_qty, 'consumed', i.consumed_qty))
        from public.production_inputs i join public.stock_items it on it.id = i.stock_item_id where i.job_id = j.id) as inputs
from public.production_jobs j
join public.stock_items si on si.id = j.output_item_id
join public.stock_locations l on l.id = j.wip_location_id
left join public.suppliers s on s.id = j.vendor_supplier_id
left join public.founders f on f.id = j.owner_founder_id
left join public.design_versions dv on dv.id = j.design_version_id
left join public.designs d on d.id = dv.design_id;

grant select on public.v_production_jobs to authenticated;
