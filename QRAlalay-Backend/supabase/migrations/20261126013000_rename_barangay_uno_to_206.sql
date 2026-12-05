-- Correct the existing study location label without changing its identity.
-- Preserve its primary key so all existing foreign-key relationships remain intact.
begin;

do $migration$
declare
  v_barangay_id uuid;
begin
  select b.id into v_barangay_id
  from qralalay.barangays b
  where b.name = 'Barangay Uno'
  for update;

  if v_barangay_id is null then
    raise exception 'Expected existing Barangay Uno configuration was not found';
  end if;

  if exists (
    select 1 from qralalay.barangays b
    where b.name = 'Barangay 206' and b.id <> v_barangay_id
  ) then
    raise exception 'Barangay 206 already exists as a separate configuration';
  end if;

  update qralalay.barangays
  set name = 'Barangay 206'
  where id = v_barangay_id;

  insert into qralalay.audit_logs(
    barangay_id, actor_id, action, target_type, target_id, result
  ) values (
    v_barangay_id, null, 'barangay.configuration_renamed', 'barangay', v_barangay_id,
    'Barangay Uno renamed to Barangay 206; existing ID and relationships preserved'
  );
end;
$migration$;

commit;
