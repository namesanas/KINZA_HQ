-- ════════════════════════════════════════════════════════════════════════════
-- KINZA HQ · Phase 2 · Design pipeline + product costing
-- idea → researching → designing → sample_requested → sample_review →
-- approved → ready_to_launch → launched → archived  (+ rejected / cancelled)
-- Approved artwork versions are frozen: a change is a new version, never an
-- overwrite. Print runs can reference the exact design version used.
-- ════════════════════════════════════════════════════════════════════════════

create table public.designs (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses(id) on delete cascade,
  code               text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{1,20}$'),   -- D001
  title              text not null check (length(trim(title)) > 0),
  stage              text not null default 'idea' check (stage in ('idea','researching','designing','sample_requested','sample_review',
                                                                    'approved','ready_to_launch','launched','archived','rejected','cancelled')),
  category           text not null default 'trend_drop',
  owner_founder_id   uuid,
  target_audience    text not null default '',
  inspiration_links  text[] not null default '{}',
  -- originality / licensing review (avoid copyrighted artwork, logos, characters)
  rights_status      text not null default 'pending' check (rights_status in ('pending','clear','concern')),
  rights_note        text not null default '',
  rights_checked_by  uuid,
  rights_checked_at  timestamptz,
  proposed_launch    date,
  product_id         uuid,
  launch_proposal_id uuid,
  notes              text not null default '',
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (business_id, code),
  unique (business_id, id),
  foreign key (business_id, owner_founder_id) references public.founders(business_id, id),
  foreign key (business_id, product_id) references public.products(business_id, id),
  foreign key (business_id, launch_proposal_id) references public.proposals(business_id, id)
);

create table public.design_versions (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null,
  design_id     uuid not null,
  version_no    int not null check (version_no > 0),
  artwork_ref   text not null default '',     -- vault file id or link to the editable file
  mockup_ref    text not null default '',
  notes         text not null default '',
  test_result   text not null default '',     -- sample / wash test findings
  status        text not null default 'draft' check (status in ('draft','approved','superseded','rejected')),
  approved_by   uuid,
  approved_at   timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (design_id, version_no),
  unique (business_id, id),
  foreign key (business_id, design_id) references public.designs(business_id, id)
);
create unique index design_one_approved on public.design_versions (design_id) where status = 'approved';

-- Approved / superseded versions are production files: their content can never change.
create function app.freeze_design_version() returns trigger
language plpgsql as $$
begin
  if old.status in ('approved','superseded') and (
       new.artwork_ref is distinct from old.artwork_ref or new.mockup_ref is distinct from old.mockup_ref
    or new.notes is distinct from old.notes or new.version_no is distinct from old.version_no) then
    raise exception 'immutable_record' using detail = 'Approved artwork can''t be edited. Add a new version instead.';
  end if;
  if old.status = 'superseded' and new.status <> 'superseded' then
    raise exception 'immutable_record' using detail = 'A superseded version stays superseded.';
  end if;
  return new;
end $$;
create trigger design_versions_freeze before update on public.design_versions
  for each row execute function app.freeze_design_version();
create trigger design_versions_no_delete before delete on public.design_versions
  for each row execute function app.forbid_mutation();

-- Review notes from any founder (designs are Anas's lead; others review).
create table public.design_notes (
  id          bigint generated always as identity primary key,
  business_id uuid not null,
  design_id   uuid not null,
  author      uuid not null,
  body        text not null check (length(trim(body)) > 0),
  created_at  timestamptz not null default now(),
  foreign key (business_id, design_id) references public.designs(business_id, id)
);

alter table public.production_jobs add column design_version_id uuid;
alter table public.production_jobs
  add constraint production_jobs_design_version_fk foreign key (business_id, design_version_id) references public.design_versions(business_id, id);

-- Saved costing scenarios
create table public.cost_estimates (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  product_id  uuid,
  design_id   uuid,
  inputs      jsonb not null,
  result      jsonb not null,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (business_id, product_id) references public.products(business_id, id),
  foreign key (business_id, design_id) references public.designs(business_id, id)
);

alter table public.designs         enable row level security;
alter table public.design_versions enable row level security;
alter table public.design_notes    enable row level security;
alter table public.cost_estimates  enable row level security;
create policy read_designs   on public.designs         for select to authenticated using (app.is_member(business_id));
create policy read_dversions on public.design_versions for select to authenticated using (app.is_member(business_id));
create policy read_dnotes    on public.design_notes    for select to authenticated using (app.is_member(business_id));
create policy read_estimates on public.cost_estimates  for select to authenticated using (app.is_member(business_id));

create function app.lock_design(p_business uuid, p_design uuid) returns public.designs
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.designs;
begin
  select * into d from public.designs where business_id = p_business and id = p_design for update;
  if not found then raise exception 'not_found' using detail = 'Design not found.'; end if;
  return d;
end $$;

-- ── Design commands ─────────────────────────────────────────────────────────
-- p: {code?, title, category, owner_founder_id, target_audience, inspiration_links[], proposed_launch, notes}
create function public.create_design(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_code text := upper(trim(coalesce(p->>'code', '')));
begin
  perform app.require(p_business, 'catalog.manage');
  if v_code = '' then
    v_code := app.next_ref(p_business, 'design', 'D', 3);
  end if;
  insert into public.designs (business_id, code, title, category, owner_founder_id, target_audience, inspiration_links, proposed_launch, notes, created_by)
  values (p_business, v_code, trim(p->>'title'), coalesce(nullif(p->>'category', ''), 'trend_drop'), nullif(p->>'owner_founder_id', '')::uuid,
          coalesce(p->>'target_audience', ''),
          coalesce(array(select jsonb_array_elements_text(p->'inspiration_links')), '{}'),
          nullif(p->>'proposed_launch', '')::date, coalesce(p->>'notes', ''), auth.uid())
  returning id into v;
  perform app.audit(p_business, 'design.create', 'design', v::text, jsonb_build_object('ref', v_code, 'title', p->>'title'));
  return v;
exception when unique_violation then
  raise exception 'duplicate_code' using detail = format('Design code %s already exists.', v_code);
end $$;

create function public.update_design(p_business uuid, p_design uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'catalog.manage');
  perform app.lock_design(p_business, p_design);
  update public.designs set
    title = coalesce(nullif(trim(p->>'title'), ''), title),
    category = coalesce(nullif(p->>'category', ''), category),
    owner_founder_id = case when p ? 'owner_founder_id' then nullif(p->>'owner_founder_id', '')::uuid else owner_founder_id end,
    target_audience = coalesce(p->>'target_audience', target_audience),
    inspiration_links = case when p ? 'inspiration_links' then array(select jsonb_array_elements_text(p->'inspiration_links')) else inspiration_links end,
    proposed_launch = case when p ? 'proposed_launch' then nullif(p->>'proposed_launch', '')::date else proposed_launch end,
    notes = coalesce(p->>'notes', notes),
    updated_at = now()
  where id = p_design;
  perform app.audit(p_business, 'design.update', 'design', p_design::text, p - 'notes');
end $$;

-- Originality / licensing review. A 'concern' blocks approval until cleared.
create function public.set_design_rights(p_business uuid, p_design uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.designs;
begin
  perform app.require(p_business, 'catalog.manage');
  if p_status not in ('pending','clear','concern') then raise exception 'invalid_input'; end if;
  if p_status = 'clear' and length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'reason_required' using detail = 'Say how originality was checked (e.g. "drawn in-house, no third-party logos or characters").';
  end if;
  d := app.lock_design(p_business, p_design);
  update public.designs set rights_status = p_status, rights_note = coalesce(p_note, ''), rights_checked_by = auth.uid(),
    rights_checked_at = now(), updated_at = now() where id = d.id;
  perform app.audit(p_business, 'design.rights', 'design', d.id::text, jsonb_build_object('ref', d.code, 'status', p_status));
end $$;

-- p: {artwork_ref, mockup_ref, notes, test_result}
create function public.add_design_version(p_business uuid, p_design uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.designs; v uuid; v_no int;
begin
  perform app.require(p_business, 'catalog.manage');
  d := app.lock_design(p_business, p_design);
  if d.stage in ('archived','rejected','cancelled') then raise exception 'invalid_state' using detail = format('Design is %s.', d.stage); end if;
  select coalesce(max(version_no), 0) + 1 into v_no from public.design_versions where design_id = d.id;
  insert into public.design_versions (business_id, design_id, version_no, artwork_ref, mockup_ref, notes, test_result, created_by)
  values (p_business, d.id, v_no, coalesce(p->>'artwork_ref', ''), coalesce(p->>'mockup_ref', ''), coalesce(p->>'notes', ''),
          coalesce(p->>'test_result', ''), auth.uid())
  returning id into v;
  update public.designs set updated_at = now() where id = d.id;
  perform app.audit(p_business, 'design.version', 'design', d.id::text, jsonb_build_object('ref', d.code, 'version', v_no));
  return v;
end $$;

create function public.update_design_version(p_business uuid, p_version uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'catalog.manage');
  update public.design_versions set
    artwork_ref = coalesce(p->>'artwork_ref', artwork_ref), mockup_ref = coalesce(p->>'mockup_ref', mockup_ref),
    notes = coalesce(p->>'notes', notes), test_result = coalesce(p->>'test_result', test_result)
  where business_id = p_business and id = p_version and status = 'draft';
  if not found then raise exception 'invalid_state' using detail = 'Only draft versions can be edited. Add a new version instead.'; end if;
end $$;

-- Approving a version freezes it and supersedes the previous approved one.
create function public.approve_design_version(p_business uuid, p_version uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare dv public.design_versions; d public.designs;
begin
  perform app.require(p_business, 'catalog.manage');
  select * into dv from public.design_versions where business_id = p_business and id = p_version for update;
  if not found then raise exception 'not_found'; end if;
  if dv.status <> 'draft' then raise exception 'invalid_state' using detail = format('Version is %s.', dv.status); end if;
  if length(trim(dv.artwork_ref)) = 0 then raise exception 'invalid_input' using detail = 'Attach or link the artwork file before approving.'; end if;
  d := app.lock_design(p_business, dv.design_id);
  if d.rights_status <> 'clear' then
    raise exception 'rights_not_clear' using detail = 'Record the originality / licensing check as clear before approving artwork.';
  end if;
  update public.design_versions set status = 'superseded' where design_id = d.id and status = 'approved';
  update public.design_versions set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = dv.id;
  perform app.audit(p_business, 'design.approve_version', 'design', d.id::text, jsonb_build_object('ref', d.code, 'version', dv.version_no));
end $$;

create function public.reject_design_version(p_business uuid, p_version uuid, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'catalog.manage');
  update public.design_versions set status = 'rejected', test_result = trim(test_result || E'\n' || coalesce(p_note, ''))
  where business_id = p_business and id = p_version and status = 'draft';
  if not found then raise exception 'invalid_state' using detail = 'Only draft versions can be rejected.'; end if;
end $$;

create function public.link_design_product(p_business uuid, p_design uuid, p_product uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.designs;
begin
  perform app.require(p_business, 'catalog.manage');
  d := app.lock_design(p_business, p_design);
  if p_product is not null and not exists (select 1 from public.products where business_id = p_business and id = p_product) then
    raise exception 'not_found' using detail = 'Product not found.';
  end if;
  update public.designs set product_id = p_product, updated_at = now() where id = d.id;
  perform app.audit(p_business, 'design.link_product', 'design', d.id::text, jsonb_build_object('ref', d.code));
end $$;

-- Stage moves with the gates the handoff asks for.
create function public.move_design_stage(p_business uuid, p_design uuid, p_stage text, p_note text default '', p_proposal uuid default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d public.designs;
  v_order text[] := array['idea','researching','designing','sample_requested','sample_review','approved','ready_to_launch','launched'];
  v_status text;
begin
  perform app.require(p_business, 'catalog.manage');
  d := app.lock_design(p_business, p_design);
  if p_stage = d.stage then return; end if;
  if p_stage not in ('idea','researching','designing','sample_requested','sample_review','approved','ready_to_launch','launched','archived','rejected','cancelled') then
    raise exception 'invalid_input' using detail = 'Unknown stage.';
  end if;
  if d.stage in ('archived','rejected','cancelled') then
    raise exception 'invalid_state' using detail = format('Design is %s. Create a new design to restart.', d.stage);
  end if;
  if p_stage in ('rejected','cancelled') and length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'reason_required' using detail = 'Say why.';
  end if;
  if p_stage in ('approved','ready_to_launch','launched') then
    if not exists (select 1 from public.design_versions where design_id = d.id and status = 'approved') then
      raise exception 'approval_required' using detail = 'Approve an artwork version first.';
    end if;
    if d.rights_status <> 'clear' then
      raise exception 'rights_not_clear' using detail = 'The originality / licensing check must be clear.';
    end if;
  end if;
  if p_stage in ('ready_to_launch','launched') and d.product_id is null then
    raise exception 'invalid_state' using detail = 'Link the sellable product first.';
  end if;
  if p_stage = 'launched' then
    select status into v_status from public.products where id = d.product_id;
    if v_status <> 'active' then raise exception 'invalid_state' using detail = 'Set the linked product to active before launching.'; end if;
  end if;
  if p_stage = 'archived' and d.stage <> 'launched' and length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'reason_required' using detail = 'Say why it is archived before launch.';
  end if;
  -- forward jumps over the sample/approval gates aren't allowed (backward moves = revisions are fine)
  if array_position(v_order, p_stage) is not null and array_position(v_order, d.stage) is not null
     and array_position(v_order, p_stage) > array_position(v_order, 'sample_review')
     and array_position(v_order, p_stage) - array_position(v_order, d.stage) > 1 then
    raise exception 'invalid_state' using detail = 'Move one step at a time through approval and launch.';
  end if;
  if p_proposal is not null then
    perform app.require_passed(p_business, p_proposal, array['product_launch','budget','major_commitment']);
  end if;
  update public.designs set stage = p_stage, updated_at = now(), launch_proposal_id = coalesce(p_proposal, launch_proposal_id) where id = d.id;
  if length(trim(coalesce(p_note, ''))) > 0 then
    insert into public.design_notes (business_id, design_id, author, body)
    values (p_business, d.id, auth.uid(), format('Moved to %s: %s', replace(p_stage, '_', ' '), p_note));
  end if;
  perform app.audit(p_business, 'design.stage', 'design', d.id::text, jsonb_build_object('ref', d.code, 'from', d.stage, 'to', p_stage));
end $$;

create function public.add_design_note(p_business uuid, p_design uuid, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(p_business, 'operations');
  if not exists (select 1 from public.designs where business_id = p_business and id = p_design) then raise exception 'not_found'; end if;
  insert into public.design_notes (business_id, design_id, author, body) values (p_business, p_design, auth.uid(), trim(p_body));
end $$;

-- Print runs may now reference the exact approved artwork version.
create or replace function public.create_production_job(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_ref text; i public.stock_items; v_dv uuid := nullif(p->>'design_version_id', '')::uuid;
begin
  perform app.require(p_business, 'operations');
  i := app.check_item(p_business, (p->>'output_item_id')::uuid);
  if i.kind <> 'finished' then raise exception 'invalid_input' using detail = 'The output must be a finished product variant.'; end if;
  if v_dv is not null and not exists (select 1 from public.design_versions where business_id = p_business and id = v_dv and status = 'approved') then
    raise exception 'invalid_input' using detail = 'Print runs can only use an approved artwork version.';
  end if;
  v_ref := app.next_ref(p_business, 'production', 'PJ-', 4);
  insert into public.production_jobs (business_id, ref, title, design_ref, design_version_id, output_item_id, vendor_supplier_id, method, owner_founder_id,
                                      wip_location_id, planned_qty, notes, created_by)
  values (p_business, v_ref, trim(p->>'title'), coalesce(p->>'design_ref', ''), v_dv, i.id, nullif(p->>'vendor_supplier_id', '')::uuid,
          coalesce(nullif(p->>'method', ''), 'dtf'), nullif(p->>'owner_founder_id', '')::uuid,
          coalesce(nullif(p->>'wip_location_id', '')::uuid, app.default_location(p_business)), (p->>'planned_qty')::int,
          coalesce(p->>'notes', ''), auth.uid())
  returning id into v;
  perform app.audit(p_business, 'production.create', 'production_job', v::text, jsonb_build_object('ref', v_ref, 'output', i.sku));
  return v;
end $$;

-- ── Costing ─────────────────────────────────────────────────────────────────
-- Planning estimate only (not ledger results, not tax).
-- inputs (paise unless noted): selling_price, garment_cost, printing, packaging, shipping (seller-paid),
--   channel_fee_bps (percent of price ×100), channel_fee_fixed, marketing, return_allowance_bps
create function public.estimate_contribution(p jsonb) returns jsonb
language plpgsql immutable as $$
declare
  price bigint := coalesce((p->>'selling_price')::bigint, 0);
  fee bigint := round(price * coalesce((p->>'channel_fee_bps')::numeric, 0) / 10000) + coalesce((p->>'channel_fee_fixed')::bigint, 0);
  ret bigint := round(price * coalesce((p->>'return_allowance_bps')::numeric, 0) / 10000);
  costs bigint := coalesce((p->>'garment_cost')::bigint, 0) + coalesce((p->>'printing')::bigint, 0) + coalesce((p->>'packaging')::bigint, 0)
                + coalesce((p->>'shipping')::bigint, 0) + coalesce((p->>'marketing')::bigint, 0);
  contribution bigint;
begin
  if price < 0 or costs < 0 then raise exception 'invalid_amount'; end if;
  contribution := price - costs - fee - ret;
  return jsonb_build_object(
    'selling_price', price, 'channel_fees', fee, 'return_allowance', ret, 'direct_costs', costs,
    'contribution', contribution,
    'margin_bps', case when price > 0 then round(contribution::numeric * 10000 / price) end,
    'break_even_units_for_100k', case when contribution > 0 then ceil(10000000::numeric / contribution) end);
end $$;

-- Current figures to start a scenario from (weighted-average costs and the variant price).
create function public.costing_defaults(p_business uuid, p_product uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  perform app.member(p_business);
  select jsonb_build_object(
    'selling_price', (select round(avg(price_paise)) from public.variants where business_id = p_business and product_id = p_product and active),
    'finished_unit_cost', (select round(sum(sb.value_paise)::numeric / nullif(sum(sb.on_hand), 0))
                           from public.stock_balances sb join public.stock_items si on si.id = sb.item_id join public.variants va on va.id = si.variant_id
                           where va.product_id = p_product and sb.state = 'stock'),
    'blank_unit_cost', (select round(sum(sb.value_paise)::numeric / nullif(sum(sb.on_hand), 0))
                        from public.stock_balances sb join public.stock_items si on si.id = sb.item_id
                        where si.business_id = p_business and si.kind = 'blank' and sb.state = 'stock'),
    'packaging_unit_cost', (select round(sum(sb.value_paise)::numeric / nullif(sum(sb.on_hand), 0))
                            from public.stock_balances sb join public.stock_items si on si.id = sb.item_id
                            where si.business_id = p_business and si.kind = 'packaging' and sb.state = 'stock'),
    'last_printing_per_unit', (select round(sum(c.amount_paise)::numeric / nullif(sum(j.good_qty), 0))
                               from public.production_jobs j join public.production_costs c on c.job_id = j.id
                               join public.stock_items si on si.id = j.output_item_id join public.variants va on va.id = si.variant_id
                               where va.product_id = p_product and j.status = 'completed'))
  into v;
  return v;
end $$;

-- p: {id?, name, product_id?, design_id?, inputs:{…}}
create function public.save_cost_estimate(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid := nullif(p->>'id', '')::uuid; r jsonb;
begin
  perform app.require_any(p_business, array['catalog.manage','finance.post','sales.manage']);
  r := public.estimate_contribution(p->'inputs');
  if v is null then
    insert into public.cost_estimates (business_id, name, product_id, design_id, inputs, result, created_by)
    values (p_business, trim(p->>'name'), nullif(p->>'product_id', '')::uuid, nullif(p->>'design_id', '')::uuid, p->'inputs', r, auth.uid())
    returning id into v;
  else
    update public.cost_estimates set name = trim(p->>'name'), inputs = p->'inputs', result = r, updated_at = now(),
      product_id = nullif(p->>'product_id', '')::uuid, design_id = nullif(p->>'design_id', '')::uuid
    where business_id = p_business and id = v;
    if not found then raise exception 'not_found'; end if;
  end if;
  perform app.audit(p_business, 'costing.save', 'cost_estimate', v::text, jsonb_build_object('name', p->>'name', 'contribution', r->'contribution'));
  return v;
end $$;

-- ── Read model: design pipeline with launch performance ─────────────────────
create view public.v_designs with (security_invoker = true) as
select d.*, f.full_name as owner_name, p.title as product_title, p.status as product_status,
       (select max(version_no) from public.design_versions v where v.design_id = d.id) as latest_version,
       (select version_no from public.design_versions v where v.design_id = d.id and v.status = 'approved') as approved_version,
       coalesce(perf.units_sold, 0) as units_sold,
       coalesce(perf.revenue_paise, 0) as revenue_paise,
       coalesce(perf.cost_paise, 0) as cost_paise,
       coalesce(perf.units_returned, 0) as units_returned
from public.designs d
left join public.founders f on f.id = d.owner_founder_id
left join public.products p on p.id = d.product_id
left join lateral (
  select sum(ol.dispatched_qty) as units_sold,
         sum(ol.unit_price_paise * ol.dispatched_qty) as revenue_paise,
         sum(ol.cost_total_paise) as cost_paise,
         sum(ol.returned_qty) as units_returned
  from public.order_lines ol join public.variants va on va.id = ol.variant_id join public.orders o on o.id = ol.order_id
  where va.product_id = d.product_id and o.order_status <> 'cancelled'
) perf on true;
