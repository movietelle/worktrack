-- WorkTrack M2 hardening: make attendance_breaks visibility explicit.
-- The previous policy relied on RLS of the referenced attendance_records
-- table applying inside the EXISTS subquery. Check can_view_employee
-- directly (SECURITY DEFINER, already used by the records policy) so the
-- rule is self-contained and fails closed for inactive actors.

drop policy if exists "attendance_breaks_select_scoped" on public.attendance_breaks;

create policy "attendance_breaks_select_scoped"
  on public.attendance_breaks for select to authenticated
  using (exists (
    select 1 from public.attendance_records r
    where r.id = attendance_breaks.attendance_id
      and private.can_view_employee(r.employee_id)
  ));
