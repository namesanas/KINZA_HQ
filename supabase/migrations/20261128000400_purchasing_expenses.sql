-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0400 · Purchasing, goods receipt, supplier bills, expenses
-- A purchase order never moves cash or stock. A goods receipt records what
-- physically arrived. Bills and payments are recorded separately.
-- Spending above business_settings.spending_approval_threshold_paise needs a
-- passed proposal whose approved amount covers it (tracked in approval_uses).
-- ════════════════════════════════════════════════════════════════════════════

create table public.approval_uses (
  id           bigint generated always as identity primary key,
  business_id  uuid not null,
  proposal_id  uuid not null,
  source_type  text not null,
  source_id    text not null,
  amount_paise bigint not null check (amount_paise >= 0),
  created_at   timestamptz not null default now(),
  foreign key (business_id, proposal_id) references public.proposals(business_id, id)
);

create table public.purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  ref           text not null,
  supplier_id   uuid not null,
  status        text not null default 'draft' check (status in ('draft','awaiting_approval','approved','ordered',
                                                                'partially_received','received','closed','cancelled')),
  expected_date date,
  notes         text not null default '',
  proposal_id   uuid,
  total_paise   bigint not null default 0 check (total_paise >= 0),
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id)
);

create table public.purchase_order_lines (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null,
  purchase_order_id uuid not null,
  stock_item_id    uuid,
  description      text not null default '',
  qty              int not null check (qty > 0),
  unit_cost_paise  bigint not null check (unit_cost_paise >= 0),
  received_qty     int not null default 0 check (received_qty >= 0),
  unique (business_id, id),
  foreign key (business_id, purchase_order_id) references public.purchase_orders(business_id, id),
  foreign key (business_id, stock_item_id) references public.stock_items(business_id, id)
);

create table public.goods_receipts (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  ref           text not null,
  purchase_order_id uuid,
  supplier_id   uuid not null,
  location_id   uuid not null,
  received_date date not null,
  notes         text not null default '',
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id),
  foreign key (business_id, location_id) references public.stock_locations(business_id, id)
);

create table public.goods_receipt_lines (
  id               bigint generated always as identity primary key,
  business_id      uuid not null,
  receipt_id       uuid not null,
  po_line_id       uuid,
  stock_item_id    uuid not null,
  received_qty     int not null check (received_qty > 0),
  accepted_qty     int not null check (accepted_qty >= 0),
  unit_cost_paise  bigint not null check (unit_cost_paise >= 0),
  variance_note    text not null default '',
  check (accepted_qty <= received_qty),
  foreign key (business_id, receipt_id) references public.goods_receipts(business_id, id),
  foreign key (business_id, stock_item_id) references public.stock_items(business_id, id)
);

create table public.supplier_bills (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  ref           text not null,
  supplier_id   uuid not null,
  source_type   text not null,
  source_id     text,
  supplier_reference text not null default '',
  bill_date     date not null,
  due_date      date,
  amount_paise  bigint not null check (amount_paise >= 0),
  paid_paise    bigint not null default 0 check (paid_paise >= 0),
  status        text not null default 'open' check (status in ('open','partial','paid','void')),
  journal_entry_id uuid,
  created_at    timestamptz not null default now(),
  check (paid_paise <= amount_paise),
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id)
);

create table public.supplier_payments (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null,
  bill_id       uuid not null,
  account_id    uuid not null,
  amount_paise  bigint not null check (amount_paise > 0),
  paid_date     date not null,
  reference     text not null default '',
  journal_entry_id uuid not null,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  foreign key (business_id, bill_id) references public.supplier_bills(business_id, id)
);

create table public.expense_requests (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses(id) on delete cascade,
  ref                text not null,
  requested_by       uuid not null,
  requester_founder_id uuid,
  expense_date       date not null,
  amount_paise       bigint not null check (amount_paise > 0),
  category_account_id uuid not null,
  description        text not null check (length(trim(description)) > 0),
  paid_by            text not null check (paid_by in ('business','founder')),
  paid_from_account_id uuid,
  evidence_ref       text not null default '',     -- receipt link / file reference
  status             text not null default 'pending' check (status in ('pending','posted','rejected','reimbursed')),
  proposal_id        uuid,
  journal_entry_id   uuid,
  reimbursement_entry_id uuid,
  decided_by         uuid,
  decided_at         timestamptz,
  decision_note      text not null default '',
  created_at         timestamptz not null default now(),
  check (paid_by = 'founder' or paid_from_account_id is not null),
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, category_account_id) references public.accounts(business_id, id)
);

alter table public.approval_uses        enable row level security;
alter table public.purchase_orders      enable row level security;
alter table public.purchase_order_lines enable row level security;
alter table public.goods_receipts       enable row level security;
alter table public.goods_receipt_lines  enable row level security;
alter table public.supplier_bills       enable row level security;
alter table public.supplier_payments    enable row level security;
alter table public.expense_requests     enable row level security;
create policy read_approval_uses on public.approval_uses        for select to authenticated using (app.is_member(business_id));
create policy read_pos           on public.purchase_orders      for select to authenticated using (app.is_member(business_id));
create policy read_po_lines      on public.purchase_order_lines for select to authenticated using (app.is_member(business_id));
create policy read_receipts      on public.goods_receipts       for select to authenticated using (app.is_member(business_id));
create policy read_receipt_lines on public.goods_receipt_lines  for select to authenticated using (app.is_member(business_id));
create policy read_bills         on public.supplier_bills       for select to authenticated using (app.is_member(business_id));
create policy read_bill_payments on public.supplier_payments    for select to authenticated using (app.is_member(business_id));
create policy read_expenses      on public.expense_requests     for select to authenticated using (app.is_member(business_id));

-- ── Spending approval gate ──────────────────────────────────────────────────
-- Threshold null = not agreed yet → not enforced (the dashboard flags it).
create function app.check_spending(p_business uuid, p_amount bigint, p_proposal uuid, p_source_type text, p_source_id text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_threshold bigint;
  pr public.proposals;
  v_used bigint;
begin
  select spending_approval_threshold_paise into v_threshold from public.business_settings where business_id = p_business;
  if v_threshold is null or p_amount <= v_threshold then
    if p_proposal is not null then
      -- an approval was supplied anyway: validate and record it
      pr := app.require_passed(p_business, p_proposal, array['purchase','budget','expense','major_commitment']);
    else
      return;
    end if;
  else
    if p_proposal is null then
      raise exception 'approval_required' using detail = format(
        'This spend (₹%s) is above the agreed limit (₹%s). Link a passed purchase/budget proposal.',
        to_char(p_amount / 100.0, 'FM999999990.00'), to_char(v_threshold / 100.0, 'FM999999990.00'));
    end if;
    pr := app.require_passed(p_business, p_proposal, array['purchase','budget','expense','major_commitment']);
  end if;
  select coalesce(sum(amount_paise), 0) into v_used from public.approval_uses where proposal_id = pr.id;
  if pr.amount_paise is not null and v_used + p_amount > pr.amount_paise then
    raise exception 'approval_exceeded' using detail = format('The proposal approved ₹%s; ₹%s is already used.',
      to_char(pr.amount_paise / 100.0, 'FM999999990.00'), to_char(v_used / 100.0, 'FM999999990.00'));
  end if;
  insert into public.approval_uses (business_id, proposal_id, source_type, source_id, amount_paise)
  values (p_business, pr.id, p_source_type, p_source_id, p_amount);
end $$;

-- ── Purchase orders ─────────────────────────────────────────────────────────
-- p: {supplier_id, expected_date, notes, lines:[{stock_item_id?, description?, qty, unit_cost_paise}]}
create function public.create_purchase_order(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_ref text; l jsonb; v_total bigint := 0;
begin
  perform app.require(p_business, 'purchasing.manage');
  if not exists (select 1 from public.suppliers where business_id = p_business and id = (p->>'supplier_id')::uuid and active) then
    raise exception 'not_found' using detail = 'Choose an active supplier.';
  end if;
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'invalid_input' using detail = 'Add at least one line.'; end if;
  v_ref := app.next_ref(p_business, 'purchase_order', 'PO-', 5);
  insert into public.purchase_orders (business_id, ref, supplier_id, expected_date, notes, created_by)
  values (p_business, v_ref, (p->>'supplier_id')::uuid, nullif(p->>'expected_date', '')::date, coalesce(p->>'notes', ''), auth.uid())
  returning id into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    if nullif(l->>'stock_item_id', '') is null and length(trim(coalesce(l->>'description', ''))) = 0 then
      raise exception 'invalid_input' using detail = 'Each line needs a stock item or a description.';
    end if;
    if nullif(l->>'stock_item_id', '') is not null then perform app.check_item(p_business, (l->>'stock_item_id')::uuid); end if;
    insert into public.purchase_order_lines (business_id, purchase_order_id, stock_item_id, description, qty, unit_cost_paise)
    values (p_business, v, nullif(l->>'stock_item_id', '')::uuid, coalesce(l->>'description', ''), (l->>'qty')::int, (l->>'unit_cost_paise')::bigint);
    v_total := v_total + (l->>'qty')::int * (l->>'unit_cost_paise')::bigint;
  end loop;
  update public.purchase_orders set total_paise = v_total where id = v;
  perform app.audit(p_business, 'purchase_order.create', 'purchase_order', v::text, jsonb_build_object('ref', v_ref, 'total_paise', v_total));
  return v;
end $$;

-- Submit for approval. Below the limit → approved; above → awaiting_approval
-- unless a passed proposal is linked.
create function public.submit_purchase_order(p_business uuid, p_po uuid, p_proposal uuid default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare po public.purchase_orders; v_threshold bigint; v_status text;
begin
  perform app.require(p_business, 'purchasing.manage');
  select * into po from public.purchase_orders where business_id = p_business and id = p_po for update;
  if not found then raise exception 'not_found'; end if;
  if po.status not in ('draft','awaiting_approval') then raise exception 'invalid_state' using detail = format('PO is %s.', po.status); end if;
  select spending_approval_threshold_paise into v_threshold from public.business_settings where business_id = p_business;
  if p_proposal is null and v_threshold is not null and po.total_paise > v_threshold then
    v_status := 'awaiting_approval';
  else
    perform app.check_spending(p_business, po.total_paise, p_proposal, 'purchase_order', po.id::text);
    v_status := 'approved';
  end if;
  update public.purchase_orders set status = v_status, proposal_id = coalesce(p_proposal, proposal_id), updated_at = now() where id = po.id;
  perform app.audit(p_business, 'purchase_order.' || v_status, 'purchase_order', po.id::text, jsonb_build_object('ref', po.ref));
  return jsonb_build_object('status', v_status);
end $$;

create function public.mark_purchase_order_ordered(p_business uuid, p_po uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'purchasing.manage');
  update public.purchase_orders set status = 'ordered', updated_at = now()
  where business_id = p_business and id = p_po and status = 'approved';
  if not found then raise exception 'invalid_state' using detail = 'Only approved POs can be marked ordered.'; end if;
  perform app.audit(p_business, 'purchase_order.ordered', 'purchase_order', p_po::text);
end $$;

create function public.cancel_purchase_order(p_business uuid, p_po uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'purchasing.manage');
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.purchase_orders set status = 'cancelled', notes = notes || E'\nCancelled: ' || p_reason, updated_at = now()
  where business_id = p_business and id = p_po and status in ('draft','awaiting_approval','approved','ordered')
    and not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_po and received_qty > 0);
  if not found then raise exception 'invalid_state' using detail = 'Only POs with nothing received can be cancelled.'; end if;
  perform app.audit(p_business, 'purchase_order.cancel', 'purchase_order', p_po::text, jsonb_build_object('reason', p_reason));
end $$;

-- ── Goods receipt ───────────────────────────────────────────────────────────
-- p: {purchase_order_id?, supplier_id (if no PO), location_id?, received_date?, notes?, proposal_id?,
--     supplier_reference?, due_date?,
--     lines:[{po_line_id?, stock_item_id, received_qty, accepted_qty, unit_cost_paise, variance_note?}],
--     idempotency_key}
-- Accepted units → stock at cost. Rejected units → quarantine at zero value
-- (supplier is billed only for accepted units). Creates the supplier bill.
create function app.receive_goods(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  po public.purchase_orders;
  pol public.purchase_order_lines;
  v_supplier uuid;
  v_loc uuid := coalesce(nullif(p->>'location_id', '')::uuid, app.default_location(p_business));
  v_date date := coalesce(nullif(p->>'received_date', '')::date, current_date);
  v_receipt uuid;
  v_ref text;
  l jsonb;
  v_item public.stock_items;
  v_rec int; v_acc int; v_cost bigint;
  v_total bigint := 0;
  v_bill uuid; v_bill_ref text; v_entry uuid;
begin
  perform app.check_location(p_business, v_loc);
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'invalid_input' using detail = 'Add at least one line.'; end if;

  if nullif(p->>'purchase_order_id', '') is not null then
    select * into po from public.purchase_orders where business_id = p_business and id = (p->>'purchase_order_id')::uuid for update;
    if not found then raise exception 'not_found' using detail = 'PO not found.'; end if;
    if po.status not in ('approved','ordered','partially_received') then
      raise exception 'invalid_state' using detail = format('PO %s is %s; it must be approved before receiving.', po.ref, po.status);
    end if;
    v_supplier := po.supplier_id;
  else
    v_supplier := (p->>'supplier_id')::uuid;
    if not exists (select 1 from public.suppliers where business_id = p_business and id = v_supplier) then
      raise exception 'not_found' using detail = 'Choose a supplier.';
    end if;
  end if;

  v_ref := app.next_ref(p_business, 'goods_receipt', 'GR-', 5);
  insert into public.goods_receipts (business_id, ref, purchase_order_id, supplier_id, location_id, received_date, notes, created_by)
  values (p_business, v_ref, po.id, v_supplier, v_loc, v_date, coalesce(p->>'notes', ''), auth.uid())
  returning id into v_receipt;

  -- lock balances in a deterministic order
  perform app.lock_balance(p_business, x.item, v_loc, x.state)
  from (select distinct (e->>'stock_item_id')::uuid as item, s.state
        from jsonb_array_elements(p->'lines') e cross join (values ('quarantine'), ('stock')) s(state)
        order by 1, 2) x;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v_item := app.check_item(p_business, (l->>'stock_item_id')::uuid);
    if v_item.kind = 'finished' then
      raise exception 'invalid_input' using detail = format('%s is a finished product; finished goods come from production.', v_item.sku);
    end if;
    v_rec := (l->>'received_qty')::int;
    v_acc := coalesce((l->>'accepted_qty')::int, v_rec);
    v_cost := (l->>'unit_cost_paise')::bigint;
    if coalesce(v_rec, 0) <= 0 or v_acc < 0 or v_acc > v_rec then
      raise exception 'invalid_quantity' using detail = format('%s: accepted must be between 0 and received.', v_item.sku);
    end if;
    if coalesce(v_cost, -1) < 0 then raise exception 'invalid_amount' using detail = format('%s: unit cost is required.', v_item.sku); end if;

    if po.id is not null then
      if nullif(l->>'po_line_id', '') is null then raise exception 'invalid_input' using detail = 'Match each line to a PO line.'; end if;
      select * into pol from public.purchase_order_lines
      where business_id = p_business and id = (l->>'po_line_id')::uuid and purchase_order_id = po.id for update;
      if not found then raise exception 'not_found' using detail = 'PO line not found.'; end if;
      if pol.stock_item_id is distinct from v_item.id then raise exception 'invalid_input' using detail = 'Item does not match the PO line.'; end if;
      if pol.received_qty + v_rec > pol.qty and length(trim(coalesce(l->>'variance_note', ''))) < 3 then
        raise exception 'over_receipt' using detail = format('%s: ordered %s, already received %s, now %s. Add a note to accept the extra.',
                                                              v_item.sku, pol.qty, pol.received_qty, v_rec);
      end if;
      if v_cost <> pol.unit_cost_paise and length(trim(coalesce(l->>'variance_note', ''))) < 3 then
        raise exception 'price_variance' using detail = format('%s: PO price ₹%s, receipt ₹%s. Add a note to accept the difference.',
                                                                v_item.sku, to_char(pol.unit_cost_paise / 100.0, 'FM999990.00'), to_char(v_cost / 100.0, 'FM999990.00'));
      end if;
      update public.purchase_order_lines set received_qty = received_qty + v_rec where id = pol.id;
    end if;

    insert into public.goods_receipt_lines (business_id, receipt_id, po_line_id, stock_item_id, received_qty, accepted_qty, unit_cost_paise, variance_note)
    values (p_business, v_receipt, nullif(l->>'po_line_id', '')::uuid, v_item.id, v_rec, v_acc, v_cost, coalesce(l->>'variance_note', ''));

    if v_acc > 0 then
      perform app.apply_movement(p_business, v_item.id, v_loc, 'stock', v_acc, 'purchase_receipt', 'goods_receipt', v_receipt::text,
                                 'Received ' || v_ref, v_acc * v_cost);
    end if;
    if v_rec - v_acc > 0 then
      perform app.apply_movement(p_business, v_item.id, v_loc, 'quarantine', v_rec - v_acc, 'purchase_receipt', 'goods_receipt', v_receipt::text,
                                 'Rejected on receipt ' || v_ref, 0);
    end if;
    v_total := v_total + v_acc * v_cost;
  end loop;

  if po.id is not null then
    update public.purchase_orders set
      status = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = po.id and received_qty < qty)
                    then 'received' else 'partially_received' end,
      updated_at = now()
    where id = po.id;
  end if;

  if v_total > 0 then
    v_entry := app.post_journal(p_business, v_date, 'Goods received ' || v_ref, 'goods_receipt', v_receipt::text,
                                app.dr_cr(app.account(p_business, 'inventory'), app.account(p_business, 'payables'), v_total, 'Stock received'));
    v_bill_ref := app.next_ref(p_business, 'supplier_bill', 'BILL-', 5);
    insert into public.supplier_bills (business_id, ref, supplier_id, source_type, source_id, supplier_reference, bill_date, due_date, amount_paise, journal_entry_id)
    values (p_business, v_bill_ref, v_supplier, 'goods_receipt', v_receipt::text, coalesce(p->>'supplier_reference', ''), v_date,
            nullif(p->>'due_date', '')::date, v_total, v_entry)
    returning id into v_bill;
  end if;

  perform app.audit(p_business, 'goods.receive', 'goods_receipt', v_receipt::text,
                    jsonb_build_object('ref', v_ref, 'po', po.ref, 'value_paise', v_total));
  return jsonb_build_object('receipt_id', v_receipt, 'receipt_ref', v_ref, 'bill_id', v_bill, 'value_paise', v_total);
end $$;

create function public.receive_purchase(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev jsonb; v_res jsonb; v_amount bigint;
begin
  perform app.require_any(p_business, array['purchasing.manage','operations']);
  v_prev := app.idem_begin(p_business, 'receive_purchase', p->>'idempotency_key', p - 'idempotency_key');
  if v_prev is not null then return v_prev; end if;
  if nullif(p->>'purchase_order_id', '') is null then
    -- receiving without a PO is a direct purchase: apply the spending gate
    perform app.require(p_business, 'purchasing.manage');
    select coalesce(sum(coalesce((e->>'accepted_qty')::int, (e->>'received_qty')::int) * (e->>'unit_cost_paise')::bigint), 0)
    into v_amount from jsonb_array_elements(p->'lines') e;
    perform app.check_spending(p_business, v_amount, nullif(p->>'proposal_id', '')::uuid, 'direct_receipt', p->>'idempotency_key');
  end if;
  v_res := app.receive_goods(p_business, p);
  return app.idem_finish(p_business, 'receive_purchase', p->>'idempotency_key', v_res);
end $$;

-- Pay a supplier bill (full or partial).
create function app.pay_bill(p_business uuid, p_bill uuid, p_account uuid, p_amount bigint, p_date date, p_reference text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.supplier_bills; v_entry uuid; v_pay uuid;
begin
  select * into b from public.supplier_bills where business_id = p_business and id = p_bill for update;
  if not found then raise exception 'not_found' using detail = 'Bill not found.'; end if;
  if b.status in ('paid','void') then raise exception 'invalid_state' using detail = format('Bill is %s.', b.status); end if;
  if coalesce(p_amount, 0) <= 0 or p_amount > b.amount_paise - b.paid_paise then
    raise exception 'invalid_amount' using detail = format('Pay between ₹0.01 and ₹%s.', to_char((b.amount_paise - b.paid_paise) / 100.0, 'FM999999990.00'));
  end if;
  perform app.check_account(p_business, p_account, true);
  v_entry := app.post_journal(p_business, coalesce(p_date, current_date), 'Supplier payment ' || b.ref || coalesce(' · ' || nullif(p_reference, ''), ''),
                              'supplier_payment', b.id::text, app.dr_cr(app.account(p_business, 'payables'), p_account, p_amount, 'Paid supplier'));
  insert into public.supplier_payments (business_id, bill_id, account_id, amount_paise, paid_date, reference, journal_entry_id, created_by)
  values (p_business, b.id, p_account, p_amount, coalesce(p_date, current_date), coalesce(p_reference, ''), v_entry, auth.uid())
  returning id into v_pay;
  update public.supplier_bills set paid_paise = paid_paise + p_amount,
    status = case when paid_paise + p_amount = amount_paise then 'paid' else 'partial' end
  where id = b.id;
  return v_pay;
end $$;

create function public.pay_supplier_bill(p_business uuid, p_bill uuid, p_account uuid, p_amount_paise bigint, p_date date,
                                         p_reference text, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev jsonb; v_pay uuid;
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'pay_supplier_bill', p_idempotency_key,
                           jsonb_build_object('b', p_bill, 'a', p_account, 'amt', p_amount_paise, 'd', p_date));
  if v_prev is not null then return v_prev; end if;
  v_pay := app.pay_bill(p_business, p_bill, p_account, p_amount_paise, p_date, p_reference);
  perform app.audit(p_business, 'bill.pay', 'supplier_bill', p_bill::text, jsonb_build_object('amount_paise', p_amount_paise));
  return app.idem_finish(p_business, 'pay_supplier_bill', p_idempotency_key, jsonb_build_object('payment_id', v_pay));
end $$;

-- Small direct purchase: receive + bill + pay, atomically. Needs finance.post
-- for the payment part (paid_from_account_id).
create function public.quick_purchase(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev jsonb; v_res jsonb; v_amount bigint;
begin
  perform app.require(p_business, 'purchasing.manage');
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'quick_purchase', p->>'idempotency_key', p - 'idempotency_key');
  if v_prev is not null then return v_prev; end if;
  if nullif(p->>'purchase_order_id', '') is not null then raise exception 'invalid_input' using detail = 'Quick purchase is for purchases without a PO.'; end if;
  select coalesce(sum(coalesce((e->>'accepted_qty')::int, (e->>'received_qty')::int) * (e->>'unit_cost_paise')::bigint), 0)
  into v_amount from jsonb_array_elements(p->'lines') e;
  perform app.check_spending(p_business, v_amount, nullif(p->>'proposal_id', '')::uuid, 'quick_purchase', p->>'idempotency_key');
  v_res := app.receive_goods(p_business, p);
  if (v_res->>'bill_id') is not null then
    perform app.pay_bill(p_business, (v_res->>'bill_id')::uuid, (p->>'paid_from_account_id')::uuid, (v_res->>'value_paise')::bigint,
                         nullif(p->>'received_date', '')::date, p->>'supplier_reference');
  end if;
  return app.idem_finish(p_business, 'quick_purchase', p->>'idempotency_key', v_res);
end $$;

-- ── Expenses & reimbursements ───────────────────────────────────────────────
-- Anyone with expense.submit can request; the finance lead posts.
-- p: {expense_date, amount_paise, category_account_id, description, paid_by: business|founder, paid_from_account_id?, evidence_ref?}
create function public.submit_expense(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.memberships; v uuid; v_ref text;
begin
  m := app.require(p_business, 'expense.submit');
  if not exists (select 1 from public.accounts where business_id = p_business and id = (p->>'category_account_id')::uuid and type = 'expense') then
    raise exception 'invalid_account' using detail = 'Choose an expense category.';
  end if;
  if coalesce((p->>'amount_paise')::bigint, 0) <= 0 then raise exception 'invalid_amount' using detail = 'Amount must be above zero.'; end if;
  if p->>'paid_by' = 'business' then perform app.check_account(p_business, (p->>'paid_from_account_id')::uuid, true); end if;
  v_ref := app.next_ref(p_business, 'expense', 'EXP-', 5);
  insert into public.expense_requests (business_id, ref, requested_by, requester_founder_id, expense_date, amount_paise, category_account_id,
                                       description, paid_by, paid_from_account_id, evidence_ref)
  values (p_business, v_ref, auth.uid(), m.founder_id, coalesce(nullif(p->>'expense_date', '')::date, current_date), (p->>'amount_paise')::bigint,
          (p->>'category_account_id')::uuid, trim(p->>'description'), p->>'paid_by', nullif(p->>'paid_from_account_id', '')::uuid,
          coalesce(p->>'evidence_ref', ''))
  returning id into v;
  perform app.audit(p_business, 'expense.submit', 'expense', v::text, jsonb_build_object('ref', v_ref, 'amount_paise', p->>'amount_paise'));
  return v;
end $$;

-- Post an expense: Dr category / Cr money account (business paid) or reimbursements owed (founder paid).
create function public.approve_expense(p_business uuid, p_expense uuid, p_proposal uuid default null, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.expense_requests; v_entry uuid; v_credit uuid;
begin
  perform app.require(p_business, 'finance.post');
  select * into e from public.expense_requests where business_id = p_business and id = p_expense for update;
  if not found then raise exception 'not_found'; end if;
  if e.status <> 'pending' then raise exception 'invalid_state' using detail = format('Expense is %s.', e.status); end if;
  perform app.check_spending(p_business, e.amount_paise, p_proposal, 'expense', e.id::text);
  v_credit := case when e.paid_by = 'business' then e.paid_from_account_id else app.account(p_business, 'reimbursements') end;
  v_entry := app.post_journal(p_business, e.expense_date, e.ref || ' · ' || e.description, 'expense', e.id::text,
                              app.dr_cr(e.category_account_id, v_credit, e.amount_paise, e.description));
  update public.expense_requests set status = 'posted', journal_entry_id = v_entry, proposal_id = p_proposal,
    decided_by = auth.uid(), decided_at = now(), decision_note = coalesce(p_note, '')
  where id = e.id;
  perform app.audit(p_business, 'expense.post', 'expense', e.id::text, jsonb_build_object('ref', e.ref));
  return jsonb_build_object('journal_entry_id', v_entry);
end $$;

create function public.reject_expense(p_business uuid, p_expense uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'finance.post');
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.expense_requests set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = p_note
  where business_id = p_business and id = p_expense and status = 'pending';
  if not found then raise exception 'invalid_state' using detail = 'Only pending expenses can be rejected.'; end if;
  perform app.audit(p_business, 'expense.reject', 'expense', p_expense::text, jsonb_build_object('note', p_note));
end $$;

-- Pay a founder back for posted, founder-paid expenses.
create function public.reimburse_expense(p_business uuid, p_expense uuid, p_account uuid, p_date date, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev jsonb; e public.expense_requests; v_entry uuid;
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'reimburse_expense', p_idempotency_key, jsonb_build_object('e', p_expense, 'a', p_account));
  if v_prev is not null then return v_prev; end if;
  select * into e from public.expense_requests where business_id = p_business and id = p_expense for update;
  if not found then raise exception 'not_found'; end if;
  if e.status <> 'posted' or e.paid_by <> 'founder' then
    raise exception 'invalid_state' using detail = 'Only posted, founder-paid expenses can be reimbursed.';
  end if;
  perform app.check_account(p_business, p_account, true);
  v_entry := app.post_journal(p_business, coalesce(p_date, current_date), 'Reimbursement ' || e.ref, 'reimbursement', e.id::text,
                              app.dr_cr(app.account(p_business, 'reimbursements'), p_account, e.amount_paise, 'Founder reimbursed'));
  update public.expense_requests set status = 'reimbursed', reimbursement_entry_id = v_entry where id = e.id;
  perform app.audit(p_business, 'expense.reimburse', 'expense', e.id::text, jsonb_build_object('ref', e.ref));
  return app.idem_finish(p_business, 'reimburse_expense', p_idempotency_key, jsonb_build_object('journal_entry_id', v_entry));
end $$;
