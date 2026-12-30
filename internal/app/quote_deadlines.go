package app

import (
	"net/http"
	"time"

	"glorynavy.local/seat/internal/module"
)

// The server's ordinary 15s write deadline includes handler execution.
// Only these authenticated lookups can spend 20–28s on upstream requests.
// Wrap their handlers before registration so the host authorizer runs first.
func withQuoteDeadlines(def module.Definition) module.Definition {
	for i, route := range def.Routes {
		switch route.Method + " " + def.Manifest.ID + route.Path {
		case "POST courier/appraisal", "POST market/estimate", "POST market/estimate-contract",
			"GET lp/offers", "GET lp/prices":
			def.Routes[i].Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				deadline := time.Now().Add(30 * time.Second)
				if earlier, ok := r.Context().Deadline(); ok && earlier.Before(deadline) {
					deadline = earlier
				}
				// Unsupported writers retain their existing server deadline.
				_ = http.NewResponseController(w).SetWriteDeadline(deadline)
				route.Handler.ServeHTTP(w, r)
			})
		}
	}
	return def
}
