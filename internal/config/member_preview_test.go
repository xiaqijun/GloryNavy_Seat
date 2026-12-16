package config

import "testing"

func TestMemberPreviewAll(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://dev@localhost/test")
	t.Setenv("EVE_CLIENT_ID", "")
	t.Setenv("EVE_CLIENT_SECRET", "")
	t.Setenv("MEMBER_PREVIEW_ACCOUNTS", "aaaaaaaa-1111-1111-1111-111111111111")
	const other = "bbbbbbbb-2222-2222-2222-222222222222"
	for _, mode := range []string{"true", "false", ""} {
		t.Setenv("MEMBER_PREVIEW_ALL", mode)
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.MemberPreview(other) != (mode == "true") || cfg.MemberPreview("") {
			t.Fatalf("unexpected preview decision for %q", mode)
		}
	}
	t.Setenv("MEMBER_PREVIEW_ALL", "everyone")
	if _, err := Load(); err == nil {
		t.Fatal("invalid global preview setting accepted")
	}
}

func TestMemberPreviewAccounts(t *testing.T) {
	t.Setenv("MEMBER_PREVIEW_ALL", "false")
	t.Setenv("DATABASE_URL", "postgres://dev@localhost/test")
	t.Setenv("EVE_CLIENT_ID", "")
	t.Setenv("EVE_CLIENT_SECRET", "")
	const pilot = "aaaaaaaa-1111-1111-1111-111111111111"
	const other = "bbbbbbbb-2222-2222-2222-222222222222"
	t.Setenv("APPROVAL_INDEX_ACCOUNTS", other)
	for _, tt := range []struct {
		accounts string
		allowed  bool
	}{
		{"", false},
		{" , ", false},
		{" AAAAAAAA-1111-1111-1111-111111111111, " + pilot, true},
	} {
		t.Setenv("MEMBER_PREVIEW_ACCOUNTS", tt.accounts)
		cfg, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		if cfg.MemberPreview(pilot) != tt.allowed || cfg.MemberPreview(other) || cfg.MemberPreview("") {
			t.Fatal("unexpected preview decision")
		}
	}
	for _, invalid := range []string{"*", "admin", "123", pilot + ",invalid"} {
		t.Setenv("MEMBER_PREVIEW_ACCOUNTS", invalid)
		if _, err := Load(); err == nil {
			t.Fatal("invalid preview allowlist accepted")
		}
	}
}
