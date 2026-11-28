-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0700 · Read models, dashboard, reports, reconciliation, search,
-- invitations and business setup.
-- All views are security_invoker so the reader's RLS applies.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Invitations (invitation-only sign-up) ───────────────────────────────────
create table public.invitations (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  founder_id    uuid,
  email         text not null check (email = lower(email)),
  capabilities  text[] not null,
  expires_at    timestamptz not null default now() + interval '30 days',
  accepted_by   uuid,
  accepted_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (business_id, email),
  foreign key (business_id, founder_id) references public.founders(business_id, id)
);
alter table public.invitations enable row level security;
create policy read_invitations on public.invitations for select to authenticated
  using (app.is_member(business_id) or email = lower(coalesce(auth.jwt()->>'email', '')));

-- A signed-in user accepts the invitation sent to their verified email.
create function public.accept_invitation() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  inv public.invitations;
  v_email text := lower(coalesce(auth.jwt()->>'email', ''));
  v_name text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into inv from public.invitations
  where email = v_email and accepted_at is null and expires_at > now()
  order by created_at limit 1 for update;
  if not found then raise exception 'no_invitation' using detail = 'There is no open invitation for this email.'; end if;
  select full_name into v_name from public.founders where id = inv.founder_id;
  insert into public.profiles (user_id, display_name, email) values (auth.uid(), coalesce(v_name, v_email), v_email)
  on conflict (user_id) do nothing;
  insert into public.memberships (business_id, user_id, founder_id, capabilities)
  values (inv.business_id, auth.uid(), inv.founder_id, inv.capabilities);
  update public.invitations set accepted_by = auth.uid(), accepted_at = now() where id = inv.id;
  perform app.audit(inv.business_id, 'member.join', 'membership', auth.uid()::text, jsonb_build_object('founder', v_name));
  return jsonb_build_object('business_id', inv.business_id);
end $$;

-- ── Business setup (run once by the administrator with the service role) ────
-- p: {name, founders:[{full_name, designation, responsibilities, ownership_bps, committed_capital_paise,
--                      email, capabilities:[…]}], default_location_name?}
create function app.setup_business(p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_business uuid; f jsonb; v_founder uuid;
begin
  insert into public.businesses (name) values (trim(p->>'name')) returning id into v_business;
  insert into public.business_settings (business_id) values (v_business);
  perform app.seed_chart_of_accounts(v_business);
  perform app.seed_channels(v_business);
  insert into public.stock_locations (business_id, name, kind, is_default)
  values (v_business, coalesce(nullif(p->>'default_location_name', ''), 'Studio'), 'internal', true);
  for f in select * from jsonb_array_elements(p->'founders') loop
    insert into public.founders (business_id, full_name, designation, responsibilities, ownership_bps, committed_capital_paise, joined_on)
    values (v_business, f->>'full_name', f->>'designation', coalesce(f->>'responsibilities', ''), (f->>'ownership_bps')::int,
            coalesce((f->>'committed_capital_paise')::bigint, 0), nullif(f->>'joined_on', '')::date)
    returning id into v_founder;
    perform app.founder_capital_account(v_business, v_founder);
    if nullif(f->>'email', '') is not null then
      insert into public.invitations (business_id, founder_id, email, capabilities)
      values (v_business, v_founder, lower(trim(f->>'email')),
              coalesce(array(select jsonb_array_elements_text(f->'capabilities')), array['operations','expense.submit','proposals']));
    end if;
  end loop;
  insert into public.audit_events (business_id, action, entity_type, entity_id, summary)
  values (v_business, 'business.setup', 'business', v_business::text, jsonb_build_object('name', p->>'name'));
  return v_business;
end $$;

-- ════════════════════════════════════════════════════════════════════════════
-- Views
-- ════════════════════════════════════════════════════════════════════════════

create view public.v_stock_overview with (security_invoker = true) as
select
  si.id, si.business_id, si.sku, si.name, si.kind, si.unit, si.active, si.variant_id,
  v.product_id, p.title as product_title, v.size, v.colour, v.price_paise,
  coalesce(si.reorder_point, s.low_stock_default) as reorder_point,
  coalesce(b.stock, 0) as on_hand,
  coalesce(r.reserved, 0) as reserved,
  coalesce(b.stock, 0) - coalesce(r.reserved, 0) as available,
  coalesce(b.wip, 0) as in_production,
  coalesce(b.quarantine, 0) as quarantined,
  coalesce(inc.incoming, 0) as incoming,
  coalesce(b.value, 0) as value_paise,
  case when coalesce(b.stock, 0) + coalesce(b.quarantine, 0) > 0
       then round(coalesce(b.stock_value, 0)::numeric / nullif(coalesce(b.stock, 0), 0))::bigint end as avg_unit_cost_paise,
  (coalesce(b.stock, 0) - coalesce(r.reserved, 0)) <= coalesce(si.reorder_point, s.low_stock_default) as low_stock
from public.stock_items si
join public.business_settings s on s.business_id = si.business_id
left join public.variants v on v.id = si.variant_id
left join public.products p on p.id = v.product_id
left join lateral (
  select sum(on_hand) filter (where state = 'stock') as stock,
         sum(on_hand) filter (where state = 'wip') as wip,
         sum(on_hand) filter (where state = 'quarantine') as quarantine,
         sum(value_paise) as value,
         sum(value_paise) filter (where state = 'stock') as stock_value
  from public.stock_balances where item_id = si.id
) b on true
left join lateral (
  select sum(qty) as reserved from public.reservations
  where item_id = si.id and state = 'active' and (expires_at is null or expires_at > now())
) r on true
left join lateral (
  select sum(pol.qty - pol.received_qty) as incoming
  from public.purchase_order_lines pol join public.purchase_orders po on po.id = pol.purchase_order_id
  where pol.stock_item_id = si.id and po.status in ('approved','ordered','partially_received') and pol.received_qty < pol.qty
) inc on true;

create view public.v_stock_movements with (security_invoker = true) as
select m.id, m.business_id, m.item_id, si.sku, si.name as item_name, m.location_id, l.name as location_name, m.state, m.qty,
       m.value_paise, m.movement_type, m.source_type, m.source_id, m.reason, m.created_at,
       coalesce(pf.display_name, 'System') as actor_name
from public.stock_movements m
join public.stock_items si on si.id = m.item_id
join public.stock_locations l on l.id = m.location_id
left join public.profiles pf on pf.user_id = m.actor_user_id;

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

create view public.v_order_lines with (security_invoker = true) as
select ol.*, coalesce(r.state, 'none') as reservation_state
from public.order_lines ol
left join lateral (select state from public.reservations r where r.order_line_id = ol.id order by created_at desc limit 1) r on true;

create view public.v_customers with (security_invoker = true) as
select cu.*, count(o.id) filter (where o.order_status <> 'cancelled') as order_count,
       coalesce(sum(o.total_paise) filter (where o.order_status <> 'cancelled'), 0) as lifetime_paise,
       max(o.created_at) as last_order_at
from public.customers cu left join public.orders o on o.customer_id = cu.id
group by cu.id;

create view public.v_purchase_orders with (security_invoker = true) as
select po.*, s.name as supplier_name,
       (select coalesce(sum(qty), 0) from public.purchase_order_lines where purchase_order_id = po.id) as ordered_qty,
       (select coalesce(sum(received_qty), 0) from public.purchase_order_lines where purchase_order_id = po.id) as received_qty
from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id;

create view public.v_purchase_order_lines with (security_invoker = true) as
select pol.*, si.sku, si.name as item_name
from public.purchase_order_lines pol left join public.stock_items si on si.id = pol.stock_item_id;

create view public.v_goods_receipts with (security_invoker = true) as
select gr.*, s.name as supplier_name, po.ref as po_ref,
       (select coalesce(sum(accepted_qty * unit_cost_paise), 0) from public.goods_receipt_lines where receipt_id = gr.id) as value_paise,
       (select string_agg(si.sku || ' ×' || grl.received_qty, ', ') from public.goods_receipt_lines grl join public.stock_items si on si.id = grl.stock_item_id where grl.receipt_id = gr.id) as items_summary
from public.goods_receipts gr join public.suppliers s on s.id = gr.supplier_id left join public.purchase_orders po on po.id = gr.purchase_order_id;

create view public.v_supplier_bills with (security_invoker = true) as
select b.*, s.name as supplier_name, b.amount_paise - b.paid_paise as outstanding_paise
from public.supplier_bills b join public.suppliers s on s.id = b.supplier_id;

create view public.v_expenses with (security_invoker = true) as
select e.*, a.name as category_name, pf.display_name as requester_name, ma.name as paid_from_name
from public.expense_requests e
join public.accounts a on a.id = e.category_account_id
left join public.profiles pf on pf.user_id = e.requested_by
left join public.accounts ma on ma.id = e.paid_from_account_id;

create view public.v_account_balances with (security_invoker = true) as
select a.id, a.business_id, a.code, a.name, a.type, a.subtype, a.is_money, a.is_expense_category, a.founder_id, a.system_key, a.active,
       coalesce(sum(l.debit_paise), 0) as debit_paise, coalesce(sum(l.credit_paise), 0) as credit_paise,
       case when a.type in ('asset','expense') then coalesce(sum(l.debit_paise - l.credit_paise), 0)
            else coalesce(sum(l.credit_paise - l.debit_paise), 0) end as balance_paise
from public.accounts a left join public.journal_lines l on l.account_id = a.id
group by a.id;

create view public.v_journal with (security_invoker = true) as
select e.id, e.business_id, e.ref, e.effective_date, e.memo, e.source_type, e.source_id, e.reversal_of, e.posted_at,
       (select r.id from public.journal_entries r where r.reversal_of = e.id) as reversed_by,
       coalesce(pf.display_name, 'System') as posted_by,
       (select sum(debit_paise) from public.journal_lines where entry_id = e.id) as amount_paise,
       (select jsonb_agg(jsonb_build_object('account', a.name, 'code', a.code, 'debit', l.debit_paise, 'credit', l.credit_paise, 'description', l.description) order by l.id)
        from public.journal_lines l join public.accounts a on a.id = l.account_id where l.entry_id = e.id) as lines
from public.journal_entries e left join public.profiles pf on pf.user_id = e.created_by;

create view public.v_founder_capital with (security_invoker = true) as
select f.id as founder_id, f.business_id, f.full_name, f.designation, f.ownership_bps, f.status,
       f.committed_capital_paise,
       coalesce((select sum(l.credit_paise - l.debit_paise) from public.journal_lines l join public.accounts a on a.id = l.account_id
                 where a.founder_id = f.id and a.subtype = 'founder_capital'), 0) as received_paise
from public.founders f;

create view public.v_proposals with (security_invoker = true) as
select pr.*,
       case when pr.status = 'open' and pr.deadline is not null and pr.deadline < now() then 'expired' else pr.status end as effective_status,
       (select count(*) from public.votes v where v.proposal_id = pr.id and v.choice = 'approve') as approvals,
       (select count(*) from public.votes v where v.proposal_id = pr.id and v.choice = 'reject') as rejections,
       (select count(*) from public.votes v where v.proposal_id = pr.id and v.choice = 'abstain') as abstentions,
       (select v.choice from public.votes v join public.memberships m on m.founder_id = v.founder_id and m.business_id = pr.business_id
        where v.proposal_id = pr.id and m.user_id = auth.uid()) as my_vote,
       pf.display_name as created_by_name
from public.proposals pr left join public.profiles pf on pf.user_id = pr.created_by;

create view public.v_votes with (security_invoker = true) as
select v.*, f.full_name as founder_name from public.votes v join public.founders f on f.id = v.founder_id;

create view public.v_tasks with (security_invoker = true) as
select t.*, f.full_name as owner_name, pf.display_name as created_by_name
from public.tasks t left join public.founders f on f.id = t.owner_founder_id left join public.profiles pf on pf.user_id = t.created_by;

create view public.v_activity with (security_invoker = true) as
select a.id, a.business_id, a.action, a.entity_type, a.entity_id, a.summary, a.created_at,
       coalesce(f.full_name, pf.display_name, 'System') as actor_name
from public.audit_events a
left join public.founders f on f.id = a.actor_founder_id
left join public.profiles pf on pf.user_id = a.actor_user_id;

create view public.v_production_jobs with (security_invoker = true) as
select j.*, si.sku as output_sku, si.name as output_name, s.name as vendor_name, f.full_name as owner_name, l.name as wip_location_name,
       (select coalesce(sum(amount_paise), 0) from public.production_costs c where c.job_id = j.id) as extra_costs_paise,
       (select coalesce(sum(issued_value_paise), 0) from public.production_inputs i where i.job_id = j.id) as materials_value_paise,
       (select jsonb_agg(jsonb_build_object('stock_item_id', i.stock_item_id, 'sku', it.sku, 'issued', i.issued_qty, 'returned', i.returned_qty, 'consumed', i.consumed_qty))
        from public.production_inputs i join public.stock_items it on it.id = i.stock_item_id where i.job_id = j.id) as inputs
from public.production_jobs j
join public.stock_items si on si.id = j.output_item_id
join public.stock_locations l on l.id = j.wip_location_id
left join public.suppliers s on s.id = j.vendor_supplier_id
left join public.founders f on f.id = j.owner_founder_id;

create view public.v_returns with (security_invoker = true) as
select r.*, o.ref as order_ref, cu.name as customer_name,
       (select jsonb_agg(jsonb_build_object('id', rl.id, 'order_line_id', rl.order_line_id, 'sku', ol.sku_snapshot, 'title', ol.title_snapshot,
                                            'qty', rl.qty, 'restocked', rl.restocked_qty, 'written_off', rl.written_off_qty))
        from public.return_lines rl join public.order_lines ol on ol.id = rl.order_line_id where rl.return_id = r.id) as lines
from public.returns r join public.orders o on o.id = r.order_id left join public.customers cu on cu.id = o.customer_id;

create view public.v_members with (security_invoker = true) as
select m.id, m.business_id, m.user_id, m.founder_id, m.capabilities, m.active, m.created_at, m.revoked_at,
       f.full_name, f.designation, pf.display_name, pf.email
from public.memberships m left join public.founders f on f.id = m.founder_id left join public.profiles pf on pf.user_id = m.user_id;

-- ════════════════════════════════════════════════════════════════════════════
-- Reports
-- ════════════════════════════════════════════════════════════════════════════

-- Profit & loss for a period from posted journal lines.
create function public.report_profit_loss(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  perform app.member(p_business);
  with t as (
    select a.code, a.name, a.type, a.subtype, a.system_key,
           sum(case when a.type = 'revenue' then l.credit_paise - l.debit_paise else l.debit_paise - l.credit_paise end) as amount
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.accounts a on a.id = l.account_id
    where e.business_id = p_business and e.effective_date between p_from and p_to and a.type in ('revenue','expense')
    group by a.id
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'net_sales_paise', coalesce(sum(amount) filter (where type = 'revenue'), 0),
    'cogs_paise', coalesce(sum(amount) filter (where subtype = 'cogs'), 0),
    'gross_profit_paise', coalesce(sum(amount) filter (where type = 'revenue'), 0) - coalesce(sum(amount) filter (where subtype = 'cogs'), 0),
    'operating_expenses_paise', coalesce(sum(amount) filter (where type = 'expense' and subtype <> 'cogs'), 0),
    'net_profit_paise', coalesce(sum(amount) filter (where type = 'revenue'), 0) - coalesce(sum(amount) filter (where type = 'expense'), 0),
    'lines', coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'type', type, 'subtype', subtype, 'system_key', system_key, 'amount_paise', amount) order by code), '[]'::jsonb))
  into v from t;
  return v;
end $$;

-- Reconciliation checks. Never fixes anything: reports discrepancies only.
create function public.report_reconciliation(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_checks jsonb := '[]'::jsonb;
  a bigint; b bigint;
  n int;
begin
  perform app.member(p_business);

  -- 1. movement ledger totals = balances
  select count(*) into n from (
    select sb.item_id, sb.location_id, sb.state, sb.on_hand, coalesce(m.q, 0) as q, sb.value_paise, coalesce(m.v, 0) as v
    from public.stock_balances sb
    left join (select item_id, location_id, state, sum(qty) q, sum(value_paise) v from public.stock_movements
               where business_id = p_business group by 1, 2, 3) m using (item_id, location_id, state)
    where sb.business_id = p_business and (sb.on_hand <> coalesce(m.q, 0) or sb.value_paise <> coalesce(m.v, 0))) x;
  v_checks := v_checks || jsonb_build_object('key', 'movements_vs_balances', 'label', 'Stock movements match balances', 'ok', n = 0, 'detail', n || ' mismatched balance rows');

  -- 2. inventory (stock + quarantine) value = Inventory account
  select coalesce(sum(value_paise), 0) into a from public.stock_balances where business_id = p_business and state in ('stock','quarantine');
  b := app.account_balance(p_business, app.account(p_business, 'inventory'));
  v_checks := v_checks || jsonb_build_object('key', 'inventory_vs_ledger', 'label', 'Stock value matches the Inventory account', 'ok', a = b,
                                             'detail', format('stock ₹%s · ledger ₹%s', to_char(a / 100.0, 'FM9999999990.00'), to_char(b / 100.0, 'FM9999999990.00')));

  -- 3. WIP stock value ≤ WIP account (the account also holds printing costs of open jobs)
  select coalesce(sum(value_paise), 0) into a from public.stock_balances where business_id = p_business and state = 'wip';
  select a + coalesce(sum(c.amount_paise), 0) into a from public.production_costs c join public.production_jobs j on j.id = c.job_id
  where c.business_id = p_business and j.status not in ('completed','cancelled');
  b := app.account_balance(p_business, app.account(p_business, 'wip'));
  v_checks := v_checks || jsonb_build_object('key', 'wip_vs_ledger', 'label', 'Work-in-progress matches the WIP account', 'ok', a = b,
                                             'detail', format('jobs ₹%s · ledger ₹%s', to_char(a / 100.0, 'FM9999999990.00'), to_char(b / 100.0, 'FM9999999990.00')));

  -- 4. active reservations only on confirmed, undispatched orders
  select count(*) into n from public.reservations r join public.order_lines ol on ol.id = r.order_line_id join public.orders o on o.id = ol.order_id
  where r.business_id = p_business and r.state = 'active' and (o.order_status <> 'confirmed' or ol.dispatched_qty > 0);
  v_checks := v_checks || jsonb_build_object('key', 'reservations_vs_orders', 'label', 'Reservations belong to open orders', 'ok', n = 0, 'detail', n || ' stray reservations');

  -- 5. dispatched quantities = sale movements
  select coalesce(sum(dispatched_qty), 0) into a from public.order_lines where business_id = p_business;
  select coalesce(-sum(qty), 0) into b from public.stock_movements where business_id = p_business and movement_type = 'sale_dispatch';
  v_checks := v_checks || jsonb_build_object('key', 'dispatch_vs_movements', 'label', 'Dispatched units match stock movements', 'ok', a = b,
                                             'detail', format('orders %s · movements %s', a, b));

  -- 6. order payments = payment records
  select coalesce(sum(paid_paise), 0) - coalesce(sum(refunded_paise), 0) into a from public.orders where business_id = p_business;
  select coalesce(sum(case when kind = 'receipt' then amount_paise else -amount_paise end), 0) into b from public.payments where business_id = p_business;
  v_checks := v_checks || jsonb_build_object('key', 'payments_vs_orders', 'label', 'Order payment totals match payment records', 'ok', a = b,
                                             'detail', format('orders ₹%s · payments ₹%s', to_char(a / 100.0, 'FM9999999990.00'), to_char(b / 100.0, 'FM9999999990.00')));

  -- 7. ledger is balanced overall
  select coalesce(sum(debit_paise), 0), coalesce(sum(credit_paise), 0) into a, b from public.journal_lines where business_id = p_business;
  v_checks := v_checks || jsonb_build_object('key', 'ledger_balanced', 'label', 'Ledger debits equal credits', 'ok', a = b,
                                             'detail', format('debits ₹%s · credits ₹%s', to_char(a / 100.0, 'FM9999999990.00'), to_char(b / 100.0, 'FM9999999990.00')));

  -- 8. supplier bills = payables account
  select coalesce(sum(amount_paise - paid_paise), 0) into a from public.supplier_bills where business_id = p_business and status <> 'void';
  b := -app.account_balance(p_business, app.account(p_business, 'payables'));
  v_checks := v_checks || jsonb_build_object('key', 'bills_vs_payables', 'label', 'Open supplier bills match payables', 'ok', a = b,
                                             'detail', format('bills ₹%s · ledger ₹%s', to_char(a / 100.0, 'FM9999999990.00'), to_char(b / 100.0, 'FM9999999990.00')));

  return jsonb_build_object('checked_at', now(), 'checks', v_checks,
                            'all_ok', not exists (select 1 from jsonb_array_elements(v_checks) c where not (c->>'ok')::boolean));
end $$;

-- Home dashboard. Every number is derived from posted records.
create function public.dashboard(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  m public.memberships;
  s public.business_settings;
  v_cash bigint;
  v_pl jsonb;
  v_attention jsonb := '[]'::jsonb;
  n int;
  v_trend jsonb;
begin
  m := app.member(p_business);
  select * into s from public.business_settings where business_id = p_business;
  select coalesce(sum(balance_paise), 0) into v_cash from public.v_account_balances where business_id = p_business and is_money;
  v_pl := public.report_profit_loss(p_business, p_from, p_to);

  select count(*) into n from public.orders where business_id = p_business and order_status = 'confirmed' and fulfilment_status in ('allocated','packed','picking','qc');
  if n > 0 then v_attention := v_attention || jsonb_build_object('kind', 'dispatch', 'count', n, 'label', n || ' order' || case when n = 1 then '' else 's' end || ' waiting to ship', 'href', '/app/orders?view=to_ship'); end if;
  select count(*) into n from public.v_stock_overview where business_id = p_business and kind = 'finished' and active and low_stock;
  if n > 0 then v_attention := v_attention || jsonb_build_object('kind', 'low_stock', 'count', n, 'label', n || ' low-stock SKU' || case when n = 1 then '' else 's' end, 'href', '/app/inventory?view=low'); end if;
  select count(*) into n from public.v_proposals vp where business_id = p_business and effective_status = 'open' and my_vote is null
    and m.founder_id = any (vp.eligible_founders);
  if n > 0 then v_attention := v_attention || jsonb_build_object('kind', 'vote', 'count', n, 'label', n || case when n = 1 then ' proposal needs' else ' proposals need' end || ' your vote', 'href', '/app/proposals'); end if;
  select count(*) into n from public.returns where business_id = p_business and status = 'received';
  if n > 0 then v_attention := v_attention || jsonb_build_object('kind', 'return', 'count', n, 'label', n || ' return' || case when n = 1 then '' else 's' end || ' awaiting inspection', 'href', '/app/returns'); end if;
  select count(*) into n from public.expense_requests where business_id = p_business and status = 'pending';
  if n > 0 then v_attention := v_attention || jsonb_build_object('kind', 'expense', 'count', n, 'label', n || ' expense' || case when n = 1 then '' else 's' end || ' to review', 'href', '/app/finance/expenses'); end if;
  select count(*) into n from public.orders where business_id = p_business and order_status = 'confirmed' and fulfilment_status = 'delivered'
    and payment_method = 'cod' and paid_paise < total_paise;
  if n > 0 then v_attention := v_attention || jsonb_build_object('kind', 'cod', 'count', n, 'label', n || ' COD remittance' || case when n = 1 then '' else 's' end || ' pending', 'href', '/app/orders?view=unpaid'); end if;
  select count(*) into n from public.tasks where business_id = p_business and status not in ('done','cancelled') and due_date is not null and due_date < current_date;
  if n > 0 then v_attention := v_attention || jsonb_build_object('kind', 'task', 'count', n, 'label', n || ' overdue task' || case when n = 1 then '' else 's' end, 'href', '/app/tasks'); end if;
  if s.reinvestment_start is null then
    v_attention := v_attention || jsonb_build_object('kind', 'decision', 'count', 1, 'label', 'Reinvestment start date not confirmed', 'href', '/app/settings/business');
  end if;
  if s.spending_approval_threshold_paise is null then
    v_attention := v_attention || jsonb_build_object('kind', 'decision', 'count', 1, 'label', 'Spending approval limit not agreed', 'href', '/app/settings/business');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('date', d::date, 'net_sales_paise', coalesce(x.amt, 0)) order by d), '[]'::jsonb) into v_trend
  from generate_series(p_from, p_to, interval '1 day') d
  left join (
    select e.effective_date, sum(l.credit_paise - l.debit_paise) as amt
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.accounts a on a.id = l.account_id
    where e.business_id = p_business and a.type = 'revenue' and e.effective_date between p_from and p_to
    group by e.effective_date) x on x.effective_date = d::date;

  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'cash_balance_paise', v_cash,
    'net_sales_paise', v_pl->'net_sales_paise',
    'gross_profit_paise', v_pl->'gross_profit_paise',
    'net_profit_paise', v_pl->'net_profit_paise',
    'open_orders', (select count(*) from public.orders where business_id = p_business and order_status = 'confirmed' and fulfilment_status not in ('delivered','returned')),
    'stock_available_units', (select coalesce(sum(available), 0) from public.v_stock_overview where business_id = p_business and kind = 'finished'),
    'attention', v_attention,
    'sales_trend', v_trend,
    'my_tasks', (select coalesce(jsonb_agg(t order by t.due_date nulls last), '[]'::jsonb) from (
                   select id, title, status, priority, due_date from public.tasks
                   where business_id = p_business and owner_founder_id = m.founder_id and status not in ('done','cancelled')
                   order by due_date nulls last limit 6) t),
    'recent_activity', (select coalesce(jsonb_agg(a order by a.created_at desc), '[]'::jsonb) from (
                   select id, action, entity_type, entity_id, summary, created_at, actor_name from public.v_activity
                   where business_id = p_business order by created_at desc limit 8) a)
  );
end $$;

-- Global search over metadata (no document contents).
create function public.global_search(p_business uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q text := '%' || replace(replace(trim(coalesce(p_q, '')), '%', ''), '_', '') || '%';
begin
  perform app.member(p_business);
  if length(trim(coalesce(p_q, ''))) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x) from (
    (select 'order' as type, id::text, ref as title, coalesce((select name from public.customers c where c.id = o.customer_id), '') as subtitle, '/app/orders/' || id as href
     from public.orders o where business_id = p_business and (ref ilike q or external_ref ilike q
       or customer_id in (select id from public.customers where business_id = p_business and (name ilike q or phone ilike q)))
     order by created_at desc limit 6)
    union all
    (select 'customer', id::text, name, coalesce(phone, ''), '/app/customers?id=' || id from public.customers
     where business_id = p_business and (name ilike q or phone ilike q or instagram ilike q) limit 5)
    union all
    (select 'stock', id::text, sku, name, '/app/inventory/' || id from public.stock_items
     where business_id = p_business and (sku ilike q or name ilike q) limit 6)
    union all
    (select 'product', id::text, title, collection, '/app/products/' || id from public.products
     where business_id = p_business and (title ilike q or design_ref ilike q) limit 5)
    union all
    (select 'supplier', id::text, name, kind, '/app/suppliers?id=' || id from public.suppliers
     where business_id = p_business and name ilike q limit 5)
    union all
    (select 'purchase', id::text, ref, '', '/app/purchases?id=' || id from public.purchase_orders
     where business_id = p_business and ref ilike q limit 5)
    union all
    (select 'transaction', id::text, ref, memo, '/app/finance/transactions?id=' || id from public.journal_entries
     where business_id = p_business and (ref ilike q or memo ilike q) order by posted_at desc limit 5)
    union all
    (select 'task', id::text, title, status, '/app/tasks?id=' || id from public.tasks
     where business_id = p_business and title ilike q limit 5)
    union all
    (select 'proposal', id::text, ref || ' · ' || title, status, '/app/proposals?id=' || id from public.proposals
     where business_id = p_business and (title ilike q or ref ilike q) limit 5)
  ) x), '[]'::jsonb);
end $$;
