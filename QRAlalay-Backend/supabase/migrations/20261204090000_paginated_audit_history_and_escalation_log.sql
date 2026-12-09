-- Activity Log export support and escalation logging.
--
-- 1. list_audit_history_page: officials read their own barangay's audit rows
--    page by page (keyset pagination on created_at, id), so an export can
--    include every authorized record rather than the newest 200. It returns
--    only display fields: no correlation ids, tokens, coordinates or metadata.
-- 2. Escalation logging: a trigger records one audit row whenever a case
--    actually changes into the 'escalated' status. Past escalations are not
--    backfilled. The trigger does not decide when a case escalates.
begin;

-- Short, non-sensitive explanation for an audit row (used for escalations).
alter table qralalay.audit_logs add column if not exists detail text
  check (detail is null or length(detail) between 1 and 200);

-- Supports stable keyset ordering within a barangay.
create index if not exists audit_barangay_created_id
  on qralalay.audit_logs(barangay_id, created_at desc, id desc);

create or replace function qralalay.log_case_escalation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid;
  v_reason text;
begin
  if new.status = 'escalated' and old.status is distinct from 'escalated' then
    -- The signed-in staff member who made the change, if any. Changes made by
    -- public or system routines have no actor.
    select p.id into v_actor from qralalay.profiles p
      where p.auth_user_id = auth.uid() and p.barangay_id = new.barangay_id and p.is_active
        and p.role in ('official', 'responder')
      limit 1;
    -- A routine that escalates may explain why with
    -- set_config('qralalay.escalation_reason', '...', true).
    v_reason := nullif(left(btrim(coalesce(current_setting('qralalay.escalation_reason', true), '')), 200), '');
    insert into qralalay.audit_logs(barangay_id, actor_id, action, target_type, target_id, result, detail)
    values (new.barangay_id, v_actor, 'assistance_case.escalated', 'assistance_case', new.id, 'success',
      coalesce(v_reason, left('Status changed from ' || coalesce(old.status, 'unknown') || ' to escalated', 200)));
  end if;
  return null;
end;
$function$;

revoke all on function qralalay.log_case_escalation() from public, anon, authenticated;

drop trigger if exists assistance_case_escalation_audit on qralalay.assistance_cases;
create trigger assistance_case_escalation_audit
  after update of status on qralalay.assistance_cases
  for each row
  when (new.status = 'escalated' and old.status is distinct from 'escalated')
  execute function qralalay.log_case_escalation();

create or replace function public.list_audit_history_page(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null,
  p_oldest_first boolean default false,
  p_limit integer default 200
)
returns table(
  audit_id uuid, created_at timestamptz, action text, target_type text, target_id uuid,
  result text, detail text, actor_id uuid, actor_name text, actor_role text, subject_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor record;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role <> 'official' then
    raise exception using errcode = '42501', message = 'Active official profile required';
  end if;
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception using errcode = '22023', message = 'Invalid audit limit';
  end if;
  if (p_after_created_at is null) <> (p_after_id is null) then
    raise exception using errcode = '22023', message = 'Invalid audit cursor';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception using errcode = '22023', message = 'Invalid audit date range';
  end if;

  return query
    select a.id, a.created_at, a.action, a.target_type, a.target_id, a.result, a.detail,
      a.actor_id, ap.full_name, ap.role,
      case a.target_type
        when 'assistance_case' then (select r.full_name from qralalay.assistance_cases c
          join qralalay.residents r on r.id = c.resident_id
          where c.id = a.target_id and c.barangay_id = a.barangay_id)
        when 'resident' then (select r.full_name from qralalay.residents r
          where r.id = a.target_id and r.barangay_id = a.barangay_id)
        when 'profile' then (select tp.full_name from qralalay.profiles tp
          where tp.id = a.target_id and tp.barangay_id = a.barangay_id)
        when 'guardian_link' then (select r.full_name from qralalay.guardian_links gl
          join qralalay.residents r on r.id = gl.resident_id
          where gl.id = a.target_id and gl.barangay_id = a.barangay_id)
        when 'qr_card' then (select r.full_name from qralalay.qr_cards q
          join qralalay.residents r on r.id = q.resident_id
          where q.id = a.target_id and q.barangay_id = a.barangay_id)
        when 'case_report' then (select r.full_name from qralalay.case_reports cr
          join qralalay.assistance_cases c on c.id = cr.case_id
          join qralalay.residents r on r.id = c.resident_id
          where cr.id = a.target_id and cr.barangay_id = a.barangay_id)
        when 'barangay_contact' then (select bc.label from qralalay.barangay_contacts bc
          where bc.id = a.target_id and bc.barangay_id = a.barangay_id)
        when 'barangay' then (select b.name from qralalay.barangays b
          where b.id = a.target_id and b.id = a.barangay_id)
      end
    from qralalay.audit_logs a
    left join qralalay.profiles ap on ap.id = a.actor_id
    where a.barangay_id = v_actor.barangay_id
      and (p_from is null or a.created_at >= p_from)
      and (p_to is null or a.created_at < p_to)
      and (p_after_created_at is null
        or (p_oldest_first and (a.created_at, a.id) > (p_after_created_at, p_after_id))
        or (not p_oldest_first and (a.created_at, a.id) < (p_after_created_at, p_after_id)))
    order by
      case when p_oldest_first then a.created_at end asc,
      case when p_oldest_first then a.id end asc,
      case when not p_oldest_first then a.created_at end desc,
      case when not p_oldest_first then a.id end desc
    limit p_limit;
end;
$function$;

revoke all on function public.list_audit_history_page(timestamptz, timestamptz, timestamptz, uuid, boolean, integer)
  from public, anon;
grant execute on function public.list_audit_history_page(timestamptz, timestamptz, timestamptz, uuid, boolean, integer)
  to authenticated;

commit;
