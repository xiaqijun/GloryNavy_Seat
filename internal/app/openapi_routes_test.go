package app

import (
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"glorynavy.local/seat/internal/testutil"
	"go.yaml.in/yaml/v3"
)

// Some routes only exist with a database. Use the full member test host's
// module list, but do not run the workers or send any HTTP requests.
func TestOpenAPIRouteParity(t *testing.T) {
	pool := testutil.Database(t)
	app, err := New(pool, slog.New(slog.NewTextHandler(io.Discard, nil)), "test", strings.Fields(stageModules), AuthConfig{})
	if err != nil {
		t.Fatal(err)
	}
	routes, ok := app.Handler.(chi.Routes)
	if !ok {
		t.Fatalf("cannot inspect registered routes on %T", app.Handler)
	}
	data, err := os.ReadFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var spec struct {
		Paths map[string]map[string]any `yaml:"paths"`
	}
	if err := yaml.Unmarshal(data, &spec); err != nil {
		t.Fatal(err)
	}
	documented := make(map[string]bool)
	for path, item := range spec.Paths {
		for method := range item {
			switch method {
			case "get", "put", "post", "delete", "options", "head", "patch", "trace":
				documented[strings.ToUpper(method)+" "+path] = true
			}
		}
	}
	t.Logf("checking %d documented operations on %d paths", len(documented), len(spec.Paths))
	err = chi.Walk(routes, func(method, path string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		key := method + " " + path
		if !documented[key] {
			t.Errorf("registered but missing from OpenAPI: %s", key)
		}
		delete(documented, key)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for key := range documented {
		t.Errorf("documented but not registered: %s", key)
	}
}
