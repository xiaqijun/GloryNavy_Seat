package app

import (
	"errors"
	"testing"

	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan"
)

func TestLoanContractSnapshotWiring(t *testing.T) {
	s := &loan.Service{}
	wireLoanContracts(s, &eve.ContractHTTP{})
	if s.Contracts == nil || s.FindCashTx == nil || s.ReadContractTx == nil {
		t.Fatal("missing deposit verification adapter")
	}
	raw := eve.DeliveryContract{
		ID: 111, OwnerKind: "character", OwnerID: 88, Title: "GNV-LOAN-DEPOSIT-17",
		Type: "item_exchange", Status: "finished", Reward: "1500", Price: "0", IssuerID: 88,
		AssigneeID: 44, AcceptorID: 44, ItemsReady: true, Items: []eve.DeliveryItem{}, Completed: "2026-12-27T14:20:10Z",
	}
	candidates, err := asLoanCandidates([]eve.DeliveryContract{raw}, nil)
	if err != nil || len(candidates) != 1 {
		t.Fatalf("candidates: %d, %v", len(candidates), err)
	}
	for _, c := range []loan.Contract{asLoanContract(raw), candidates[0]} {
		if c.ID != raw.ID || c.Title != raw.Title || c.AssigneeID != raw.AssigneeID || c.AcceptorID != raw.AcceptorID ||
			c.IssuerID != raw.IssuerID || c.OwnerID != raw.OwnerID || c.Reward != raw.Reward || c.Price != raw.Price ||
			c.Completed != raw.Completed || !c.ItemsReady || string(c.Items) != "[]" {
			t.Fatal("contract terms changed in adapter")
		}
	}
	incomplete := errors.New("incomplete")
	if rows, err := asLoanCandidates([]eve.DeliveryContract{raw}, incomplete); len(rows) != 0 || !errors.Is(err, incomplete) {
		t.Fatal("accepted partial results")
	}
}
