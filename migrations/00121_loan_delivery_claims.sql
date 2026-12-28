-- +goose Up
-- Keep contract_id globally unique, including across the two loan ledgers.
ALTER TABLE eve_delivery_claims
    DROP CONSTRAINT eve_delivery_claims_module_check,
    ADD CONSTRAINT eve_delivery_claims_module_check
        CHECK (module IN ('welfare', 'exchange', 'loan', 'loan_deposit'));

-- +goose Down
LOCK TABLE eve_delivery_claims IN ACCESS EXCLUSIVE MODE;
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM eve_delivery_claims WHERE module IN ('loan', 'loan_deposit')) THEN
        RAISE EXCEPTION 'Loan contract claims exist; keep migration 121 and use a compatible version';
    END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE eve_delivery_claims
    DROP CONSTRAINT eve_delivery_claims_module_check,
    ADD CONSTRAINT eve_delivery_claims_module_check
        CHECK (module IN ('welfare', 'exchange'));
