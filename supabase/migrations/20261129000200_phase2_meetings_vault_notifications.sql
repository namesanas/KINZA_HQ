-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · Phase 2 · Meetings, document vault, notification centre,
-- weekly business review, wider search
-- ════════════════════════════════════════════════════════════════════════════

-- ── Meetings ────────────────────────────────────────────────────────────────
create table public.meetings (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  title        text not null check (length(trim(title)) > 0),
  meeting_date date not null,
  attendees    uuid[] not null default '{}',     -- founder ids
  agenda       text not null default '',
  notes        text not null default '',
  created_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (business_id, id)
);

create table public.meeting_decisions (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null,
  meeting_id   uuid not null,
  body         text not null check (length(trim(body)) > 0),
  proposal_id  uuid,          -- when the decision needs/has a formal vote
  created_by   uuid,
  created_at   timestamptz not null default now(),
  foreign key (business_id, meeting_id) references public.meetings(business_id, id),
  foreign key (business_id, proposal_id) references public.proposals(business_id, id)
);
-- decisions are a record of what was agreed: never edited, never deleted
create trigger meeting_decisions_immutable before update or delete on public.meeting_decisions
  for each row execute function app.forbid_mutation();

alter table public.meetings          enable row level security;
alter table public.meeting_decisions enable row level security;
create policy read_meetings  on public.meetings          for select to authenticated using (app.is_member(business_id));
create policy read_decisions on public.meeting_decisions for select to authenticated using (app.is_member(business_id));

-- p: {id?, title, meeting_date, attendees:[founder ids], agenda, notes}
create function public.save_meeting(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := nullif(p->>'id', '')::uuid;
begin
  perform app.require(p_business, 'operations');
  if v is null then
    insert into public.meetings (business_id, title, meeting_date, attendees, agenda, notes, created_by)
    values (p_business, trim(p->>'title'), coalesce(nullif(p->>'meeting_date', '')::date, current_date),
            coalesce(array(select jsonb_array_elements_text(p->'attendees')::uuid), '{}'),
            coalesce(p->>'agenda', ''), coalesce(p->>'notes', ''), auth.uid())
    returning id into v;
    perform app.audit(p_business, 'meeting.create', 'meeting', v::text, jsonb_build_object('title', p->>'title'));
  else
    update public.meetings set
      title = coalesce(nullif(trim(p->>'title'), ''), title),
      meeting_date = coalesce(nullif(p->>'meeting_date', '')::date, meeting_date),
      attendees = case when p ? 'attendees' then array(select jsonb_array_elements_text(p->'attendees')::uuid) else attendees end,
      agenda = coalesce(p->>'agenda', agenda), notes = coalesce(p->>'notes', notes), updated_at = now()
    where business_id = p_business and id = v;
    if not found then raise exception 'not_found' using detail = 'Meeting not found.'; end if;
    perform app.audit(p_business, 'meeting.update', 'meeting', v::text, jsonb_build_object('title', p->>'title'));
  end if;
  return v;
end $$;

create function public.add_meeting_decision(p_business uuid, p_meeting uuid, p_body text, p_proposal uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  perform app.require(p_business, 'operations');
  if not exists (select 1 from public.meetings where business_id = p_business and id = p_meeting) then raise exception 'not_found'; end if;
  insert into public.meeting_decisions (business_id, meeting_id, body, proposal_id, created_by)
  values (p_business, p_meeting, trim(p_body), p_proposal, auth.uid()) returning id into v;
  perform app.audit(p_business, 'meeting.decision', 'meeting', p_meeting::text, jsonb_build_object('decision', left(p_body, 120)));
  return v;
end $$;

-- ── Document vault ──────────────────────────────────────────────────────────
-- Metadata here; bytes in a PRIVATE storage bucket "vault" under
-- "<business_id>/<random>-<name>". Files are versioned, never overwritten,
-- and archived instead of deleted.
create table public.files (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  group_id      uuid not null,                    -- all versions of one document share a group
  version_no    int not null check (version_no > 0),
  title         text not null check (length(trim(title)) > 0),
  category      text not null check (category in ('agreement','invoice','receipt','quote','brand','artwork','minutes','policy','template','photo','other')),
  storage_path  text not null,
  file_name     text not null,
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 26214400),   -- 25 MB
  linked_type   text,
  linked_id     text,
  notes         text not null default '',
  archived      boolean not null default false,
  uploaded_by   uuid,
  created_at    timestamptz not null default now(),
  unique (group_id, version_no),
  unique (business_id, storage_path),
  unique (business_id, id)
);
create index files_linked on public.files (business_id, linked_type, linked_id);
alter table public.files enable row level security;
create policy read_files on public.files for select to authenticated using (app.is_member(business_id));

-- Content is fixed once registered (a change is a new version).
create function app.files_guard() returns trigger
language plpgsql as $$
begin
  if new.storage_path is distinct from old.storage_path or new.size_bytes is distinct from old.size_bytes
     or new.mime_type is distinct from old.mime_type or new.version_no is distinct from old.version_no or new.group_id is distinct from old.group_id then
    raise exception 'immutable_record' using detail = 'Upload a new version instead of replacing a file.';
  end if;
  return new;
end $$;
create trigger files_guard before update on public.files for each row execute function app.files_guard();
create trigger files_no_delete before delete on public.files for each row execute function app.forbid_mutation();

-- Allowed types. SVG/HTML are excluded on purpose (they can carry scripts).
create function app.allowed_mime(p_mime text) returns boolean
language sql immutable as $$
  select p_mime = any (array[
    'application/pdf','image/png','image/jpeg','image/webp','image/heic','text/plain','text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/msword','application/vnd.ms-excel',
    'application/postscript','image/vnd.adobe.photoshop','application/zip'])
$$;

-- Register an uploaded object. p: {storage_path, file_name, mime_type, size_bytes, title, category,
--   linked_type?, linked_id?, notes?, group_id? (to add a new version of an existing document)}
create function public.register_file(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v uuid;
  v_group uuid := nullif(p->>'group_id', '')::uuid;
  v_no int := 1;
  v_path text := p->>'storage_path';
  v_name text := regexp_replace(coalesce(p->>'file_name', ''), '[^A-Za-z0-9._ -]', '_', 'g');
begin
  perform app.require(p_business, 'operations');
  if v_path is null or split_part(v_path, '/', 1) <> p_business::text or v_path like '%..%' then
    raise exception 'invalid_input' using detail = 'Files must be stored in this business''s folder.';
  end if;
  if not app.allowed_mime(p->>'mime_type') then
    raise exception 'file_type_not_allowed' using detail = 'Upload PDF, images, Office documents, CSV/text, AI/PSD or ZIP files.';
  end if;
  if coalesce((p->>'size_bytes')::bigint, 0) <= 0 or (p->>'size_bytes')::bigint > 26214400 then
    raise exception 'file_too_large' using detail = 'Files can be up to 25 MB. Link large videos from shared storage instead.';
  end if;
  if v_group is not null then
    select coalesce(max(version_no), 0) + 1 into v_no from public.files where business_id = p_business and group_id = v_group;
    if v_no = 1 then raise exception 'not_found' using detail = 'Document not found.'; end if;
  else
    v_group := gen_random_uuid();
  end if;
  insert into public.files (business_id, group_id, version_no, title, category, storage_path, file_name, mime_type, size_bytes,
                            linked_type, linked_id, notes, uploaded_by)
  values (p_business, v_group, v_no, trim(coalesce(nullif(p->>'title', ''), v_name)), coalesce(nullif(p->>'category', ''), 'other'),
          v_path, v_name, p->>'mime_type', (p->>'size_bytes')::bigint,
          nullif(p->>'linked_type', ''), nullif(p->>'linked_id', ''), coalesce(p->>'notes', ''), auth.uid())
  returning id into v;
  perform app.audit(p_business, 'file.upload', 'file', v::text, jsonb_build_object('title', p->>'title', 'version', v_no, 'category', p->>'category'));
  return v;
end $$;

create function public.update_file(p_business uuid, p_file uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'operations');
  update public.files set
    title = coalesce(nullif(trim(p->>'title'), ''), title),
    category = coalesce(nullif(p->>'category', ''), category),
    notes = coalesce(p->>'notes', notes),
    linked_type = case when p ? 'linked_type' then nullif(p->>'linked_type', '') else linked_type end,
    linked_id = case when p ? 'linked_id' then nullif(p->>'linked_id', '') else linked_id end,
    archived = coalesce((p->>'archived')::boolean, archived)
  where business_id = p_business and id = p_file;
  if not found then raise exception 'not_found'; end if;
  perform app.audit(p_business, case when (p->>'archived')::boolean then 'file.archive' else 'file.update' end, 'file', p_file::text, p - 'notes');
end $$;

create view public.v_files with (security_invoker = true) as
select f.*, coalesce(pf.display_name, 'Unknown') as uploaded_by_name,
       (f.version_no = (select max(version_no) from public.files g where g.group_id = f.group_id)) as is_latest,
       (select count(*) from public.files g where g.group_id = f.group_id) as version_count
from public.files f left join public.profiles pf on pf.user_id = f.uploaded_by;

-- Storage bucket + policies (Supabase only; skipped where the storage schema doesn't exist, e.g. tests/sandbox).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('vault', 'vault', false, 26214400)
    on conflict (id) do update set public = false, file_size_limit = 26214400;

    execute $p$create policy vault_read on storage.objects for select to authenticated
      using (bucket_id = 'vault' and app.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy vault_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'vault' and app.is_member(((storage.foldername(name))[1])::uuid))$p$;
    -- no update / delete policies: stored files are never overwritten or removed by the app
  end if;
end $$;

-- ── Notification centre ─────────────────────────────────────────────────────
create table public.notifications (
  id              bigint generated always as identity primary key,
  business_id     uuid not null references public.businesses(id) on delete cascade,
  user_id         uuid not null,
  kind            text not null,
  title           text not null,
  href            text not null,
  entity_type     text,
  entity_id       text,
  dedupe_key      text not null,
  created_at      timestamptz not null default now(),
  read_at         timestamptz,
  snoozed_until   timestamptz,
  resolved_at     timestamptz
);
create unique index notifications_open_key on public.notifications (business_id, user_id, dedupe_key) where resolved_at is null;
create index notifications_user on public.notifications (business_id, user_id, resolved_at, created_at desc);
alter table public.notifications enable row level security;
create policy read_own_notifications on public.notifications for select to authenticated using (user_id = auth.uid() and app.is_member(business_id));

-- All kinds a founder can mute in their profile preferences ("muted_kinds").
create function app.notification_candidates(p_business uuid, p_user uuid) returns table (kind text, title text, href text, entity_type text, entity_id text, dedupe_key text)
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
  where s.spending_approval_threshold_paise is null;
end $$;

-- Sync my notifications with the current state of the records: add new ones
-- (deduplicated), resolve ones whose condition has cleared. Called by the app
-- on open and every couple of minutes; no data leaves the app (no push yet).
create function public.refresh_my_notifications(p_business uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_muted text[]; v_new int; v_resolved int;
begin
  perform app.member(p_business);
  select coalesce(array(select jsonb_array_elements_text(preferences->'muted_kinds')), '{}') into v_muted
  from public.profiles where user_id = auth.uid();

  create temp table if not exists _cand (kind text, title text, href text, entity_type text, entity_id text, dedupe_key text) on commit drop;
  delete from _cand;
  insert into _cand select * from app.notification_candidates(p_business, auth.uid()) c where not (c.kind = any (coalesce(v_muted, '{}')));

  insert into public.notifications (business_id, user_id, kind, title, href, entity_type, entity_id, dedupe_key)
  select p_business, auth.uid(), c.kind, c.title, c.href, c.entity_type, c.entity_id, c.dedupe_key
  from _cand c
  where not exists (select 1 from public.notifications n where n.business_id = p_business and n.user_id = auth.uid()
                    and n.dedupe_key = c.dedupe_key and n.resolved_at is null);
  get diagnostics v_new = row_count;

  update public.notifications n set resolved_at = now()
  where n.business_id = p_business and n.user_id = auth.uid() and n.resolved_at is null
    and not exists (select 1 from _cand c where c.dedupe_key = n.dedupe_key);
  get diagnostics v_resolved = row_count;

  return jsonb_build_object('new', v_new, 'resolved', v_resolved,
    'unread', (select count(*) from public.notifications where business_id = p_business and user_id = auth.uid()
               and resolved_at is null and read_at is null and (snoozed_until is null or snoozed_until < now())));
end $$;

create function public.mark_notifications_read(p_business uuid, p_ids bigint[] default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.member(p_business);
  update public.notifications set read_at = coalesce(read_at, now())
  where business_id = p_business and user_id = auth.uid() and resolved_at is null and (p_ids is null or id = any (p_ids));
end $$;

create function public.snooze_notification(p_business uuid, p_id bigint, p_until timestamptz) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.member(p_business);
  if p_until is null or p_until <= now() or p_until > now() + interval '30 days' then
    raise exception 'invalid_input' using detail = 'Snooze for up to 30 days.';
  end if;
  update public.notifications set snoozed_until = p_until, read_at = coalesce(read_at, now())
  where business_id = p_business and user_id = auth.uid() and id = p_id;
  if not found then raise exception 'not_found'; end if;
end $$;

-- Mute / unmute a kind for myself (stored in my profile preferences).
create function public.set_notification_muted(p_business uuid, p_kind text, p_muted boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_list text[];
begin
  perform app.member(p_business);
  if p_kind not in ('vote_needed','task_due','task_assigned','dispatch_due','low_stock','payment_overdue','return_inspection','expense_review','decision_open') then
    raise exception 'invalid_input' using detail = 'Unknown notification kind.';
  end if;
  select coalesce(array(select jsonb_array_elements_text(preferences->'muted_kinds')), '{}') into v_list from public.profiles where user_id = auth.uid();
  v_list := array(select distinct x from unnest(array_remove(v_list, p_kind) || case when p_muted then array[p_kind] else '{}'::text[] end) x);
  update public.profiles set preferences = jsonb_set(coalesce(preferences, '{}'::jsonb), '{muted_kinds}', to_jsonb(v_list)) where user_id = auth.uid();
  -- resolve open ones of a muted kind right away
  if p_muted then
    update public.notifications set resolved_at = now()
    where business_id = p_business and user_id = auth.uid() and kind = p_kind and resolved_at is null;
  end if;
end $$;

-- ── Weekly business review (generated from posted records) ──────────────────
create function public.report_weekly_review(p_business uuid, p_week_start date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_from date := p_week_start;
  v_to date := p_week_start + 6;
  v_pl jsonb;
  v jsonb;
begin
  perform app.member(p_business);
  v_pl := public.report_profit_loss(p_business, v_from, v_to);
  select jsonb_build_object(
    'from', v_from, 'to', v_to,
    'profit_loss', v_pl,
    'cash_balance_paise', (select coalesce(sum(balance_paise), 0) from public.v_account_balances where business_id = p_business and is_money),
    'cash_in_paise', (select coalesce(sum(l.debit_paise), 0) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                      join public.accounts a on a.id = l.account_id
                      where e.business_id = p_business and a.is_money and e.effective_date between v_from and v_to and e.source_type <> 'transfer'),
    'cash_out_paise', (select coalesce(sum(l.credit_paise), 0) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                       join public.accounts a on a.id = l.account_id
                       where e.business_id = p_business and a.is_money and e.effective_date between v_from and v_to and e.source_type <> 'transfer'),
    'orders', (select jsonb_build_object(
                 'created', count(*) filter (where o.created_at::date between v_from and v_to and o.order_status <> 'draft'),
                 'dispatched', count(*) filter (where o.dispatched_at::date between v_from and v_to),
                 'delivered', count(*) filter (where o.delivered_at::date between v_from and v_to),
                 'cancelled', count(*) filter (where o.order_status = 'cancelled' and o.updated_at::date between v_from and v_to),
                 'avg_dispatch_hours', round(avg(extract(epoch from (o.dispatched_at - o.confirmed_at)) / 3600)
                                       filter (where o.dispatched_at::date between v_from and v_to)::numeric, 1))
               from public.orders o where o.business_id = p_business),
    'sales_by_channel', (select coalesce(jsonb_agg(x order by x.units desc), '[]'::jsonb) from (
                 select c.name as channel, sum(ol.dispatched_qty) as units, sum(ol.unit_price_paise * ol.dispatched_qty) as revenue_paise
                 from public.order_lines ol join public.orders o on o.id = ol.order_id join public.channels c on c.id = o.channel_id
                 where o.business_id = p_business and o.dispatched_at::date between v_from and v_to group by c.name) x),
    'top_products', (select coalesce(jsonb_agg(x order by x.units desc), '[]'::jsonb) from (
                 select ol.sku_snapshot as sku, ol.title_snapshot as title, sum(ol.dispatched_qty) as units
                 from public.order_lines ol join public.orders o on o.id = ol.order_id
                 where o.business_id = p_business and o.dispatched_at::date between v_from and v_to
                 group by 1, 2 order by 3 desc limit 5) x),
    'returns', (select jsonb_build_object('opened', count(*), 'units', coalesce(sum((select sum(qty) from public.return_lines rl where rl.return_id = r.id)), 0))
                from public.returns r where r.business_id = p_business and r.created_at::date between v_from and v_to),
    'production', (select jsonb_build_object('runs_completed', count(*), 'good', coalesce(sum(good_qty), 0), 'rejected', coalesce(sum(rejected_qty), 0))
                   from public.production_jobs where business_id = p_business and status = 'completed' and completed_at::date between v_from and v_to),
    'low_stock', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'sku', sku, 'available', available) order by available), '[]'::jsonb)
                  from public.v_stock_overview where business_id = p_business and kind = 'finished' and active and low_stock),
    'expenses_by_category', (select coalesce(jsonb_agg(x order by x.amount_paise desc), '[]'::jsonb) from (
                 select a.name as category, sum(l.debit_paise - l.credit_paise) as amount_paise
                 from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.accounts a on a.id = l.account_id
                 where e.business_id = p_business and a.type = 'expense' and a.subtype <> 'cogs' and e.effective_date between v_from and v_to
                 group by a.name having sum(l.debit_paise - l.credit_paise) <> 0) x),
    'tasks', (select jsonb_build_object(
                 'completed', count(*) filter (where completed_at::date between v_from and v_to),
                 'overdue', count(*) filter (where status not in ('done','cancelled') and due_date < current_date),
                 'by_owner', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
                     select f.full_name as owner, count(*) filter (where t2.status not in ('done','cancelled')) as open,
                            count(*) filter (where t2.completed_at::date between v_from and v_to) as done
                     from public.founders f left join public.tasks t2 on t2.owner_founder_id = f.id
                     where f.business_id = p_business and f.status = 'active' group by f.full_name) x))
              from public.tasks where business_id = p_business),
    'proposals_decided', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ref', ref, 'title', title, 'status', status)), '[]'::jsonb)
                          from public.proposals where business_id = p_business and decided_at::date between v_from and v_to),
    'designs_moved', (select coalesce(jsonb_agg(jsonb_build_object('ref', summary->>'ref', 'to', summary->>'to')), '[]'::jsonb)
                      from public.audit_events where business_id = p_business and action = 'design.stage' and created_at::date between v_from and v_to),
    'reconciliation', public.report_reconciliation(p_business)
  ) into v;
  return v;
end $$;

-- ── Wider global search ─────────────────────────────────────────────────────
create or replace function public.global_search(p_business uuid, p_q text) returns jsonb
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
    (select 'design', id::text, code || ' · ' || title, stage, '/app/designs/' || id from public.designs
     where business_id = p_business and (code ilike q or title ilike q) limit 5)
    union all
    (select 'supplier', id::text, name, kind, '/app/suppliers?id=' || id from public.suppliers
     where business_id = p_business and name ilike q limit 5)
    union all
    (select 'purchase', id::text, ref, '', '/app/purchases/' || id from public.purchase_orders
     where business_id = p_business and ref ilike q limit 5)
    union all
    (select 'transaction', id::text, ref, memo, '/app/finance/transactions?id=' || id from public.journal_entries
     where business_id = p_business and (ref ilike q or memo ilike q) order by posted_at desc limit 5)
    union all
    (select 'task', id::text, title, status, '/app/tasks?id=' || id from public.tasks
     where business_id = p_business and title ilike q limit 5)
    union all
    (select 'proposal', id::text, ref || ' · ' || title, status, '/app/proposals/' || id from public.proposals
     where business_id = p_business and (title ilike q or ref ilike q) limit 5)
    union all
    (select 'meeting', id::text, title, meeting_date::text, '/app/meetings/' || id from public.meetings
     where business_id = p_business and (title ilike q or notes ilike q) order by meeting_date desc limit 5)
    union all
    (select 'document', id::text, title, category, '/app/documents?id=' || id from public.files
     where business_id = p_business and not archived and (title ilike q or file_name ilike q) limit 5)
  ) x), '[]'::jsonb);
end $$;

-- ── Grants for everything above (deny by default) ───────────────────────────
revoke all on all tables in schema public from anon, public;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.idempotency_keys, public.ref_counters from authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke all on all functions in schema app from public, anon, authenticated;
grant execute on function app.is_member(uuid) to authenticated;
grant execute on function app.uid() to authenticated;
