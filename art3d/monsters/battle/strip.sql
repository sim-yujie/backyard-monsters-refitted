-- For the test database copy only: takes most towers, bunkers and traps (and all walls) out of the test yard, so the
-- monsters live long enough to be filmed. A few cannons and snipers stay, so it is still a fight.
with b as (select s.basesaveid, k, v, row_number() over (partition by v->>'t' order by k) n
           from bym.save s, jsonb_each(s.buildingdata::jsonb) e(k, v) where s.userid = 2503 and s.type = 'main')
update bym.save s set champion = '[]', buildingdata = (select jsonb_object_agg(k, v) from b
  where (v->>'t')::int not in (17,18,20,21,22,23,24,25,114,115,117,118,125,126,128,129,130,132,136,138) or ((v->>'t')::int in (20,21) and n <= 2))
where s.userid = 2503 and s.type = 'main';
