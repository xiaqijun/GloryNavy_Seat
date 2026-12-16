package app

import (
	"context"
	"fmt"
	"strconv"
	"testing"
	"time"

	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/fittings"
	"glorynavy.local/seat/internal/modules/skills"
)

// Match the observed scale and policy using demo records only. No production
// characters, structure names, fittings or skill requirements are imported.
func seedMemberOrganization(t *testing.T, f cleanupFixture, admin string) {
	t.Helper()
	f.exec(t, `UPDATE eve_structure_snapshots SET payload = payload || (
		SELECT jsonb_agg(jsonb_build_object('corporation_id','10','corporation_name','Glory Navy · DEMO',
			'id',(7000+n)::text,'name','演示基地 '||n,'source_character_id','101','observed_at',now(),
			'solar_system_id','30000142','kind',case when n<=16 then 'upwell' else 'pos' end,
			'type_id',case when n<=16 then (array['35832','35833','35834','35825','35826'])[1+n%5]
				else (array['16213','20059','20060'])[1+n%3] end,
			'state',case when n<=16 then 'shield_vulnerable' else 'online' end,
			'fuel_expires',case when n<=16 then now()+interval '5 days'+n*interval '1 hour' end))
		FROM generate_series(2,28) n) WHERE character_id=101`)
	f.exec(t, `UPDATE eve_credentials SET scopes=scopes||ARRAY['esi-fittings.read_fittings.v1','esi-skills.read_skills.v1','esi-skills.read_skillqueue.v1'] WHERE character_id IN (101,202,203)`)
	f.exec(t, `INSERT INTO eve_fitting_snapshots(character_id,resource,generation,observed_at,payload)
		SELECT character_id,resource,grant_generation,now(),CASE resource
		WHEN 'fittings' THEN jsonb_build_array(jsonb_build_object('fitting_id',character_id,'ship_type_id',587,
		  'name','个人方案 '||character_id,'description','','items','[{"flag":"LoSlot0","quantity":1,"type_id":2048}]'::jsonb))
		WHEN 'skills' THEN jsonb_build_object('skills',jsonb_build_array(jsonb_build_object('skill_id',3300,
		  'trained_skill_level',3,'active_skill_level',case when character_id=203 then 2 else 3 end,
		  'skillpoints_in_skill',8000)),'total_sp',8000,'unallocated_sp',500)
		ELSE jsonb_build_array(jsonb_build_object('skill_id',3300,'queue_position',0,'finished_level',4,
		  'start_date',now()-interval '1 hour','finish_date',now()+interval '1 day','level_end_sp',45255)) END
		FROM eve_credentials CROSS JOIN (VALUES ('fittings'),('skills'),('skillqueue')) AS resources(resource)
		WHERE character_id IN (101,202,203)`)

	ctx := t.Context()
	names := eve.NewStaticData(f.pool, "", time.Hour)
	library := fittings.Service{Pool: f.pool, Names: names, Administrator: f.acl.IsAdministrator,
		LibraryCorporations: func(context.Context, string) ([]fittings.LibraryCorporation, error) {
			return []fittings.LibraryCorporation{{ID: 10}}, nil
		}}
	for i := 1; i <= 8; i++ {
		_, err := library.LibraryImport(ctx, admin, 0, fittings.LibraryEdit{CorporationID: 10,
			RequestKey: fmt.Sprintf("ab010101-1111-4333-8444-%012d", i),
			EFT:        fmt.Sprintf("[Rifter, 巡航演示 %02d]\nDamage Control II", i)}, false)
		if err != nil {
			t.Fatal(err)
		}
	}

	plans := skills.Service{Pool: f.pool, Names: names,
		Manage: func(_ context.Context, user string, corp int64) (bool, error) {
			return user == admin && corp == 10, nil
		},
		Corporations: func(context.Context, string) ([]skills.Corporation, error) {
			return []skills.Corporation{{ID: 10, CanManage: true}}, nil
		}}
	catalog, err := plans.Types(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for i, count := range []int{32, 20, 26, 16, 16, 31, 28, 25} {
		reqs := []skills.Requirement{{ID: 3300, Level: 3}}
		for _, skill := range catalog {
			if len(reqs) == count {
				break
			}
			id, err := strconv.ParseInt(skill.ID, 10, 64)
			if err != nil {
				t.Fatal(err)
			}
			if id != 3300 {
				reqs = append(reqs, skills.Requirement{ID: id, Level: 1 + len(reqs)%5})
			}
		}
		_, err := plans.Save(ctx, admin, 0, skills.Edit{CorporationID: 10,
			Name: fmt.Sprintf("编队基础 %02d", i+1), Requirements: reqs,
			RequestKey: fmt.Sprintf("ab020202-1111-4333-8444-%012d", i+1)}, false)
		if err != nil {
			t.Fatal(err)
		}
	}
}
