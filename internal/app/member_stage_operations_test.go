package app

import (
	"testing"

	"glorynavy.local/seat/internal/modules/sentry"
)

// Only the local demo calls this helper. No remote credentials or settlement
// workers are configured, and the real SSO stage cannot change hourly prices.
func seedMemberOperations(t *testing.T, f cleanupFixture, admin string) {
	t.Helper()
	// Editing a listed item requires an active SDE name, not the display fallback.
	f.exec(t, `WITH new_release AS (
		INSERT INTO eve_sde_name_releases(build_number,sha256,type_count)
		SELECT 1,repeat('0',64),2 WHERE NOT EXISTS (SELECT 1 FROM eve_sde_active_names)
		RETURNING id
	) INSERT INTO eve_sde_active_names(release_id) SELECT id FROM new_release`)
	f.exec(t, `INSERT INTO eve_sde_type_names(release_id,type_id,name_zh,name_en)
		SELECT release_id,id,zh,en FROM eve_sde_active_names
		CROSS JOIN (VALUES (34,'三钛合金','Tritanium'),(35,'类晶体胶矿','Pyerite')) names(id,zh,en)
		ON CONFLICT DO NOTHING`)
	f.exec(t, `UPDATE exchange_source_rates SET minor_per_unit=CASE source_id WHEN 'pap' THEN 1000 ELSE 5000 END,
		conversion_mode='manual' WHERE source_id IN ('pap','alliance_pap')`)
	f.exec(t, `INSERT INTO exchange_rewards(type_id,quantity,isk_value,stock,enabled,name,content)
		SELECT 34,n*1000,n*1000000,CASE WHEN n=1 THEN 872 ELSE n*10 END,n<=5,'巡航物资 '||n,
		jsonb_build_object('fittings','[]'::jsonb,'items',jsonb_build_array(jsonb_build_object('type_id','34','quantity',n*1000)))
		FROM generate_series(1,7) n`)
	f.exec(t, `INSERT INTO exchange_reward_pricing(reward_id,automatic,status)
		SELECT id,true,CASE WHEN name='巡航物资 7' THEN 'incomplete' ELSE 'ready' END
		FROM exchange_rewards ON CONFLICT (reward_id) DO NOTHING`)
	service := sentry.New(f.pool, nil)
	service.Administrator = f.acl.IsAdministrator
	if _, err := service.EditTimePricing(t.Context(), admin, sentry.TimePricingEdit{
		AlertHourlyPriceMinor: 200, MonitorHourlyRewardMinor: 200,
	}); err != nil {
		t.Fatal(err)
	}
}
