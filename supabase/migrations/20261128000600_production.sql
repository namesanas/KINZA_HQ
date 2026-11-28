-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0600 · Printing / production (minimum flow for first sales)
-- issue: blanks move stock → WIP (Dr WIP / Cr Inventory)
-- costs: printing charges add to WIP (Dr WIP / Cr cash or supplier payable)
-- complete: QC'd good units enter finished stock; rejects go to quarantine;
--           unused blanks return to stock. Cost allocation follows
--           business_settings.production_wastage_policy:
--             absorb  → good units carry the full job cost
--             expense → rejects' share is expensed as wastage
-- Output can never exceed reconciled blank inputs without an explanation.
-- ════════════════════════════════════════════════════════════════════════════

create table public.production_jobs (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  ref              text not null,
  title            text not null check (length(trim(title)) > 0),
  design_ref       text not null default '',
  output_item_id   uuid not null,                 -- finished stock item (product variant)
  vendor_supplier_id uuid,
  method           text not null default 'dtf' check (method in ('screen','dtf','dtg','embroidery','heat_transfer','other')),
  owner_founder_id uuid,
  wip_location_id  uuid not null,                 -- where blanks sit while printing (studio or vendor)
  planned_qty      int not null check (planned_qty > 0),
  status           text not null default 'draft' check (status in ('draft','materials_issued','qc','completed','cancelled')),
  good_qty         int,
  rejected_qty     int,
  qc_checklist     jsonb not null default '{}'::jsonb,
  notes            text not null default '',
  completion_note  text not null default '',
  created_by       uuid,
  created_at       timestamptz not null default now(),
  completed_at     timestamptz,
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, output_item_id) references public.stock_items(business_id, id),
  foreign key (business_id, vendor_supplier_id) references public.suppliers(business_id, id),
  foreign key (business_id, owner_founder_id) references public.founders(business_id, id),
  foreign key (business_id, wip_location_id) references public.stock_locations(business_id, id)
);

create table public.production_inputs (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null,
  job_id          uuid not null,
  stock_item_id   uuid not null,
  issued_qty      int not null default 0 check (issued_qty >= 0),
  issued_value_paise bigint not null default 0 check (issued_value_paise >= 0),
  returned_qty    int not null default 0 check (returned_qty >= 0),
  consumed_qty    int not null default 0 check (consumed_qty >= 0),
  unique (job_id, stock_item_id),
  check (returned_qty + consumed_qty <= issued_qty),
  foreign key (business_id, job_id) references public.production_jobs(business_id, id),
  foreign key (business_id, stock_item_id) references public.stock_items(business_id, id)
);

create table public.production_costs (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null,
  job_id          uuid not null,
  description     text not null,
  amount_paise    bigint not null check (amount_paise > 0),
  journal_entry_id uuid not null,
  bill_id         uuid,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  foreign key (business_id, job_id) references public.production_jobs(business_id, id)
);

alter table public.production_jobs   enable row level security;
alter table public.production_inputs enable row level security;
alter table public.production_costs  enable row level security;
create policy read_jobs   on public.production_jobs   for select to authenticated using (app.is_member(business_id));
create policy read_inputs on public.production_inputs for select to authenticated using (app.is_member(business_id));
create policy read_pcosts on public.production_costs  for select to authenticated using (app.is_member(business_id));

create function app.lock_job(p_business uuid, p_job uuid) returns public.production_jobs
language plpgsql security definer set search_path = public, pg_temp as $$
declare j public.production_jobs;
begin
  select * into j from public.production_jobs where business_id = p_business and id = p_job for update;
  if not found then raise exception 'not_found' using detail = 'Production job not found.'; end if;
  return j;
end $$;

-- p: {title, output_item_id, planned_qty, method, vendor_supplier_id?, owner_founder_id?, wip_location_id?, design_ref?, notes?}
create function public.create_production_job(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_ref text; i public.stock_items;
begin
  perform app.require(p_business, 'operations');
  i := app.check_item(p_business, (p->>'output_item_id')::uuid);
  if i.kind <> 'finished' then raise exception 'invalid_input' using detail = 'The output must be a finished product variant.'; end if;
  v_ref := app.next_ref(p_business, 'production', 'PJ-', 4);
  insert into public.production_jobs (business_id, ref, title, design_ref, output_item_id, vendor_supplier_id, method, owner_founder_id,
                                      wip_location_id, planned_qty, notes, created_by)
  values (p_business, v_ref, trim(p->>'title'), coalesce(p->>'design_ref', ''), i.id, nullif(p->>'vendor_supplier_id', '')::uuid,
          coalesce(nullif(p->>'method', ''), 'dtf'), nullif(p->>'owner_founder_id', '')::uuid,
          coalesce(nullif(p->>'wip_location_id', '')::uuid, app.default_location(p_business)), (p->>'planned_qty')::int,
          coalesce(p->>'notes', ''), auth.uid())
  returning id into v;
  perform app.audit(p_business, 'production.create', 'production_job', v::text, jsonb_build_object('ref', v_ref, 'output', i.sku));
  return v;
end $$;

-- Issue materials. p: {items:[{stock_item_id, qty}], from_location_id?}
create function public.issue_production(p_business uuid, p_job uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  j public.production_jobs;
  v_from uuid := coalesce(nullif(p->>'from_location_id', '')::uuid, app.default_location(p_business));
  l jsonb;
  i public.stock_items;
  v_val bigint;
  v_total bigint := 0;
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'issue_production', p_idempotency_key, jsonb_build_object('j', p_job, 'p', p));
  if v_prev is not null then return v_prev; end if;
  j := app.lock_job(p_business, p_job);
  if j.status not in ('draft','materials_issued') then raise exception 'invalid_state' using detail = format('Job is %s.', j.status); end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'invalid_input' using detail = 'Choose materials to issue.'; end if;

  for l in select * from jsonb_array_elements(p->'items') order by value->>'stock_item_id' loop
    i := app.check_item(p_business, (l->>'stock_item_id')::uuid);
    if i.kind = 'finished' then raise exception 'invalid_input' using detail = 'Issue blanks or packaging, not finished goods.'; end if;
    if coalesce((l->>'qty')::int, 0) <= 0 then raise exception 'invalid_quantity'; end if;
    v_val := app.apply_movement(p_business, i.id, v_from, 'stock', -(l->>'qty')::int, 'production_issue', 'production_job', j.id::text, 'Issued to ' || j.ref);
    perform app.apply_movement(p_business, i.id, j.wip_location_id, 'wip', (l->>'qty')::int, 'production_issue', 'production_job', j.id::text, 'WIP ' || j.ref, v_val);
    insert into public.production_inputs (business_id, job_id, stock_item_id, issued_qty, issued_value_paise)
    values (p_business, j.id, i.id, (l->>'qty')::int, v_val)
    on conflict (job_id, stock_item_id) do update
      set issued_qty = production_inputs.issued_qty + excluded.issued_qty,
          issued_value_paise = production_inputs.issued_value_paise + excluded.issued_value_paise;
    v_total := v_total + v_val;
  end loop;

  if v_total > 0 then
    perform app.post_journal(p_business, current_date, 'Materials issued ' || j.ref, 'production_job', j.id::text,
                             app.dr_cr(app.account(p_business, 'wip'), app.account(p_business, 'inventory'), v_total, 'To printing'));
  end if;
  update public.production_jobs set status = 'materials_issued' where id = j.id;
  perform app.audit(p_business, 'production.issue', 'production_job', j.id::text, jsonb_build_object('ref', j.ref, 'value_paise', v_total));
  return app.idem_finish(p_business, 'issue_production', p_idempotency_key, jsonb_build_object('value_paise', v_total));
end $$;

-- Printing / labour / consumables cost for a job.
-- p: {description, amount_paise, paid_from_account_id? | supplier_id? (creates a bill), proposal_id?}
create function public.add_production_cost(p_business uuid, p_job uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  j public.production_jobs;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_credit uuid;
  v_entry uuid;
  v_bill uuid;
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'add_production_cost', p_idempotency_key, jsonb_build_object('j', p_job, 'p', p));
  if v_prev is not null then return v_prev; end if;
  j := app.lock_job(p_business, p_job);
  if j.status in ('completed','cancelled') then raise exception 'invalid_state' using detail = 'The job is closed.'; end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'invalid_amount'; end if;
  perform app.check_spending(p_business, v_amount, nullif(p->>'proposal_id', '')::uuid, 'production_cost', p_idempotency_key);
  if nullif(p->>'paid_from_account_id', '') is not null then
    perform app.check_account(p_business, (p->>'paid_from_account_id')::uuid, true);
    v_credit := (p->>'paid_from_account_id')::uuid;
  elsif nullif(p->>'supplier_id', '') is not null then
    v_credit := app.account(p_business, 'payables');
  else
    raise exception 'invalid_input' using detail = 'Say how it was paid: a money account or a supplier bill.';
  end if;
  v_entry := app.post_journal(p_business, current_date, coalesce(nullif(p->>'description', ''), 'Printing') || ' · ' || j.ref, 'production_job', j.id::text,
                              app.dr_cr(app.account(p_business, 'wip'), v_credit, v_amount, 'Production cost'));
  if nullif(p->>'supplier_id', '') is not null then
    insert into public.supplier_bills (business_id, ref, supplier_id, source_type, source_id, bill_date, amount_paise, journal_entry_id)
    values (p_business, app.next_ref(p_business, 'supplier_bill', 'BILL-', 5), (p->>'supplier_id')::uuid, 'production_job', j.id::text,
            current_date, v_amount, v_entry)
    returning id into v_bill;
  end if;
  insert into public.production_costs (business_id, job_id, description, amount_paise, journal_entry_id, bill_id, created_by)
  values (p_business, j.id, coalesce(nullif(p->>'description', ''), 'Printing'), v_amount, v_entry, v_bill, auth.uid());
  perform app.audit(p_business, 'production.cost', 'production_job', j.id::text, jsonb_build_object('ref', j.ref, 'amount_paise', v_amount));
  return app.idem_finish(p_business, 'add_production_cost', p_idempotency_key, jsonb_build_object('journal_entry_id', v_entry, 'bill_id', v_bill));
end $$;

-- Complete after QC.
-- p: {good_qty, rejected_qty, returns:[{stock_item_id, qty}] (unused materials back to stock),
--     override_reason? (needed when outputs ≠ consumed blanks), qc_checklist?, note?}
create function public.complete_production(p_business uuid, p_job uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  j public.production_jobs;
  v_good int := coalesce((p->>'good_qty')::int, 0);
  v_rej int := coalesce((p->>'rejected_qty')::int, 0);
  v_policy text;
  inp record;
  v_ret int;
  v_val bigint;
  v_wip_total bigint;
  v_consumed_blanks int := 0;
  v_has_blanks boolean := false;
  v_good_value bigint; v_waste_value bigint;
  v_lines jsonb := '[]'::jsonb;
  v_home uuid := app.default_location(p_business);
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'complete_production', p_idempotency_key, jsonb_build_object('j', p_job, 'p', p));
  if v_prev is not null then return v_prev; end if;
  j := app.lock_job(p_business, p_job);
  if j.status not in ('materials_issued','qc') then raise exception 'invalid_state' using detail = 'Issue materials before completing.'; end if;
  if v_good < 0 or v_rej < 0 or v_good + v_rej = 0 then raise exception 'invalid_quantity' using detail = 'Enter good and rejected quantities.'; end if;
  select production_wastage_policy into v_policy from public.business_settings where business_id = p_business;

  -- 1) unused materials back to stock; 2) the rest of each input is consumed out of WIP
  for inp in select pi.*, si.kind, si.sku from public.production_inputs pi join public.stock_items si on si.id = pi.stock_item_id
             where pi.job_id = j.id order by pi.stock_item_id for update of pi loop
    select coalesce(sum((e->>'qty')::int), 0) into v_ret from jsonb_array_elements(coalesce(p->'returns', '[]')) e
    where (e->>'stock_item_id')::uuid = inp.stock_item_id;
    if v_ret < 0 or v_ret > inp.issued_qty - inp.returned_qty - inp.consumed_qty then
      raise exception 'invalid_quantity' using detail = format('%s: cannot return more than is still in WIP.', inp.sku);
    end if;
    if v_ret > 0 then
      v_val := app.apply_movement(p_business, inp.stock_item_id, j.wip_location_id, 'wip', -v_ret, 'production_receipt', 'production_job', j.id::text, 'Unused, back from ' || j.ref);
      perform app.apply_movement(p_business, inp.stock_item_id, v_home, 'stock', v_ret, 'production_receipt', 'production_job', j.id::text, 'Unused, back from ' || j.ref, v_val);
      v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'inventory'), 'debit', v_val, 'description', 'Unused materials returned')
                         || jsonb_build_object('account_id', app.account(p_business, 'wip'), 'credit', v_val, 'description', 'Unused materials returned');
    end if;
    if inp.issued_qty - inp.returned_qty - inp.consumed_qty - v_ret > 0 then
      perform app.apply_movement(p_business, inp.stock_item_id, j.wip_location_id, 'wip', -(inp.issued_qty - inp.returned_qty - inp.consumed_qty - v_ret),
                                 'production_issue', 'production_job', j.id::text, 'Consumed in ' || j.ref);
    end if;
    update public.production_inputs set returned_qty = returned_qty + v_ret, consumed_qty = issued_qty - (returned_qty + v_ret)
    where id = inp.id;
    if inp.kind = 'blank' then
      v_has_blanks := true;
      v_consumed_blanks := v_consumed_blanks + (inp.issued_qty - inp.returned_qty - v_ret);
    end if;
  end loop;

  -- reconcile outputs against consumed blanks
  if v_has_blanks and v_good + v_rej <> v_consumed_blanks and length(trim(coalesce(p->>'override_reason', ''))) < 5 then
    raise exception 'output_not_reconciled' using detail = format('%s blanks were consumed but %s good + %s rejected were reported. Explain the difference to continue.',
                                                                  v_consumed_blanks, v_good, v_rej);
  end if;

  -- job cost = what is left in WIP for this job (consumed materials + printing costs − returns)
  select coalesce(sum(case when l.debit_paise > 0 then l.debit_paise else -l.credit_paise end), 0) into v_wip_total
  from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
  where e.business_id = p_business and e.source_type = 'production_job' and e.source_id = j.id::text
    and l.account_id = app.account(p_business, 'wip');
  -- include this call's unused-return credits (not yet posted)
  select v_wip_total - coalesce(sum((x->>'credit')::bigint), 0) into v_wip_total
  from jsonb_array_elements(v_lines) x where (x->>'account_id')::uuid = app.account(p_business, 'wip');

  if v_good = 0 then
    v_good_value := 0; v_waste_value := v_wip_total;
  elsif v_policy = 'expense' and v_rej > 0 then
    v_waste_value := round(v_wip_total::numeric * v_rej / (v_good + v_rej))::bigint;
    v_good_value := v_wip_total - v_waste_value;
  else
    v_good_value := v_wip_total; v_waste_value := 0;
  end if;

  if v_good > 0 then
    perform app.apply_movement(p_business, j.output_item_id, v_home, 'stock', v_good, 'production_receipt', 'production_job', j.id::text, 'Finished ' || j.ref, v_good_value);
  end if;
  if v_rej > 0 then
    perform app.apply_movement(p_business, j.output_item_id, v_home, 'quarantine', v_rej, 'production_receipt', 'production_job', j.id::text, 'Rejected in QC ' || j.ref, 0);
  end if;
  if v_good_value > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'inventory'), 'debit', v_good_value, 'description', 'Finished goods')
                       || jsonb_build_object('account_id', app.account(p_business, 'wip'), 'credit', v_good_value, 'description', 'Finished goods');
  end if;
  if v_waste_value > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'write_offs'), 'debit', v_waste_value, 'description', 'Production wastage')
                       || jsonb_build_object('account_id', app.account(p_business, 'wip'), 'credit', v_waste_value, 'description', 'Production wastage');
  end if;
  if jsonb_array_length(v_lines) >= 2 then
    perform app.post_journal(p_business, current_date, 'Production completed ' || j.ref, 'production_job', j.id::text, v_lines);
  end if;

  update public.production_jobs set status = 'completed', good_qty = v_good, rejected_qty = v_rej, completed_at = now(),
    qc_checklist = coalesce(p->'qc_checklist', qc_checklist),
    completion_note = concat_ws(' · ', nullif(p->>'note', ''), nullif(p->>'override_reason', ''))
  where id = j.id;
  perform app.audit(p_business, 'production.complete', 'production_job', j.id::text,
                    jsonb_build_object('ref', j.ref, 'good', v_good, 'rejected', v_rej, 'good_value_paise', v_good_value, 'wastage_paise', v_waste_value));
  return app.idem_finish(p_business, 'complete_production', p_idempotency_key,
                         jsonb_build_object('good_value_paise', v_good_value, 'wastage_paise', v_waste_value,
                                            'unit_cost_paise', case when v_good > 0 then round(v_good_value::numeric / v_good) end));
end $$;

create function public.cancel_production_job(p_business uuid, p_job uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare j public.production_jobs;
begin
  perform app.require(p_business, 'operations');
  j := app.lock_job(p_business, p_job);
  if j.status <> 'draft' then
    raise exception 'invalid_state' using detail = 'Materials were issued: complete the job (returning unused materials, rejecting the rest) instead.';
  end if;
  update public.production_jobs set status = 'cancelled', completion_note = coalesce(p_reason, '') where id = j.id;
  perform app.audit(p_business, 'production.cancel', 'production_job', j.id::text, jsonb_build_object('reason', p_reason));
end $$;
