package approval

import (
	"context"
	"testing"
	"time"

	"glorynavy.local/seat/internal/platform/reviewqueue"
)

func TestInvalidateAccessAfterRoleChange(t *testing.T) {
	s := &Service{AccessCacheTTL: time.Hour}
	allowed := true
	read := func(context.Context, string) (reviewqueue.Access, error) {
		return reviewqueue.Access{Allowed: allowed}, nil
	}
	src := reviewqueue.Source{ID: "welfare", Access: read, ContextAccess: read, IndexAccess: read}
	check := func(want bool) {
		t.Helper()
		for _, u := range []string{"officer", "colleague"} {
			a, err := s.contextAccess(t.Context(), u, src)
			if err != nil || a.Allowed != want {
				t.Fatalf("context: %v %v", a, err)
			}
			for _, indexed := range []bool{true, false} {
				a, err = s.sourceAccess(t.Context(), u, src, indexed)
				if err != nil || a.Allowed != want {
					t.Fatalf("list indexed=%t: %v %v", indexed, a, err)
				}
			}
		}
	}
	check(true)
	allowed = false
	s.InvalidateAccess()
	check(false)
	allowed = true
	s.InvalidateAccess()
	check(true)
}

func TestInvalidationDuringScopeRead(t *testing.T) {
	s := &Service{AccessCacheTTL: time.Hour}
	calls := 0
	src := reviewqueue.Source{ID: "welfare", Access: func(context.Context, string) (reviewqueue.Access, error) {
		calls++
		if calls == 1 {
			s.InvalidateAccess()
			return reviewqueue.Access{Allowed: true}, nil
		}
		return reviewqueue.Access{Allowed: false}, nil
	}}
	for range 2 {
		a, err := s.sourceAccess(t.Context(), "officer", src, false)
		if err != nil || a.Allowed {
			t.Fatalf("stale scope: %v %v", a, err)
		}
	}
}
