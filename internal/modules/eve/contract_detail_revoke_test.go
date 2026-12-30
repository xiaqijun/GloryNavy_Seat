package eve

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"glorynavy.local/seat/internal/modules/eve/internal/store"
)

func TestContractDetailRevokesInPublicationTransaction(t *testing.T) {
	s, ch := contractFixture(t)
	ctx := context.Background()
	setContractCorporation(t, s, ch, 10)
	target := contractTarget(t, s, ch.ID, "character_contracts")
	contractTransport(t, s, func(*http.Request) *http.Response {
		return contractListResponse([]json.RawMessage{contractJSON(1, "item_exchange")}, "1")
	})
	if err := s.work(ctx, syncArgs{target.ID, target.Generation}, target.ActiveJobID.Int64, target.Resource); err != nil {
		t.Fatal(err)
	}
	// Simulate an unreadable sealed grant. At the first commit that exposes
	// the blocked detail, the same grant must already have been invalidated.
	if _, err := s.pool.Exec(ctx, `UPDATE eve_credentials SET sealed='invalid' WHERE character_id=123;
		CREATE FUNCTION assert_detail_revoked() RETURNS trigger AS $$
		BEGIN
			IF EXISTS (SELECT 1 FROM eve_credentials WHERE character_id=NEW.source_character_id
				AND (state <> 'reauthorize' OR grant_generation = NEW.generation)) THEN
				RAISE EXCEPTION 'detail committed before credential revocation';
			END IF;
			RETURN NULL;
		END;
		$$ LANGUAGE plpgsql;
		CREATE CONSTRAINT TRIGGER detail_revoked AFTER UPDATE ON eve_contract_details
			DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.reason='reauthorize')
			EXECUTE FUNCTION assert_detail_revoked()`); err != nil {
		t.Fatal(err)
	}
	args := contractDetailArgs{"character", ch.ID, 1, "items", ch.ID, target.Generation}
	if err := s.workContractDetail(ctx, args, 1); err != nil {
		t.Fatal(err)
	}
	q := store.New(s.pool)
	credential, err := q.GetCredential(ctx, ch.ID)
	if err != nil || credential.State != "reauthorize" || len(credential.Sealed) != 0 || credential.GrantGeneration <= target.Generation {
		t.Fatal("grant was not revoked", err)
	}
	facts, err := s.auth.Get(ctx, ch.ID)
	if err != nil || facts.CorporationID != 0 {
		t.Fatal("revocation left role facts available", err)
	}
	if row := contractTarget(t, s, ch.ID, target.Resource); row.State != "blocked" || row.Reason != "reauthorize" {
		t.Fatal("contract target was not blocked")
	}
	if err = s.auth.Save(ctx, ch); err != nil {
		t.Fatal(err)
	}
	if err = s.workContractDetail(ctx, args, 2); err != nil {
		t.Fatal(err)
	}
	fresh, err := q.GetCredential(ctx, ch.ID)
	if err != nil || fresh.State == "reauthorize" || len(fresh.Sealed) == 0 || fresh.GrantGeneration <= credential.GrantGeneration {
		t.Fatal("old detail job affected a later grant", err)
	}
}
