// Command conformance-server runs the Go implementation against the shared
// conformance suite.
//
//	go run ./cmd/conformance-server
//	bun run conformance --url http://localhost:4320/api/upload
//
// With a real bucket, for the cases about the stored object:
//
//	CONFORMANCE_STORAGE=http://minioadmin:minioadmin@127.0.0.1:9010/conformance go run ./cmd/conformance-server
//	bun run conformance --url http://localhost:4320/api/upload --storage http://minioadmin:minioadmin@127.0.0.1:9010/conformance
//
// It exposes exactly the route surface `conformance/README.md` requires, so a
// failure means the implementation disagrees with the protocol rather than
// that the two servers were configured differently.
package main

import (
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/abhay-ramesh/pushduck-go/pushduck"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "4320"
	}

	// Presigning is pure computation, so by default this needs no bucket and
	// no network. CONFORMANCE_STORAGE=http://KEY:SECRET@host:port/bucket backs
	// it with a real bucket, for the cases about the stored object.
	config := pushduck.Config{
		Bucket:          "conformance-bucket",
		Region:          "us-east-1",
		AccessKeyID:     "conformance-key",
		SecretAccessKey: "conformance-secret",
	}
	if raw := os.Getenv("CONFORMANCE_STORAGE"); raw != "" {
		storage, err := url.Parse(raw)
		if err != nil {
			log.Fatalf("CONFORMANCE_STORAGE: %v", err)
		}
		secret, _ := storage.User.Password()
		config = pushduck.Config{
			Bucket:          strings.Trim(storage.Path, "/"),
			Region:          "us-east-1",
			AccessKeyID:     storage.User.Username(),
			SecretAccessKey: secret,
			Endpoint:        storage.Scheme + "://" + storage.Host,
			ForcePathStyle:  true,
		}
	}

	requireAuth := func(r *http.Request, _ pushduck.FileMeta) (map[string]any, error) {
		if r.Header.Get("Authorization") != "Bearer conformance-token" {
			return nil, pushduck.NewError("UNAUTHORIZED", "Sign in to upload")
		}
		return map[string]any{"userId": "conformance-user"}, nil
	}

	// Authenticates and returns nothing — the shape that reveals whether an
	// implementation treats "no metadata" as "keep the client's".
	strictAuth := func(r *http.Request, _ pushduck.FileMeta) (map[string]any, error) {
		if r.Header.Get("Authorization") != "Bearer conformance-token" {
			return nil, pushduck.NewError("UNAUTHORIZED", "Sign in to upload")
		}
		return nil, nil
	}

	router := pushduck.NewRouter(config, pushduck.Routes{
		"imageUpload": pushduck.Image(pushduck.MaxSize("5MB"), pushduck.MaxFiles(10)),
		"fileUpload":  pushduck.File(pushduck.MaxSize("50MB")),
		"privateUpload": pushduck.File(
			pushduck.MaxSize("5MB"),
			pushduck.WithMetadata(requireAuth),
		),
		"strictUpload": pushduck.File(
			pushduck.MaxSize("5MB"),
			pushduck.WithMetadata(strictAuth),
		),
	})

	// `http.Handler` is the whole integration story: this works unchanged with
	// net/http, chi and gorilla, and behind `gin.WrapH` or `echo.WrapHandler`.
	http.Handle("/api/upload", router)

	fmt.Printf("Go conformance server on http://localhost:%s/api/upload\n", port)
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
