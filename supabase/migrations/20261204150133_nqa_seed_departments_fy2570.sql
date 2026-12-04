insert into public.departments(code,name,department_type,source_sheet,is_ipd,display_order) values
('CENTRAL','กลุ่มการพยาบาล','central','กลุ่มการ',false,1),
('IC','งานป้องกันและควบคุมการติดเชื้อ (IC)','unit','IC',false,10),
('ICU','หอผู้ป่วยหนัก (ICU)','unit','ICU',false,11),
('NICU','หอผู้ป่วยทารกแรกเกิดระยะวิกฤติ (NICU)','unit',' NICU',false,12),
('ER','งานอุบัติเหตุและฉุกเฉิน (ER)','unit','ER',false,13),
('OPD','งานผู้ป่วยนอก (OPD)','unit','OPD',false,14),
('ANES','งานวิสัญญี (Anes)','unit','Anes',false,15),
('OR','ห้องผ่าตัด (OR)','unit','OR',false,16),
('LR','งานห้องคลอด (LR)','unit','LR',false,17),
('ANC','คลินิกฝากครรภ์ (ANC)','unit','ANC',false,18),
('CAPD','งานไตเทียมทางช่องท้อง (CAPD)','unit','CAPD',false,19),
('HD','งานไตเทียม (HD)','unit','HD',false,20),
('ENDOSCOPY','งานส่องกล้อง','unit','ส่องกล้อง',false,21),
('IPD_PED','กุมารเวชกรรม','unit','IPD',true,30),
('IPD_MED_F','อายุรกรรมหญิง','unit','IPD',true,31),
('IPD_MED_M','อายุรกรรมชาย','unit','IPD',true,32),
('IPD_PARICHAT','พิเศษปาริฉัตร','unit','IPD',true,33),
('IPD_MONK','หอสงฆ์อาพาธ','unit','IPD',true,34),
('IPD_STROKE','Stroke Unit','unit','IPD',true,35),
('IPD_PHUANGCHOMPHU','พิเศษพวงชมพู','unit','IPD',true,36),
('IPD_OBGYN','สูติ-นรีเวช','unit','IPD',true,37),
('IPD_SURGERY','ศัลยกรรมทั่วไป','unit','IPD',true,38),
('IPD_ORTHO','ออร์โธปิดิกส์','unit','IPD',true,39),
('IPD_RAKJAI','รักษ์ใจปันสุข','unit','IPD',true,40),
('IPD_CHEMO','เคมีบำบัด','unit','IPD',true,41)
on conflict(code) do update set name=excluded.name,department_type=excluded.department_type,
 source_sheet=excluded.source_sheet,is_ipd=excluded.is_ipd,display_order=excluded.display_order;
insert into public.fiscal_years(year_be,start_date,end_date,is_current)
values(2570,date '2026-10-01',date '2027-09-30',true)
on conflict(year_be) do update set start_date=excluded.start_date,end_date=excluded.end_date,is_current=excluded.is_current;