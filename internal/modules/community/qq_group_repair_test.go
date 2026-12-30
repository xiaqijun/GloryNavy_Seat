package community

import (
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/community/internal/store"
	"glorynavy.local/seat/internal/modules/identity"
)

func TestQQGroupCandidatesCountOnlyCurrentProfiles(t *testing.T) {
	s, pool, first, _ := qqBindingFixture(t)
	ctx := t.Context()
	useOfficialQQTestBot(t, s, newOfficialQQBot("test-app", "test-only", "https://example.invalid"))
	const group = "candidates"
	if _, err := s.SaveQQGroupSettings(ctx, []QQGroupSetting{{GroupOpenID: group, Enabled: true}}); err != nil {
		t.Fatal(err)
	}
	users := identity.New(pool)
	session, err := users.SignIn(ctx, 102, "Second Pilot", "second-owner", "")
	if err != nil {
		t.Fatal(err)
	}
	second, err := users.Session(ctx, session)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Update(ctx, second.UserID, "345678901", "Second Pilot", "0"); err != nil {
		t.Fatal(err)
	}
	a, err := s.CreateQQGroupApplication(ctx, first, group)
	if err != nil {
		t.Fatal(err)
	}
	b, err := s.CreateQQGroupApplication(ctx, second.UserID, group)
	if err != nil {
		t.Fatal(err)
	}
	q := store.New(pool)
	codes := qqGroupCandidateHashes(officialQQVerifyInfo{VerifyMessage: a.Code + " " + b.Code})
	if _, _, err = q.QQGroupApprovalCandidate(ctx, group, "member", "request", codes); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("multiple active applications must not select a winner", err)
	}
	if _, err = s.Update(ctx, first, "234567890", "Binding Pilot", "1"); err != nil {
		t.Fatal(err)
	}
	id, owner, err := q.QQGroupApprovalCandidate(ctx, group, "member", "request", codes)
	if err != nil || id != b.ID || owner.String() != second.UserID {
		t.Fatal("stale QQ version hid the only current application", err)
	}
	if err = q.WaitForQQGroupMembership(ctx, b.ID, "member", "request"); err != nil {
		t.Fatal(err)
	}
	fresh, err := s.CreateQQGroupApplication(ctx, first, group)
	if err != nil {
		t.Fatal(err)
	}
	id, _, err = q.QQGroupApprovalCandidate(ctx, group, "member", "request", [][]byte{officialChallengeHash(fresh.Code)})
	if err != nil || id != b.ID {
		t.Fatal("new code displaced an existing membership request", err)
	}
}

func TestQQGroupAnswerAndNewProfileAfterBinding(t *testing.T) {
	s, pool, user, _ := qqBindingFixture(t)
	ctx := t.Context()
	useOfficialQQTestBot(t, s, newOfficialQQBot("test-app", "test-only", "https://example.invalid"))
	const group = "fresh"
	if _, err := s.SaveQQGroupSettings(ctx, []QQGroupSetting{{GroupOpenID: group, Enabled: true}}); err != nil {
		t.Fatal(err)
	}
	app, err := s.CreateQQGroupApplication(ctx, user, group)
	if err != nil {
		t.Fatal(err)
	}
	info := officialQQVerifyInfo{VerifyMessage: "StarPilot"}
	info.ReviewQAList = append(info.ReviewQAList, struct {
		Question string `json:"question"`
		Answer   string `json:"answer"`
	}{Answer: app.Code})
	id, _, err := store.New(pool).QQGroupApprovalCandidate(ctx, group, "member", "request", qqGroupCandidateHashes(info))
	if err != nil || id != app.ID {
		t.Fatalf("answer after nickname: id=%d error=%v", id, err)
	}
	if _, err := pool.Exec(ctx, `UPDATE community_qq_group_applications SET status='bound',member_openid='member',
		join_request_id='request',approved_at=now(),bound_at=now() WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO community_qq_group_bindings(user_id,group_openid,member_openid,qq_number,application_id)
		SELECT user_id,group_openid,member_openid,qq_number,id FROM community_qq_group_applications WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "UPDATE community_profiles SET qq_number='987654321',qq_version=qq_version+1 WHERE user_id=$1", user); err != nil {
		t.Fatal(err)
	}
	self, err := s.qqGroupApplication(ctx, user, group)
	if err != nil || self.Status != "expired" {
		t.Fatalf("member view=%q err=%v", self.Status, err)
	}
	rows, err := s.ListQQGroupApplications(ctx, group, "expired", 1)
	if err != nil || len(rows) != 1 || rows[0].ID != id {
		t.Fatalf("admin view rows=%d err=%v", len(rows), err)
	}
	fresh, err := s.CreateQQGroupApplication(ctx, user, group)
	if err != nil || fresh.ID == id || fresh.Code == "" {
		t.Fatalf("new application id=%d err=%v", fresh.ID, err)
	}
	var retained, released bool
	if err := pool.QueryRow(ctx, `SELECT status='expired' AND bound_at IS NOT NULL AND member_openid='member',
		NOT EXISTS(SELECT FROM community_qq_group_bindings WHERE application_id=$1)
		FROM community_qq_group_applications WHERE id=$1`, id).Scan(&retained, &released); err != nil || !retained || !released {
		t.Fatalf("retained=%v released=%v err=%v", retained, released, err)
	}
}
