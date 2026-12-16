package app

import (
	"fmt"
	"net/http"
	"strconv"
	"testing"

	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/modules/access"
	"glorynavy.local/seat/internal/modules/community"
	"glorynavy.local/seat/internal/modules/exchange"
	"glorynavy.local/seat/internal/modules/feedback"
	"glorynavy.local/seat/internal/modules/identity"
)

func seedStage(t *testing.T, f cleanupFixture, origin string) http.Handler {
	t.Helper()
	ctx := t.Context()
	roles := map[string]int64{"admin": 101, "member": 202, "officer": 303, "newbie": 404}
	names := map[int64]string{101: "Aster Vale", 202: "Nova Lin", 303: "Iris Moon", 404: "Orion Yi"}
	ids := map[string]string{}
	require := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	for role, id := range roles {
		token, err := f.users.SignIn(ctx, id, names[id], "owner", "")
		require(err)
		session, err := f.users.Session(ctx, token)
		require(err)
		ids[role] = session.UserID
		if role != "newbie" {
			_, err = community.New(f.pool).Update(ctx, session.UserID, fmt.Sprint(990000+id), names[id], "0")
			require(err)
		}
		if role == "member" {
			_, err = f.users.Complete(ctx, 203, "Nova Alt", "owner", token, identity.LoginIntent{Kind: "link", UserID: session.UserID}, nil)
			require(err)
			f.facts(t, 203, 10)
		}
		f.facts(t, id, 10)
		require(f.users.Logout(ctx, token))
	}
	require(f.acl.SetAdministrator(ctx, ids["admin"], true))
	role, err := f.acl.SaveRole(ctx, "local-operator", access.Role{ID: "01994763-4111-7000-8000-111111111111", Name: "福利专员", Grants: []access.Grant{{Permission: "corporation.welfare"}}})
	require(err)
	require(f.acl.Assign(ctx, "local-operator", ids["officer"], role.ID, true))

	f.exec(t, `UPDATE identity_corporation_cleanup SET corporation_ids=ARRAY[10]::bigint[],enabled=true,next_run_at=now()+interval '7 days'`)
	f.exec(t, `UPDATE eve_role_snapshots SET valid_until=now()+interval '5 hours',corporation_name='Glory Navy · DEMO'`)
	f.exec(t, `UPDATE eve_credentials SET scopes=array_append(scopes,'esi-wallet.read_character_wallet.v1')`)
	f.exec(t, `INSERT INTO eve_wallet_observations(owner_kind,owner_id,division,kind,record_id,source_character_id,owner_hash,observed_at,occurred_at,payload,entry_key)
	SELECT 'character',id,0,'balance',0,id,c.owner_hash,now(),now(),jsonb_build_object('balance',balance),''
	FROM (VALUES (101,3256000000),(202,1659000000),(203,148200000),(303,750600000)) seed(id,balance)
	JOIN eve_credentials c ON c.character_id=id`)
	f.exec(t, `INSERT INTO eve_wallet_observations(owner_kind,owner_id,division,kind,record_id,source_character_id,owner_hash,observed_at,occurred_at,payload,entry_key)
	SELECT 'character',character_id,0,'journal',n,character_id,c.owner_hash,now(),at_time,
	jsonb_build_object('date',at_time,'ref_type',kind,'amount',amount,'balance',balance) ||
	CASE WHEN kind='bounty_prizes' THEN '{"tax":2100000,"tax_receiver_id":10}'::jsonb ELSE '{}'::jsonb END,n::text
	FROM eve_credentials c CROSS JOIN (
	SELECT n,now()-(n-1)*interval '17 hours' as at_time,
	CASE n%4 WHEN 0 THEN 'brokers_fee' WHEN 1 THEN 'bounty_prizes' WHEN 2 THEN 'market_transaction' ELSE 'market_transaction' END AS kind,
	CASE n%4 WHEN 0 THEN -305000 WHEN 1 THEN 18900000 WHEN 2 THEN -19400000 ELSE 27390000 END AS amount,
	CASE WHEN c0.character_id=101 THEN 3256000000 WHEN c0.character_id=202 THEN 1659000000 ELSE 750600000 END -
	COALESCE(sum(CASE n%4 WHEN 0 THEN -305000 WHEN 1 THEN 18900000 WHEN 2 THEN -19400000 ELSE 27390000 END)
	OVER(PARTITION BY c0.character_id ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS balance,c0.character_id AS pilot
	FROM generate_series(1,38) n CROSS JOIN eve_credentials c0 WHERE c0.character_id IN (101,202,303)
	) seed WHERE character_id=pilot`)
	f.exec(t, `UPDATE eve_credentials SET scopes=array_append(scopes,'esi-corporations.read_structures.v1') WHERE character_id=101`)
	f.exec(t, `UPDATE eve_role_snapshots SET roles=ARRAY['Director'] WHERE character_id=101`)
	f.exec(t, `INSERT INTO eve_structure_snapshots(character_id,generation,owner_hash,corporation_id,corporation_name,observed_at,valid_until,payload)
	SELECT character_id,grant_generation,owner_hash,10,'Glory Navy · DEMO',now(),now()+interval '5 hours',
	jsonb_build_array(jsonb_build_object('corporation_id','10','corporation_name','Glory Navy · DEMO','kind','upwell','id','7001',
	'name','GNV · 北辰','type_id','35832','solar_system_id','30000142','state','shield_vulnerable','fuel_expires',now()+interval '8 hours',
	'observed_at',now(),'source_character_id','101')) FROM eve_credentials WHERE character_id=101`)
	seedMemberOrganization(t, f, ids["admin"])
	f.exec(t, `INSERT INTO attendance_events(corporation_id,title,starts_at,created_by,request_key) VALUES
	(10,'周末巡航',now()+interval '2 hours',$1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
	(10,'新人训练',now()+interval '1 day',$1,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')`, ids["admin"])
	f.exec(t, `INSERT INTO eve_contracts(owner_kind,owner_id,contract_id,source_character_id,source_generation,contract_type,status,payload)
	VALUES('character',202,9001,202,1,'item_exchange','outstanding','{"title":"月矿补给","price":52500000}')`)
	// Migration 73 runs before the demo accounts exist. No workers run in demo
	// mode, so seed a current snapshot for the member and potential guarantors.
	f.exec(t, `INSERT INTO loan_pools(lender_kind,corporation_id,name,state,config,created_by,is_shared)
	SELECT 'corporation',10,'演示贷款池','open','{"min_principal_minor":100,"max_installments":120}',$1,true
	WHERE NOT EXISTS (SELECT 1 FROM loan_pools WHERE is_shared)`, ids["admin"])
	f.exec(t, `INSERT INTO loan_credit_evaluations(account_id,policy_version,score,total_limit_minor,
	unsecured_limit_minor,guarantee_limit_minor,asset_support_limit_minor,state,factor_scores,evidence,evidence_cutoff,evaluated_at)
	SELECT u.id,'capacity-v7-policy-'||p.version,80,100000000000,100000000000,100000000000,0,
	'active','{}','{}',now(),now() FROM identity_users u CROSS JOIN loan_credit_policy p
	WHERE p.singleton AND u.id IN ($1::uuid,$2::uuid,$3::uuid)`, ids["member"], ids["admin"], ids["officer"])
	f.exec(t, `UPDATE exchange_shop_settings SET isk_per_coin=1000000 WHERE singleton`)
	f.exec(t, `INSERT INTO exchange_rewards(type_id,quantity,isk_value,stock,enabled,name,content)
	VALUES (34,1000000,5200000,36,true,'三钛合金补给','{"fittings":[],"items":[{"type_id":"34","quantity":1000000}]}'),
	(35,500000,6400000,18,true,'类晶体胶矿补给','{"fittings":[],"items":[{"type_id":"35","quantity":500000}]}')`)
	seedMemberOperations(t, f, ids["admin"])
	x := &exchange.Service{Pool: f.pool, Administrator: f.acl.IsAdministrator, LockAccounts: f.users.LockActiveAccounts, AllowNew: true}
	fb := feedback.Service{Pool: f.pool, Administrator: f.acl.IsAdministrator, LockAccounts: f.users.LockActiveAccounts, Credit: x.FeedbackGrantTx}
	cfg, err := fb.RewardSettings(ctx, ids["admin"])
	require(err)
	_, err = fb.ConfigureReward(ctx, ids["admin"], feedback.RewardConfig{Amount: 5000, Version: cfg.Version, RequestKey: "01994763-4111-7000-8000-111111111112"})
	require(err)
	ticket, err := fb.Create(ctx, feedback.Actor{ID: ids["member"], Name: names[202]}, feedback.Submission{Kind: "feature", Title: "钱包增加日期筛选", Body: "希望可以查看过去三十天的收支。", RequestKey: "01994763-4111-7000-8000-111111111113"})
	require(err)
	ticketID, err := strconv.ParseInt(ticket.ID, 10, 64)
	require(err)
	_, err = fb.Reply(ctx, feedback.Actor{ID: ids["admin"], Name: names[101]}, ticketID, feedback.Reply{Status: "accepted", Revision: ticket.Revision, RequestKey: "01994763-4111-7000-8000-111111111114"})
	require(err)
	_, err = fb.Create(ctx, feedback.Actor{ID: ids["officer"], Name: names[303]}, feedback.Submission{Kind: "feature", Title: "在活动列表里标记已参加的集结", Body: "方便快速回看本周出勤记录。", RequestKey: "01994763-4111-7000-8000-111111111115"})
	require(err)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !httpapi.SameOrigin(r, origin) {
			http.Error(w, "Local form only", http.StatusForbidden)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 256)
		id, ok := roles[r.PostFormValue("role")]
		if !ok {
			http.Error(w, "Unknown demo role", http.StatusBadRequest)
			return
		}
		token, err := f.users.SignIn(r.Context(), id, names[id], "owner", httpapi.CookieValue(r, httpapi.SessionCookie))
		if err != nil {
			http.Error(w, "Demo unavailable", http.StatusServiceUnavailable)
			return
		}
		httpapi.SetCookie(w, httpapi.SessionCookie, token, 14400, false)
		http.Redirect(w, r, "/member.html#/workspace", http.StatusSeeOther)
	})
}
