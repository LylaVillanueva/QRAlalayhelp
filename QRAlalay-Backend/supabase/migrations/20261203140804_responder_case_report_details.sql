begin;

-- Keep revisions append-only and audited, while making a repeated identical
-- request idempotent after a client timeout or retry.
create or replace function public.submit_case_report(
  p_case_id uuid,p_actions_taken text,p_resident_condition text,p_outcome text,p_handover_details text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case qralalay.assistance_cases%rowtype;
  v_assignment qralalay.case_assignments%rowtype;
  v_previous qralalay.case_reports%rowtype;
  v_id uuid;
  v_actions text;
  v_condition text;
  v_handover text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role<>'responder' then
    raise exception using errcode='42501',message='Active responder profile required';
  end if;
  if length(trim(coalesce(p_actions_taken,''))) not between 1 and 4000
     or length(trim(coalesce(p_resident_condition,''))) not between 1 and 2000
     or p_outcome is null or p_outcome not in ('reunited','assisted_independently','referred','transferred')
     or (p_outcome in ('reunited','referred','transferred') and length(trim(coalesce(p_handover_details,'')))=0) then
    raise exception using errcode='22023',message='Invalid case report';
  end if;
  v_actions:=trim(p_actions_taken);
  v_condition:=trim(p_resident_condition);
  v_handover:=nullif(trim(p_handover_details),'');

  select * into v_case from qralalay.assistance_cases c where c.id=p_case_id for update;
  if not found or v_case.status='closed' then
    raise exception using errcode='P0002',message='Open case not found';
  end if;
  select * into v_assignment from qralalay.case_assignments ca
    where ca.case_id=p_case_id and ca.responder_id=v_actor.profile_id and ca.status='accepted' for update;
  if not found then
    raise exception using errcode='42501',message='Accepted case assignment required';
  end if;

  select * into v_previous from qralalay.case_reports cr
    where cr.case_id=p_case_id and cr.assignment_id=v_assignment.id and cr.submitted_by=v_actor.profile_id
    order by cr.submitted_at desc,cr.id desc limit 1;
  if found and v_previous.actions_taken=v_actions and v_previous.resident_condition=v_condition
     and v_previous.outcome=p_outcome and v_previous.handover_details is not distinct from v_handover then
    return v_previous.id;
  end if;

  insert into qralalay.case_reports(barangay_id,case_id,assignment_id,submitted_by,actions_taken,resident_condition,outcome,handover_details)
    values(v_case.barangay_id,p_case_id,v_assignment.id,v_actor.profile_id,v_actions,v_condition,p_outcome,v_handover)
    returning id into v_id;
  insert into qralalay.case_events(barangay_id,case_id,actor_id,event_type,previous_status,new_status,reason)
    values(v_case.barangay_id,p_case_id,v_actor.profile_id,'case_report_submitted',v_case.status,v_case.status,p_outcome);
  insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result)
    values(v_case.barangay_id,v_actor.profile_id,'case_report.submitted','assistance_case',p_case_id,'success');
  return v_id;
end;
$function$;

-- Exposes immutable case-report submissions to the same role-scoped case
-- viewers as get_case_report, with attribution needed by the responder UI.
-- Multiple submissions remain visible as an append-only revision history.
create or replace function public.get_case_report_details(p_case_id uuid)
returns table(
  report_id uuid,
  case_id uuid,
  assignment_id uuid,
  submitted_by uuid,
  responder_name text,
  actions_taken text,
  resident_condition text,
  outcome text,
  handover_details text,
  submitted_at timestamptz,
  reviewed_by uuid,
  reviewer_name text,
  reviewed_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $function$
declare v_actor record;
begin
  select * into v_actor from qralalay.current_profile();
  if not found then
    raise exception using errcode='42501',message='Active profile required';
  end if;
  if not qralalay.can_view_case(p_case_id) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;
  return query
    select cr.id,cr.case_id,cr.assignment_id,cr.submitted_by,submitter.full_name,
      cr.actions_taken,cr.resident_condition,cr.outcome,cr.handover_details,cr.submitted_at,
      cr.reviewed_by,
      case when v_actor.role='official' then reviewer.full_name else null end,
      cr.reviewed_at
    from qralalay.case_reports cr
    join qralalay.profiles submitter
      on submitter.id=cr.submitted_by and submitter.barangay_id=cr.barangay_id
    left join qralalay.profiles reviewer
      on reviewer.id=cr.reviewed_by and reviewer.barangay_id=cr.barangay_id
    where cr.case_id=p_case_id
    order by cr.submitted_at desc,cr.id desc;
end;
$function$;

revoke all on function public.get_case_report_details(uuid) from public,anon,service_role;
grant execute on function public.get_case_report_details(uuid) to authenticated;
comment on function public.get_case_report_details(uuid) is
  'Returns all immutable case report submissions with responder attribution and review timestamps only to callers already authorized for the case.';

commit;
