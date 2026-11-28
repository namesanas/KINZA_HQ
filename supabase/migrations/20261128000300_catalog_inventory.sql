-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0300 · Catalogue, suppliers and inventory
-- Stock is an append-only movement ledger plus a derived balance table
-- (item × location × state). Balances can never go negative and are only ever
-- changed by app.apply_movement, which also maintains weighted-average value.
--
-- Stock states:   stock       physically here and usable/sellable
--                 wip         issued to printing / production
--                 quarantine  returned / rejected / damaged, awaiting a decision
-- Available = stock − active reservations. Incoming purchase qty is NOT available.
-- ════════════════════════════════════════════════════════════════════════════

create table public.suppliers (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  kind          text not null default 'garments' check (kind in ('garments','printing','packaging','services','other')),
  contact_name  text,
  phone         text,
  email         text,
  payment_terms text,
  lead_time_days int check (lead_time_days is null or lead_time_days >= 0),
  min_order_qty int check (min_order_qty is null or min_order_qty >= 0),
  notes         text not null default '',
  active        boolean not null default true,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (business_id, id)
);

create table public.products (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  title         text not null check (length(trim(title)) > 0),
  collection    text not null default '',
  category      text not null default 'essentials',     -- essentials | trend_drop | signature | …
  description   text not null default '',
  care          text not null default '',
  fabric        text not null default '',
  gsm           int check (gsm is null or gsm > 0),
  design_ref    text not null default '',               -- design code / link to artwork
  status        text not null default 'draft' check (status in ('draft','active','archived')),
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (business_id, id)
);

create table public.variants (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null,
  product_id    uuid not null,
  sku           text not null check (sku ~ '^[A-Z0-9][A-Z0-9-]{1,60}$'),
  size          text not null default '',
  colour        text not null default '',
  price_paise   bigint not null check (price_paise >= 0),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (business_id, sku),
  unique (business_id, id),
  foreign key (business_id, product_id) references public.products(business_id, id)
);

create table public.stock_items (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  sku             text not null check (sku ~ '^[A-Z0-9][A-Z0-9-]{1,60}$'),
  name            text not null,
  kind            text not null check (kind in ('blank','packaging','finished','other')),
  variant_id      uuid,
  unit            text not null default 'pcs',
  reorder_point   int check (reorder_point is null or reorder_point >= 0),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (business_id, sku),
  unique (business_id, id),
  unique (business_id, variant_id),
  foreign key (business_id, variant_id) references public.variants(business_id, id),
  check ((kind = 'finished') = (variant_id is not null))
);

create table public.stock_locations (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  name         text not null,
  kind         text not null default 'internal' check (kind in ('internal','vendor','transit')),
  supplier_id  uuid,
  is_default   boolean not null default false,
  active       boolean not null default true,
  unique (business_id, name),
  unique (business_id, id),
  foreign key (business_id, supplier_id) references public.suppliers(business_id, id)
);
create unique index one_default_location on public.stock_locations (business_id) where is_default;

create table public.stock_balances (
  business_id  uuid not null,
  item_id      uuid not null,
  location_id  uuid not null,
  state        text not null check (state in ('stock','wip','quarantine')),
  on_hand      int not null default 0 check (on_hand >= 0),
  value_paise  bigint not null default 0 check (value_paise >= 0),
  updated_at   timestamptz not null default now(),
  primary key (item_id, location_id, state),
  check (on_hand > 0 or value_paise = 0),
  foreign key (business_id, item_id) references public.stock_items(business_id, id),
  foreign key (business_id, location_id) references public.stock_locations(business_id, id)
);

create table public.stock_movements (
  id             bigint generated always as identity primary key,
  business_id    uuid not null,
  item_id        uuid not null,
  location_id    uuid not null,
  state          text not null check (state in ('stock','wip','quarantine')),
  qty            int not null check (qty <> 0),
  value_paise    bigint not null,                 -- signed, same sign as qty
  movement_type  text not null check (movement_type in (
                   'opening_balance','purchase_receipt','production_issue','production_receipt','transfer',
                   'sale_dispatch','return_receipt','quarantine','write_off','supplier_return','adjustment','reversal')),
  source_type    text,
  source_id      text,
  reason         text not null default '',
  actor_user_id  uuid,
  created_at     timestamptz not null default now(),
  foreign key (business_id, item_id) references public.stock_items(business_id, id),
  foreign key (business_id, location_id) references public.stock_locations(business_id, id)
);
create index stock_movements_item on public.stock_movements (business_id, item_id, created_at desc);
create index stock_movements_source on public.stock_movements (business_id, source_type, source_id);
create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function app.forbid_mutation();

-- Reservations: allocated stock for confirmed orders (not a movement).
create table public.reservations (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null,
  order_line_id  uuid not null,
  item_id        uuid not null,
  location_id    uuid not null,
  qty            int not null check (qty > 0),
  state          text not null default 'active' check (state in ('active','consumed','released')),
  expires_at     timestamptz,
  created_at     timestamptz not null default now(),
  closed_at      timestamptz,
  foreign key (business_id, item_id) references public.stock_items(business_id, id),
  foreign key (business_id, location_id) references public.stock_locations(business_id, id)
);
-- one active reservation per order line (no duplicate reservation)
create unique index reservations_one_active on public.reservations (order_line_id) where state = 'active';
create index reservations_item on public.reservations (item_id, location_id) where state = 'active';

alter table public.suppliers       enable row level security;
alter table public.products        enable row level security;
alter table public.variants        enable row level security;
alter table public.stock_items     enable row level security;
alter table public.stock_locations enable row level security;
alter table public.stock_balances  enable row level security;
alter table public.stock_movements enable row level security;
alter table public.reservations    enable row level security;
create policy read_suppliers  on public.suppliers       for select to authenticated using (app.is_member(business_id));
create policy read_products   on public.products        for select to authenticated using (app.is_member(business_id));
create policy read_variants   on public.variants        for select to authenticated using (app.is_member(business_id));
create policy read_items      on public.stock_items     for select to authenticated using (app.is_member(business_id));
create policy read_locations  on public.stock_locations for select to authenticated using (app.is_member(business_id));
create policy read_balances   on public.stock_balances  for select to authenticated using (app.is_member(business_id));
create policy read_movements  on public.stock_movements for select to authenticated using (app.is_member(business_id));
create policy read_reservations on public.reservations  for select to authenticated using (app.is_member(business_id));

-- ════════════════════════════════════════════════════════════════════════════
-- Core stock primitive
-- ════════════════════════════════════════════════════════════════════════════

-- Lock (creating if needed) a balance row. Callers lock rows in a deterministic
-- order (item_id, location_id, state) to avoid deadlocks.
create function app.lock_balance(p_business uuid, p_item uuid, p_location uuid, p_state text) returns public.stock_balances
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.stock_balances;
begin
  insert into public.stock_balances (business_id, item_id, location_id, state)
  values (p_business, p_item, p_location, p_state)
  on conflict (item_id, location_id, state) do nothing;
  select * into b from public.stock_balances
  where item_id = p_item and location_id = p_location and state = p_state
  for update;
  return b;
end $$;

create function app.active_reserved(p_item uuid, p_location uuid) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(qty), 0)::int from public.reservations
  where item_id = p_item and location_id = p_location and state = 'active'
$$;

-- Apply one signed movement. Inbound needs p_value_paise (total value of the
-- units coming in, ≥ 0). Outbound value is computed at weighted average.
-- Returns the absolute value moved.
create function app.apply_movement(
  p_business uuid, p_item uuid, p_location uuid, p_state text, p_qty int,
  p_type text, p_source_type text, p_source_id text, p_reason text, p_value_paise bigint default null
) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.stock_balances;
  v_value bigint;
  v_sku text;
begin
  if p_qty = 0 or p_qty is null then raise exception 'invalid_quantity' using detail = 'Quantity cannot be zero.'; end if;
  b := app.lock_balance(p_business, p_item, p_location, p_state);

  if p_qty > 0 then
    if p_value_paise is null or p_value_paise < 0 then
      raise exception 'invalid_amount' using detail = 'Incoming stock needs a cost (0 or more).';
    end if;
    v_value := p_value_paise;
    update public.stock_balances
    set on_hand = on_hand + p_qty, value_paise = value_paise + v_value, updated_at = now()
    where item_id = p_item and location_id = p_location and state = p_state;
  else
    if b.on_hand + p_qty < 0 then
      select sku into v_sku from public.stock_items where id = p_item;
      raise exception 'insufficient_stock' using detail = format('%s: only %s in %s, tried to remove %s.', v_sku, b.on_hand, p_state, -p_qty);
    end if;
    -- weighted average: the last unit out takes all remaining value
    v_value := case when b.on_hand + p_qty = 0 then b.value_paise
                    else round(b.value_paise::numeric * (-p_qty) / b.on_hand)::bigint end;
    update public.stock_balances
    set on_hand = on_hand + p_qty, value_paise = value_paise - v_value, updated_at = now()
    where item_id = p_item and location_id = p_location and state = p_state;
    -- never let usable stock drop below what is promised to confirmed orders
    if p_state = 'stock' and b.on_hand + p_qty < app.active_reserved(p_item, p_location) then
      select sku into v_sku from public.stock_items where id = p_item;
      raise exception 'stock_reserved' using detail = format('%s: units are reserved for confirmed orders; release or dispatch them first.', v_sku);
    end if;
  end if;

  insert into public.stock_movements (business_id, item_id, location_id, state, qty, value_paise, movement_type,
                                      source_type, source_id, reason, actor_user_id)
  values (p_business, p_item, p_location, p_state, p_qty, case when p_qty > 0 then v_value else -v_value end, p_type,
          p_source_type, p_source_id, coalesce(p_reason, ''), auth.uid());
  return v_value;
end $$;

create function app.default_location(p_business uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select id into v from public.stock_locations where business_id = p_business and is_default;
  if v is null then raise exception 'no_default_location' using detail = 'Set a default stock location first.'; end if;
  return v;
end $$;

create function app.check_item(p_business uuid, p_item uuid) returns public.stock_items
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare i public.stock_items;
begin
  select * into i from public.stock_items where business_id = p_business and id = p_item;
  if not found then raise exception 'not_found' using detail = 'Stock item not found.'; end if;
  return i;
end $$;

create function app.check_location(p_business uuid, p_location uuid) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.stock_locations where business_id = p_business and id = p_location and active) then
    raise exception 'not_found' using detail = 'Stock location not found.';
  end if;
end $$;

create function app.require_any(p_business uuid, p_caps text[]) returns public.memberships
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m public.memberships;
begin
  m := app.member(p_business);
  if not (m.capabilities && p_caps) then
    raise exception 'forbidden' using detail = format('This action needs one of: %s.', array_to_string(p_caps, ', '));
  end if;
  return m;
end $$;

-- ════════════════════════════════════════════════════════════════════════════
-- Commands
-- ════════════════════════════════════════════════════════════════════════════

create function public.save_supplier(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := nullif(p->>'id', '')::uuid;
begin
  perform app.require(p_business, 'purchasing.manage');
  if length(trim(coalesce(p->>'name', ''))) = 0 then raise exception 'invalid_input' using detail = 'Supplier name is required.'; end if;
  if v is null then
    insert into public.suppliers (business_id, name, kind, contact_name, phone, email, payment_terms, lead_time_days, min_order_qty, notes, created_by)
    values (p_business, trim(p->>'name'), coalesce(nullif(p->>'kind', ''), 'garments'), p->>'contact_name', p->>'phone', p->>'email',
            p->>'payment_terms', (p->>'lead_time_days')::int, (p->>'min_order_qty')::int, coalesce(p->>'notes', ''), auth.uid())
    returning id into v;
    perform app.audit(p_business, 'supplier.create', 'supplier', v::text, jsonb_build_object('name', p->>'name'));
  else
    update public.suppliers set
      name = trim(p->>'name'), kind = coalesce(nullif(p->>'kind', ''), kind), contact_name = p->>'contact_name',
      phone = p->>'phone', email = p->>'email', payment_terms = p->>'payment_terms',
      lead_time_days = (p->>'lead_time_days')::int, min_order_qty = (p->>'min_order_qty')::int,
      notes = coalesce(p->>'notes', ''), active = coalesce((p->>'active')::boolean, active)
    where business_id = p_business and id = v;
    if not found then raise exception 'not_found' using detail = 'Supplier not found.'; end if;
    perform app.audit(p_business, 'supplier.update', 'supplier', v::text, jsonb_build_object('name', p->>'name'));
  end if;
  return v;
end $$;

create function public.save_location(p_business uuid, p_name text, p_kind text default 'internal', p_supplier uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require(p_business, 'operations');
  insert into public.stock_locations (business_id, name, kind, supplier_id)
  values (p_business, trim(p_name), coalesce(p_kind, 'internal'), p_supplier) returning id into v;
  perform app.audit(p_business, 'location.create', 'stock_location', v::text, jsonb_build_object('name', p_name));
  return v;
end $$;

-- Raw materials (blank tees, packaging…).
create function public.create_stock_item(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require_any(p_business, array['catalog.manage','purchasing.manage']);
  if coalesce(p->>'kind', '') not in ('blank','packaging','other') then
    raise exception 'invalid_input' using detail = 'Kind must be blank, packaging or other. Finished goods come from products.';
  end if;
  insert into public.stock_items (business_id, sku, name, kind, unit, reorder_point)
  values (p_business, upper(trim(p->>'sku')), trim(p->>'name'), p->>'kind', coalesce(nullif(p->>'unit', ''), 'pcs'),
          (p->>'reorder_point')::int)
  returning id into v;
  perform app.audit(p_business, 'stock_item.create', 'stock_item', v::text, jsonb_build_object('sku', upper(p->>'sku')));
  return v;
exception when unique_violation then
  raise exception 'duplicate_sku' using detail = format('SKU %s already exists.', upper(p->>'sku'));
end $$;

create function public.update_stock_item(p_business uuid, p_item uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require_any(p_business, array['catalog.manage','purchasing.manage','operations']);
  update public.stock_items set
    name = coalesce(nullif(trim(p->>'name'), ''), name),
    reorder_point = case when p ? 'reorder_point' then (p->>'reorder_point')::int else reorder_point end,
    active = coalesce((p->>'active')::boolean, active)
  where business_id = p_business and id = p_item;
  if not found then raise exception 'not_found' using detail = 'Stock item not found.'; end if;
  perform app.audit(p_business, 'stock_item.update', 'stock_item', p_item::text, p);
end $$;

-- Product + its size × colour variants (each variant gets a finished stock item).
-- p: {title, collection, category, description, care, fabric, gsm, design_ref, status,
--     sku_prefix: "KN-D001", price_paise, sizes:["S","M"], colours:[{"name":"Black","code":"BLK"}]}
create function public.create_product(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_product uuid;
  v_variant uuid;
  c jsonb;
  s text;
  v_sku text;
  v_prefix text := upper(trim(coalesce(p->>'sku_prefix', '')));
begin
  perform app.require(p_business, 'catalog.manage');
  if length(trim(coalesce(p->>'title', ''))) = 0 then raise exception 'invalid_input' using detail = 'Product title is required.'; end if;
  if v_prefix !~ '^[A-Z0-9][A-Z0-9-]{1,30}$' then raise exception 'invalid_input' using detail = 'SKU prefix like KN-D001 is required.'; end if;
  if coalesce((p->>'price_paise')::bigint, -1) < 0 then raise exception 'invalid_amount' using detail = 'Set a selling price.'; end if;
  if jsonb_array_length(coalesce(p->'sizes', '[]')) = 0 or jsonb_array_length(coalesce(p->'colours', '[]')) = 0 then
    raise exception 'invalid_input' using detail = 'Add at least one size and one colour.';
  end if;

  insert into public.products (business_id, title, collection, category, description, care, fabric, gsm, design_ref, status, created_by)
  values (p_business, trim(p->>'title'), coalesce(p->>'collection', ''), coalesce(nullif(p->>'category', ''), 'essentials'),
          coalesce(p->>'description', ''), coalesce(p->>'care', ''), coalesce(p->>'fabric', ''), (p->>'gsm')::int,
          coalesce(p->>'design_ref', ''), coalesce(nullif(p->>'status', ''), 'draft'), auth.uid())
  returning id into v_product;

  for c in select * from jsonb_array_elements(p->'colours') loop
    for s in select jsonb_array_elements_text(p->'sizes') loop
      v_sku := v_prefix || '-' || upper(trim(c->>'code')) || '-' || upper(trim(s));
      insert into public.variants (business_id, product_id, sku, size, colour, price_paise)
      values (p_business, v_product, v_sku, upper(trim(s)), trim(c->>'name'), (p->>'price_paise')::bigint)
      returning id into v_variant;
      insert into public.stock_items (business_id, sku, name, kind, variant_id, reorder_point)
      values (p_business, v_sku, trim(p->>'title') || ' · ' || trim(c->>'name') || ' · ' || upper(trim(s)), 'finished', v_variant,
              (p->>'reorder_point')::int);
    end loop;
  end loop;

  perform app.audit(p_business, 'product.create', 'product', v_product::text, jsonb_build_object('title', p->>'title', 'sku_prefix', v_prefix));
  return v_product;
exception when unique_violation then
  raise exception 'duplicate_sku' using detail = 'One of these SKUs already exists. Use a different prefix.';
end $$;

create function public.update_product(p_business uuid, p_product uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'catalog.manage');
  update public.products set
    title = coalesce(nullif(trim(p->>'title'), ''), title),
    collection = coalesce(p->>'collection', collection),
    category = coalesce(nullif(p->>'category', ''), category),
    description = coalesce(p->>'description', description),
    care = coalesce(p->>'care', care),
    fabric = coalesce(p->>'fabric', fabric),
    gsm = case when p ? 'gsm' then (p->>'gsm')::int else gsm end,
    design_ref = coalesce(p->>'design_ref', design_ref),
    status = coalesce(nullif(p->>'status', ''), status),
    updated_at = now()
  where business_id = p_business and id = p_product;
  if not found then raise exception 'not_found' using detail = 'Product not found.'; end if;
  perform app.audit(p_business, 'product.update', 'product', p_product::text, p - 'description');
end $$;

create function public.update_variant(p_business uuid, p_variant uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'catalog.manage');
  if p ? 'price_paise' and (p->>'price_paise')::bigint < 0 then raise exception 'invalid_amount'; end if;
  update public.variants set
    price_paise = coalesce((p->>'price_paise')::bigint, price_paise),
    active = coalesce((p->>'active')::boolean, active)
  where business_id = p_business and id = p_variant;
  if not found then raise exception 'not_found' using detail = 'Variant not found.'; end if;
  if p ? 'reorder_point' then
    update public.stock_items set reorder_point = (p->>'reorder_point')::int where business_id = p_business and variant_id = p_variant;
  end if;
  perform app.audit(p_business, 'variant.update', 'variant', p_variant::text, p);
end $$;

-- Stock count correction / opening balance. Never a direct edit: it is a
-- movement with a reason. Positive value goes against the chosen account.
-- p: {item_id, location_id?, state?, qty (signed), unit_cost_paise?, reason, kind: 'adjustment'|'opening_balance',
--     credit_account_id? (opening balance with value: who funded it), idempotency_key}
create function public.adjust_stock(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  v_item public.stock_items;
  v_loc uuid;
  v_state text := coalesce(nullif(p->>'state', ''), 'stock');
  v_qty int := (p->>'qty')::int;
  v_kind text := coalesce(nullif(p->>'kind', ''), 'adjustment');
  v_value bigint;
  v_entry uuid;
  v_counter uuid;
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'adjust_stock', p->>'idempotency_key', p - 'idempotency_key');
  if v_prev is not null then return v_prev; end if;
  if length(trim(coalesce(p->>'reason', ''))) < 3 then raise exception 'reason_required' using detail = 'Explain the correction.'; end if;
  if v_kind not in ('adjustment','opening_balance') then raise exception 'invalid_input'; end if;
  v_item := app.check_item(p_business, (p->>'item_id')::uuid);
  v_loc := coalesce(nullif(p->>'location_id', '')::uuid, app.default_location(p_business));
  perform app.check_location(p_business, v_loc);

  if v_qty > 0 then
    v_value := v_qty * coalesce((p->>'unit_cost_paise')::bigint, 0);
  end if;
  v_value := app.apply_movement(p_business, v_item.id, v_loc, v_state, v_qty, v_kind, 'adjustment', null, p->>'reason', v_value);

  if v_value > 0 then
    if v_kind = 'opening_balance' and v_qty > 0 then
      perform app.require(p_business, 'finance.post');
      v_counter := coalesce(nullif(p->>'credit_account_id', '')::uuid, app.account(p_business, 'retained_earnings'));
      perform app.check_account(p_business, v_counter);
      v_entry := app.post_journal(p_business, current_date, 'Opening stock · ' || v_item.sku, 'stock_adjustment', v_item.id::text,
                                  app.dr_cr(app.account(p_business, 'inventory'), v_counter, v_value));
    elsif v_qty > 0 then
      v_entry := app.post_journal(p_business, current_date, 'Stock count gain · ' || v_item.sku, 'stock_adjustment', v_item.id::text,
                                  app.dr_cr(app.account(p_business, 'inventory'), app.account(p_business, 'write_offs'), v_value));
    else
      v_entry := app.post_journal(p_business, current_date, 'Stock count loss · ' || v_item.sku, 'stock_adjustment', v_item.id::text,
                                  app.dr_cr(app.account(p_business, 'write_offs'), app.account(p_business, 'inventory'), v_value));
    end if;
  end if;

  perform app.audit(p_business, 'stock.' || v_kind, 'stock_item', v_item.id::text,
                    jsonb_build_object('sku', v_item.sku, 'qty', v_qty, 'state', v_state, 'reason', p->>'reason'));
  return app.idem_finish(p_business, 'adjust_stock', p->>'idempotency_key',
                         jsonb_build_object('value_paise', v_value, 'journal_entry_id', v_entry));
end $$;

-- Move units between states / locations (quarantine, release, transfer to a vendor…).
-- Paired movements in one transaction; value travels with the units.
create function public.transfer_stock(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  v_item public.stock_items;
  v_qty int := (p->>'qty')::int;
  v_from_loc uuid := coalesce(nullif(p->>'from_location_id', '')::uuid, app.default_location(p_business));
  v_to_loc   uuid := coalesce(nullif(p->>'to_location_id', '')::uuid, v_from_loc);
  v_from_state text := coalesce(nullif(p->>'from_state', ''), 'stock');
  v_to_state   text := coalesce(nullif(p->>'to_state', ''), 'stock');
  v_value bigint;
  v_type text;
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'transfer_stock', p->>'idempotency_key', p - 'idempotency_key');
  if v_prev is not null then return v_prev; end if;
  if coalesce(v_qty, 0) <= 0 then raise exception 'invalid_quantity' using detail = 'Quantity must be above zero.'; end if;
  if v_from_loc = v_to_loc and v_from_state = v_to_state then raise exception 'invalid_input' using detail = 'Choose a different destination.'; end if;
  if length(trim(coalesce(p->>'reason', ''))) < 3 then raise exception 'reason_required' using detail = 'Explain the move.'; end if;
  v_item := app.check_item(p_business, (p->>'item_id')::uuid);
  perform app.check_location(p_business, v_from_loc);
  perform app.check_location(p_business, v_to_loc);
  v_type := case when v_to_state = 'quarantine' or v_from_state = 'quarantine' then 'quarantine' else 'transfer' end;

  -- deterministic lock order
  if (v_from_loc::text || v_from_state) < (v_to_loc::text || v_to_state) then
    perform app.lock_balance(p_business, v_item.id, v_from_loc, v_from_state);
    perform app.lock_balance(p_business, v_item.id, v_to_loc, v_to_state);
  else
    perform app.lock_balance(p_business, v_item.id, v_to_loc, v_to_state);
    perform app.lock_balance(p_business, v_item.id, v_from_loc, v_from_state);
  end if;
  v_value := app.apply_movement(p_business, v_item.id, v_from_loc, v_from_state, -v_qty, v_type, 'transfer', null, p->>'reason');
  perform app.apply_movement(p_business, v_item.id, v_to_loc, v_to_state, v_qty, v_type, 'transfer', null, p->>'reason', v_value);
  perform app.audit(p_business, 'stock.transfer', 'stock_item', v_item.id::text,
                    jsonb_build_object('sku', v_item.sku, 'qty', v_qty, 'from', v_from_state, 'to', v_to_state, 'reason', p->>'reason'));
  return app.idem_finish(p_business, 'transfer_stock', p->>'idempotency_key', jsonb_build_object('value_paise', v_value));
end $$;

-- Write off damaged / lost units (expensed at their carrying value).
create function public.write_off_stock(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  v_item public.stock_items;
  v_loc uuid := coalesce(nullif(p->>'location_id', '')::uuid, app.default_location(p_business));
  v_state text := coalesce(nullif(p->>'state', ''), 'quarantine');
  v_qty int := (p->>'qty')::int;
  v_value bigint;
  v_entry uuid;
begin
  perform app.require(p_business, 'operations');
  v_prev := app.idem_begin(p_business, 'write_off_stock', p->>'idempotency_key', p - 'idempotency_key');
  if v_prev is not null then return v_prev; end if;
  if coalesce(v_qty, 0) <= 0 then raise exception 'invalid_quantity' using detail = 'Quantity must be above zero.'; end if;
  if length(trim(coalesce(p->>'reason', ''))) < 3 then raise exception 'reason_required' using detail = 'Explain the write-off.'; end if;
  v_item := app.check_item(p_business, (p->>'item_id')::uuid);
  v_value := app.apply_movement(p_business, v_item.id, v_loc, v_state, -v_qty, 'write_off', 'write_off', null, p->>'reason');
  if v_value > 0 then
    v_entry := app.post_journal(p_business, current_date, 'Write-off · ' || v_item.sku || ' · ' || (p->>'reason'), 'write_off', v_item.id::text,
                                app.dr_cr(app.account(p_business, 'write_offs'), app.account(p_business, 'inventory'), v_value));
  end if;
  perform app.audit(p_business, 'stock.write_off', 'stock_item', v_item.id::text,
                    jsonb_build_object('sku', v_item.sku, 'qty', v_qty, 'reason', p->>'reason', 'value_paise', v_value));
  return app.idem_finish(p_business, 'write_off_stock', p->>'idempotency_key', jsonb_build_object('value_paise', v_value, 'journal_entry_id', v_entry));
end $$;
