package pushduck

// Configuration and the route definition surface.
//
// The TypeScript package uses a fluent builder —
// `s3.image().maxFileSize("5MB").middleware(auth)` — because TypeScript's
// inference carries types through each link of the chain and the result is
// genuinely type-safe.
//
// Go has no equivalent, so copying that shape would produce something that
// looks like pushduck and feels like nothing else in a Go codebase. Routes are
// therefore plain structs with a functional-options constructor: the idiom a
// Go developer already reads without explanation. The protocol is identical;
// only the surface is native.

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Config holds provider credentials and defaults.
type Config struct {
	Bucket          string
	Region          string
	AccessKeyID     string
	SecretAccessKey string
	// SessionToken is set when credentials come from STS rather than a static
	// key pair: an ECS task role, EKS IRSA, or an OIDC AssumeRole.
	SessionToken string
	// Endpoint overrides the AWS host for S3-compatible providers (R2, MinIO,
	// Spaces). Empty means AWS.
	Endpoint string
	// ForcePathStyle puts the bucket in the path rather than the hostname,
	// which MinIO and R2 require.
	ForcePathStyle bool
	// UploadExpiry defaults to one hour when zero.
	UploadExpiry time.Duration

	// Now is injectable so signatures are reproducible in tests.
	Now func() time.Time
}

func (c *Config) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

func (c *Config) uploadExpiry() int {
	if c.UploadExpiry > 0 {
		return int(c.UploadExpiry.Seconds())
	}
	return 3600
}

// FileMeta is what a client says about a file before uploading it.
//
// Untrusted: the size and type are claims, which is why validation happens
// here and the provider enforces its own limits independently.
type FileMeta struct {
	Name string `json:"name"`
	Size int64  `json:"size"`
	Type string `json:"type"`
}

// MetadataHook authenticates a request and returns metadata for the upload.
//
// It runs on every request of an upload — presign, each multipart call, and
// completion — always with the file and client metadata presign received
// (ClientMetadata(r)), and PhaseOf(r) saying which request this is. Only the
// value returned at presign is kept: it is sealed into the upload's receipt
// and handed to OnComplete. Later runs exist to reject a caller who has lost
// access since.
//
// Returning an error rejects the whole request. Return an *Error to control
// the status; any other error becomes a 500 with its detail withheld.
type MetadataHook func(r *http.Request, file FileMeta) (map[string]any, error)

// StoragePathHook chooses where a file is stored: it returns a path
// *fragment*, such as `tenant-42/avatars/photo.jpg`.
//
// pushduck owns the result. A fragment that is empty, absolute, contains a
// `?`, `#`, `%`, a control or bidi character, an empty, `.` or `..` segment,
// or exceeds S3's 1024-byte limit is refused with CONFIG_INVALID; every
// remaining segment is sanitised exactly as a default key is, so non-Latin
// names survive and spaces do not.
//
// Returning an error rejects the whole request, as a MetadataHook's does.
type StoragePathHook func(r *http.Request, file FileMeta) (string, error)

// CompleteHook runs once an upload finishes and its object has been checked.
//
// This is where an application inserts the database row, attaches the file to
// a record, or grants access to it — which is why every field of Upload comes
// from the server's own record or from storage, and none from the completion
// request.
//
// Returning an error fails that file's completion; the others in the batch
// are unaffected.
type CompleteHook func(r *http.Request, upload Upload) error

// Upload is a finished upload, as OnComplete receives it.
type Upload struct {
	// ID is unique per upload and the same on every retry of its completion:
	// use it as an idempotency key, since a client may retry a completion
	// whose response it never received. Empty for uploads presigned before
	// receipts existed.
	ID string
	// Key is the object key presign chose.
	Key string
	// File is the file as stored: Name as declared, Size and Type as storage
	// reports them.
	File FileMeta
	// Object is the stored object. Use its Size for billing and quotas.
	Object ObjectInfo
	// Metadata is what the metadata hooks returned at presign — never the
	// client's claims, whatever the completion request contains.
	Metadata map[string]any
}

// Route is one named upload endpoint.
type Route struct {
	MaxSize    int64
	AllowTypes []string
	// MaxFiles limits one presign request. Zero means no limit.
	MaxFiles int
	Metadata []MetadataHook
	// StoragePath chooses object keys. Nil stores the sanitised filename with a
	// random id, so no upload replaces another. A path the hook returns is used
	// as it is: the same path twice is the same object, so return
	// `file.Name` to have a new `photo.jpg` replace the old one.
	StoragePath StoragePathHook
	OnComplete  CompleteHook
	// AllowUntokenedCompletion tolerates a completion that presents no token.
	//
	// Inverted deliberately so the zero value is the safe one. A completion
	// names its own key, so tolerating an absent token lets anyone who can
	// reach the endpoint assert that an arbitrary object was uploaded and fire
	// OnComplete for a key they never touched. Set this only while a
	// deployment still serves clients older than the token.
	AllowUntokenedCompletion bool
}

// RouteOption configures a Route.
type RouteOption func(*Route)

// MaxSize accepts the same human sizes as the TypeScript package: "5MB", "1.5GB".
func MaxSize(size string) RouteOption {
	return func(route *Route) {
		bytes, err := parseSize(size)
		if err != nil {
			// A malformed limit is a programming error at startup, and silently
			// accepting everything would be far worse than refusing to boot.
			panic(fmt.Sprintf("pushduck: invalid MaxSize %q: %v", size, err))
		}
		route.MaxSize = bytes
	}
}

// MaxFiles limits how many files one upload may contain. A larger batch fails
// as a whole with TOO_MANY_FILES.
func MaxFiles(count int) RouteOption {
	return func(route *Route) { route.MaxFiles = count }
}

// AllowTypes restricts the accepted MIME types. A trailing `/*` matches a
// whole family, as `image/*` does in an <input accept> attribute.
func AllowTypes(types ...string) RouteOption {
	return func(route *Route) { route.AllowTypes = types }
}

// WithMetadata appends to the metadata chain; each hook runs in order and may reject.
func WithMetadata(hooks ...MetadataHook) RouteOption {
	return func(route *Route) {
		route.Metadata = append(route.Metadata, hooks...)
	}
}

// WithStoragePath sets the hook that chooses each file's object key.
//
//	pushduck.WithStoragePath(func(r *http.Request, f pushduck.FileMeta) (string, error) {
//	    user, err := authenticate(r)
//	    if err != nil {
//	        return "", pushduck.NewError("UNAUTHORIZED", "Sign in to upload")
//	    }
//	    return user.ID + "/" + f.Name, nil
//	})
//
// It runs after the metadata hooks and validation, once per accepted file.
func WithStoragePath(hook StoragePathHook) RouteOption {
	return func(route *Route) { route.StoragePath = hook }
}

// OnComplete registers the completion hook.
func OnComplete(hook CompleteHook) RouteOption {
	return func(route *Route) { route.OnComplete = hook }
}

// AllowUntokenedCompletion accepts completions that carry no token.
//
// The opposite of the default, and a downgrade: use it only for a rolling
// deploy that still serves clients older than the token.
func AllowUntokenedCompletion() RouteOption {
	return func(route *Route) { route.AllowUntokenedCompletion = true }
}

// NewRoute builds a route from options.
func NewRoute(options ...RouteOption) Route {
	route := Route{}
	for _, option := range options {
		option(&route)
	}
	return route
}

// Image is shorthand for a route restricted to images.
func Image(options ...RouteOption) Route {
	return NewRoute(append([]RouteOption{AllowTypes("image/*")}, options...)...)
}

// File is a route with no type restriction.
func File(options ...RouteOption) Route {
	return NewRoute(options...)
}

// validate applies the route's constraints to a claimed file.
//
// Returns a rejection rather than failing the request because a constraint violation is a
// *per-file* outcome reported inside a 200, not a request failure — the rule
// most easily implemented backwards, and the one the conformance suite exists
// to pin down.
func (route Route) validate(file FileMeta) *Error {
	if route.MaxSize > 0 && file.Size > route.MaxSize {
		return NewError("FILE_TOO_LARGE", fmt.Sprintf(
			"File size %s exceeds maximum %s",
			formatSize(file.Size), formatSize(route.MaxSize),
		))
	}

	if len(route.AllowTypes) == 0 {
		return nil
	}

	for _, allowed := range route.AllowTypes {
		if strings.HasSuffix(allowed, "/*") {
			if strings.HasPrefix(file.Type, strings.TrimSuffix(allowed, "*")) {
				return nil
			}
			continue
		}
		if file.Type == allowed {
			return nil
		}
	}

	return NewError("FILE_TYPE_NOT_ALLOWED",
		fmt.Sprintf("File type %s is not allowed", file.Type))
}

var sizeUnits = []struct {
	suffix string
	factor int64
}{
	{"TB", 1 << 40}, {"GB", 1 << 30}, {"MB", 1 << 20}, {"KB", 1 << 10}, {"B", 1},
}

func parseSize(size string) (int64, error) {
	normalized := strings.ToUpper(strings.TrimSpace(size))

	for _, unit := range sizeUnits {
		if !strings.HasSuffix(normalized, unit.suffix) {
			continue
		}
		value := strings.TrimSpace(strings.TrimSuffix(normalized, unit.suffix))
		parsed, err := strconv.ParseFloat(value, 64)
		if err != nil {
			return 0, err
		}
		return int64(parsed * float64(unit.factor)), nil
	}

	return 0, errors.New("missing unit (expected B, KB, MB, GB or TB)")
}

// formatSize matches the TypeScript wording, so the same violation reads the
// same to a user regardless of which server answered.
func formatSize(bytes int64) string {
	switch {
	case bytes >= 1<<30:
		return fmt.Sprintf("%.1fGB", float64(bytes)/float64(1<<30))
	case bytes >= 1<<20:
		return fmt.Sprintf("%.1fMB", float64(bytes)/float64(1<<20))
	case bytes >= 1<<10:
		return fmt.Sprintf("%.1fKB", float64(bytes)/float64(1<<10))
	default:
		return fmt.Sprintf("%dB", bytes)
	}
}
