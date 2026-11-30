-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · Website orders inbox
-- Orders placed on kinzanoir.live arrive here (via the website's Cloudflare
-- Worker, which holds the service-role key; the public never touches the DB).
-- Nothing here moves stock or money: a founder reviews each request, maps its
-- items to product variants and converts it into a normal DRAFT order on the
-- "website" channel, or dismisses it.
-- ════════════════════════════════════════════════════════════════════════════

create table public.web_orders (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  external_ref    text not null check (external_ref ~ '^KN-[0-9]{6}-[0-9]{4,6}$'),
  kind            text not null default 'order' check (kind in ('order','quote','custom')),
  status          text not null default 'new' check (status in ('new','converted','dismissed')),
  customer        jsonb not null,                 -- {name, phone, email?, instagram?}
  ship_to         jsonb,                          -- {name, phone, line1, city, state?, pincode}
  payment_method  text not null default 'other',
  lines           jsonb not null,                 -- [{listing_id?, slug, title, colour, size, qty, unit_price_paise?, print_text?, custom?}]
  quoted_subtotal_paise bigint,                   -- as shown on the website (reference only, never trusted)
  quoted_shipping_paise bigint,
  quoted_total_paise    bigint,
  note            text not null default '',
  artwork         jsonb not null default '[]'::jsonb,   -- [{path, name, mime, size}] in the private "vault" bucket
  order_id        uuid,
  dismissed_reason text,
  received_at     timestamptz not null default now(),
  handled_by      uuid,
  handled_at      timestamptz,
  unique (business_id, external_ref),
  unique (business_id, id),
  foreign key (business_id, order_id) references public.orders(business_id, id)
);
create index web_orders_open on public.web_orders (business_id, status, received_at desc);
create index web_orders_phone on public.web_orders (business_id, (customer->>'phone'), received_at desc);
alter table public.web_orders enable row level security;
create policy read_web_orders on public.web_orders for select to authenticated using (app.is_member(business_id));

create view public.v_web_orders with (security_invoker = true) as
select w.*, o.ref as order_ref,
       coalesce((select sum((l->>'qty')::int) from jsonb_array_elements(w.lines) l), 0)::int as item_count
from public.web_orders w
left join public.orders o on o.id = w.order_id;

-- ── Receive (website server only) ───────────────────────────────────────────
-- Called by the website Worker after it has checked the bot challenge.
-- Validates and caps everything; a repeat of the same external_ref is a no-op.
create function public.receive_web_order(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ref   text := trim(coalesce(p->>'external_ref', ''));
  v_name  text := left(trim(coalesce(p->'customer'->>'name', '')), 80);
  v_phone text := regexp_replace(coalesce(p->'customer'->>'phone', ''), '[^0-9+]', '', 'g');
  v_lines jsonb := '[]'::jsonb;
  v_kind  text := coalesce(nullif(p->>'kind', ''), 'order');
  v_pay   text := lower(coalesce(p->>'payment_method', ''));
  v_existing public.web_orders;
  v_id uuid;
  l jsonb;
  v_qty int;
begin
  -- Belt and braces: grants already limit this to service_role, but a later
  -- blanket "grant execute … to authenticated" must not open it to logins.
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' and coalesce(current_setting('role', true), '') <> 'service_role' then
    raise exception 'forbidden' using detail = 'Only the website server can submit website orders.';
  end if;
  if not exists (select 1 from public.businesses where id = p_business) then raise exception 'not_found'; end if;
  if length(p::text) > 200000 then raise exception 'invalid_input' using detail = 'Order is too large.'; end if;
  if v_ref !~ '^KN-[0-9]{6}-[0-9]{4,6}$' then raise exception 'invalid_input' using detail = 'Bad order reference.'; end if;
  if v_kind not in ('order','quote','custom') then raise exception 'invalid_input' using detail = 'Bad order kind.'; end if;
  if length(v_name) = 0 then raise exception 'invalid_input' using detail = 'Name is required.'; end if;
  if length(regexp_replace(v_phone, '\D', '', 'g')) not between 10 and 15 then
    raise exception 'invalid_input' using detail = 'Enter a valid phone number.';
  end if;
  if coalesce(jsonb_typeof(p->'lines'), '') <> 'array' or jsonb_array_length(p->'lines') not between 1 and 50 then
    raise exception 'invalid_input' using detail = 'An order needs 1 to 50 items.';
  end if;

  select * into v_existing from public.web_orders where business_id = p_business and external_ref = v_ref;
  if found then
    -- same customer resubmitting (e.g. a retry) → no-op; anyone else → ask the website for a new reference
    if v_existing.customer->>'phone' = v_phone then
      return jsonb_build_object('id', v_existing.id, 'external_ref', v_ref, 'duplicate', true);
    end if;
    raise exception 'ref_taken' using detail = 'That order reference is already used.';
  end if;

  -- flood control: per phone number and overall
  if (select count(*) from public.web_orders where business_id = p_business and customer->>'phone' = v_phone
        and received_at > now() - interval '1 hour') >= 8
     or (select count(*) from public.web_orders where business_id = p_business and received_at > now() - interval '1 hour') >= 300 then
    raise exception 'rate_limited' using detail = 'Too many orders right now. Please message us on WhatsApp.';
  end if;

  for l in select * from jsonb_array_elements(p->'lines') loop
    v_qty := case when (l->>'qty') ~ '^[0-9]{1,4}$' then (l->>'qty')::int else 0 end;
    if v_qty < 1 then raise exception 'invalid_quantity' using detail = 'Each item needs a quantity from 1 to 9999.'; end if;
    v_lines := v_lines || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'listing_id', left(nullif(trim(l->>'listing_id'), ''), 120),
      'slug', left(coalesce(l->>'slug', ''), 80),
      'title', left(coalesce(nullif(trim(l->>'title'), ''), 'Item'), 120),
      'colour', left(coalesce(l->>'colour', ''), 60),
      'size', left(coalesce(l->>'size', ''), 20),
      'qty', v_qty,
      'unit_price_paise', case when (l->>'unit_price_paise') ~ '^[0-9]{1,9}$' then (l->>'unit_price_paise')::bigint end,
      'print_text', left(nullif(trim(l->>'print_text'), ''), 200),
      'custom', case when jsonb_typeof(l->'custom') = 'object' and length((l->'custom')::text) < 20000 then l->'custom' end)));
  end loop;

  insert into public.web_orders (business_id, external_ref, kind, customer, ship_to, payment_method, lines,
    quoted_subtotal_paise, quoted_shipping_paise, quoted_total_paise, note, artwork)
  values (p_business, v_ref, v_kind,
    jsonb_strip_nulls(jsonb_build_object('name', v_name, 'phone', v_phone,
      'email', left(nullif(trim(p->'customer'->>'email'), ''), 120),
      'instagram', left(nullif(trim(p->'customer'->>'instagram'), ''), 60))),
    case when jsonb_typeof(p->'ship_to') = 'object' then jsonb_strip_nulls(jsonb_build_object(
      'name', v_name, 'phone', v_phone,
      'line1', left(nullif(trim(p->'ship_to'->>'line1'), ''), 300),
      'city', left(nullif(trim(p->'ship_to'->>'city'), ''), 80),
      'state', left(nullif(trim(p->'ship_to'->>'state'), ''), 80),
      'pincode', left(nullif(regexp_replace(coalesce(p->'ship_to'->>'pincode', ''), '\D', '', 'g'), ''), 6))) end,
    case when v_pay like '%cod%' or v_pay like '%cash on%' then 'cod'
         when v_pay like '%upi%' then 'upi'
         when v_pay like '%bank%' then 'bank'
         else 'other' end,
    v_lines,
    case when (p->>'subtotal_paise') ~ '^[0-9]{1,10}$' then (p->>'subtotal_paise')::bigint end,
    case when (p->>'shipping_paise') ~ '^[0-9]{1,10}$' then (p->>'shipping_paise')::bigint end,
    case when (p->>'total_paise') ~ '^[0-9]{1,10}$' then (p->>'total_paise')::bigint end,
    left(coalesce(p->>'note', ''), 2000),
    case when jsonb_typeof(p->'artwork') = 'array' and jsonb_array_length(p->'artwork') <= 10 then
      (select coalesce(jsonb_agg(jsonb_build_object('path', a->>'path', 'name', left(coalesce(a->>'name', 'artwork'), 120),
                                                    'mime', left(coalesce(a->>'mime', ''), 80), 'size', (a->>'size')::bigint)), '[]'::jsonb)
       from jsonb_array_elements(p->'artwork') a
       where (a->>'path') like p_business::text || '/web-orders/%' and (a->>'size') ~ '^[0-9]{1,9}$')
    else '[]'::jsonb end)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'external_ref', v_ref, 'duplicate', false);
end $$;

-- ── Convert into a draft order ──────────────────────────────────────────────
-- p_lines: [{variant_id, qty, unit_price_paise?, listing_id?}] as mapped by the founder.
-- p_remember: save listing_id → variant matches on the website channel for next time.
create function public.convert_web_order(p_business uuid, p_web_order uuid, p_lines jsonb, p_shipping_paise bigint default 0,
                                         p_payment_method text default null, p_remember boolean default true) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  w public.web_orders;
  v_customer uuid;
  v_res jsonb;
  v_notes text;
  v_channel uuid;
  l jsonb;
begin
  perform app.require(p_business, 'sales.manage');
  select * into w from public.web_orders where business_id = p_business and id = p_web_order for update;
  if not found then raise exception 'not_found'; end if;
  if w.status <> 'new' then raise exception 'invalid_state' using detail = 'This website order was already handled.'; end if;

  -- reuse the customer with the same phone number, or create one
  select id into v_customer from public.customers
  where business_id = p_business
    and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = regexp_replace(w.customer->>'phone', '\D', '', 'g')
  order by created_at limit 1;
  if v_customer is null then
    v_customer := public.save_customer(p_business, w.customer || jsonb_build_object('default_address', w.ship_to));
  end if;

  v_notes := 'From website order ' || w.external_ref || '.'
    || case when w.note <> '' then E'\nCustomer note: ' || w.note else '' end
    || coalesce((select E'\n' || string_agg('• ' || (x->>'title')
                                             || coalesce(' · print: ' || (x->>'print_text'), '')
                                             || case when x ? 'custom' then ' · custom design (see website order)' else '' end, E'\n')
                 from jsonb_array_elements(w.lines) x where x ? 'print_text' or x ? 'custom'), '');

  v_res := public.save_order(p_business, jsonb_build_object(
    'channel_code', 'website', 'external_ref', w.external_ref, 'customer_id', v_customer, 'ship_to', w.ship_to,
    'lines', p_lines, 'shipping_paise', coalesce(p_shipping_paise, 0),
    'payment_method', coalesce(nullif(p_payment_method, ''), case when w.payment_method = 'other' then 'upi' else w.payment_method end),
    'notes', v_notes));

  if p_remember then
    select id into v_channel from public.channels where business_id = p_business and code = 'website';
    for l in select * from jsonb_array_elements(p_lines) loop
      if nullif(trim(l->>'listing_id'), '') is not null then
        insert into public.channel_listings (business_id, channel_id, variant_id, external_listing_id, notes)
        values (p_business, v_channel, (l->>'variant_id')::uuid, left(trim(l->>'listing_id'), 120), 'Learned from website order ' || w.external_ref)
        on conflict (business_id, channel_id, external_listing_id) do nothing;
      end if;
    end loop;
  end if;

  update public.web_orders set status = 'converted', order_id = (v_res->>'order_id')::uuid, handled_by = auth.uid(), handled_at = now()
  where id = w.id;
  perform app.audit(p_business, 'web_order.convert', 'web_order', w.id::text, jsonb_build_object('ref', w.external_ref, 'order', v_res->>'ref'));
  return v_res || jsonb_build_object('web_order_id', w.id);
end $$;

create function public.dismiss_web_order(p_business uuid, p_web_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.web_orders;
begin
  perform app.require(p_business, 'sales.manage');
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'reason_required'; end if;
  select * into w from public.web_orders where business_id = p_business and id = p_web_order for update;
  if not found then raise exception 'not_found'; end if;
  if w.status <> 'new' then raise exception 'invalid_state' using detail = 'This website order was already handled.'; end if;
  update public.web_orders set status = 'dismissed', dismissed_reason = left(trim(p_reason), 500), handled_by = auth.uid(), handled_at = now()
  where id = w.id;
  perform app.audit(p_business, 'web_order.dismiss', 'web_order', w.id::text,
                    jsonb_build_object('ref', w.external_ref, 'reason', left(trim(p_reason), 200)));
end $$;

-- ── Notifications: same list as before, plus new website orders ────────────
create or replace function app.notification_candidates(p_business uuid, p_user uuid) returns table (kind text, title text, href text, entity_type text, entity_id text, dedupe_key text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  m public.memberships;
  s public.business_settings;
begin
  select * into m from public.memberships where business_id = p_business and user_id = p_user and active;
  if not found then return; end if;
  select * into s from public.business_settings where business_id = p_business;

  return query
  -- proposals waiting for my vote
  select 'vote_needed', 'Vote needed: ' || pr.ref || ' · ' || pr.title, '/app/proposals/' || pr.id, 'proposal', pr.id::text, 'vote:' || pr.id
  from public.proposals pr
  where pr.business_id = p_business and pr.status = 'open' and (pr.deadline is null or pr.deadline > now())
    and m.founder_id = any (pr.eligible_founders)
    and not exists (select 1 from public.votes v where v.proposal_id = pr.id and v.founder_id = m.founder_id)
  union all
  -- my tasks due within a day or overdue
  select 'task_due', case when t.due_date < current_date then 'Overdue: ' else 'Due soon: ' end || t.title, '/app/tasks?id=' || t.id, 'task', t.id::text,
         'task_due:' || t.id || ':' || t.due_date
  from public.tasks t
  where t.business_id = p_business and t.owner_founder_id = m.founder_id and t.status not in ('done','cancelled')
    and t.due_date is not null and t.due_date <= current_date + 1
  union all
  -- tasks someone else assigned to me (last 14 days, still open)
  select 'task_assigned', 'Assigned to you: ' || t.title, '/app/tasks?id=' || t.id, 'task', t.id::text, 'task_assigned:' || t.id
  from public.tasks t
  where t.business_id = p_business and t.owner_founder_id = m.founder_id and t.created_by is distinct from p_user
    and t.status not in ('done','cancelled') and t.created_at > now() - interval '14 days'
  union all
  -- orders waiting to ship
  select 'dispatch_due', 'Ready to ship: ' || o.ref, '/app/orders/' || o.id, 'order', o.id::text, 'dispatch:' || o.id
  from public.orders o
  where o.business_id = p_business and 'operations' = any (m.capabilities)
    and o.order_status = 'confirmed' and o.fulfilment_status in ('allocated','packed','picking','qc')
  union all
  -- low stock (finished, active)
  select 'low_stock', 'Low stock: ' || so.sku || ' (' || so.available || ' left)', '/app/inventory/' || so.id, 'stock_item', so.id::text, 'low:' || so.id
  from public.v_stock_overview so
  where so.business_id = p_business and so.kind = 'finished' and so.active and so.low_stock
  union all
  -- COD delivered over 7 days ago and still unpaid
  select 'payment_overdue', 'COD not remitted: ' || o.ref, '/app/orders/' || o.id, 'order', o.id::text, 'cod:' || o.id
  from public.orders o
  where o.business_id = p_business and o.payment_method = 'cod' and o.fulfilment_status = 'delivered'
    and o.paid_paise < o.total_paise and o.delivered_at < now() - interval '7 days'
  union all
  -- supplier bills past due (finance)
  select 'payment_overdue', 'Bill overdue: ' || b.ref, '/app/purchases?tab=bills', 'supplier_bill', b.id::text, 'bill:' || b.id
  from public.supplier_bills b
  where b.business_id = p_business and 'finance.post' = any (m.capabilities)
    and b.status in ('open','partial') and b.due_date is not null and b.due_date < current_date
  union all
  -- returns waiting for inspection
  select 'return_inspection', 'Inspect return ' || r.ref, '/app/returns?id=' || r.id, 'return', r.id::text, 'return:' || r.id
  from public.returns r
  where r.business_id = p_business and r.status = 'received' and 'operations' = any (m.capabilities)
  union all
  -- expenses waiting for the finance lead
  select 'expense_review', 'Review expense ' || e.ref, '/app/finance/expenses', 'expense', e.id::text, 'expense:' || e.id
  from public.expense_requests e
  where e.business_id = p_business and e.status = 'pending' and 'finance.post' = any (m.capabilities)
  union all
  -- founder decisions still open
  select 'decision_open', 'Not decided yet: reinvestment start date', '/app/settings/business', 'business_settings', 'reinvestment_start', 'decision:reinvestment_start'
  where s.reinvestment_start is null
  union all
  select 'decision_open', 'Not decided yet: spending approval limit', '/app/settings/business', 'business_settings', 'spending_threshold', 'decision:spending_threshold'
  where s.spending_approval_threshold_paise is null
  union all
  -- website orders waiting for review (founders who handle sales)
  select 'web_order', 'New website order ' || w.external_ref || ' · ' || (w.customer->>'name'), '/app/web-orders?id=' || w.id, 'web_order', w.id::text,
         'web_order:' || w.id
  from public.web_orders w
  where w.business_id = p_business and w.status = 'new' and 'sales.manage' = any (m.capabilities);
end $$;

-- grants (deny by default; receive_web_order is for the website server only)
revoke all on all tables in schema public from anon, public;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.idempotency_keys, public.ref_counters from authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.receive_web_order(uuid, jsonb) from authenticated;
grant execute on function public.receive_web_order(uuid, jsonb) to service_role;
revoke all on all functions in schema app from public, anon, authenticated;
grant execute on function app.is_member(uuid) to authenticated;
grant execute on function app.uid() to authenticated;
