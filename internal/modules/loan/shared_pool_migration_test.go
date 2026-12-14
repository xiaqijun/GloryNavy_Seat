package loan

import (
	"context"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"glorynavy.local/seat/migrations"
)

func TestSharedPoolSeedRollbackProtectsContributions(t *testing.T) {
	pool := loanTestDatabase(t)
	ctx := context.Background()
	db := stdlib.OpenDB(*pool.Config().ConnConfig)
	defer db.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, db, migrations.Files)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.DownTo(ctx, 73); err != nil {
		t.Fatal(err)
	}
	var id int64
	if err := pool.QueryRow(ctx, `
		WITH actor AS (
			INSERT INTO identity_users DEFAULT VALUES RETURNING id
		), shared AS (
			INSERT INTO loan_pools(lender_kind, corporation_id, name, state, config, created_by, is_shared)
			SELECT 'corporation', 98000001, '全站统一贷款池', 'open', '{}', id, true FROM actor
			RETURNING id, created_by
		)
		INSERT INTO loan_contributions(pool_id, account_id, lender_kind, source_character_id, amount_minor)
		SELECT id, created_by, 'personal', 2112345678, 100 FROM shared RETURNING id`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err := provider.DownTo(ctx, 72); err == nil || !strings.Contains(err.Error(), "shared loan pool has financial records") {
		t.Fatalf("expected shared pool rollback guard, got %v", err)
	}
	var amount int64
	if err := pool.QueryRow(ctx, `
		SELECT c.amount_minor FROM loan_contributions c
		JOIN loan_pools p ON p.id = c.pool_id
		WHERE c.id = $1 AND p.is_shared`, id).Scan(&amount); err != nil || amount != 100 {
		t.Fatalf("contribution changed after refused rollback: amount=%d err=%v", amount, err)
	}
}
