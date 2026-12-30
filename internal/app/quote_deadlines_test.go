package app

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"glorynavy.local/seat/internal/httpapi"
	"glorynavy.local/seat/internal/module"
	"glorynavy.local/seat/internal/modules/courier"
	"glorynavy.local/seat/internal/modules/lp"
	"glorynavy.local/seat/internal/modules/market"
)

type deadlineRecorder struct {
	*httptest.ResponseRecorder
	deadline time.Time
}

func (w *deadlineRecorder) SetWriteDeadline(deadline time.Time) error {
	w.deadline = deadline
	return nil
}

func TestQuoteWriteDeadlinesThroughHost(t *testing.T) {
	// Register the real route declarations. Invalid bodies and queries
	// exercise the writer chain without any database or network calls.
	var courierHandler courier.Handler
	var marketHandler market.Handler
	var lpHandler lp.Handler
	definitions := []module.Definition{
		withQuoteDeadlines(courierHandler.Module()), withQuoteDeadlines(marketHandler.Module()), withQuoteDeadlines(lpHandler.Module()),
	}
	for _, id := range []string{"identity", "access", "eve"} {
		definitions = append(definitions, module.Definition{Manifest: module.Manifest{ID: id, Version: "0.1.0", APIVersion: 1}})
	}
	registry, err := module.New(definitions, []string{"identity", "access", "eve", "courier", "market", "lp"},
		func(_ string, next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("X-Test-Deny") != "" {
					w.WriteHeader(http.StatusForbidden)
					return
				}
				next.ServeHTTP(w, r)
			})
		})
	if err != nil {
		t.Fatal(err)
	}
	router := httpapi.New(slog.New(slog.DiscardHandler), registry, http.NotFoundHandler())
	for _, tc := range []struct {
		method, path string
		budget       time.Duration
	}{
		{"POST", "/api/v1/courier/appraisal", 28 * time.Second},
		{"POST", "/api/v1/market/estimate", 25 * time.Second},
		{"POST", "/api/v1/market/estimate-contract", 25 * time.Second},
		{"GET", "/api/v1/lp/offers", 20 * time.Second},
		{"GET", "/api/v1/lp/prices", 25 * time.Second},
		{"POST", "/api/v1/market/settings", 0},
	} {
		t.Run(tc.path, func(t *testing.T) {
			start := time.Now()
			original := start.Add(15 * time.Second)
			w := &deadlineRecorder{ResponseRecorder: httptest.NewRecorder(), deadline: original}
			router.ServeHTTP(w, httptest.NewRequest(tc.method, tc.path, nil))
			if w.Code != http.StatusBadRequest {
				t.Fatalf("status = %d", w.Code)
			}
			if tc.budget == 0 {
				if !w.deadline.Equal(original) {
					t.Fatal("ordinary request write deadline changed")
				}
				return
			}
			if !w.deadline.After(start.Add(tc.budget)) || w.deadline.After(time.Now().Add(30*time.Second)) {
				t.Fatalf("write deadline %v does not cover %v within the proxy budget", w.deadline.Sub(start), tc.budget)
			}
		})
	}
	t.Run("shorter caller deadline", func(t *testing.T) {
		earlier := time.Now().Add(time.Second)
		ctx, cancel := context.WithDeadline(context.Background(), earlier)
		defer cancel()
		w := &deadlineRecorder{ResponseRecorder: httptest.NewRecorder()}
		router.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/lp/offers", nil).WithContext(ctx))
		if !w.deadline.Equal(earlier) {
			t.Fatal("shorter caller deadline was lost")
		}
	})
	t.Run("unauthorized", func(t *testing.T) {
		req := httptest.NewRequest("POST", "/api/v1/courier/appraisal", nil)
		req.Header.Set("X-Test-Deny", "1")
		w := &deadlineRecorder{ResponseRecorder: httptest.NewRecorder()}
		router.ServeHTTP(w, req)
		if w.Code != http.StatusForbidden || !w.deadline.IsZero() {
			t.Fatal("request reached deadline override before authorization")
		}
	})
}
