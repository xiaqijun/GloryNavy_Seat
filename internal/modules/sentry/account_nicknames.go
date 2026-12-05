package sentry

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"time"

	"glorynavy.local/seat/internal/modules/sentry/internal/store"
)

const nicknameBatchSize = 200

type accountNickname struct {
	AccountID string `json:"account_id"`
	Nickname  string `json:"nickname"`
}

// RunAccountNicknameSync republishes current account nicknames, including those
// issued before display names were supported. It runs independently of charging.
func (s *Service) RunAccountNicknameSync(ctx context.Context, nicknames func(context.Context, []string) (map[string]string, error), logger *slog.Logger) {
	for ctx.Err() == nil {
		remote, err := s.connection.active(ctx)
		if err == nil && remote != nil {
			list := func(ctx context.Context, after string) ([]string, error) {
				return store.ListIssuedKeyAccounts(ctx, s.Pool, after, nicknameBatchSize)
			}
			err = syncAccountNicknames(ctx, list, nicknames, remote)
		}
		if err != nil && ctx.Err() == nil {
			logger.WarnContext(ctx, "Sentry account nickname sync failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Minute):
		}
	}
}

func syncAccountNicknames(ctx context.Context, list func(context.Context, string) ([]string, error), nicknames func(context.Context, []string) (map[string]string, error), remote *HTTPRemote) error {
	after := ""
	for {
		ids, err := list(ctx, after)
		if err != nil || len(ids) == 0 {
			return err
		}
		names, err := nicknames(ctx, ids)
		if err != nil {
			return err
		}
		accounts := make([]accountNickname, 0, len(ids))
		for _, id := range ids {
			accounts = append(accounts, accountNickname{AccountID: id, Nickname: names[id]})
		}
		if err := remote.putAccountNicknames(ctx, accounts); err != nil {
			return err
		}
		if len(ids) < nicknameBatchSize {
			return nil
		}
		after = ids[len(ids)-1]
	}
}

func (c *HTTPRemote) putAccountNicknames(ctx context.Context, accounts []accountNickname) error {
	body, err := json.Marshal(struct {
		Accounts []accountNickname `json:"accounts"`
	}{accounts})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, c.BaseURL+"/api/v1/integrations/seat/account-nicknames", bytes.NewReader(body))
	if err != nil {
		return err
	}
	setJSONHeaders(req, c.Token, "")
	resp, err := c.Client.Do(req)
	if err != nil {
		return ErrRemoteUnavailable
	}
	defer resp.Body.Close()
	var result struct {
		OK bool `json:"ok"`
	}
	if resp.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&result) != nil || !result.OK {
		return ErrRemoteUnavailable
	}
	return nil
}
