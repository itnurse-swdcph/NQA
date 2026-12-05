-- Approved by administrator request: approve all FY2570 candidate indicators, then all mappings.
update public.indicators
   set review_status = 'approved', updated_at = now()
 where review_status = 'pending_review';

update public.indicator_mappings m
   set approved = true,
       review_status = 'approved',
       validated_at = now(),
       validated_by_department_id = (select id from public.departments where department_type = 'central' limit 1),
       review_note = 'อนุมัติทั้งหมดตามคำสั่งผู้ดูแลระบบ (bulk approve FY2570)'
 where m.review_status = 'pending_review';
