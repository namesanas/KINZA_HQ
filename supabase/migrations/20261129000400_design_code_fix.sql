-- Auto design codes must skip codes that founders typed by hand (e.g. D001 created manually).
create or replace function public.create_design(p_business uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; v_code text := upper(trim(coalesce(p->>'code', ''))); v_tries int := 0;
begin
  perform app.require(p_business, 'catalog.manage');
  if v_code = '' then
    loop
      v_code := app.next_ref(p_business, 'design', 'D', 3);
      exit when not exists (select 1 from public.designs where business_id = p_business and code = v_code);
      v_tries := v_tries + 1;
      if v_tries > 1000 then raise exception 'invalid_state' using detail = 'Could not find a free design code; type one.'; end if;
    end loop;
  elsif exists (select 1 from public.designs where business_id = p_business and code = v_code) then
    raise exception 'duplicate_code' using detail = format('Design code %s already exists.', v_code);
  end if;
  insert into public.designs (business_id, code, title, category, owner_founder_id, target_audience, inspiration_links, proposed_launch, notes, created_by)
  values (p_business, v_code, trim(p->>'title'), coalesce(nullif(p->>'category', ''), 'trend_drop'), nullif(p->>'owner_founder_id', '')::uuid,
          coalesce(p->>'target_audience', ''),
          coalesce(array(select jsonb_array_elements_text(p->'inspiration_links')), '{}'),
          nullif(p->>'proposed_launch', '')::date, coalesce(p->>'notes', ''), auth.uid())
  returning id into v;
  perform app.audit(p_business, 'design.create', 'design', v::text, jsonb_build_object('ref', v_code, 'title', p->>'title'));
  return v;
end $$;
