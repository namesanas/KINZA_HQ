-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · Phase 3 · Channels, CSV order import, settlements, marketing,
-- content studio, customer follow-ups
-- Manual first: metrics carry their source; no live marketplace/courier/social
-- API is called (adapters plug into the same import contract later).
-- ════════════════════════════════════════════════════════════════════════════

-- ── Channel listings: external listing id → internal variant (one inventory) ─
create table public.channel_listings (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  channel_id          uuid not null,
  variant_id          uuid not null,
  external_listing_id text not null check (length(trim(external_listing_id)) > 0),
  url                 text not null default '',
  status              text not null default 'active' check (status in ('active','paused','removed')),
  sync_state          text not null default 'manual' check (sync_state in ('manual','synced','error')),
  notes               text not null default '',
  created_at          timestamptz not null default now(),
  unique (business_id, channel_id, external_listing_id),
  foreign key (business_id, channel_id) references public.channels(business_id, id),
  foreign key (business_id, variant_id) references public.variants(business_id, id)
);
alter table public.channel_listings enable row level security;
create policy read_listings on public.channel_listings for select to authenticated using (app.is_member(business_id));

create function public.save_channel_listing(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := nullif(p->>'id', '')::uuid; v_channel uuid;
begin
  perform app.require(p_business, 'sales.manage');
  select id into v_channel from public.channels where business_id = p_business and code = p->>'channel_code';
  if v_channel is null then raise exception 'invalid_input' using detail = 'Unknown channel.'; end if;
  if v is null then
    insert into public.channel_listings (business_id, channel_id, variant_id, external_listing_id, url, status, notes)
    values (p_business, v_channel, (p->>'variant_id')::uuid, trim(p->>'external_listing_id'), coalesce(p->>'url', ''),
            coalesce(nullif(p->>'status', ''), 'active'), coalesce(p->>'notes', ''))
    returning id into v;
  else
    update public.channel_listings set channel_id = v_channel, variant_id = (p->>'variant_id')::uuid,
      external_listing_id = trim(p->>'external_listing_id'), url = coalesce(p->>'url', url),
      status = coalesce(nullif(p->>'status', ''), status), notes = coalesce(p->>'notes', notes)
    where business_id = p_business and id = v;
    if not found then raise exception 'not_found'; end if;
  end if;
  perform app.audit(p_business, 'listing.save', 'channel_listing', v::text, jsonb_build_object('external', p->>'external_listing_id', 'channel', p->>'channel_code'));
  return v;
exception when unique_violation then
  raise exception 'duplicate_listing' using detail = 'That listing id is already mapped on this channel.';
end $$;

create function public.save_channel(p_business uuid, p_code text, p_name text, p_kind text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require(p_business, 'sales.manage');
  insert into public.channels (business_id, code, name, kind, active)
  values (p_business, lower(trim(p_code)), trim(p_name), coalesce(nullif(p_kind, ''), 'marketplace'), coalesce(p_active, true))
  on conflict (business_id, code) do update set name = excluded.name, kind = excluded.kind, active = excluded.active
  returning id into v;
  perform app.audit(p_business, 'channel.save', 'channel', v::text, jsonb_build_object('code', p_code));
  return v;
end $$;

-- ── CSV order import ────────────────────────────────────────────────────────
-- rows: [{external_ref, sku? | listing_id?, qty, unit_price_paise?, customer_name?, phone?, email?,
--         address_line1?, city?, state?, pincode?, shipping_paise?, discount_paise?, payment_method?, notes?}]
-- Rows with the same external_ref form one order. Never duplicates: an
-- external_ref already imported on the channel (or repeated in the file) is
-- reported as a duplicate. p_dry_run validates only. Each order is created in
-- its own sub-transaction so one bad order never blocks the rest.
create table public.import_runs (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  channel_id   uuid not null,
  file_name    text not null default '',
  confirm      boolean not null default false,
  created      int not null default 0,
  duplicates   int not null default 0,
  errors       int not null default 0,
  report       jsonb not null default '[]'::jsonb,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  foreign key (business_id, channel_id) references public.channels(business_id, id)
);
alter table public.import_runs enable row level security;
create policy read_imports on public.import_runs for select to authenticated using (app.is_member(business_id));

create function app.import_resolve_variant(p_business uuid, p_channel uuid, r jsonb) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  if nullif(trim(r->>'listing_id'), '') is not null then
    select variant_id into v from public.channel_listings
    where business_id = p_business and channel_id = p_channel and external_listing_id = trim(r->>'listing_id') and status <> 'removed';
  end if;
  if v is null and nullif(trim(r->>'sku'), '') is not null then
    select id into v from public.variants where business_id = p_business and sku = upper(trim(r->>'sku')) and active;
  end if;
  return v;
end $$;

create function public.import_orders(p_business uuid, p_channel_code text, p_rows jsonb, p_dry_run boolean,
                                     p_confirm boolean default false, p_file_name text default '', p_idempotency_key text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  v_channel uuid;
  v_report jsonb := '[]'::jsonb;
  g record;
  r jsonb;
  v_variant uuid;
  v_lines jsonb;
  v_err text;
  v_res jsonb;
  v_created int := 0; v_dup int := 0; v_errors int := 0;
  v_first jsonb;
  v_status text;
  v_msg text; v_det text;
begin
  perform app.require(p_business, 'sales.manage');
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'invalid_input' using detail = 'The file has no rows.'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'invalid_input' using detail = 'Import at most 2,000 rows at a time.'; end if;
  select id into v_channel from public.channels where business_id = p_business and code = p_channel_code and active;
  if v_channel is null then raise exception 'invalid_input' using detail = 'Choose an active channel.'; end if;
  if not p_dry_run then
    v_prev := app.idem_begin(p_business, 'import_orders', p_idempotency_key, jsonb_build_object('c', p_channel_code, 'r', p_rows, 'k', p_confirm));
    if v_prev is not null then return v_prev; end if;
  end if;

  for g in
    select coalesce(nullif(trim(x->>'external_ref'), ''), '') as ext, jsonb_agg(x || jsonb_build_object('_row', n) order by n) as rows, min(n) as first_row
    from jsonb_array_elements(p_rows) with ordinality as t(x, n)
    group by 1 order by min(n)
  loop
    v_first := g.rows->0;
    v_err := null;
    if g.ext = '' then
      v_err := 'Missing order reference (external_ref).';
    elsif exists (select 1 from public.orders where business_id = p_business and channel_id = v_channel and external_ref = g.ext) then
      v_report := v_report || jsonb_build_object('row', g.first_row, 'external_ref', g.ext, 'status', 'duplicate',
                                                 'message', 'Already imported on this channel; skipped.',
                                                 'order_ref', (select ref from public.orders where business_id = p_business and channel_id = v_channel and external_ref = g.ext));
      v_dup := v_dup + 1;
      continue;
    end if;

    v_lines := '[]'::jsonb;
    if v_err is null then
      for r in select * from jsonb_array_elements(g.rows) loop
        v_variant := app.import_resolve_variant(p_business, v_channel, r);
        if v_variant is null then
          v_err := format('Row %s: no active product matches %s.', r->>'_row', concat_ws(' or ', 'SKU "' || nullif(trim(r->>'sku'), '') || '"', 'listing "' || nullif(trim(r->>'listing_id'), '') || '"'));
          exit;
        end if;
        if coalesce((r->>'qty')::int, 0) <= 0 then v_err := format('Row %s: quantity must be above zero.', r->>'_row'); exit; end if;
        if r ? 'unit_price_paise' and (r->>'unit_price_paise')::bigint < 0 then v_err := format('Row %s: price can''t be negative.', r->>'_row'); exit; end if;
        v_lines := v_lines || jsonb_strip_nulls(jsonb_build_object('variant_id', v_variant, 'qty', (r->>'qty')::int,
                                                                  'unit_price_paise', (r->>'unit_price_paise')::bigint));
      end loop;
    end if;

    if v_err is not null then
      v_report := v_report || jsonb_build_object('row', g.first_row, 'external_ref', g.ext, 'status', 'error', 'message', v_err);
      v_errors := v_errors + 1;
      continue;
    end if;

    if p_dry_run then
      v_report := v_report || jsonb_build_object('row', g.first_row, 'external_ref', g.ext, 'status', 'ready', 'lines', jsonb_array_length(v_lines));
      continue;
    end if;

    begin
      v_res := public.save_order(p_business, jsonb_build_object(
        'channel_code', p_channel_code, 'external_ref', g.ext, 'lines', v_lines,
        'customer', jsonb_strip_nulls(jsonb_build_object('name', nullif(trim(v_first->>'customer_name'), ''), 'phone', v_first->>'phone', 'email', v_first->>'email')),
        'ship_to', jsonb_strip_nulls(jsonb_build_object('name', v_first->>'customer_name', 'phone', v_first->>'phone', 'line1', v_first->>'address_line1',
                                                        'city', v_first->>'city', 'state', v_first->>'state', 'pincode', v_first->>'pincode')),
        'shipping_paise', coalesce((v_first->>'shipping_paise')::bigint, 0),
        'discount_paise', coalesce((v_first->>'discount_paise')::bigint, 0),
        'payment_method', coalesce(nullif(v_first->>'payment_method', ''), 'marketplace'),
        'notes', coalesce(v_first->>'notes', '') || ' (imported)'));
      v_status := 'created';
      if p_confirm then
        perform public.confirm_order(p_business, (v_res->>'order_id')::uuid, 'import-' || (v_res->>'order_id'));
        v_status := 'created_confirmed';
      end if;
      v_report := v_report || jsonb_build_object('row', g.first_row, 'external_ref', g.ext, 'status', v_status, 'order_ref', v_res->>'ref', 'order_id', v_res->>'order_id');
      v_created := v_created + 1;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
      v_report := v_report || jsonb_build_object('row', g.first_row, 'external_ref', g.ext, 'status', 'error',
                                                 'message', coalesce(nullif(v_det, ''), v_msg));
      v_errors := v_errors + 1;
    end;
  end loop;

  v_res := jsonb_build_object('dry_run', p_dry_run, 'created', v_created, 'duplicates', v_dup, 'errors', v_errors, 'report', v_report);
  if not p_dry_run then
    insert into public.import_runs (business_id, channel_id, file_name, confirm, created, duplicates, errors, report, created_by)
    values (p_business, v_channel, coalesce(p_file_name, ''), p_confirm, v_created, v_dup, v_errors, v_report, auth.uid());
    perform app.audit(p_business, 'orders.import', 'channel', v_channel::text,
                      jsonb_build_object('created', v_created, 'duplicates', v_dup, 'errors', v_errors, 'file', p_file_name));
    return app.idem_finish(p_business, 'import_orders', p_idempotency_key, v_res);
  end if;
  return v_res;
end $$;

-- ── Marketplace settlements ─────────────────────────────────────────────────
-- A payout covering several orders: gross per order, fees deducted, net received.
-- Dr money (net) + Dr platform fees / Cr receivables or customer advances (gross).
create table public.settlements (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  ref           text not null,
  channel_id    uuid not null,
  account_id    uuid not null,
  payout_date   date not null,
  reference     text not null default '',
  gross_paise   bigint not null check (gross_paise >= 0),
  fees_paise    bigint not null check (fees_paise >= 0),
  net_paise     bigint not null,
  journal_entry_id uuid not null,
  discrepancies jsonb not null default '[]'::jsonb,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (business_id, ref),
  unique (business_id, id),
  check (net_paise = gross_paise - fees_paise),
  foreign key (business_id, channel_id) references public.channels(business_id, id),
  foreign key (business_id, account_id) references public.accounts(business_id, id)
);
create table public.settlement_lines (
  id            bigint generated always as identity primary key,
  business_id   uuid not null,
  settlement_id uuid not null,
  order_id      uuid not null,
  gross_paise   bigint not null check (gross_paise > 0),
  fee_paise     bigint not null default 0 check (fee_paise >= 0),
  expected_paise bigint not null,
  unique (settlement_id, order_id),
  foreign key (business_id, settlement_id) references public.settlements(business_id, id),
  foreign key (business_id, order_id) references public.orders(business_id, id)
);
alter table public.settlements      enable row level security;
alter table public.settlement_lines enable row level security;
create policy read_settlements on public.settlements      for select to authenticated using (app.is_member(business_id));
create policy read_slines      on public.settlement_lines for select to authenticated using (app.is_member(business_id));

-- p: {channel_code, account_id, payout_date, reference, lines:[{order_id, gross_paise, fee_paise}]}
create function public.record_settlement(p_business uuid, p jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  v_channel uuid;
  v_account uuid := (p->>'account_id')::uuid;
  v_date date := coalesce(nullif(p->>'payout_date', '')::date, current_date);
  l jsonb;
  o public.orders;
  v_gross bigint := 0; v_fees bigint := 0;
  v_adv bigint := 0; v_rec bigint := 0;
  v_expected bigint;
  v_disc jsonb := '[]'::jsonb;
  v_lines jsonb;
  v_slines jsonb := '[]'::jsonb;
  v_entry uuid; v_id uuid; v_ref text;
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'record_settlement', p_idempotency_key, p);
  if v_prev is not null then return v_prev; end if;
  select id into v_channel from public.channels where business_id = p_business and code = p->>'channel_code';
  if v_channel is null then raise exception 'invalid_input' using detail = 'Unknown channel.'; end if;
  perform app.check_account(p_business, v_account, true);
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'invalid_input' using detail = 'Add the orders this payout covers.'; end if;

  v_ref := app.next_ref(p_business, 'settlement', 'SET-', 5);
  for l in select * from jsonb_array_elements(p->'lines') loop
    o := app.lock_order(p_business, (l->>'order_id')::uuid);
    if o.channel_id <> v_channel then raise exception 'invalid_input' using detail = format('%s is not a %s order.', o.ref, p->>'channel_code'); end if;
    if o.order_status = 'draft' then raise exception 'invalid_state' using detail = format('%s is still a draft.', o.ref); end if;
    v_expected := o.total_paise - (o.paid_paise - o.refunded_paise);
    if coalesce((l->>'gross_paise')::bigint, 0) <= 0 or (l->>'gross_paise')::bigint > v_expected then
      raise exception 'invalid_amount' using detail = format('%s: gross must be between ₹0.01 and the ₹%s still due.', o.ref, to_char(v_expected / 100.0, 'FM999999990.00'));
    end if;
    if (l->>'gross_paise')::bigint <> v_expected then
      v_disc := v_disc || jsonb_build_object('order_ref', o.ref, 'expected_paise', v_expected, 'gross_paise', (l->>'gross_paise')::bigint);
    end if;
    v_slines := v_slines || jsonb_build_object('order_id', o.id, 'gross', (l->>'gross_paise')::bigint, 'fee', coalesce((l->>'fee_paise')::bigint, 0), 'expected', v_expected);
    v_gross := v_gross + (l->>'gross_paise')::bigint;
    v_fees := v_fees + coalesce((l->>'fee_paise')::bigint, 0);
    if o.revenue_entry_id is null then v_adv := v_adv + (l->>'gross_paise')::bigint; else v_rec := v_rec + (l->>'gross_paise')::bigint; end if;
    update public.orders set paid_paise = paid_paise + (l->>'gross_paise')::bigint, updated_at = now() where id = o.id returning * into o;
    update public.orders set payment_status = app.payment_status(o) where id = o.id;
  end loop;
  if v_fees > v_gross then raise exception 'invalid_amount' using detail = 'Fees can''t exceed the gross amount.'; end if;

  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_account, 'debit', v_gross - v_fees, 'description', 'Payout received'));
  if v_fees > 0 then v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'fees'), 'debit', v_fees, 'description', 'Platform fees'); end if;
  if v_rec > 0 then v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'receivables'), 'credit', v_rec, 'description', 'Orders settled'); end if;
  if v_adv > 0 then v_lines := v_lines || jsonb_build_object('account_id', app.account(p_business, 'customer_advances'), 'credit', v_adv, 'description', 'Orders settled before revenue'); end if;
  v_entry := app.post_journal(p_business, v_date, 'Settlement ' || v_ref || coalesce(' · ' || nullif(p->>'reference', ''), ''), 'settlement', null, v_lines);

  insert into public.settlements (business_id, ref, channel_id, account_id, payout_date, reference, gross_paise, fees_paise, net_paise, journal_entry_id, discrepancies, created_by)
  values (p_business, v_ref, v_channel, v_account, v_date, coalesce(p->>'reference', ''), v_gross, v_fees, v_gross - v_fees, v_entry, v_disc, auth.uid())
  returning id into v_id;
  -- per-order payment records (gross) so order payment totals reconcile
  for l in select * from jsonb_array_elements(v_slines) loop
    insert into public.settlement_lines (business_id, settlement_id, order_id, gross_paise, fee_paise, expected_paise)
    values (p_business, v_id, (l->>'order_id')::uuid, (l->>'gross')::bigint, (l->>'fee')::bigint, (l->>'expected')::bigint);
    insert into public.payments (business_id, order_id, kind, account_id, method, amount_paise, paid_date, reference, journal_entry_id, created_by)
    values (p_business, (l->>'order_id')::uuid, 'receipt', v_account, 'marketplace', (l->>'gross')::bigint, v_date, 'Settlement ' || v_ref, v_entry, auth.uid());
  end loop;
  perform app.audit(p_business, 'settlement.record', 'settlement', v_id::text,
                    jsonb_build_object('ref', v_ref, 'gross_paise', v_gross, 'fees_paise', v_fees, 'discrepancies', jsonb_array_length(v_disc)));
  return app.idem_finish(p_business, 'record_settlement', p_idempotency_key,
                         jsonb_build_object('settlement_id', v_id, 'ref', v_ref, 'net_paise', v_gross - v_fees, 'discrepancies', v_disc));
end $$;

-- ── Marketing: campaigns, metrics, influencers, promotions ──────────────────
create table public.campaigns (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  channel       text not null default 'instagram',
  objective     text not null default 'sales' check (objective in ('awareness','engagement','traffic','leads','sales','launch')),
  status        text not null default 'planned' check (status in ('planned','active','paused','completed','cancelled')),
  owner_founder_id uuid,
  start_date    date,
  end_date      date,
  budget_paise  bigint check (budget_paise is null or budget_paise >= 0),
  product_ids   uuid[] not null default '{}',
  creative_refs text[] not null default '{}',
  notes         text not null default '',
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date),
  unique (business_id, id),
  foreign key (business_id, owner_founder_id) references public.founders(business_id, id)
);

-- Outcome numbers per day/period. `source` says where each number came from;
-- manual numbers are never presented as verified attribution.
create table public.campaign_metrics (
  id            bigint generated always as identity primary key,
  business_id   uuid not null,
  campaign_id   uuid not null,
  period_start  date not null,
  period_end    date not null,
  source        text not null default 'manual' check (source in ('manual','platform_export','imported')),
  source_note   text not null default '',
  spend_paise   bigint check (spend_paise is null or spend_paise >= 0),
  impressions   int, reach int, clicks int, visits int, leads int, orders int,
  revenue_paise bigint,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  check (period_end >= period_start),
  foreign key (business_id, campaign_id) references public.campaigns(business_id, id)
);

create table public.influencers (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  handle        text not null default '',
  platform      text not null default 'instagram',
  followers     int,
  contact       text not null default '',
  status        text not null default 'prospect' check (status in ('prospect','contacted','negotiating','agreed','content_live','paid','declined')),
  fee_paise     bigint check (fee_paise is null or fee_paise >= 0),
  gifted_items  text not null default '',
  deliverables  text not null default '',
  campaign_id   uuid,
  content_url   text not null default '',
  notes         text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (business_id, campaign_id) references public.campaigns(business_id, id)
);

create table public.promotions (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  code          text not null check (code ~ '^[A-Z0-9_-]{3,30}$'),
  description   text not null default '',
  kind          text not null check (kind in ('percent','fixed')),
  value         bigint not null check (value > 0),        -- percent ×100 (bps) or paise
  min_order_paise bigint not null default 0 check (min_order_paise >= 0),
  max_discount_paise bigint check (max_discount_paise is null or max_discount_paise > 0),
  starts_on     date,
  ends_on       date,
  usage_limit   int check (usage_limit is null or usage_limit > 0),
  active        boolean not null default true,
  campaign_id   uuid,
  created_at    timestamptz not null default now(),
  unique (business_id, code),
  check (kind <> 'percent' or value <= 10000),
  foreign key (business_id, campaign_id) references public.campaigns(business_id, id)
);
alter table public.orders add column discount_code text;

-- A code stays attached only while the discount on the order is the one the code produced.
create function app.orders_discount_code_guard() returns trigger
language plpgsql as $$
begin
  if old.discount_code is not null and new.discount_code is not distinct from old.discount_code
     and new.discount_paise is distinct from old.discount_paise
     and coalesce(current_setting('app.applying_code', true), '') <> '1' then
    new.discount_code := null;
  end if;
  return new;
end $$;
create trigger orders_discount_code_guard before update on public.orders for each row execute function app.orders_discount_code_guard();

-- Customer follow-ups (leads, repeat buyers, complaints)
create table public.follow_ups (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  customer_id   uuid,
  lead_name     text,
  contact       text not null default '',
  reason        text not null check (length(trim(reason)) > 0),
  owner_founder_id uuid,
  due_date      date,
  status        text not null default 'open' check (status in ('open','done','dropped')),
  outcome       text not null default '',
  created_by    uuid,
  created_at    timestamptz not null default now(),
  check (customer_id is not null or length(trim(coalesce(lead_name, ''))) > 0),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  foreign key (business_id, owner_founder_id) references public.founders(business_id, id)
);

-- ── Content studio ──────────────────────────────────────────────────────────
create table public.content_items (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  title         text not null check (length(trim(title)) > 0),
  format        text not null default 'reel' check (format in ('reel','post','carousel','story','video','photo_shoot','other')),
  platform      text not null default 'instagram',
  stage         text not null default 'idea' check (stage in ('idea','script','shoot','edit','review','approved','scheduled','published','archived')),
  owner_founder_id uuid,
  campaign_id   uuid,
  product_id    uuid,
  script        text not null default '',
  caption       text not null default '',
  shot_list     text not null default '',
  asset_refs    text[] not null default '{}',     -- vault:<id> or links to raw footage in shared storage
  planned_date  date,
  published_url text not null default '',
  published_at  timestamptz,
  -- manual engagement numbers with their source and date
  metrics       jsonb not null default '{}'::jsonb,
  metrics_source text not null default '',
  metrics_at    timestamptz,
  approved_by   uuid,
  approved_at   timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, owner_founder_id) references public.founders(business_id, id),
  foreign key (business_id, campaign_id) references public.campaigns(business_id, id),
  foreign key (business_id, product_id) references public.products(business_id, id)
);

alter table public.campaigns        enable row level security;
alter table public.campaign_metrics enable row level security;
alter table public.influencers      enable row level security;
alter table public.promotions       enable row level security;
alter table public.follow_ups       enable row level security;
alter table public.content_items    enable row level security;
create policy read_campaigns on public.campaigns        for select to authenticated using (app.is_member(business_id));
create policy read_cmetrics  on public.campaign_metrics for select to authenticated using (app.is_member(business_id));
create policy read_influencers on public.influencers    for select to authenticated using (app.is_member(business_id));
create policy read_promotions on public.promotions      for select to authenticated using (app.is_member(business_id));
create policy read_followups on public.follow_ups       for select to authenticated using (app.is_member(business_id));
create policy read_content   on public.content_items    for select to authenticated using (app.is_member(business_id));

-- Generic save for the simple marketing/content records: whitelisted columns only.
create function app.save_row(p_business uuid, p_table text, p jsonb, p_cols text[]) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := nullif(p->>'id', '')::uuid; c text; v_set text := ''; v_cols text := ''; v_vals text := '';
begin
  for c in select unnest(p_cols) loop
    if p ? c then
      v_set := v_set || format('%I = (jsonb_populate_record(null::public.%I, $1)).%I, ', c, p_table, c);
      v_cols := v_cols || format('%I, ', c);
      v_vals := v_vals || format('(jsonb_populate_record(null::public.%I, $1)).%I, ', p_table, c);
    end if;
  end loop;
  if v is null then
    execute format('insert into public.%I (business_id, %s) values ($2, %s) returning id', p_table, rtrim(v_cols, ', '), rtrim(v_vals, ', '))
      into v using p, p_business;
  else
    if v_set = '' then return v; end if;
    execute format('update public.%I set %s where business_id = $2 and id = $3 returning id', p_table, rtrim(v_set, ', '))
      into v using p, p_business, nullif(p->>'id', '')::uuid;
    if v is null then raise exception 'not_found'; end if;
  end if;
  return v;
end $$;

create function public.save_campaign(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require(p_business, 'sales.manage');
  v := app.save_row(p_business, 'campaigns', p || jsonb_build_object('updated_at', now()) || case when p ? 'id' then '{}'::jsonb else jsonb_build_object('created_by', auth.uid()) end,
                    array['name','channel','objective','status','owner_founder_id','start_date','end_date','budget_paise','product_ids','creative_refs','notes','updated_at','created_by']);
  perform app.audit(p_business, 'campaign.save', 'campaign', v::text, jsonb_build_object('name', p->>'name', 'status', p->>'status'));
  return v;
end $$;

create function public.add_campaign_metrics(p_business uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'sales.manage');
  if not exists (select 1 from public.campaigns where business_id = p_business and id = (p->>'campaign_id')::uuid) then raise exception 'not_found'; end if;
  if coalesce(p->>'source', 'manual') <> 'manual' and length(trim(coalesce(p->>'source_note', ''))) < 3 then
    raise exception 'reason_required' using detail = 'Say which report or export these numbers came from.';
  end if;
  insert into public.campaign_metrics (business_id, campaign_id, period_start, period_end, source, source_note, spend_paise, impressions, reach,
                                       clicks, visits, leads, orders, revenue_paise, created_by)
  select p_business, x.campaign_id, x.period_start, coalesce(x.period_end, x.period_start), coalesce(x.source, 'manual'), coalesce(x.source_note, ''),
         x.spend_paise, x.impressions, x.reach, x.clicks, x.visits, x.leads, x.orders, x.revenue_paise, auth.uid()
  from jsonb_populate_record(null::public.campaign_metrics, p) x;
  perform app.audit(p_business, 'campaign.metrics', 'campaign', p->>'campaign_id', jsonb_build_object('source', coalesce(p->>'source', 'manual')));
end $$;

create function public.save_influencer(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require(p_business, 'sales.manage');
  v := app.save_row(p_business, 'influencers', p || jsonb_build_object('updated_at', now()),
                    array['name','handle','platform','followers','contact','status','fee_paise','gifted_items','deliverables','campaign_id','content_url','notes','updated_at']);
  perform app.audit(p_business, 'influencer.save', 'influencer', v::text, jsonb_build_object('name', p->>'name', 'status', p->>'status'));
  return v;
end $$;

create function public.save_promotion(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require(p_business, 'sales.manage');
  v := app.save_row(p_business, 'promotions', case when p ? 'code' then p || jsonb_build_object('code', upper(trim(p->>'code'))) else p end,
                    array['code','description','kind','value','min_order_paise','max_discount_paise','starts_on','ends_on','usage_limit','active','campaign_id']);
  perform app.audit(p_business, 'promotion.save', 'promotion', v::text, jsonb_build_object('code', upper(p->>'code')));
  return v;
exception when unique_violation then
  raise exception 'duplicate_code' using detail = 'That code already exists.';
end $$;

-- Apply a discount code to a DRAFT order; the server computes the discount.
create function public.apply_discount_code(p_business uuid, p_order uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders; pr public.promotions; v_used int; v_disc bigint;
begin
  perform app.require(p_business, 'sales.manage');
  o := app.lock_order(p_business, p_order);
  if o.order_status <> 'draft' then raise exception 'invalid_state' using detail = 'Codes can only be applied to draft orders.'; end if;
  if p_code is null or trim(p_code) = '' then
    update public.orders set discount_code = null, discount_paise = 0, total_paise = subtotal_paise + shipping_paise, updated_at = now() where id = o.id;
    return jsonb_build_object('discount_paise', 0);
  end if;
  select * into pr from public.promotions where business_id = p_business and code = upper(trim(p_code));
  if not found or not pr.active then raise exception 'invalid_code' using detail = 'That code doesn''t exist or is switched off.'; end if;
  if (pr.starts_on is not null and current_date < pr.starts_on) or (pr.ends_on is not null and current_date > pr.ends_on) then
    raise exception 'invalid_code' using detail = 'That code isn''t valid today.';
  end if;
  if o.subtotal_paise < pr.min_order_paise then
    raise exception 'invalid_code' using detail = format('Needs an order of at least ₹%s.', to_char(pr.min_order_paise / 100.0, 'FM999999990.00'));
  end if;
  select count(*) into v_used from public.orders where business_id = p_business and discount_code = pr.code and order_status <> 'cancelled' and id <> o.id;
  if pr.usage_limit is not null and v_used >= pr.usage_limit then raise exception 'invalid_code' using detail = 'That code has been used up.'; end if;
  v_disc := case when pr.kind = 'percent' then round(o.subtotal_paise * pr.value / 10000.0)::bigint else pr.value end;
  v_disc := least(v_disc, coalesce(pr.max_discount_paise, v_disc), o.subtotal_paise);
  perform set_config('app.applying_code', '1', true);
  update public.orders set discount_code = pr.code, discount_paise = v_disc, total_paise = subtotal_paise - v_disc + shipping_paise, updated_at = now()
  where id = o.id;
  perform app.audit(p_business, 'order.discount', 'order', o.id::text, jsonb_build_object('ref', o.ref, 'code', pr.code, 'discount_paise', v_disc));
  return jsonb_build_object('discount_paise', v_disc, 'code', pr.code);
end $$;

create function public.save_follow_up(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require_any(p_business, array['sales.manage','operations']);
  v := app.save_row(p_business, 'follow_ups', p || case when p ? 'id' then '{}'::jsonb else jsonb_build_object('created_by', auth.uid()) end,
                    array['customer_id','lead_name','contact','reason','owner_founder_id','due_date','status','outcome','created_by']);
  perform app.audit(p_business, 'follow_up.save', 'follow_up', v::text, jsonb_build_object('status', p->>'status'));
  return v;
end $$;

-- Content items: content.manage edits; approval and publishing are recorded.
create function public.save_content_item(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_stage text := p->>'stage'; v_old text;
begin
  perform app.require(p_business, 'content.manage');
  if nullif(p->>'id', '') is not null then
    select stage into v_old from public.content_items where business_id = p_business and id = (p->>'id')::uuid;
  end if;
  if v_stage in ('scheduled','published') and coalesce(v_old, '') not in ('approved','scheduled','published') then
    raise exception 'approval_required' using detail = 'Approve the content before scheduling or publishing it.';
  end if;
  if v_stage = 'published' and length(trim(coalesce(p->>'published_url', ''))) = 0
     and not exists (select 1 from public.content_items where id = nullif(p->>'id', '')::uuid and published_url <> '') then
    raise exception 'invalid_input' using detail = 'Add the published link.';
  end if;
  v := app.save_row(p_business, 'content_items',
         p || jsonb_build_object('updated_at', now())
           || case when v_stage = 'approved' and coalesce(v_old, '') <> 'approved' then jsonb_build_object('approved_by', auth.uid(), 'approved_at', now()) else '{}'::jsonb end
           || case when v_stage = 'published' and coalesce(v_old, '') <> 'published' then jsonb_build_object('published_at', now()) else '{}'::jsonb end
           || case when p ? 'metrics' then jsonb_build_object('metrics_at', now()) else '{}'::jsonb end
           || case when p ? 'id' then '{}'::jsonb else jsonb_build_object('created_by', auth.uid()) end,
         array['title','format','platform','stage','owner_founder_id','campaign_id','product_id','script','caption','shot_list','asset_refs','planned_date',
               'published_url','published_at','metrics','metrics_source','metrics_at','approved_by','approved_at','updated_at','created_by']);
  if p ? 'metrics' and length(trim(coalesce(p->>'metrics_source', ''))) < 3 then
    raise exception 'reason_required' using detail = 'Say where the numbers came from (e.g. "Instagram Insights, 3 Dec").';
  end if;
  perform app.audit(p_business, 'content.save', 'content_item', v::text, jsonb_build_object('title', p->>'title', 'stage', v_stage));
  return v;
end $$;

-- ── Read models ─────────────────────────────────────────────────────────────
create view public.v_campaigns with (security_invoker = true) as
select c.*, f.full_name as owner_name,
       coalesce(m.spend, 0) as spend_paise, coalesce(m.revenue, 0) as revenue_paise, coalesce(m.orders, 0) as orders_count,
       coalesce(m.leads, 0) as leads_count, coalesce(m.clicks, 0) as clicks_count, coalesce(m.reach, 0) as reach_count, m.sources,
       case when coalesce(m.spend, 0) > 0 then round(coalesce(m.revenue, 0)::numeric / m.spend, 2) end as roas,
       case when coalesce(m.orders, 0) > 0 then round(coalesce(m.spend, 0)::numeric / m.orders) end as cost_per_order_paise,
       (select count(*) from public.orders o where o.business_id = c.business_id and o.discount_code in (select code from public.promotions pr where pr.campaign_id = c.id)
          and o.order_status <> 'cancelled') as code_orders
from public.campaigns c
left join public.founders f on f.id = c.owner_founder_id
left join lateral (
  select sum(spend_paise) spend, sum(revenue_paise) revenue, sum(orders) orders, sum(leads) leads, sum(clicks) clicks, sum(reach) reach,
         array_agg(distinct source) sources
  from public.campaign_metrics cm where cm.campaign_id = c.id) m on true;

create view public.v_promotions with (security_invoker = true) as
select pr.*, (select count(*) from public.orders o where o.business_id = pr.business_id and o.discount_code = pr.code and o.order_status <> 'cancelled') as times_used,
       (select coalesce(sum(o.discount_paise), 0) from public.orders o where o.business_id = pr.business_id and o.discount_code = pr.code and o.order_status <> 'cancelled') as discount_given_paise
from public.promotions pr;

create view public.v_content_items with (security_invoker = true) as
select ci.*, f.full_name as owner_name, c.name as campaign_name, p.title as product_title
from public.content_items ci
left join public.founders f on f.id = ci.owner_founder_id
left join public.campaigns c on c.id = ci.campaign_id
left join public.products p on p.id = ci.product_id;

create view public.v_follow_ups with (security_invoker = true) as
select fu.*, cu.name as customer_name, cu.phone as customer_phone, f.full_name as owner_name
from public.follow_ups fu left join public.customers cu on cu.id = fu.customer_id left join public.founders f on f.id = fu.owner_founder_id;

create view public.v_channel_listings with (security_invoker = true) as
select l.*, c.code as channel_code, c.name as channel_name, v.sku, p.title as product_title, v.size, v.colour
from public.channel_listings l join public.channels c on c.id = l.channel_id join public.variants v on v.id = l.variant_id join public.products p on p.id = v.product_id;

create view public.v_settlements with (security_invoker = true) as
select s.*, c.name as channel_name, a.name as account_name,
       (select count(*) from public.settlement_lines sl where sl.settlement_id = s.id) as order_count
from public.settlements s join public.channels c on c.id = s.channel_id join public.accounts a on a.id = s.account_id;

-- v_orders was created with o.* before discount_code existed: recreate it.
drop view if exists public.v_orders;
create view public.v_orders with (security_invoker = true) as
select o.*, c.code as channel_code, c.name as channel_name, cu.name as customer_name, cu.phone as customer_phone,
       (select coalesce(sum(qty), 0) from public.order_lines ol where ol.order_id = o.id) as item_count,
       (select string_agg(ol.title_snapshot || ' ×' || ol.qty, ', ' order by ol.sku_snapshot) from public.order_lines ol where ol.order_id = o.id) as items_summary,
       o.total_paise - (o.paid_paise - o.refunded_paise) as balance_due_paise,
       (select s.courier from public.shipments s where s.order_id = o.id order by s.dispatched_at desc limit 1) as courier,
       (select s.awb from public.shipments s where s.order_id = o.id order by s.dispatched_at desc limit 1) as awb,
       (select s.tracking_url from public.shipments s where s.order_id = o.id order by s.dispatched_at desc limit 1) as tracking_url
from public.orders o
join public.channels c on c.id = o.channel_id
left join public.customers cu on cu.id = o.customer_id;

-- grants (deny by default)
revoke all on all tables in schema public from anon, public;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.idempotency_keys, public.ref_counters from authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke all on all functions in schema app from public, anon, authenticated;
grant execute on function app.is_member(uuid) to authenticated;
grant execute on function app.uid() to authenticated;
