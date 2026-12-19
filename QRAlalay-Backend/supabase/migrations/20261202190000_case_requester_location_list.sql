begin;

-- Give officials and currently authorized responders one privacy-scoped row
-- per public requester. Each row exposes only that requester's latest
-- consented location; the schema stores no movement history.
create or replace function public.list_case_request_locations(p_case_id uuid)
returns table(
  requester_number integer,
  active_request_count integer,
  sharing_status text,
  latitude double precision,
  longitude double precision,
  accuracy_meters double precision,
  last_shared_at timestamptz,
  expires_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_actor record;
  v_case_status text;
begin
  select * into v_actor from qralalay.current_profile();
  if not found or v_actor.role not in ('official','responder')
     or not qralalay.can_view_case(p_case_id) then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;

  select c.status into v_case_status
    from qralalay.assistance_cases c where c.id=p_case_id;
  if not found then
    raise exception using errcode='42501',message='Not authorized for this case';
  end if;

  return query
  with active_count as (
    select count(*) filter (where r.cancelled_at is null and v_case_status<>'closed')::integer as total
    from qralalay.case_request_credentials r where r.case_id=p_case_id
  ), session_rows as (
    select row_number() over (order by r.created_at,r.idempotency_key)::integer as requester_no,
      ac.total,
      case
        when v_case_status='closed' or r.cancelled_at is not null or s.stopped_at is not null then 'stopped'
        when s.location_token_hash is null or s.started_at is null then 'unavailable'
        when s.expires_at<=now() then 'stopped'
        when s.last_shared_at is null or s.latitude is null or s.longitude is null then 'unavailable'
        when s.last_shared_at<=now()-interval '30 minutes' then 'stopped'
        when s.last_shared_at<=now()-interval '2 minutes' then 'stale'
        else 'live'
      end as state,
      s.latitude,s.longitude,s.accuracy_meters,s.last_shared_at,s.expires_at
    from qralalay.case_request_credentials r
    cross join active_count ac
    left join qralalay.case_location_shares s
      on s.idempotency_key=r.idempotency_key and s.case_id=p_case_id
    where r.case_id=p_case_id
  )
  select s.requester_no,s.total,s.state,
    case when s.state in ('live','stale') then s.latitude else null end,
    case when s.state in ('live','stale') then s.longitude else null end,
    case when s.state in ('live','stale') then s.accuracy_meters else null end,
    case when s.state in ('live','stale') then s.last_shared_at else null end,
    s.expires_at
  from session_rows s
  union all
  select null::integer,ac.total,'unavailable'::text,null::double precision,
    null::double precision,null::double precision,null::timestamptz,null::timestamptz
  from active_count ac
  where not exists (select 1 from qralalay.case_request_credentials r where r.case_id=p_case_id)
  order by 1 nulls last;
end;
$function$;

revoke all on function public.list_case_request_locations(uuid) from public,anon,service_role;
grant execute on function public.list_case_request_locations(uuid) to authenticated;

comment on function public.list_case_request_locations(uuid) is
  'Returns each public requester session and only its latest still-authorized coordinate to same-barangay officials or assigned responders. No requester credentials or movement history are exposed.';

commit;
