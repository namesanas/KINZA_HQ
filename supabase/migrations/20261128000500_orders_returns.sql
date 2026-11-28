-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0500 · Customers, orders, fulfilment, payments, returns
-- One order system for every channel. Order / payment / fulfilment are
-- separate state dimensions. Stock is reserved on confirmation and removed at
-- dispatch. Revenue + COGS are recognised on dispatch or delivery
-- (business_settings.revenue_recognition). Prices and costs are snapshotted.
-- MVP rule: shipments are whole-order (partial shipments are blocked, not
-- silently mis-recorded).
-- ════════════════════════════════════════════════════════════════════════════

create table public.channels (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  code         text not null check (code ~ '^[a-z0-9_]{2,30}$'),
  name         text not null,
  kind         text not null default 'direct' check (kind in ('direct','marketplace','offline')),
  active       boolean not null default true,
  unique (business_id, code),
  unique (business_id, id)
);

create table public.customers (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses(id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  phone          text,
  email          text,
  instagram      text,
  default_address jsonb,
  notes          text not null default '',
  created_by     uuid,
  created_at     timestamptz not null default now(),
  unique (business_id, id)
);
create index customers_phone on public.customers (business_id, phone);

create table public.orders (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  ref               text not null,
  channel_id        uuid not null,
  external_ref      text,
  customer_id       uuid,
  order_status      text not null default 'draft' check (order_status in ('draft','confirmed','cancelled','closed')),
  payment_status    text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid','refund_pending','partially_refunded','refunded')),
  fulfilment_status text not null default 'unallocated' check (fulfilment_status in ('unallocated','allocated','awaiting_production','picking','qc',
                                                                                       'packed','dispatched','delivered','failed_delivery','returned')),
  payment_method    text not null default 'upi' check (payment_method in ('upi','cod','cash','bank','marketplace','other')),
  subtotal_paise    bigint not null default 0 check (subtotal_paise >= 0),
  discount_paise    bigint not null default 0 check (discount_paise >= 0),
  shipping_paise    bigint not null default 0 check (shipping_paise >= 0),
  tax_paise         bigint not null default 0 check (tax_paise >= 0),          -- configurable; no GST is implied
  total_paise       bigint not null default 0 check (total_paise >= 0),
  paid_paise        bigint not null default 0 check (paid_paise >= 0),
  refunded_paise    bigint not null default 0 check (refunded_paise >= 0),
  ship_to           jsonb,
  notes             text not null default '',
  packing_checklist jsonb not null default '{}'::jsonb,
  revenue_entry_id  uuid,
  exchange_of_return_id uuid,
  cancel_reason     text,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  confirmed_at      timestamptz,
  dispatched_at     timestamptz,
  delivered_at      timestamptz,
  updated_at        timestamptz not null default now(),
  check (discount_paise <= subtotal_paise),
  check (refunded_paise <= paid_paise),
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, channel_id) references public.channels(business_id, id),
  foreign key (business_id, customer_id) references public.customers(business_id, id)
);
-- imported orders cannot be duplicated
create unique index orders_channel_external on public.orders (business_id, channel_id, external_ref) where external_ref is not null;
create index orders_status on public.orders (business_id, order_status, fulfilment_status, created_at desc);

create table public.order_lines (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null,
  order_id         uuid not null,
  variant_id       uuid not null,
  stock_item_id    uuid not null,
  sku_snapshot     text not null,
  title_snapshot   text not null,
  qty              int not null check (qty > 0),
  unit_price_paise bigint not null check (unit_price_paise >= 0),
  line_total_paise bigint not null check (line_total_paise >= 0),
  unit_cost_paise  bigint,                 -- snapshot at dispatch (weighted average, rounded; display only)
  cost_total_paise bigint,                 -- exact value removed from inventory at dispatch
  dispatched_qty   int not null default 0 check (dispatched_qty >= 0),
  returned_qty     int not null default 0 check (returned_qty >= 0),
  check (dispatched_qty <= qty),
  check (returned_qty <= dispatched_qty),
  unique (business_id, id),
  foreign key (business_id, order_id) references public.orders(business_id, id),
  foreign key (business_id, variant_id) references public.variants(business_id, id),
  foreign key (business_id, stock_item_id) references public.stock_items(business_id, id)
);
create index order_lines_order on public.order_lines (order_id);

alter table public.reservations
  add constraint reservations_order_line_fk foreign key (business_id, order_line_id) references public.order_lines(business_id, id);

create table public.shipments (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null,
  order_id        uuid not null,
  courier         text not null default '',
  awb             text not null default '',
  tracking_url    text not null default '',
  shipping_cost_paise bigint not null default 0 check (shipping_cost_paise >= 0),
  status          text not null default 'dispatched' check (status in ('dispatched','delivered','failed','returned')),
  dispatched_at   timestamptz not null default now(),
  delivered_at    timestamptz,
  created_by      uuid,
  unique (business_id, id),
  foreign key (business_id, order_id) references public.orders(business_id, id)
);

create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null,
  order_id        uuid not null,
  kind            text not null check (kind in ('receipt','refund')),
  account_id      uuid not null,
  method          text not null default 'upi',
  amount_paise    bigint not null check (amount_paise > 0),
  paid_date       date not null,
  reference       text not null default '',
  journal_entry_id uuid not null,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  foreign key (business_id, order_id) references public.orders(business_id, id),
  foreign key (business_id, account_id) references public.accounts(business_id, id)
);

create table public.returns (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  ref          text not null,
  order_id     uuid not null,
  status       text not null default 'requested' check (status in ('requested','received','closed','rejected')),
  reason       text not null check (length(trim(reason)) > 0),
  kind         text not null default 'return' check (kind in ('return','rto','exchange')),
  location_id  uuid,
  notes        text not null default '',
  created_by   uuid,
  created_at   timestamptz not null default now(),
  received_at  timestamptz,
  closed_at    timestamptz,
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, order_id) references public.orders(business_id, id)
);

create table public.return_lines (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null,
  return_id       uuid not null,
  order_line_id   uuid not null,
  qty             int not null check (qty > 0),
  restocked_qty   int not null default 0 check (restocked_qty >= 0),
  written_off_qty int not null default 0 check (written_off_qty >= 0),
  check (restocked_qty + written_off_qty <= qty),
  foreign key (business_id, return_id) references public.returns(business_id, id),
  foreign key (business_id, order_line_id) references public.order_lines(business_id, id)
);

alter table public.orders
  add constraint orders_exchange_fk foreign key (business_id, exchange_of_return_id) references public.returns(business_id, id);

alter table public.channels     enable row level security;
alter table public.customers    enable row level security;
alter table public.orders       enable row level security;
alter table public.order_lines  enable row level security;
alter table public.shipments    enable row level security;
alter table public.payments     enable row level security;
alter table public.returns      enable row level security;
alter table public.return_lines enable row level security;
create policy read_channels     on public.channels     for select to authenticated using (app.is_member(business_id));
create policy read_customers    on public.customers    for select to authenticated using (app.is_member(business_id));
create policy read_orders       on public.orders       for select to authenticated using (app.is_member(business_id));
create policy read_order_lines  on public.order_lines  for select to authenticated using (app.is_member(business_id));
create policy read_shipments    on public.shipments    for select to authenticated using (app.is_member(business_id));
create policy read_payments     on public.payments     for select to authenticated using (app.is_member(business_id));
create policy read_returns      on public.returns      for select to authenticated using (app.is_member(business_id));
create policy read_return_lines on public.return_lines for select to authenticated using (app.is_member(business_id));

-- Reservation counts ignore expired reservations.
create or replace function app.active_reserved(p_item uuid, p_location uuid) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(qty), 0)::int from public.reservations
  where item_id = p_item and location_id = p_location and state = 'active'
    and (expires_at is null or expires_at > now())
$$;

create function app.seed_channels(p_business uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.channels (business_id, code, name, kind) values
    (p_business, 'instagram', 'Instagram', 'direct'),
    (p_business, 'whatsapp',  'WhatsApp',  'direct'),
    (p_business, 'website',   'Website',   'direct'),
    (p_business, 'offline',   'Offline / in person', 'offline'),
    (p_business, 'marketplace', 'Marketplace', 'marketplace')
  on conflict do nothing
$$;

create function app.payment_status(o public.orders) returns text
language sql immutable as $$
  select case
    when o.refunded_paise > 0 and o.refunded_paise >= o.paid_paise then 'refunded'
    when o.refunded_paise > 0 then 'partially_refunded'
    when o.order_status = 'cancelled' and o.paid_paise > 0 then 'refund_pending'
    when o.paid_paise = 0 then 'unpaid'
    when o.paid_paise >= o.total_paise then 'paid'
    else 'partial' end
$$;

create function app.lock_order(p_business uuid, p_order uuid) returns public.orders
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders;
begin
  select * into o from public.orders where business_id = p_business and id = p_order for update;
  if not found then raise exception 'not_found' using detail = 'Order not found.'; end if;
  return o;
end $$;

-- Revenue + COGS for an order (once). COGS comes from inventory (dispatch
-- policy) or from goods-in-transit (delivery policy).
create function app.recognise_revenue(p_business uuid, p_order uuid, p_cogs_from text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders;
  v_net_paid bigint; v_from_adv bigint; v_receivable bigint; v_cogs bigint;
  v_lines jsonb := '[]'::jsonb;
  v_entry uuid;
begin
  o := app.lock_order(p_business, p_order);
  if o.revenue_entry_id is not null then return o.revenue_entry_id; end if;
  v_net_paid := o.paid_paise - o.refunded_paise;
  v_from_adv := least(greatest(v_net_paid, 0), o.total_paise);
  v_receivable := o.total_paise - v_from_adv;
  select coalesce(sum(cost_total_paise), 0) into v_cogs from public.order_lines where order_id = o.id;

  if v_from_adv > 0 then v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'customer_advances'), 'debit', v_from_adv, 'description', 'Advance applied'); end if;
  if v_receivable > 0 then v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'receivables'), 'debit', v_receivable, 'description', 'Amount due'); end if;
  if o.subtotal_paise - o.discount_paise > 0 then v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'sales'), 'credit', o.subtotal_paise - o.discount_paise, 'description', 'Sales'); end if;
  if o.shipping_paise > 0 then v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'shipping_income'), 'credit', o.shipping_paise, 'description', 'Shipping charged'); end if;
  if o.tax_paise > 0 then raise exception 'not_supported' using detail = 'Tax amounts need an accountant-approved tax account before posting.'; end if;
  if v_cogs > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'cogs'), 'debit', v_cogs, 'description', 'Cost of goods sold')
                       || jsonb_build_object('account_id', app.account(p_business, p_cogs_from), 'credit', v_cogs, 'description', 'Stock sold');
  end if;
  if jsonb_array_length(v_lines) >= 2 then
    v_entry := app.post_journal(p_business, current_date, 'Sale ' || o.ref, 'order', o.id::text, v_lines);
    update public.orders set revenue_entry_id = v_entry where id = o.id;
  end if;
  return v_entry;
end $$;

-- ── Customers ───────────────────────────────────────────────────────────────
create function public.save_customer(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := nullif(p->>'id', '')::uuid;
begin
  perform app.require(p_business, 'sales.manage');
  if v is null then
    insert into public.customers (business_id, name, phone, email, instagram, default_address, notes, created_by)
    values (p_business, trim(p->>'name'), nullif(trim(p->>'phone'), ''), nullif(trim(p->>'email'), ''), nullif(trim(p->>'instagram'), ''),
            p->'default_address', coalesce(p->>'notes', ''), auth.uid())
    returning id into v;
    perform app.audit(p_business, 'customer.create', 'customer', v::text);
  else
    update public.customers set
      name = coalesce(nullif(trim(p->>'name'), ''), name), phone = nullif(trim(p->>'phone'), ''),
      email = nullif(trim(p->>'email'), ''), instagram = nullif(trim(p->>'instagram'), ''),
      default_address = coalesce(p->'default_address', default_address), notes = coalesce(p->>'notes', notes)
    where business_id = p_business and id = v;
    if not found then raise exception 'not_found' using detail = 'Customer not found.'; end if;
    perform app.audit(p_business, 'customer.update', 'customer', v::text);
  end if;
  return v;
end $$;

-- ── Orders ──────────────────────────────────────────────────────────────────
-- Create or replace a DRAFT order. Totals are computed here, never trusted from the client.
-- p: {id?, channel_code, external_ref?, customer_id? | customer:{name,phone,email,instagram}, ship_to:{…},
--     lines:[{variant_id, qty, unit_price_paise?}], discount_paise, shipping_paise, payment_method, notes}
create function public.save_order(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  o public.orders;
  v_channel uuid;
  v_customer uuid := nullif(p->>'customer_id', '')::uuid;
  v_prefix text;
  v_ref text;
  l jsonb;
  var record;
  v_qty int; v_price bigint;
  v_sub bigint := 0;
  v_disc bigint := coalesce((p->>'discount_paise')::bigint, 0);
  v_ship bigint := coalesce((p->>'shipping_paise')::bigint, 0);
begin
  perform app.require(p_business, 'sales.manage');
  select id into v_channel from public.channels where business_id = p_business and code = coalesce(p->>'channel_code', 'instagram') and active;
  if v_channel is null then raise exception 'invalid_input' using detail = 'Unknown sales channel.'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'invalid_input' using detail = 'Add at least one item.'; end if;
  if v_disc < 0 or v_ship < 0 then raise exception 'invalid_amount'; end if;

  if v_customer is null and p ? 'customer' and length(trim(coalesce(p->'customer'->>'name', ''))) > 0 then
    v_customer := public.save_customer(p_business, p->'customer');
  end if;

  if v_id is null then
    select order_ref_prefix into v_prefix from public.business_settings where business_id = p_business;
    v_ref := app.next_ref(p_business, 'order', v_prefix, 6);
    insert into public.orders (business_id, ref, channel_id, external_ref, customer_id, payment_method, ship_to, notes, created_by)
    values (p_business, v_ref, v_channel, nullif(trim(p->>'external_ref'), ''), v_customer, coalesce(nullif(p->>'payment_method', ''), 'upi'),
            p->'ship_to', coalesce(p->>'notes', ''), auth.uid())
    returning * into o;
  else
    o := app.lock_order(p_business, v_id);
    if o.order_status <> 'draft' then raise exception 'invalid_state' using detail = 'Only draft orders can be edited.'; end if;
    update public.orders set channel_id = v_channel, external_ref = nullif(trim(p->>'external_ref'), ''), customer_id = v_customer,
      payment_method = coalesce(nullif(p->>'payment_method', ''), payment_method), ship_to = p->'ship_to',
      notes = coalesce(p->>'notes', notes), updated_at = now()
    where id = o.id;
    delete from public.order_lines where order_id = o.id;
  end if;

  for l in select * from jsonb_array_elements(p->'lines') loop
    select v.id, v.sku, v.price_paise, v.active, pr.title, v.colour, v.size, si.id as item_id
    into var
    from public.variants v join public.products pr on pr.id = v.product_id
    join public.stock_items si on si.variant_id = v.id
    where v.business_id = p_business and v.id = (l->>'variant_id')::uuid;
    if var.id is null then raise exception 'not_found' using detail = 'Product variant not found.'; end if;
    if not var.active then raise exception 'invalid_input' using detail = format('%s is not active.', var.sku); end if;
    v_qty := (l->>'qty')::int;
    if coalesce(v_qty, 0) <= 0 then raise exception 'invalid_quantity' using detail = format('%s: quantity must be above zero.', var.sku); end if;
    v_price := coalesce((l->>'unit_price_paise')::bigint, var.price_paise);
    if v_price < 0 then raise exception 'invalid_amount'; end if;
    insert into public.order_lines (business_id, order_id, variant_id, stock_item_id, sku_snapshot, title_snapshot, qty, unit_price_paise, line_total_paise)
    values (p_business, o.id, var.id, var.item_id, var.sku, var.title || ' · ' || var.colour || ' · ' || var.size, v_qty, v_price, v_qty * v_price);
    v_sub := v_sub + v_qty * v_price;
  end loop;
  if v_disc > v_sub then raise exception 'invalid_amount' using detail = 'Discount cannot exceed the subtotal.'; end if;

  update public.orders set subtotal_paise = v_sub, discount_paise = v_disc, shipping_paise = v_ship,
    total_paise = v_sub - v_disc + v_ship, updated_at = now()
  where id = o.id;
  perform app.audit(p_business, case when v_id is null then 'order.create' else 'order.update' end, 'order', o.id::text,
                    jsonb_build_object('ref', o.ref, 'total_paise', v_sub - v_disc + v_ship));
  return jsonb_build_object('order_id', o.id, 'ref', o.ref);
exception when unique_violation then
  raise exception 'duplicate_order' using detail = 'An order with this channel reference already exists.';
end $$;

-- Confirm: reserve every line atomically, or fail with insufficient_stock.
create function public.confirm_order(p_business uuid, p_order uuid, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  o public.orders;
  ln record;
  v_loc uuid;
  b public.stock_balances;
  v_reserved int;
  v_expiry int;
begin
  perform app.require(p_business, 'sales.manage');
  v_prev := app.idem_begin(p_business, 'confirm_order', p_idempotency_key, jsonb_build_object('o', p_order));
  if v_prev is not null then return v_prev; end if;
  o := app.lock_order(p_business, p_order);
  if o.order_status <> 'draft' then raise exception 'invalid_state' using detail = format('Order %s is %s.', o.ref, o.order_status); end if;
  v_loc := app.default_location(p_business);
  select reservation_expiry_hours into v_expiry from public.business_settings where business_id = p_business;

  -- lock balance rows in deterministic order, then check every line
  for ln in
    select ol.stock_item_id, sum(ol.qty) as qty, min(ol.sku_snapshot) as sku
    from public.order_lines ol where ol.order_id = o.id
    group by ol.stock_item_id order by ol.stock_item_id
  loop
    b := app.lock_balance(p_business, ln.stock_item_id, v_loc, 'stock');
    v_reserved := app.active_reserved(ln.stock_item_id, v_loc);
    if b.on_hand - v_reserved < ln.qty then
      raise exception 'insufficient_stock' using detail = format('%s: %s available, %s needed.', ln.sku, greatest(b.on_hand - v_reserved, 0), ln.qty);
    end if;
  end loop;

  insert into public.reservations (business_id, order_line_id, item_id, location_id, qty, expires_at)
  select p_business, ol.id, ol.stock_item_id, v_loc, ol.qty,
         case when v_expiry is null then null else now() + make_interval(hours => v_expiry) end
  from public.order_lines ol where ol.order_id = o.id;

  update public.orders set order_status = 'confirmed', fulfilment_status = 'allocated', confirmed_at = now(), updated_at = now()
  where id = o.id;
  perform app.audit(p_business, 'order.confirm', 'order', o.id::text, jsonb_build_object('ref', o.ref));
  return app.idem_finish(p_business, 'confirm_order', p_idempotency_key, jsonb_build_object('status', 'confirmed', 'ref', o.ref));
end $$;

create function public.pack_order(p_business uuid, p_order uuid, p_checklist jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders;
begin
  perform app.require(p_business, 'operations');
  o := app.lock_order(p_business, p_order);
  if o.order_status <> 'confirmed' or o.fulfilment_status not in ('allocated','picking','qc') then
    raise exception 'invalid_state' using detail = 'Only allocated, confirmed orders can be packed.';
  end if;
  update public.orders set fulfilment_status = 'packed', packing_checklist = coalesce(p_checklist, '{}'::jsonb), updated_at = now() where id = o.id;
  perform app.audit(p_business, 'order.pack', 'order', o.id::text, jsonb_build_object('ref', o.ref));
end $$;

-- Dispatch the whole order: consume reservations, remove stock at weighted
-- average cost, store the shipment, recognise revenue+COGS per policy.
-- p: {courier, awb, tracking_url, shipping_cost_paise?, shipping_paid_from_account_id?}
create function public.dispatch_order(p_business uuid, p_order uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  o public.orders;
  ln record;
  r public.reservations;
  b public.stock_balances;
  v_value bigint;
  v_ship uuid;
  v_policy text;
  v_cost bigint := coalesce((p->>'shipping_cost_paise')::bigint, 0);
  v_total_cost bigint := 0;
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'dispatch_order', p_idempotency_key, jsonb_build_object('o', p_order, 'p', p));
  if v_prev is not null then return v_prev; end if;
  o := app.lock_order(p_business, p_order);
  if o.order_status <> 'confirmed' or o.fulfilment_status not in ('allocated','packed','picking','qc') then
    raise exception 'invalid_state' using detail = format('Order %s is %s / %s.', o.ref, o.order_status, o.fulfilment_status);
  end if;
  if v_cost < 0 then raise exception 'invalid_amount'; end if;
  select revenue_recognition into v_policy from public.business_settings where business_id = p_business;

  for ln in
    select ol.* from public.order_lines ol where ol.order_id = o.id order by ol.stock_item_id, ol.id
  loop
    select * into r from public.reservations where order_line_id = ln.id and state = 'active' for update;
    if not found then raise exception 'invalid_state' using detail = format('%s has no stock allocated.', ln.sku_snapshot); end if;
    b := app.lock_balance(p_business, ln.stock_item_id, r.location_id, 'stock');
    if r.expires_at is not null and r.expires_at <= now() then
      -- expired hold: only proceed if the units are still free
      if b.on_hand - app.active_reserved(ln.stock_item_id, r.location_id) < ln.qty then
        raise exception 'reservation_expired' using detail = format('%s: the hold expired and the stock is now promised elsewhere.', ln.sku_snapshot);
      end if;
    end if;
    update public.reservations set state = 'consumed', closed_at = now() where id = r.id;
    v_value := app.apply_movement(p_business, ln.stock_item_id, r.location_id, 'stock', -ln.qty, 'sale_dispatch', 'order', o.id::text,
                                  'Dispatched ' || o.ref);
    update public.order_lines set dispatched_qty = qty, unit_cost_paise = round(v_value::numeric / ln.qty)::bigint, cost_total_paise = v_value where id = ln.id;
    v_total_cost := v_total_cost + v_value;
  end loop;

  insert into public.shipments (business_id, order_id, courier, awb, tracking_url, shipping_cost_paise, created_by)
  values (p_business, o.id, coalesce(p->>'courier', ''), coalesce(p->>'awb', ''), coalesce(p->>'tracking_url', ''), v_cost, auth.uid())
  returning id into v_ship;
  update public.orders set fulfilment_status = 'dispatched', dispatched_at = now(), updated_at = now() where id = o.id;

  if v_policy = 'dispatch' then
    perform app.recognise_revenue(p_business, o.id, 'inventory');
  elsif v_total_cost > 0 then
    perform app.post_journal(p_business, current_date, 'Dispatched (awaiting delivery) ' || o.ref, 'order_dispatch', o.id::text,
                             app.dr_cr(app.account(p_business, 'goods_in_transit'), app.account(p_business, 'inventory'), v_total_cost));
  end if;

  if v_cost > 0 and nullif(p->>'shipping_paid_from_account_id', '') is not null then
    perform app.check_account(p_business, (p->>'shipping_paid_from_account_id')::uuid, true);
    perform app.post_journal(p_business, current_date, 'Courier · ' || o.ref, 'shipment', v_ship::text,
                             app.dr_cr(app.account(p_business, 'shipping_expense'), (p->>'shipping_paid_from_account_id')::uuid, v_cost, 'Courier charge'));
  end if;

  perform app.audit(p_business, 'order.dispatch', 'order', o.id::text,
                    jsonb_build_object('ref', o.ref, 'courier', p->>'courier', 'awb', p->>'awb'));
  return app.idem_finish(p_business, 'dispatch_order', p_idempotency_key, jsonb_build_object('shipment_id', v_ship, 'cost_paise', v_total_cost));
end $$;

create function public.mark_delivered(p_business uuid, p_order uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; v_policy text;
begin
  perform app.require(p_business, 'operations');
  o := app.lock_order(p_business, p_order);
  if o.fulfilment_status not in ('dispatched','failed_delivery') then raise exception 'invalid_state' using detail = 'Order is not out for delivery.'; end if;
  update public.orders set fulfilment_status = 'delivered', delivered_at = now(), updated_at = now() where id = o.id;
  update public.shipments set status = 'delivered', delivered_at = now() where order_id = o.id and status = 'dispatched';
  select revenue_recognition into v_policy from public.business_settings where business_id = p_business;
  if v_policy = 'delivery' then
    perform app.recognise_revenue(p_business, o.id, 'goods_in_transit');
  end if;
  perform app.audit(p_business, 'order.delivered', 'order', o.id::text, jsonb_build_object('ref', o.ref));
end $$;

create function public.mark_delivery_failed(p_business uuid, p_order uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders;
begin
  perform app.require(p_business, 'operations');
  o := app.lock_order(p_business, p_order);
  if o.fulfilment_status <> 'dispatched' then raise exception 'invalid_state'; end if;
  update public.orders set fulfilment_status = 'failed_delivery', notes = notes || E'\nDelivery failed: ' || coalesce(p_note, ''), updated_at = now()
  where id = o.id;
  update public.shipments set status = 'failed' where order_id = o.id and status = 'dispatched';
  perform app.audit(p_business, 'order.delivery_failed', 'order', o.id::text, jsonb_build_object('note', p_note));
end $$;

-- Cancel before dispatch only. Releases reservations; any money received becomes refund_pending.
create function public.cancel_order(p_business uuid, p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders;
begin
  perform app.require(p_business, 'sales.manage');
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using detail = 'Say why it is cancelled.'; end if;
  o := app.lock_order(p_business, p_order);
  if o.order_status = 'cancelled' then raise exception 'invalid_state' using detail = 'Already cancelled.'; end if;
  if exists (select 1 from public.order_lines where order_id = o.id and dispatched_qty > 0) then
    raise exception 'already_dispatched' using detail = 'This order has shipped; start a return instead.';
  end if;
  update public.reservations set state = 'released', closed_at = now()
  where state = 'active' and order_line_id in (select id from public.order_lines where order_id = o.id);
  update public.orders set order_status = 'cancelled', fulfilment_status = 'unallocated', cancel_reason = p_reason, updated_at = now()
  where id = o.id returning * into o;
  update public.orders set payment_status = app.payment_status(o) where id = o.id;
  perform app.audit(p_business, 'order.cancel', 'order', o.id::text, jsonb_build_object('ref', o.ref, 'reason', p_reason));
  return jsonb_build_object('payment_status', app.payment_status(o));
end $$;

-- Money received from the customer (UPI, COD remittance, marketplace settlement…).
create function public.record_order_payment(p_business uuid, p_order uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  o public.orders;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_account uuid := (p->>'account_id')::uuid;
  v_entry uuid;
  v_credit uuid;
begin
  perform app.require_any(p_business, array['finance.post','sales.manage']);
  v_prev := app.idem_begin(p_business, 'record_order_payment', p_idempotency_key, jsonb_build_object('o', p_order, 'p', p));
  if v_prev is not null then return v_prev; end if;
  o := app.lock_order(p_business, p_order);
  if o.order_status = 'draft' then raise exception 'invalid_state' using detail = 'Confirm the order before recording payment.'; end if;
  if coalesce(v_amount, 0) <= 0 or v_amount > o.total_paise - (o.paid_paise - o.refunded_paise) then
    raise exception 'invalid_amount' using detail = format('Up to ₹%s is outstanding.',
      to_char(greatest(o.total_paise - (o.paid_paise - o.refunded_paise), 0) / 100.0, 'FM999999990.00'));
  end if;
  perform app.check_account(p_business, v_account, true);
  v_credit := case when o.revenue_entry_id is not null then app.account(p_business, 'receivables') else app.account(p_business, 'customer_advances') end;
  v_entry := app.post_journal(p_business, coalesce(nullif(p->>'paid_date', '')::date, current_date),
                              'Payment ' || o.ref || coalesce(' · ' || nullif(p->>'reference', ''), ''), 'order_payment', o.id::text,
                              app.dr_cr(v_account, v_credit, v_amount, 'Customer payment'));
  insert into public.payments (business_id, order_id, kind, account_id, method, amount_paise, paid_date, reference, journal_entry_id, created_by)
  values (p_business, o.id, 'receipt', v_account, coalesce(nullif(p->>'method', ''), o.payment_method), v_amount,
          coalesce(nullif(p->>'paid_date', '')::date, current_date), coalesce(p->>'reference', ''), v_entry, auth.uid());
  update public.orders set paid_paise = paid_paise + v_amount, updated_at = now() where id = o.id returning * into o;
  update public.orders set payment_status = app.payment_status(o) where id = o.id;
  perform app.audit(p_business, 'order.payment', 'order', o.id::text, jsonb_build_object('ref', o.ref, 'amount_paise', v_amount));
  return app.idem_finish(p_business, 'record_order_payment', p_idempotency_key,
                         jsonb_build_object('journal_entry_id', v_entry, 'payment_status', app.payment_status(o)));
end $$;

-- Record a refund actually paid out. Never more than the net amount paid.
create function public.record_refund(p_business uuid, p_order uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  o public.orders;
  v_amount bigint := (p->>'amount_paise')::bigint;
  v_account uuid := (p->>'account_id')::uuid;
  v_entry uuid;
  v_debit uuid;
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'record_refund', p_idempotency_key, jsonb_build_object('o', p_order, 'p', p));
  if v_prev is not null then return v_prev; end if;
  o := app.lock_order(p_business, p_order);
  if coalesce(v_amount, 0) <= 0 or v_amount > o.paid_paise - o.refunded_paise then
    raise exception 'refund_exceeds_paid' using detail = format('At most ₹%s can be refunded.',
      to_char((o.paid_paise - o.refunded_paise) / 100.0, 'FM999999990.00'));
  end if;
  if length(trim(coalesce(p->>'reference', ''))) < 3 then
    raise exception 'evidence_required' using detail = 'Add the refund transaction reference as evidence.';
  end if;
  perform app.check_account(p_business, v_account, true);
  v_debit := case when o.revenue_entry_id is not null then app.account(p_business, 'sales_returns') else app.account(p_business, 'customer_advances') end;
  v_entry := app.post_journal(p_business, coalesce(nullif(p->>'paid_date', '')::date, current_date), 'Refund ' || o.ref || ' · ' || (p->>'reference'),
                              'order_refund', o.id::text, app.dr_cr(v_debit, v_account, v_amount, 'Customer refund'));
  insert into public.payments (business_id, order_id, kind, account_id, method, amount_paise, paid_date, reference, journal_entry_id, created_by)
  values (p_business, o.id, 'refund', v_account, coalesce(nullif(p->>'method', ''), 'upi'), v_amount,
          coalesce(nullif(p->>'paid_date', '')::date, current_date), p->>'reference', v_entry, auth.uid());
  update public.orders set refunded_paise = refunded_paise + v_amount, updated_at = now() where id = o.id returning * into o;
  update public.orders set payment_status = app.payment_status(o) where id = o.id;
  perform app.audit(p_business, 'order.refund', 'order', o.id::text, jsonb_build_object('ref', o.ref, 'amount_paise', v_amount));
  return app.idem_finish(p_business, 'record_refund', p_idempotency_key,
                         jsonb_build_object('journal_entry_id', v_entry, 'payment_status', app.payment_status(o)));
end $$;

-- ── Returns ─────────────────────────────────────────────────────────────────
-- p: {kind: return|rto|exchange, reason, lines:[{order_line_id, qty}]}
create function public.create_return(p_business uuid, p_order uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders;
  v uuid; v_ref text;
  l jsonb;
  ol public.order_lines;
  v_open int;
begin
  perform app.require_any(p_business, array['sales.manage','operations']);
  o := app.lock_order(p_business, p_order);
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'invalid_input' using detail = 'Choose items to return.'; end if;
  v_ref := app.next_ref(p_business, 'return', 'RET-', 5);
  insert into public.returns (business_id, ref, order_id, reason, kind, created_by)
  values (p_business, v_ref, o.id, trim(coalesce(p->>'reason', '')), coalesce(nullif(p->>'kind', ''), 'return'), auth.uid())
  returning id into v;
  for l in select * from jsonb_array_elements(p->'lines') loop
    select * into ol from public.order_lines where business_id = p_business and id = (l->>'order_line_id')::uuid and order_id = o.id for update;
    if not found then raise exception 'not_found' using detail = 'Order line not found.'; end if;
    select coalesce(sum(rl.qty), 0) into v_open
    from public.return_lines rl join public.returns r on r.id = rl.return_id
    where rl.order_line_id = ol.id and r.status <> 'rejected';
    if (l->>'qty')::int <= 0 or v_open + (l->>'qty')::int > ol.dispatched_qty then
      raise exception 'return_exceeds_dispatched' using detail = format('%s: %s dispatched, %s already in returns.', ol.sku_snapshot, ol.dispatched_qty, v_open);
    end if;
    insert into public.return_lines (business_id, return_id, order_line_id, qty) values (p_business, v, ol.id, (l->>'qty')::int);
  end loop;
  perform app.audit(p_business, 'return.create', 'return', v::text, jsonb_build_object('ref', v_ref, 'order', o.ref, 'reason', p->>'reason'));
  return v;
end $$;

-- Physical receipt: goods go to QUARANTINE at their original cost. Nothing is
-- sellable until inspected.
create function public.receive_return(p_business uuid, p_return uuid, p_location uuid, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  r public.returns;
  o public.orders;
  x record;
  v_loc uuid := coalesce(p_location, app.default_location(p_business));
  v_value bigint := 0;
  v_line_value bigint;
  v_credit uuid;
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'receive_return', p_idempotency_key, jsonb_build_object('r', p_return, 'l', v_loc));
  if v_prev is not null then return v_prev; end if;
  select * into r from public.returns where business_id = p_business and id = p_return for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'requested' then raise exception 'invalid_state' using detail = format('Return is %s.', r.status); end if;
  perform app.check_location(p_business, v_loc);
  o := app.lock_order(p_business, r.order_id);

  for x in
    select rln.qty, rln.order_line_id, ol.stock_item_id, ol.cost_total_paise, ol.dispatched_qty from public.return_lines rln
    join public.order_lines ol on ol.id = rln.order_line_id
    where rln.return_id = r.id order by ol.stock_item_id
  loop
    v_line_value := round(coalesce(x.cost_total_paise, 0)::numeric * x.qty / greatest(x.dispatched_qty, 1))::bigint;
    perform app.apply_movement(p_business, x.stock_item_id, v_loc, 'quarantine', x.qty, 'return_receipt', 'return', r.id::text,
                               'Return ' || r.ref, v_line_value);
    update public.order_lines set returned_qty = returned_qty + x.qty where id = x.order_line_id;
    v_value := v_value + v_line_value;
  end loop;

  if v_value > 0 then
    -- reverse the cost: out of COGS if the sale was recognised, else out of goods-in-transit
    v_credit := case when o.revenue_entry_id is not null then app.account(p_business, 'cogs') else app.account(p_business, 'goods_in_transit') end;
    perform app.post_journal(p_business, current_date, 'Return received ' || r.ref, 'return', r.id::text,
                             app.dr_cr(app.account(p_business, 'inventory'), v_credit, v_value, 'Returned goods (quarantine)'));
  end if;
  update public.returns set status = 'received', location_id = v_loc, received_at = now() where id = r.id;
  if not exists (select 1 from public.order_lines where order_id = o.id and returned_qty < dispatched_qty) then
    update public.orders set fulfilment_status = 'returned', updated_at = now() where id = o.id;
  end if;
  update public.shipments set status = 'returned' where order_id = o.id and r.kind = 'rto';
  perform app.audit(p_business, 'return.receive', 'return', r.id::text, jsonb_build_object('ref', r.ref, 'value_paise', v_value));
  return app.idem_finish(p_business, 'receive_return', p_idempotency_key, jsonb_build_object('value_paise', v_value));
end $$;

-- Inspection decides each unit: restock (quarantine → stock) or write off.
-- p: {lines:[{return_line_id, restock_qty, write_off_qty}], note}
create function public.inspect_return(p_business uuid, p_return uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  r public.returns;
  l jsonb;
  x record;
  v_restock int; v_wo int;
  v_val bigint;
  v_wo_value bigint := 0;
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'inspect_return', p_idempotency_key, jsonb_build_object('r', p_return, 'p', p));
  if v_prev is not null then return v_prev; end if;
  select * into r from public.returns where business_id = p_business and id = p_return for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'received' then raise exception 'invalid_state' using detail = 'Receive the return before inspecting it.'; end if;

  for l in select * from jsonb_array_elements(coalesce(p->'lines', '[]')) loop
    select rln.id, rln.qty, ol.stock_item_id, ol.sku_snapshot into x from public.return_lines rln join public.order_lines ol on ol.id = rln.order_line_id
    where rln.return_id = r.id and rln.id = (l->>'return_line_id')::uuid;
    if x.id is null then raise exception 'not_found' using detail = 'Return line not found.'; end if;
    v_restock := coalesce((l->>'restock_qty')::int, 0);
    v_wo := coalesce((l->>'write_off_qty')::int, 0);
    if v_restock < 0 or v_wo < 0 or v_restock + v_wo <> x.qty then
      raise exception 'invalid_quantity' using detail = format('%s: decide every returned unit (restock + write-off = %s).', x.sku_snapshot, x.qty);
    end if;
    if v_restock > 0 then
      v_val := app.apply_movement(p_business, x.stock_item_id, r.location_id, 'quarantine', -v_restock, 'quarantine', 'return', r.id::text, 'Passed inspection ' || r.ref);
      perform app.apply_movement(p_business, x.stock_item_id, r.location_id, 'stock', v_restock, 'quarantine', 'return', r.id::text, 'Restocked ' || r.ref, v_val);
    end if;
    if v_wo > 0 then
      v_wo_value := v_wo_value + app.apply_movement(p_business, x.stock_item_id, r.location_id, 'quarantine', -v_wo, 'write_off', 'return', r.id::text,
                                                    'Damaged return ' || r.ref);
    end if;
    update public.return_lines set restocked_qty = v_restock, written_off_qty = v_wo where id = x.id;
  end loop;
  if exists (select 1 from public.return_lines where return_id = r.id and restocked_qty + written_off_qty < qty) then
    raise exception 'invalid_input' using detail = 'Inspect every line of the return.';
  end if;
  if v_wo_value > 0 then
    perform app.post_journal(p_business, current_date, 'Damaged return written off ' || r.ref, 'return', r.id::text,
                             app.dr_cr(app.account(p_business, 'write_offs'), app.account(p_business, 'inventory'), v_wo_value));
  end if;
  update public.returns set status = 'closed', closed_at = now(), notes = coalesce(p->>'note', notes) where id = r.id;
  perform app.audit(p_business, 'return.inspect', 'return', r.id::text, jsonb_build_object('ref', r.ref, 'written_off_paise', v_wo_value));
  return app.idem_finish(p_business, 'inspect_return', p_idempotency_key, jsonb_build_object('written_off_paise', v_wo_value));
end $$;

create function public.reject_return(p_business uuid, p_return uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require_any(p_business, array['sales.manage','operations']);
  update public.returns set status = 'rejected', notes = coalesce(p_note, ''), closed_at = now()
  where business_id = p_business and id = p_return and status = 'requested';
  if not found then raise exception 'invalid_state' using detail = 'Only requested returns can be rejected.'; end if;
  perform app.audit(p_business, 'return.reject', 'return', p_return::text, jsonb_build_object('note', p_note));
end $$;
