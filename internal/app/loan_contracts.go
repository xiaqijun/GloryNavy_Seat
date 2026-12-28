package app

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"
	"glorynavy.local/seat/internal/modules/eve"
	"glorynavy.local/seat/internal/modules/loan"
)

// Use the same terms for candidate discovery, explicit reads and the final
// locked snapshot. The title binds a deposit to its intended application.
func asLoanContract(c eve.DeliveryContract) loan.Contract {
	items, _ := json.Marshal(c.Items)
	return loan.Contract{
		ID: c.ID, Title: c.Title, OwnerKind: c.OwnerKind, OwnerID: c.OwnerID,
		Type: c.Type, Status: c.Status, Price: c.Price, Reward: c.Reward,
		IssuerID: c.IssuerID, AssigneeID: c.AssigneeID, AcceptorID: c.AcceptorID,
		ForCorporation: c.ForCorporation, IssuerCorporationID: c.IssuerCorporationID,
		Items: items, ItemsReady: c.ItemsReady, Completed: c.Completed,
	}
}

func asLoanCandidates(rows []eve.DeliveryContract, err error) ([]loan.Contract, error) {
	if err != nil {
		return nil, err
	}
	out := make([]loan.Contract, 0, len(rows))
	for _, c := range rows {
		out = append(out, asLoanContract(c))
	}
	return out, nil
}

func wireLoanContracts(s *loan.Service, contracts *eve.ContractHTTP) {
	s.Contracts = loan.ContractAdapter{
		ReadFunc: func(ctx context.Context, actor, kind string, owner, id int64) (loan.Contract, error) {
			c, err := contracts.ReadContract(ctx, actor, kind, owner, id)
			if err != nil {
				return loan.Contract{}, err
			}
			return asLoanContract(c), nil
		},
		FindCashFunc: func(ctx context.Context, actor string, since time.Time) ([]loan.Contract, error) {
			return asLoanCandidates(contracts.LoanCashContracts(ctx, actor, since))
		},
		ClaimFunc: eve.ClaimDeliveryTx,
	}
	s.FindCashTx = func(ctx context.Context, tx pgx.Tx, actor string, since time.Time) ([]loan.Contract, error) {
		return asLoanCandidates(contracts.LoanCashContractsTx(ctx, tx, actor, since))
	}
	s.ReadContractTx = func(ctx context.Context, tx pgx.Tx, actor, kind string, owner, id int64) (loan.Contract, error) {
		c, err := contracts.DeliveryContractTx(ctx, tx, actor, kind, owner, id)
		if err != nil {
			return loan.Contract{}, err
		}
		return asLoanContract(c), nil
	}
}
