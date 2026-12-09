insert into public.departments(code,name,department_type,source_sheet,is_ipd,display_order) values
('CENTRAL','กลุ่มการพยาบาล','central','กลุ่มการ',false,1),
('IC','งานการพยาบาลควบคุมและป้องกันการติดเชื้อ','unit','IC',false,10),
('ICU','งานการพยาบาลผู้ป่วยหนัก','unit','ICU',false,11),
('NICU','งานการพยาบาลทารกแรกเกิดระยะวิกฤตและทารกป่วย','unit','NICU',false,12),
('ER','งานการพยาบาลผู้ป่วยอุบัติเหตุและฉุกเฉิน','unit','ER',false,13),
('OPD','งานการพยาบาลผู้ป่วยนอก','unit','OPD',false,14),
('ANES','งานการพยาบาลวิสัญญี','unit','Anes',false,15),
('OR','งานการพยาบาลผู้ป่วยห้องผ่าตัด','unit','OR',false,16),
('LR','งานการพยาบาลผู้คลอด','unit','LR',false,17),
('ANC','คลินิกฝากครรภ์','unit','ANC',false,18),
('CAPD','งานการพยาบาลไตเทียม (CAPD)','unit','CAPD',false,19),
('HD','งานการพยาบาลไตเทียม (HD)','unit','HD',false,20),
('ENDOSCOPY','งานการพยาบาลตรวจรักษาด้วยการส่องกล้อง','unit','ส่องกล้อง',false,21),
('IPD_PED','งานการพยาบาลผู้ป่วยในกุมารเวชกรรม','unit','IPD',true,30),
('IPD_MED_F','งานการพยาบาลผู้ป่วยในอายุรกรรมหญิง','unit','IPD',true,31),
('IPD_MED_M','งานการพยาบาลผู้ป่วยในอายุรกรรมชาย','unit','IPD',true,32),
('IPD_PARICHAT','งานการพยาบาลผู้ป่วยในพิเศษปาริฉัตร','unit','IPD',true,33),
('IPD_MONK','งานการพยาบาลผู้ป่วยในสงฆ์อาพาธ','unit','IPD',true,34),
('IPD_STROKE','งานการพยาบาลผู้ป่วยในหลอดเลือดสมอง','unit','IPD',true,35),
('IPD_PHUANGCHOMPHU','งานการพยาบาลผู้ป่วยในพิเศษพวงชมพู','unit','IPD',true,36),
('IPD_OBGYN','งานการพยาบาลผู้ป่วยในสูติ-นรีเวช','unit','IPD',true,37),
('IPD_SURGERY','งานการพยาบาลผู้ป่วยในศัลยกรรมทั่วไป','unit','IPD',true,38),
('IPD_ORTHO','งานการพยาบาลผู้ป่วยในออร์โธปิดิกส์','unit','IPD',true,39),
('IPD_RAKJAI','งานการพยาบาลผู้ป่วยในจิตเวช (รักษ์ใจปันสุข)','unit','IPD',true,40),
('IPD_CHEMO','งานการพยาบาลผู้ป่วยเคมีบำบัด','unit','IPD',true,41)
on conflict(code) do update set name=excluded.name,department_type=excluded.department_type,
 source_sheet=excluded.source_sheet,is_ipd=excluded.is_ipd,display_order=excluded.display_order;
insert into public.fiscal_years(year_be,start_date,end_date,is_current)
values(2570,date '2026-10-01',date '2027-09-30',true)
on conflict(year_be) do update set start_date=excluded.start_date,end_date=excluded.end_date,is_current=excluded.is_current;