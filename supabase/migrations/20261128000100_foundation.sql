-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0100 · Foundation
-- Businesses, editable business settings (the "open decisions"), founders,
-- memberships + capabilities, audit log, idempotency, reference counters and
-- the security helpers every command uses.
--
-- Conventions
--   • Money is bigint paise (₹1 = 100 paise). Never floats.
--   • Timestamps are timestamptz (UTC); the app displays Asia/Kolkata.
--   • Tables are readable by active members through RLS. Nobody writes tables
--     directly: every write goes through a SECURITY DEFINER command function
--     that checks membership + capability, validates, audits, and runs in one
--     transaction.
--   • Errors are raised as `raise exception '<code>'` with a human `detail`.
-- ════════════════════════════════════════════════════════════════════════════

create schema if not exists app;          -- internal helpers, never exposed over the API
revoke all on schema app from public;

-- ── Businesses ──────────────────────────────────────────────────────────────
create table public.businesses (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  currency    char(3) not null default 'INR',
  timezone    text not null default 'Asia/Kolkata',
  created_at  timestamptz not null default now()
);

-- ── Business settings: every open decision from the handoff lives here ──────
-- Governance fields (marked G) can only change through a passed `policy`
-- proposal (see 0600_governance). Operational fields can be edited by a
-- member holding `settings.manage`.
create table public.business_settings (
  business_id                     uuid primary key references public.businesses(id) on delete cascade,
  -- G: six-month reinvestment window starts on a founder-confirmed date (null = not confirmed yet)
  reinvestment_start              date,
  reinvestment_months             int  not null default 6 check (reinvestment_months between 0 and 120),
  -- G: voting rules
  ordinary_approvals_required     int  not null default 3 check (ordinary_approvals_required between 1 and 50),
  major_approvals_required        int  not null default 4 check (major_approvals_required between 1 and 50),
  major_proposal_types            text[] not null default array['ownership','capital','major_commitment','policy','team'],
  vote_change_allowed             boolean not null default true,
  default_vote_days               int  not null default 7 check (default_vote_days between 1 and 90),
  -- G: purchases/expenses above this need a passed proposal. null = not agreed yet (UI flags it)
  spending_approval_threshold_paise bigint check (spending_approval_threshold_paise is null or spending_approval_threshold_paise >= 0),
  -- G: accounting policies (confirm with an accountant)
  inventory_cost_method           text not null default 'weighted_average' check (inventory_cost_method in ('weighted_average')),
  revenue_recognition             text not null default 'dispatch' check (revenue_recognition in ('dispatch','delivery')),
  production_wastage_policy       text not null default 'absorb' check (production_wastage_policy in ('absorb','expense')),
  -- Operational
  order_ref_prefix                text not null default 'KN-' check (length(order_ref_prefix) between 1 and 8),
  reservation_expiry_hours        int  check (reservation_expiry_hours is null or reservation_expiry_hours > 0),
  low_stock_default               int  not null default 5 check (low_stock_default >= 0),
  sku_format_note                 text not null default 'Blank: BLK-TEE-OS-BLK-L · Finished: KN-D001-BLK-L',
  operations_coordinator_founder_id uuid,
  operations_coordinator_from     date,
  operations_coordinator_to       date,
  updated_at                      timestamptz not null default now(),
  updated_by                      uuid
);

-- ── Founders (ownership records — distinct from login accounts) ─────────────
create table public.founders (
  id                       uuid primary key default gen_random_uuid(),
  business_id              uuid not null references public.businesses(id) on delete cascade,
  full_name                text not null,
  designation              text not null,
  responsibilities         text not null default '',
  ownership_bps            int  not null check (ownership_bps between 0 and 10000),   -- 2500 = 25%
  committed_capital_paise  bigint not null default 0 check (committed_capital_paise >= 0),
  status                   text not null default 'active' check (status in ('active','departed')),
  joined_on                date,
  departed_on              date,
  created_at               timestamptz not null default now(),
  unique (business_id, id)
);

-- Ownership of active founders must total exactly 100.00% (checked at commit).
create function app.check_ownership_total() returns trigger
language plpgsql as $$
declare
  v_business uuid := coalesce(new.business_id, old.business_id);
  v_total int;
  v_count int;
begin
  select coalesce(sum(ownership_bps), 0), count(*) into v_total, v_count
  from public.founders where business_id = v_business and status = 'active';
  if v_count > 0 and v_total <> 10000 then
    raise exception 'ownership_total_invalid' using detail = format('Active founder ownership totals %s bps; it must be 10000 (100%%).', v_total);
  end if;
  return null;
end $$;

create constraint trigger founders_ownership_total
  after insert or update or delete on public.founders
  deferrable initially deferred
  for each row execute function app.check_ownership_total();

alter table public.business_settings
  add constraint business_settings_coordinator_fk
  foreign key (business_id, operations_coordinator_founder_id) references public.founders(business_id, id);

-- ── Login accounts ──────────────────────────────────────────────────────────
create table public.profiles (
  user_id       uuid primary key,              -- = auth.users.id
  display_name  text not null,
  email         text,
  preferences   jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

-- Capabilities (independent of job titles):
--   operations        stock, fulfilment, production, tasks (all founders by default)
--   expense.submit    submit expense / reimbursement requests
--   proposals         create proposals and vote
--   finance.post      post and reconcile finance (lead: CEO)
--   purchasing.manage suppliers, purchase orders, receiving
--   catalog.manage    products, variants, designs
--   sales.manage      customers, orders, campaigns
--   content.manage    content workspace
--   settings.manage   operational (non-governance) settings
create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  user_id       uuid not null,
  founder_id    uuid,
  capabilities  text[] not null default array['operations','expense.submit','proposals'],
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  unique (business_id, user_id),
  foreign key (business_id, founder_id) references public.founders(business_id, id)
);

-- ── Audit log (append-only) ─────────────────────────────────────────────────
create table public.audit_events (
  id              bigint generated always as identity primary key,
  business_id     uuid not null references public.businesses(id) on delete cascade,
  actor_user_id   uuid,
  actor_founder_id uuid,
  action          text not null,
  entity_type     text not null,
  entity_id       text,
  summary         jsonb not null default '{}'::jsonb,   -- redacted: no addresses, no credentials
  request_id      text,
  created_at      timestamptz not null default now()
);
create index audit_events_business_time on public.audit_events (business_id, created_at desc);
create index audit_events_entity on public.audit_events (business_id, entity_type, entity_id);

-- ── Idempotency ─────────────────────────────────────────────────────────────
create table public.idempotency_keys (
  business_id   uuid not null references public.businesses(id) on delete cascade,
  operation     text not null,
  key           text not null check (length(key) between 8 and 200),
  payload_hash  text not null,
  result        jsonb,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  primary key (business_id, operation, key)
);

-- ── Human-readable reference counters (KN-000001, PO-000001 …) ──────────────
create table public.ref_counters (
  business_id  uuid not null references public.businesses(id) on delete cascade,
  kind         text not null,
  next_value   bigint not null default 1,
  primary key (business_id, kind)
);

-- ════════════════════════════════════════════════════════════════════════════
-- Immutability guard used on ledgers (audit, stock movements, journals, votes)
-- ════════════════════════════════════════════════════════════════════════════
create function app.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'immutable_record' using detail = format('%s rows cannot be changed or deleted; record a reversal or adjustment instead.', tg_table_name);
end $$;

create trigger audit_events_immutable before update or delete on public.audit_events
  for each row execute function app.forbid_mutation();

-- ════════════════════════════════════════════════════════════════════════════
-- Security helpers
-- ════════════════════════════════════════════════════════════════════════════

-- The authenticated user. Never accepted from client input.
create function app.uid() returns uuid
language sql stable as $$ select auth.uid() $$;

-- Is the current user an active member of the business? (used by RLS)
create function app.is_member(p_business uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.memberships m
    where m.business_id = p_business and m.user_id = auth.uid() and m.active
  )
$$;

-- Returns the caller's membership or raises not_member.
create function app.member(p_business uuid) returns public.memberships
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m public.memberships;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using detail = 'Sign in first.';
  end if;
  select * into m from public.memberships
  where business_id = p_business and user_id = auth.uid() and active;
  if not found then
    raise exception 'not_member' using detail = 'You are not an active member of this business.';
  end if;
  return m;
end $$;

-- Returns the caller's membership if they hold the capability, else raises forbidden.
create function app.require(p_business uuid, p_capability text) returns public.memberships
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m public.memberships;
begin
  m := app.member(p_business);
  if not (p_capability = any (m.capabilities)) then
    raise exception 'forbidden' using detail = format('This action needs the "%s" permission.', p_capability);
  end if;
  return m;
end $$;

create function app.has_capability(p_business uuid, p_capability text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.memberships m
    where m.business_id = p_business and m.user_id = auth.uid() and m.active
      and p_capability = any (m.capabilities)
  )
$$;

create function app.audit(
  p_business uuid, p_action text, p_entity_type text, p_entity_id text, p_summary jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_founder uuid;
begin
  select founder_id into v_founder from public.memberships
  where business_id = p_business and user_id = auth.uid();
  insert into public.audit_events (business_id, actor_user_id, actor_founder_id, action, entity_type, entity_id, summary, request_id)
  values (p_business, auth.uid(), v_founder, p_action, p_entity_type, p_entity_id, coalesce(p_summary, '{}'::jsonb),
          nullif(current_setting('request.headers', true)::jsonb->>'x-request-id', ''));
end $$;

-- Next human-readable reference, atomically (row lock on the counter).
create function app.next_ref(p_business uuid, p_kind text, p_prefix text, p_width int default 6) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v bigint;
begin
  insert into public.ref_counters (business_id, kind, next_value) values (p_business, p_kind, 1)
  on conflict (business_id, kind) do nothing;
  update public.ref_counters set next_value = next_value + 1
  where business_id = p_business and kind = p_kind
  returning next_value - 1 into v;
  return p_prefix || lpad(v::text, p_width, '0');
end $$;

-- Idempotency: returns the stored result for an identical retry, raises on a
-- changed payload with the same key, or returns null (proceed).
create function app.idem_begin(p_business uuid, p_operation text, p_key text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hash text := md5(coalesce(p_payload, '{}'::jsonb)::text);
  r public.idempotency_keys;
begin
  if p_key is null then
    raise exception 'idempotency_key_required' using detail = 'This action needs an idempotency key.';
  end if;
  select * into r from public.idempotency_keys
  where business_id = p_business and operation = p_operation and key = p_key
  for update;
  if found then
    if r.payload_hash <> v_hash then
      raise exception 'idempotency_conflict' using detail = 'This request key was already used with different data.';
    end if;
    return coalesce(r.result, '{}'::jsonb) || jsonb_build_object('replayed', true);
  end if;
  insert into public.idempotency_keys (business_id, operation, key, payload_hash, created_by)
  values (p_business, p_operation, p_key, v_hash, auth.uid());
  return null;
end $$;

create function app.idem_finish(p_business uuid, p_operation text, p_key text, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.idempotency_keys set result = p_result
  where business_id = p_business and operation = p_operation and key = p_key;
  return p_result;
end $$;

-- ── Readers ─────────────────────────────────────────────────────────────────
alter table public.businesses        enable row level security;
alter table public.business_settings enable row level security;
alter table public.founders          enable row level security;
alter table public.profiles          enable row level security;
alter table public.memberships       enable row level security;
alter table public.audit_events      enable row level security;
alter table public.idempotency_keys  enable row level security;
alter table public.ref_counters      enable row level security;

create policy read_business        on public.businesses        for select to authenticated using (app.is_member(id));
create policy read_settings        on public.business_settings for select to authenticated using (app.is_member(business_id));
create policy read_founders        on public.founders          for select to authenticated using (app.is_member(business_id));
create policy read_memberships     on public.memberships       for select to authenticated using (app.is_member(business_id));
create policy read_audit           on public.audit_events      for select to authenticated using (app.is_member(business_id));
-- profiles: yourself, plus fellow members of a shared business
create policy read_profiles on public.profiles for select to authenticated using (
  user_id = auth.uid() or exists (
    select 1 from public.memberships a join public.memberships b on a.business_id = b.business_id
    where a.user_id = auth.uid() and a.active and b.user_id = profiles.user_id
  )
);
-- idempotency_keys and ref_counters: no client read policy (internal)

-- ── Grants: read only; all writes go through command functions ──────────────
grant usage on schema app to authenticated;
revoke all on all functions in schema app from public;
grant execute on function app.is_member(uuid) to authenticated;
grant execute on function app.uid() to authenticated;

-- ── Commands ────────────────────────────────────────────────────────────────

-- Update your own profile.
create function public.update_my_profile(p_display_name text, p_preferences jsonb default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if length(trim(coalesce(p_display_name, ''))) = 0 then
    raise exception 'invalid_input' using detail = 'Display name is required.';
  end if;
  update public.profiles
  set display_name = trim(p_display_name), preferences = coalesce(p_preferences, preferences)
  where user_id = auth.uid();
end $$;

-- Operational (non-governance) settings. Governance fields change only via proposal.
create function public.update_operational_settings(p_business uuid, p_changes jsonb) returns public.business_settings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.business_settings;
  k text;
  allowed text[] := array['order_ref_prefix','reservation_expiry_hours','low_stock_default','sku_format_note',
                          'operations_coordinator_founder_id','operations_coordinator_from','operations_coordinator_to'];
begin
  perform app.require(p_business, 'settings.manage');
  for k in select jsonb_object_keys(p_changes) loop
    if not (k = any (allowed)) then
      raise exception 'governance_setting' using detail = format('"%s" is a governance decision; change it through a policy proposal.', k);
    end if;
  end loop;
  update public.business_settings set
    order_ref_prefix   = coalesce(p_changes->>'order_ref_prefix', order_ref_prefix),
    reservation_expiry_hours = case when p_changes ? 'reservation_expiry_hours' then (p_changes->>'reservation_expiry_hours')::int else reservation_expiry_hours end,
    low_stock_default  = coalesce((p_changes->>'low_stock_default')::int, low_stock_default),
    sku_format_note    = coalesce(p_changes->>'sku_format_note', sku_format_note),
    operations_coordinator_founder_id = case when p_changes ? 'operations_coordinator_founder_id' then (p_changes->>'operations_coordinator_founder_id')::uuid else operations_coordinator_founder_id end,
    operations_coordinator_from = case when p_changes ? 'operations_coordinator_from' then (p_changes->>'operations_coordinator_from')::date else operations_coordinator_from end,
    operations_coordinator_to   = case when p_changes ? 'operations_coordinator_to' then (p_changes->>'operations_coordinator_to')::date else operations_coordinator_to end,
    updated_at = now(), updated_by = auth.uid()
  where business_id = p_business
  returning * into s;
  perform app.audit(p_business, 'settings.update', 'business_settings', p_business::text, p_changes);
  return s;
end $$;
