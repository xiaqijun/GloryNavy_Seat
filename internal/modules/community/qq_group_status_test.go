package community

import "testing"

func TestQQGroupApplicationEffectiveStatus(t *testing.T) {
	s, pool, user, _ := qqBindingFixture(t)
	ctx := t.Context()
	bot := newOfficialQQBot("test-app", "test-only", "https://example.invalid")
	useOfficialQQTestBot(t, s, bot)
	groups := []QQGroupSetting{{GroupOpenID: "fresh", Enabled: true}, {GroupOpenID: "late", Enabled: true}, {GroupOpenID: "waiting", Enabled: true}}
	if _, err := s.SaveQQGroupSettings(ctx, groups); err != nil {
		t.Fatal(err)
	}
	for _, g := range groups {
		if _, err := s.CreateQQGroupApplication(ctx, user, g.GroupOpenID); err != nil {
			t.Fatal(err)
		}
	}
	// The newest two rows must not push a valid, older request out of a filtered page.
	if _, err := pool.Exec(ctx, `UPDATE community_qq_group_applications
		SET expires_at=now()-interval '1 hour',
		    status=CASE WHEN group_openid='waiting' THEN 'waiting_membership' ELSE status END,
		    member_openid=CASE WHEN group_openid='waiting' THEN 'member' END,
		    join_request_id=CASE WHEN group_openid='waiting' THEN 'request' END
		WHERE group_openid IN ('late','waiting')`); err != nil {
		t.Fatal(err)
	}
	assertStatus := func(group, want string) {
		t.Helper()
		self, err := s.qqGroupApplication(ctx, user, group)
		if err != nil || self.Status != want {
			t.Errorf("%s member status %q, want %q, err=%v", group, self.Status, want, err)
		}
		for _, filter := range []string{"", want} {
			rows, err := s.ListQQGroupApplications(ctx, group, filter, 1)
			if err != nil || len(rows) != 1 || rows[0].ID != self.ID || rows[0].Status != want {
				t.Errorf("%s admin filter %q, want %q, rows=%d, err=%v", group, filter, want, len(rows), err)
			}
		}
	}
	assertStatus("fresh", "pending")
	assertStatus("late", "expired")
	assertStatus("waiting", "waiting_membership")
	rows, err := s.ListQQGroupApplications(ctx, "", "pending", 1)
	if err != nil || len(rows) != 1 || rows[0].GroupOpenID != "fresh" {
		t.Errorf("pending filter must precede limit, rows=%d, err=%v", len(rows), err)
	}
	var stored string
	if err := pool.QueryRow(ctx, "SELECT status FROM community_qq_group_applications WHERE group_openid='late'").Scan(&stored); err != nil || stored != "pending" {
		t.Fatal("reading changed the original application", stored, err)
	}
	if _, err = s.CreateQQGroupApplication(ctx, user, "late"); err != nil {
		t.Fatal("expired application blocked a new code", err)
	}
	assertStatus("late", "pending")
	if _, err = pool.Exec(ctx, "UPDATE community_profiles SET qq_number='987654321',qq_version=qq_version+1 WHERE user_id=$1", user); err != nil {
		t.Fatal(err)
	}
	assertStatus("fresh", "expired")
	assertStatus("waiting", "expired")
	if rows, err = s.ListQQGroupApplications(ctx, "", "pending", 100); err != nil || len(rows) != 0 {
		t.Errorf("stale applications still pending, rows=%d, err=%v", len(rows), err)
	}
}
