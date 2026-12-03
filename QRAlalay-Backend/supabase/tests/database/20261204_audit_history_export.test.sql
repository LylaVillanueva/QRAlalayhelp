begin;
select plan(33);

-- Synthetic fictional records only. The transaction rolls back every fixture.
insert into auth.users(id,email,email_confirmed_at) values
  ('d1100000-0000-4000-8000-000000000001','audit-export-official@example.test',now()),
  ('d1100000-0000-4000-8000-000000000002','audit-export-guardian@example.test',now()),
  ('d1100000-0000-4000-8000-000000000003','audit-export-other@example.test',now()),
  ('d1100000-0000-4000-8000-000000000004','audit-export-inactive@example.test',now()),
  ('d1100000-0000-4000-8000-000000000005','audit-export-responder@example.test',now());
insert into qralalay.barangays(id,name,is_active) values
  ('d2200000-0000-4000-8000-000000000001','Synthetic Export Barangay',true),
  ('d2200000-0000-4000-8000-000000000002','Synthetic Other Barangay',true);
insert into qralalay.profiles(id,auth_user_id,barangay_id,full_name,role,is_active) values
  ('d3300000-0000-4000-8000-000000000001','d1100000-0000-4000-8000-000000000001',
   'd2200000-0000-4000-8000-000000000001','Synthetic Export Official','official',true),
  ('d3300000-0000-4000-8000-000000000002','d1100000-0000-4000-8000-000000000002',
   'd2200000-0000-4000-8000-000000000001','Synthetic Export Guardian','guardian',true),
  ('d3300000-0000-4000-8000-000000000003','d1100000-0000-4000-8000-000000000003',
   'd2200000-0000-4000-8000-000000000002','Synthetic Other Official','official',true),
  ('d3300000-0000-4000-8000-000000000004','d1100000-0000-4000-8000-000000000004',
   'd2200000-0000-4000-8000-000000000001','Synthetic Inactive Official','official',false),
  ('d3300000-0000-4000-8000-000000000005','d1100000-0000-4000-8000-000000000005',
   'd2200000-0000-4000-8000-000000000001','Synthetic Responder','responder',true);
insert into qralalay.residents(id,barangay_id,full_name,created_by) values
  ('d4400000-0000-4000-8000-000000000001','d2200000-0000-4000-8000-000000000001',
   'Synthetic Care Recipient','d3300000-0000-4000-8000-000000000001');
insert into qralalay.assistance_cases(id,barangay_id,resident_id,status) values
  ('d5500000-0000-4000-8000-000000000001','d2200000-0000-4000-8000-000000000001',
   'd4400000-0000-4000-8000-000000000001','new'),
  ('d5500000-0000-4000-8000-000000000002','d2200000-0000-4000-8000-000000000001',
   'd4400000-0000-4000-8000-000000000001','escalated');

-- 450 rows in the official's barangay: 300 share one timestamp (to prove the
-- id tie-breaker), the rest are spread over earlier days. 5 rows in another
-- barangay use an action that never occurs in the first, so leaks are visible.
insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,created_at)
select 'd2200000-0000-4000-8000-000000000001','d3300000-0000-4000-8000-000000000001','resident.updated','resident',
  'd4400000-0000-4000-8000-000000000001','success','2026-11-30 08:00:00+08'
from generate_series(1,300);
insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,created_at)
select 'd2200000-0000-4000-8000-000000000001',null,'public_assistance.requested','assistance_case',
  'd5500000-0000-4000-8000-000000000001','success','2026-11-01 08:00:00+08'::timestamptz + (g || ' hours')::interval
from generate_series(1,150) g;
insert into qralalay.audit_logs(barangay_id,actor_id,action,target_type,target_id,result,created_at)
select 'd2200000-0000-4000-8000-000000000002','d3300000-0000-4000-8000-000000000003','resident.archived','resident',
  null,'success','2026-11-30 08:00:00+08'
from generate_series(1,5);

-- Pages through every result with the given order and range.
create function pg_temp.page_all(p_oldest boolean, p_from timestamptz, p_to timestamptz, p_size integer)
returns table(audit_id uuid, created_at timestamptz, action text)
language plpgsql as $$
declare v_after_at timestamptz; v_after_id uuid; v_n integer; r record;
begin
  loop
    v_n := 0;
    for r in select * from public.list_audit_history_page(p_from, p_to, v_after_at, v_after_id, p_oldest, p_size) loop
      v_n := v_n + 1; audit_id := r.audit_id; created_at := r.created_at; action := r.action;
      v_after_at := r.created_at; v_after_id := r.audit_id;
      return next;
    end loop;
    exit when v_n < p_size;
  end loop;
end $$;

select ok(not has_function_privilege('anon','public.list_audit_history_page(timestamptz,timestamptz,timestamptz,uuid,boolean,integer)','execute'),
  'anonymous callers cannot read the audit history');
select ok(has_function_privilege('authenticated','public.list_audit_history_page(timestamptz,timestamptz,timestamptz,uuid,boolean,integer)','execute'),
  'signed-in callers may call the function, which then checks their role');

set local role authenticated;
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000002',true);
select throws_ok($test$select * from public.list_audit_history_page()$test$,
  '42501','Active official profile required','a guardian cannot read the audit history');
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000004',true);
select throws_ok($test$select * from public.list_audit_history_page()$test$,
  '42501','Active official profile required','an inactive official cannot read the audit history');
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000005',true);
select throws_ok($test$select * from public.list_audit_history_page()$test$,
  '42501','Active official profile required','an active responder cannot read the official audit history');

select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000001',true);
select is((select count(*)::integer from public.list_audit_history_page()), 200,
  'one page returns at most the requested page size');
select is((select count(*)::integer from pg_temp.page_all(false,null,null,200)), 450,
  'paging newest-first returns every record beyond the first 200');
select is((select count(distinct audit_id)::integer from pg_temp.page_all(false,null,null,200)), 450,
  'newest-first paging never repeats a record');
select is((select count(*)::integer from pg_temp.page_all(false,null,null,200) where action = 'resident.archived'), 0,
  'no other barangay record is returned');
select is((select count(distinct audit_id)::integer from pg_temp.page_all(true,null,null,200)), 450,
  'oldest-first paging returns every record exactly once');
select is((select count(*)::integer from pg_temp.page_all(true,null,null,7)), 450,
  'small pages across a shared timestamp neither skip nor repeat records');
select is((select count(distinct audit_id)::integer from pg_temp.page_all(true,null,null,7)), 450,
  'the id tie-breaker keeps equal timestamps in a stable order');
select ok((select bool_and(created_at >= '2026-11-30 00:00:00+08' and created_at < '2026-12-01 00:00:00+08')
  from pg_temp.page_all(false,'2026-11-30 00:00:00+08','2026-12-01 00:00:00+08',200)),
  'the date range includes its start and excludes its end');
select is((select count(*)::integer from pg_temp.page_all(false,'2026-11-30 00:00:00+08','2026-12-01 00:00:00+08',200)), 300,
  'the date range is applied before paging');
select is((select subject_name from public.list_audit_history_page(null,null,null,null,false,1)),
  'Synthetic Care Recipient', 'a resident target shows the care recipient name');
select is((select subject_name from public.list_audit_history_page(null,'2026-11-02 00:00:00+08',null,null,false,1)),
  'Synthetic Care Recipient', 'a case target shows the care recipient name');
select is((select actor_role from public.list_audit_history_page(null,null,null,null,false,1)),
  'official', 'the actor role is included');
select is((select actor_name from public.list_audit_history_page(null,'2026-11-02 00:00:00+08',null,null,false,1)),
  null, 'public actions have no actor name');
select throws_ok($test$select * from public.list_audit_history_page(null,null,now(),null,false,200)$test$,
  '22023','Invalid audit cursor','a half cursor is rejected');
select throws_ok($test$select * from public.list_audit_history_page(null,null,null,null,false,501)$test$,
  '22023','Invalid audit limit','pages larger than 500 are rejected');
select throws_ok($test$select * from public.list_audit_history_page(now(),now() - interval '1 day',null,null,false,200)$test$,
  '22023','Invalid audit date range','a reversed date range is rejected');
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000003',true);
select is((select count(*)::integer from pg_temp.page_all(false,null,null,200)), 5,
  'an official from another barangay sees only their own records');

-- Escalation logging.
reset role;
select is((select count(*)::integer from qralalay.audit_logs where action = 'assistance_case.escalated'), 0,
  'a case stored as escalated before this change is not backfilled');
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000001',true);
update qralalay.assistance_cases set status = 'escalated' where id = 'd5500000-0000-4000-8000-000000000001';
select is((select count(*)::integer from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001'), 1, 'a change into escalated is logged once');
select is((select actor_id from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001'), 'd3300000-0000-4000-8000-000000000001'::uuid,
  'the signed-in official is recorded as the actor');
select is((select detail from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001'), 'Status changed from new to escalated',
  'a default reason names the status change');
update qralalay.assistance_cases set status = 'escalated', public_note = 'still escalated'
  where id = 'd5500000-0000-4000-8000-000000000001';
select is((select count(*)::integer from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001'), 1, 'staying escalated does not add a duplicate');
update qralalay.assistance_cases set status = 'in_progress' where id = 'd5500000-0000-4000-8000-000000000001';
select set_config('request.jwt.claim.sub','',true);
select set_config('qralalay.escalation_reason','Responder requested backup',true);
update qralalay.assistance_cases set status = 'escalated' where id = 'd5500000-0000-4000-8000-000000000001';
select is((select count(*)::integer from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001'), 2, 'a second genuine escalation is logged again');
select is((select count(*)::integer from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001' and detail = 'Responder requested backup'), 1,
  'a routine-supplied reason is stored');
select ok((select bool_and(actor_id is null) from (select actor_id from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001' and detail = 'Responder requested backup') x),
  'an escalation without a signed-in staff member has no actor');
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000002',true);
select set_config('qralalay.escalation_reason','',true);
update qralalay.assistance_cases set status = 'in_progress' where id = 'd5500000-0000-4000-8000-000000000001';
update qralalay.assistance_cases set status = 'escalated' where id = 'd5500000-0000-4000-8000-000000000001';
select is((select count(*)::integer from qralalay.audit_logs where action = 'assistance_case.escalated'
  and target_id = 'd5500000-0000-4000-8000-000000000001'
  and detail = 'Status changed from in_progress to escalated' and actor_id is null), 1,
  'an active guardian is not attributed as escalation staff');
select ok(not has_function_privilege('anon','qralalay.log_case_escalation()','execute')
  and not has_function_privilege('authenticated','qralalay.log_case_escalation()','execute'),
  'anonymous and signed-in clients cannot call the escalation logger directly');

set local role authenticated;
select set_config('request.jwt.claim.sub','d1100000-0000-4000-8000-000000000001',true);
select is((select count(*)::integer from public.list_audit_history_page(null,null,null,null,false,500)
  where action = 'assistance_case.escalated' and detail is not null), 2,
  'escalations and their reasons appear in the official activity history');

select * from finish();
rollback;
