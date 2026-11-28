-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · 0250 · Proposals, votes and tasks
-- Collective decisions are separate from everyday permissions. Rules come from
-- business_settings (editable only by a passed `policy` proposal) and are
-- frozen onto each proposal when voting opens. Approval is authorisation, not
-- execution: applying a passed proposal is a separate, audited step.
-- ════════════════════════════════════════════════════════════════════════════

create table public.proposals (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  ref                 text not null,
  type                text not null check (type in ('purchase','budget','product_launch','capital','policy','ownership',
                                                    'major_commitment','team','expense','other')),
  title               text not null check (length(trim(title)) > 0),
  description         text not null default '',
  amount_paise        bigint check (amount_paise is null or amount_paise >= 0),
  linked_type         text,
  linked_id           text,
  payload             jsonb not null default '{}'::jsonb,   -- exact change applied if passed (policy/team/ownership/capital)
  version             int not null default 1,
  supersedes          uuid,
  rule                text check (rule in ('ordinary','major')),
  required_approvals  int,
  eligible_founders   uuid[],
  status              text not null default 'draft' check (status in ('draft','open','passed','rejected','expired','withdrawn')),
  deadline            timestamptz,
  opened_at           timestamptz,
  decided_at          timestamptz,
  applied_at          timestamptz,
  applied_by          uuid,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  unique (business_id, ref),
  unique (business_id, id)
);
create index proposals_status on public.proposals (business_id, status);

create table public.votes (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null,
  proposal_id  uuid not null,
  founder_id   uuid not null,
  choice       text not null check (choice in ('approve','reject','abstain')),
  cast_by      uuid not null,
  cast_at      timestamptz not null default now(),
  unique (proposal_id, founder_id),            -- one vote per founder per proposal version
  foreign key (business_id, proposal_id) references public.proposals(business_id, id),
  foreign key (business_id, founder_id) references public.founders(business_id, id)
);

-- every cast (including changes while open) is kept
create table public.vote_events (
  id           bigint generated always as identity primary key,
  business_id  uuid not null,
  proposal_id  uuid not null,
  founder_id   uuid not null,
  choice       text not null,
  cast_by      uuid not null,
  cast_at      timestamptz not null default now()
);
create trigger vote_events_immutable before update or delete on public.vote_events
  for each row execute function app.forbid_mutation();

create table public.tasks (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  title            text not null check (length(trim(title)) > 0),
  notes            text not null default '',
  owner_founder_id uuid,
  status           text not null default 'open' check (status in ('open','in_progress','blocked','review','done','cancelled')),
  priority         text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_date         date,
  entity_type      text,
  entity_id        text,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  completed_at     timestamptz,
  unique (business_id, id),
  foreign key (business_id, owner_founder_id) references public.founders(business_id, id)
);
create index tasks_owner on public.tasks (business_id, owner_founder_id, status);

create table public.task_comments (
  id          bigint generated always as identity primary key,
  business_id uuid not null,
  task_id     uuid not null,
  author      uuid not null,
  body        text not null check (length(trim(body)) > 0),
  created_at  timestamptz not null default now(),
  foreign key (business_id, task_id) references public.tasks(business_id, id)
);

alter table public.proposals     enable row level security;
alter table public.votes         enable row level security;
alter table public.vote_events   enable row level security;
alter table public.tasks         enable row level security;
alter table public.task_comments enable row level security;
create policy read_proposals   on public.proposals     for select to authenticated using (app.is_member(business_id));
create policy read_votes       on public.votes         for select to authenticated using (app.is_member(business_id));
create policy read_vote_events on public.vote_events   for select to authenticated using (app.is_member(business_id));
create policy read_tasks       on public.tasks         for select to authenticated using (app.is_member(business_id));
create policy read_comments    on public.task_comments for select to authenticated using (app.is_member(business_id));

-- ── Proposal helpers ────────────────────────────────────────────────────────

-- Decide the outcome from the frozen rule. Missing votes are never approval;
-- expiry is never approval.
create function app.evaluate_proposal(p_proposal uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pr public.proposals;
  v_approve int; v_reject int; v_abstain int; v_cast int; v_eligible int; v_possible int;
  v_change boolean;
  v_status text;
begin
  select * into pr from public.proposals where id = p_proposal for update;
  if pr.status <> 'open' then return pr.status; end if;
  select vote_change_allowed into v_change from public.business_settings where business_id = pr.business_id;
  select count(*) filter (where choice = 'approve'), count(*) filter (where choice = 'reject'),
         count(*) filter (where choice = 'abstain'), count(*)
  into v_approve, v_reject, v_abstain, v_cast
  from public.votes where proposal_id = pr.id and founder_id = any (pr.eligible_founders);
  v_eligible := cardinality(pr.eligible_founders);
  -- the most approvals still reachable: approvals + not-yet-voted (+ abstainers who may still change)
  v_possible := v_approve + (v_eligible - v_cast) + case when v_change then v_abstain else 0 end;

  v_status := case
    when v_approve >= pr.required_approvals then 'passed'
    when v_possible < pr.required_approvals then 'rejected'
    when pr.deadline is not null and now() > pr.deadline then 'expired'
    else 'open' end;

  if v_status <> 'open' then
    update public.proposals set status = v_status, decided_at = now() where id = pr.id;
    perform app.audit(pr.business_id, 'proposal.' || v_status, 'proposal', pr.id::text,
                      jsonb_build_object('ref', pr.ref, 'approve', v_approve, 'reject', v_reject, 'abstain', v_abstain,
                                         'required', pr.required_approvals));
  end if;
  return v_status;
end $$;

-- Returns the passed proposal or raises approval_required.
create function app.require_passed(p_business uuid, p_proposal uuid, p_types text[], p_linked_type text default null, p_linked_id text default null)
returns public.proposals
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.proposals;
begin
  if p_proposal is null then raise exception 'approval_required' using detail = 'This needs a passed founder proposal.'; end if;
  perform app.evaluate_proposal(p_proposal);
  select * into pr from public.proposals where business_id = p_business and id = p_proposal;
  if not found or pr.status <> 'passed' then
    raise exception 'approval_required' using detail = 'The linked proposal has not passed.';
  end if;
  if not (pr.type = any (p_types)) then
    raise exception 'approval_required' using detail = format('Needs a %s proposal.', array_to_string(p_types, ' / '));
  end if;
  if p_linked_type is not null and (pr.linked_type is distinct from p_linked_type or pr.linked_id is distinct from p_linked_id) then
    raise exception 'approval_required' using detail = 'The proposal is for a different record.';
  end if;
  return pr;
end $$;

-- ── Proposal commands ───────────────────────────────────────────────────────

-- p: {type, title, description, amount_paise, linked_type, linked_id, payload, deadline}
create function public.create_proposal(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_ref text;
begin
  perform app.require(p_business, 'proposals');
  v_ref := app.next_ref(p_business, 'proposal', 'PR-', 4);
  insert into public.proposals (business_id, ref, type, title, description, amount_paise, linked_type, linked_id, payload, deadline, created_by)
  values (p_business, v_ref, p->>'type', trim(p->>'title'), coalesce(p->>'description', ''), (p->>'amount_paise')::bigint,
          nullif(p->>'linked_type', ''), nullif(p->>'linked_id', ''), coalesce(p->'payload', '{}'::jsonb),
          (p->>'deadline')::timestamptz, auth.uid())
  returning id into v;
  perform app.audit(p_business, 'proposal.create', 'proposal', v::text, jsonb_build_object('ref', v_ref, 'type', p->>'type'));
  return v;
end $$;

-- Edit while still a draft only.
create function public.update_proposal_draft(p_business uuid, p_proposal uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'proposals');
  update public.proposals set
    title = coalesce(nullif(trim(p->>'title'), ''), title),
    description = coalesce(p->>'description', description),
    amount_paise = case when p ? 'amount_paise' then (p->>'amount_paise')::bigint else amount_paise end,
    payload = coalesce(p->'payload', payload),
    deadline = case when p ? 'deadline' then (p->>'deadline')::timestamptz else deadline end
  where business_id = p_business and id = p_proposal and status = 'draft';
  if not found then raise exception 'invalid_state' using detail = 'Only drafts can be edited. Open a new version instead.'; end if;
end $$;

-- Open voting: freeze rule, threshold and eligible founders.
create function public.open_proposal(p_business uuid, p_proposal uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pr public.proposals;
  s public.business_settings;
  v_rule text;
  v_required int;
  v_eligible uuid[];
begin
  perform app.require(p_business, 'proposals');
  select * into pr from public.proposals where business_id = p_business and id = p_proposal for update;
  if not found then raise exception 'not_found'; end if;
  if pr.status <> 'draft' then raise exception 'invalid_state' using detail = 'Already opened.'; end if;
  select * into s from public.business_settings where business_id = p_business;
  select coalesce(array_agg(id order by id), '{}') into v_eligible from public.founders where business_id = p_business and status = 'active';
  v_rule := case when pr.type = any (s.major_proposal_types) then 'major' else 'ordinary' end;
  v_required := least(case when v_rule = 'major' then s.major_approvals_required else s.ordinary_approvals_required end,
                      cardinality(v_eligible));
  if cardinality(v_eligible) = 0 then raise exception 'invalid_state' using detail = 'No active founders to vote.'; end if;
  update public.proposals set
    status = 'open', rule = v_rule, required_approvals = v_required, eligible_founders = v_eligible, opened_at = now(),
    deadline = coalesce(deadline, now() + make_interval(days => s.default_vote_days))
  where id = pr.id;
  perform app.audit(p_business, 'proposal.open', 'proposal', pr.id::text,
                    jsonb_build_object('ref', pr.ref, 'rule', v_rule, 'required', v_required, 'eligible', cardinality(v_eligible)));
  return jsonb_build_object('rule', v_rule, 'required_approvals', v_required);
end $$;

create function public.cast_vote(p_business uuid, p_proposal uuid, p_choice text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  m public.memberships;
  pr public.proposals;
  v_change boolean;
  v_status text;
begin
  m := app.require(p_business, 'proposals');
  if m.founder_id is null then raise exception 'forbidden' using detail = 'Only founders vote.'; end if;
  if p_choice not in ('approve','reject','abstain') then raise exception 'invalid_input'; end if;
  v_status := app.evaluate_proposal(p_proposal);       -- closes expired proposals first
  select * into pr from public.proposals where business_id = p_business and id = p_proposal for update;
  if not found then raise exception 'not_found'; end if;
  if pr.status <> 'open' then raise exception 'voting_closed' using detail = format('This proposal is %s.', pr.status); end if;
  if not (m.founder_id = any (pr.eligible_founders)) then raise exception 'not_eligible' using detail = 'You are not an eligible voter for this proposal.'; end if;
  select vote_change_allowed into v_change from public.business_settings where business_id = p_business;

  if exists (select 1 from public.votes where proposal_id = pr.id and founder_id = m.founder_id) then
    if not v_change then raise exception 'already_voted' using detail = 'Votes cannot be changed under the current rules.'; end if;
    update public.votes set choice = p_choice, cast_by = auth.uid(), cast_at = now()
    where proposal_id = pr.id and founder_id = m.founder_id;
  else
    insert into public.votes (business_id, proposal_id, founder_id, choice, cast_by)
    values (p_business, pr.id, m.founder_id, p_choice, auth.uid());
  end if;
  insert into public.vote_events (business_id, proposal_id, founder_id, choice, cast_by)
  values (p_business, pr.id, m.founder_id, p_choice, auth.uid());
  perform app.audit(p_business, 'proposal.vote', 'proposal', pr.id::text, jsonb_build_object('ref', pr.ref, 'choice', p_choice));
  v_status := app.evaluate_proposal(pr.id);
  return jsonb_build_object('status', v_status);
end $$;

create function public.withdraw_proposal(p_business uuid, p_proposal uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'proposals');
  update public.proposals set status = 'withdrawn', decided_at = now()
  where business_id = p_business and id = p_proposal and status in ('draft','open');
  if not found then raise exception 'invalid_state' using detail = 'Only drafts or open proposals can be withdrawn.'; end if;
  perform app.audit(p_business, 'proposal.withdraw', 'proposal', p_proposal::text);
end $$;

-- Material change after voting started → withdraw and create a new version (fresh votes).
create function public.revise_proposal(p_business uuid, p_proposal uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare pr public.proposals; v uuid;
begin
  perform app.require(p_business, 'proposals');
  select * into pr from public.proposals where business_id = p_business and id = p_proposal for update;
  if not found then raise exception 'not_found'; end if;
  if pr.status not in ('open','rejected','expired') then raise exception 'invalid_state' using detail = 'Only opened proposals can be revised.'; end if;
  if pr.status = 'open' then
    update public.proposals set status = 'withdrawn', decided_at = now() where id = pr.id;
  end if;
  insert into public.proposals (business_id, ref, type, title, description, amount_paise, linked_type, linked_id, payload, version, supersedes, created_by)
  values (p_business, pr.ref || '-v' || (pr.version + 1), pr.type,
          coalesce(nullif(trim(p->>'title'), ''), pr.title), coalesce(p->>'description', pr.description),
          case when p ? 'amount_paise' then (p->>'amount_paise')::bigint else pr.amount_paise end,
          pr.linked_type, pr.linked_id, coalesce(p->'payload', pr.payload), pr.version + 1, pr.id, auth.uid())
  returning id into v;
  perform app.audit(p_business, 'proposal.revise', 'proposal', v::text, jsonb_build_object('supersedes', pr.ref));
  return v;
end $$;

-- Apply the exact frozen payload of a passed proposal.
create function public.apply_proposal(p_business uuid, p_proposal uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pr public.proposals;
  k text;
  gov text[] := array['reinvestment_start','reinvestment_months','ordinary_approvals_required','major_approvals_required',
                      'major_proposal_types','vote_change_allowed','default_vote_days','spending_approval_threshold_paise',
                      'inventory_cost_method','revenue_recognition','production_wastage_policy',
                      'order_ref_prefix','reservation_expiry_hours','low_stock_default','sku_format_note'];
  x record;
begin
  perform app.require(p_business, 'proposals');
  perform app.evaluate_proposal(p_proposal);
  select * into pr from public.proposals where business_id = p_business and id = p_proposal for update;
  if not found then raise exception 'not_found'; end if;
  if pr.status <> 'passed' then raise exception 'approval_required' using detail = 'Only passed proposals can be applied.'; end if;
  if pr.applied_at is not null then raise exception 'already_applied' using detail = 'Already applied.'; end if;

  if pr.type = 'policy' then
    for k in select jsonb_object_keys(pr.payload) loop
      if not (k = any (gov)) then raise exception 'invalid_input' using detail = format('Unknown setting "%s".', k); end if;
    end loop;
    update public.business_settings set
      reinvestment_start = case when pr.payload ? 'reinvestment_start' then (pr.payload->>'reinvestment_start')::date else reinvestment_start end,
      reinvestment_months = coalesce((pr.payload->>'reinvestment_months')::int, reinvestment_months),
      ordinary_approvals_required = coalesce((pr.payload->>'ordinary_approvals_required')::int, ordinary_approvals_required),
      major_approvals_required = coalesce((pr.payload->>'major_approvals_required')::int, major_approvals_required),
      major_proposal_types = case when pr.payload ? 'major_proposal_types'
                                  then array(select jsonb_array_elements_text(pr.payload->'major_proposal_types')) else major_proposal_types end,
      vote_change_allowed = coalesce((pr.payload->>'vote_change_allowed')::boolean, vote_change_allowed),
      default_vote_days = coalesce((pr.payload->>'default_vote_days')::int, default_vote_days),
      spending_approval_threshold_paise = case when pr.payload ? 'spending_approval_threshold_paise'
                                  then (pr.payload->>'spending_approval_threshold_paise')::bigint else spending_approval_threshold_paise end,
      inventory_cost_method = coalesce(pr.payload->>'inventory_cost_method', inventory_cost_method),
      revenue_recognition = coalesce(pr.payload->>'revenue_recognition', revenue_recognition),
      production_wastage_policy = coalesce(pr.payload->>'production_wastage_policy', production_wastage_policy),
      order_ref_prefix = coalesce(pr.payload->>'order_ref_prefix', order_ref_prefix),
      reservation_expiry_hours = case when pr.payload ? 'reservation_expiry_hours' then (pr.payload->>'reservation_expiry_hours')::int else reservation_expiry_hours end,
      low_stock_default = coalesce((pr.payload->>'low_stock_default')::int, low_stock_default),
      sku_format_note = coalesce(pr.payload->>'sku_format_note', sku_format_note),
      updated_at = now(), updated_by = auth.uid()
    where business_id = p_business;

  elsif pr.type = 'team' then
    -- payload: {"membership_id": "...", "capabilities": [...], "active": true|false}
    update public.memberships set
      capabilities = case when pr.payload ? 'capabilities'
                          then array(select jsonb_array_elements_text(pr.payload->'capabilities')) else capabilities end,
      active = coalesce((pr.payload->>'active')::boolean, active),
      revoked_at = case when (pr.payload->>'active')::boolean is false then now() else revoked_at end
    where business_id = p_business and id = (pr.payload->>'membership_id')::uuid;
    if not found then raise exception 'not_found' using detail = 'Membership not found.'; end if;

  elsif pr.type = 'ownership' then
    -- payload: {"<founder_id>": bps, ...}; the total is checked at commit (must be 10000)
    for x in select key, value from jsonb_each_text(pr.payload) loop
      update public.founders set ownership_bps = x.value::int where business_id = p_business and id = x.key::uuid;
      if not found then raise exception 'not_found' using detail = 'Founder not found.'; end if;
    end loop;

  elsif pr.type = 'capital' then
    -- payload: {"<founder_id>": committed_paise, ...} — changes commitments only, never ownership
    for x in select key, value from jsonb_each_text(pr.payload) loop
      update public.founders set committed_capital_paise = x.value::bigint where business_id = p_business and id = x.key::uuid;
      if not found then raise exception 'not_found' using detail = 'Founder not found.'; end if;
    end loop;
  end if;
  -- purchase / budget / launch / other: the decision is recorded; linked commands check it.

  update public.proposals set applied_at = now(), applied_by = auth.uid() where id = pr.id;
  perform app.audit(p_business, 'proposal.apply', 'proposal', pr.id::text, jsonb_build_object('ref', pr.ref, 'type', pr.type));
  return jsonb_build_object('applied', true);
end $$;

-- ── Task commands ───────────────────────────────────────────────────────────
create function public.save_task(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := nullif(p->>'id', '')::uuid; v_status text;
begin
  perform app.require(p_business, 'operations');
  if v is null then
    insert into public.tasks (business_id, title, notes, owner_founder_id, status, priority, due_date, entity_type, entity_id, created_by)
    values (p_business, trim(p->>'title'), coalesce(p->>'notes', ''), nullif(p->>'owner_founder_id', '')::uuid,
            coalesce(nullif(p->>'status', ''), 'open'), coalesce(nullif(p->>'priority', ''), 'normal'),
            nullif(p->>'due_date', '')::date, nullif(p->>'entity_type', ''), nullif(p->>'entity_id', ''), auth.uid())
    returning id into v;
    perform app.audit(p_business, 'task.create', 'task', v::text, jsonb_build_object('title', p->>'title'));
  else
    v_status := nullif(p->>'status', '');
    update public.tasks set
      title = coalesce(nullif(trim(p->>'title'), ''), title),
      notes = coalesce(p->>'notes', notes),
      owner_founder_id = case when p ? 'owner_founder_id' then nullif(p->>'owner_founder_id', '')::uuid else owner_founder_id end,
      status = coalesce(v_status, status),
      priority = coalesce(nullif(p->>'priority', ''), priority),
      due_date = case when p ? 'due_date' then nullif(p->>'due_date', '')::date else due_date end,
      completed_at = case when v_status = 'done' then now() when v_status is not null then null else completed_at end,
      updated_at = now()
    where business_id = p_business and id = v;
    if not found then raise exception 'not_found' using detail = 'Task not found.'; end if;
    perform app.audit(p_business, 'task.update', 'task', v::text, p - 'notes');
  end if;
  return v;
end $$;

create function public.add_task_comment(p_business uuid, p_task uuid, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'operations');
  if not exists (select 1 from public.tasks where business_id = p_business and id = p_task) then raise exception 'not_found'; end if;
  insert into public.task_comments (business_id, task_id, author, body) values (p_business, p_task, auth.uid(), trim(p_body));
end $$;
