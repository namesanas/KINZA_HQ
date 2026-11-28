-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0200 · Finance ledger
-- A small balanced double-entry ledger. Founders use friendly forms; every
-- form posts a balanced journal entry through app.post_journal. Posted entries
-- are immutable; corrections are reversals.
--
-- NOTE: account structure and recognition policy are a starting point and
-- need review by a qualified accountant before relying on them.
-- ════════════════════════════════════════════════════════════════════════════

create table public.accounts (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  code         text not null,
  name         text not null,
  type         text not null check (type in ('asset','liability','equity','revenue','expense')),
  subtype      text not null default 'other',
  -- money accounts founders can pay from / into (cash, bank, UPI wallets)
  is_money     boolean not null default false,
  -- expense categories shown in the expense form
  is_expense_category boolean not null default false,
  founder_id   uuid,
  system_key   text,              -- stable key used by commands (e.g. 'inventory')
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (business_id, code),
  unique (business_id, system_key),
  unique (business_id, id),
  foreign key (business_id, founder_id) references public.founders(business_id, id)
);

create table public.journal_entries (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses(id) on delete cascade,
  ref            text not null,
  effective_date date not null,
  memo           text not null default '',
  source_type    text not null,          -- 'capital','expense','order','purchase','production','transfer','manual','reversal',…
  source_id      text,
  reversal_of    uuid unique,
  created_by     uuid,
  posted_at      timestamptz not null default now(),
  unique (business_id, ref),
  unique (business_id, id),
  foreign key (business_id, reversal_of) references public.journal_entries(business_id, id)
);
create index journal_entries_source on public.journal_entries (business_id, source_type, source_id);
create index journal_entries_date on public.journal_entries (business_id, effective_date);

create table public.journal_lines (
  id            bigint generated always as identity primary key,
  business_id   uuid not null,
  entry_id      uuid not null,
  account_id    uuid not null,
  debit_paise   bigint not null default 0 check (debit_paise >= 0),
  credit_paise  bigint not null default 0 check (credit_paise >= 0),
  description   text not null default '',
  check ((debit_paise > 0) <> (credit_paise > 0)),
  foreign key (business_id, entry_id) references public.journal_entries(business_id, id),
  foreign key (business_id, account_id) references public.accounts(business_id, id)
);
create index journal_lines_account on public.journal_lines (business_id, account_id);
create index journal_lines_entry on public.journal_lines (entry_id);

create trigger journal_entries_immutable before update or delete on public.journal_entries
  for each row execute function app.forbid_mutation();
create trigger journal_lines_immutable before update or delete on public.journal_lines
  for each row execute function app.forbid_mutation();

-- Default chart of accounts for a new business.
create function app.seed_chart_of_accounts(p_business uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.accounts (business_id, code, name, type, subtype, is_money, is_expense_category, system_key) values
    (p_business, '1000', 'Cash in hand',                    'asset',     'cash',        true,  false, 'cash'),
    (p_business, '1010', 'Business bank / UPI',             'asset',     'bank',        true,  false, 'bank'),
    (p_business, '1200', 'Customer receivables (incl. COD)', 'asset',    'receivable',  false, false, 'receivables'),
    (p_business, '1210', 'Marketplace receivables',         'asset',     'receivable',  false, false, 'marketplace_receivables'),
    (p_business, '1300', 'Inventory',                       'asset',     'inventory',   false, false, 'inventory'),
    (p_business, '1305', 'Work in progress (printing)',     'asset',     'inventory',   false, false, 'wip'),
    (p_business, '1310', 'Goods dispatched, not delivered', 'asset',     'inventory',   false, false, 'goods_in_transit'),
    (p_business, '2000', 'Supplier payables',               'liability', 'payable',     false, false, 'payables'),
    (p_business, '2200', 'Customer advances',               'liability', 'advance',     false, false, 'customer_advances'),
    (p_business, '2300', 'Founder reimbursements owed',     'liability', 'reimbursement', false, false, 'reimbursements'),
    (p_business, '3900', 'Retained earnings',               'equity',    'retained',    false, false, 'retained_earnings'),
    (p_business, '4000', 'Sales revenue',                   'revenue',   'sales',       false, false, 'sales'),
    (p_business, '4100', 'Shipping charged to customers',   'revenue',   'sales',       false, false, 'shipping_income'),
    (p_business, '4900', 'Sales returns & refunds',         'revenue',   'contra',      false, false, 'sales_returns'),
    (p_business, '5000', 'Cost of goods sold',              'expense',   'cogs',        false, false, 'cogs'),
    (p_business, '5100', 'Printing & production',           'expense',   'operating',   false, true,  'printing'),
    (p_business, '5200', 'Packaging',                       'expense',   'operating',   false, true,  'packaging'),
    (p_business, '5300', 'Shipping & courier',              'expense',   'operating',   false, true,  'shipping_expense'),
    (p_business, '5400', 'Advertising & marketing',         'expense',   'operating',   false, true,  'advertising'),
    (p_business, '5500', 'Platform & payment fees',         'expense',   'operating',   false, true,  'fees'),
    (p_business, '5600', 'Inventory write-offs & wastage',  'expense',   'operating',   false, false, 'write_offs'),
    (p_business, '5900', 'Other operating expenses',        'expense',   'operating',   false, true,  'other_expense');
end $$;

-- Founder capital accounts are created per founder (3000-series).
create function app.founder_capital_account(p_business uuid, p_founder uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_name text; v_n int;
begin
  select id into v from public.accounts
  where business_id = p_business and founder_id = p_founder and subtype = 'founder_capital';
  if found then return v; end if;
  select full_name into v_name from public.founders where business_id = p_business and id = p_founder;
  if v_name is null then raise exception 'not_found' using detail = 'Founder not found.'; end if;
  select count(*) into v_n from public.accounts where business_id = p_business and subtype = 'founder_capital';
  insert into public.accounts (business_id, code, name, type, subtype, founder_id, system_key)
  values (p_business, '30' || lpad((v_n + 1)::text, 2, '0'), 'Founder capital · ' || v_name, 'equity', 'founder_capital',
          p_founder, 'capital_' || p_founder::text)
  returning id into v;
  return v;
end $$;

create function app.account(p_business uuid, p_key text) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select id into v from public.accounts where business_id = p_business and system_key = p_key and active;
  if v is null then raise exception 'account_missing' using detail = format('System account "%s" is missing.', p_key); end if;
  return v;
end $$;

-- Validate that an account id belongs to the business (and optionally is a money account).
create function app.check_account(p_business uuid, p_account uuid, p_money boolean default false) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.accounts where business_id = p_business and id = p_account and active
                 and (not p_money or is_money)) then
    raise exception 'invalid_account' using detail = case when p_money then 'Choose a cash, bank or UPI account.' else 'Unknown account.' end;
  end if;
end $$;

-- Core poster. p_lines: [{"account_id":…, "debit":paise, "credit":paise, "description":…}]
-- Validates balance, accounts and amounts. Returns the entry id.
create function app.post_journal(
  p_business uuid, p_date date, p_memo text, p_source_type text, p_source_id text, p_lines jsonb, p_reversal_of uuid default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_entry uuid;
  v_ref text;
  v_dr bigint := 0;
  v_cr bigint := 0;
  l jsonb;
  v_n int := 0;
begin
  if p_date is null then raise exception 'invalid_input' using detail = 'A date is required.'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then
    raise exception 'unbalanced_entry' using detail = 'An entry needs at least one debit and one credit line.';
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if coalesce((l->>'debit')::bigint, 0) < 0 or coalesce((l->>'credit')::bigint, 0) < 0 then
      raise exception 'invalid_amount' using detail = 'Amounts cannot be negative.';
    end if;
    if (coalesce((l->>'debit')::bigint, 0) > 0) = (coalesce((l->>'credit')::bigint, 0) > 0) then
      continue;  -- zero lines are skipped; a line with both sides is rejected below by the table check
    end if;
    perform app.check_account(p_business, (l->>'account_id')::uuid);
    v_dr := v_dr + coalesce((l->>'debit')::bigint, 0);
    v_cr := v_cr + coalesce((l->>'credit')::bigint, 0);
    v_n := v_n + 1;
  end loop;
  if v_dr <> v_cr or v_dr = 0 or v_n < 2 then
    raise exception 'unbalanced_entry' using detail = format('Debits (%s) must equal credits (%s) and be above zero.', v_dr, v_cr);
  end if;

  v_ref := app.next_ref(p_business, 'journal', 'JE-');
  insert into public.journal_entries (business_id, ref, effective_date, memo, source_type, source_id, reversal_of, created_by)
  values (p_business, v_ref, p_date, coalesce(p_memo, ''), p_source_type, p_source_id, p_reversal_of, auth.uid())
  returning id into v_entry;

  insert into public.journal_lines (business_id, entry_id, account_id, debit_paise, credit_paise, description)
  select p_business, v_entry, (x->>'account_id')::uuid,
         coalesce((x->>'debit')::bigint, 0), coalesce((x->>'credit')::bigint, 0), coalesce(x->>'description', '')
  from jsonb_array_elements(p_lines) x
  where (coalesce((x->>'debit')::bigint, 0) > 0) <> (coalesce((x->>'credit')::bigint, 0) > 0);

  -- money accounts (cash, bank, UPI) can't be spent below zero: that is always a data-entry mistake
  if exists (
    select 1 from public.journal_lines jl join public.accounts a on a.id = jl.account_id
    where jl.entry_id = v_entry and jl.credit_paise > 0 and a.is_money
      and app.account_balance(p_business, a.id) < 0
  ) then
    raise exception 'insufficient_funds' using detail = 'That account does not have enough money recorded. Record the money coming in first, or pay from another account.';
  end if;

  perform app.audit(p_business, 'journal.post', 'journal_entry', v_entry::text,
                    jsonb_build_object('ref', v_ref, 'source', p_source_type, 'amount_paise', v_dr));
  return v_entry;
end $$;

-- Helper to build a two-line entry quickly.
create function app.dr_cr(p_dr uuid, p_cr uuid, p_amount bigint, p_desc text default '') returns jsonb
language sql immutable as $$
  select jsonb_build_array(
    jsonb_build_object('account_id', p_dr, 'debit', p_amount, 'description', p_desc),
    jsonb_build_object('account_id', p_cr, 'credit', p_amount, 'description', p_desc))
$$;

-- Account balance helper (debit-positive).
create function app.account_balance(p_business uuid, p_account uuid, p_to date default null) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(l.debit_paise - l.credit_paise), 0)::bigint
  from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
  where l.business_id = p_business and l.account_id = p_account
    and (p_to is null or e.effective_date <= p_to)
$$;

alter table public.accounts        enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_lines   enable row level security;
create policy read_accounts on public.accounts        for select to authenticated using (app.is_member(business_id));
create policy read_entries  on public.journal_entries for select to authenticated using (app.is_member(business_id));
create policy read_lines    on public.journal_lines   for select to authenticated using (app.is_member(business_id));

-- ── Finance commands ────────────────────────────────────────────────────────

-- Money actually received from a founder (commitments live on founders).
create function public.record_capital_contribution(
  p_business uuid, p_founder uuid, p_amount_paise bigint, p_account uuid, p_date date,
  p_reference text, p_idempotency_key text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prev jsonb;
  v_entry uuid;
  v_capital uuid;
  v_payload jsonb := jsonb_build_object('f', p_founder, 'a', p_amount_paise, 'acc', p_account, 'd', p_date, 'r', p_reference);
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'record_capital_contribution', p_idempotency_key, v_payload);
  if v_prev is not null then return v_prev; end if;
  if coalesce(p_amount_paise, 0) <= 0 then raise exception 'invalid_amount' using detail = 'Amount must be above zero.'; end if;
  perform app.check_account(p_business, p_account, true);
  v_capital := app.founder_capital_account(p_business, p_founder);
  v_entry := app.post_journal(p_business, coalesce(p_date, current_date), 'Capital received' || coalesce(' · ' || nullif(p_reference, ''), ''),
                              'capital', p_founder::text, app.dr_cr(p_account, v_capital, p_amount_paise, 'Founder contribution'));
  return app.idem_finish(p_business, 'record_capital_contribution', p_idempotency_key,
                         jsonb_build_object('journal_entry_id', v_entry));
end $$;

-- Move money between the business's own wallets. Never income or expense.
create function public.transfer_funds(
  p_business uuid, p_from uuid, p_to uuid, p_amount_paise bigint, p_date date, p_memo text, p_idempotency_key text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev jsonb; v_entry uuid;
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'transfer_funds', p_idempotency_key,
                           jsonb_build_object('f', p_from, 't', p_to, 'a', p_amount_paise, 'd', p_date));
  if v_prev is not null then return v_prev; end if;
  if p_from = p_to then raise exception 'invalid_input' using detail = 'Choose two different accounts.'; end if;
  if coalesce(p_amount_paise, 0) <= 0 then raise exception 'invalid_amount' using detail = 'Amount must be above zero.'; end if;
  perform app.check_account(p_business, p_from, true);
  perform app.check_account(p_business, p_to, true);
  v_entry := app.post_journal(p_business, coalesce(p_date, current_date), coalesce(nullif(p_memo, ''), 'Transfer'),
                              'transfer', null, app.dr_cr(p_to, p_from, p_amount_paise, 'Transfer'));
  return app.idem_finish(p_business, 'transfer_funds', p_idempotency_key, jsonb_build_object('journal_entry_id', v_entry));
end $$;

-- Reverse a posted entry. The original stays; the reversal offsets it.
create function public.reverse_journal_entry(p_business uuid, p_entry uuid, p_reason text, p_date date default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_entry uuid; v_lines jsonb; e public.journal_entries;
begin
  perform app.require(p_business, 'finance.post');
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using detail = 'Say why this is being reversed.'; end if;
  select * into e from public.journal_entries where business_id = p_business and id = p_entry for update;
  if not found then raise exception 'not_found' using detail = 'Entry not found.'; end if;
  if e.reversal_of is not null then raise exception 'invalid_state' using detail = 'A reversal cannot itself be reversed; post a new entry.'; end if;
  if exists (select 1 from public.journal_entries where business_id = p_business and reversal_of = p_entry) then
    raise exception 'already_reversed' using detail = 'This entry was already reversed.';
  end if;
  select jsonb_agg(jsonb_build_object('account_id', account_id, 'debit', credit_paise, 'credit', debit_paise,
                                      'description', 'Reversal: ' || description))
  into v_lines from public.journal_lines where entry_id = p_entry;
  v_entry := app.post_journal(p_business, coalesce(p_date, current_date), 'Reversal of ' || e.ref || ' · ' || p_reason,
                              'reversal', e.id::text, v_lines, e.id);
  perform app.audit(p_business, 'journal.reverse', 'journal_entry', p_entry::text, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('journal_entry_id', v_entry);
end $$;

-- Manual balanced entry for the finance lead (e.g. opening balances).
create function public.post_manual_journal(p_business uuid, p_date date, p_memo text, p_lines jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev jsonb; v_entry uuid;
begin
  perform app.require(p_business, 'finance.post');
  v_prev := app.idem_begin(p_business, 'post_manual_journal', p_idempotency_key,
                           jsonb_build_object('d', p_date, 'm', p_memo, 'l', p_lines));
  if v_prev is not null then return v_prev; end if;
  if length(trim(coalesce(p_memo, ''))) < 3 then raise exception 'reason_required' using detail = 'Describe this entry.'; end if;
  v_entry := app.post_journal(p_business, coalesce(p_date, current_date), p_memo, 'manual', null, p_lines);
  return app.idem_finish(p_business, 'post_manual_journal', p_idempotency_key, jsonb_build_object('journal_entry_id', v_entry));
end $$;

-- Create a new money account (another UPI wallet, a second bank…).
create function public.create_money_account(p_business uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_n int;
begin
  perform app.require(p_business, 'finance.post');
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception 'invalid_input' using detail = 'Name the account.'; end if;
  select count(*) into v_n from public.accounts where business_id = p_business and is_money;
  insert into public.accounts (business_id, code, name, type, subtype, is_money)
  values (p_business, '10' || lpad((v_n + 10)::text, 2, '0'), trim(p_name), 'asset', 'bank', true)
  returning id into v;
  perform app.audit(p_business, 'account.create', 'account', v::text, jsonb_build_object('name', p_name));
  return v;
end $$;
