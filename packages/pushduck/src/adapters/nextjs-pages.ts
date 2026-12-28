/**
 * The parts of Next's `NextApiRequest` this adapter reads.
 *
 * Declared structurally rather than imported from `next` so that pushduck
 * carries no dependency on Next, for the same reason `pushduck/svelte`
 * declares the store contract itself. A real `NextApiRequest` satisfies it,
 * which `framework-conformance.test-d.ts` checks against Next's own types.
 */
export interface NextApiRequestLike {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined> & { host?: string };
  body?: unknown;
}

/** The parts of Next's `NextApiResponse` this adapter writes. */
export interface NextApiResponseLike {
  readonly headersSent: boolean;
  status(code: number): NextApiResponseLike;
  setHeader(name: string, value: string): unknown;
  json(body: unknown): void;
  send(body: unknown): void;
}

/**
 * Next.js Pages Router Adapter for Universal Handlers
 *
 * Converts Web Standard Request/Response handlers to Pages Router format.
 * Uses the traditional req/res pattern with NextApiRequest/NextApiResponse.
 */
export function toNextJsPagesHandler(handlers: {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
}) {
  return async (
    req: NextApiRequestLike,
    res: NextApiResponseLike,
  ): Promise<void> => {
    try {
      const method = req.method as "GET" | "POST";

      if (!method || !(method in handlers)) {
        res.status(405).json({ error: "Method not allowed" });
        return;
      }

      // Convert NextApiRequest to Web Request
      const webRequest = convertNextApiRequestToWebRequest(req);

      // Call the universal handler
      const response = await handlers[method](webRequest);

      // Convert Web Response back to NextApiResponse
      await convertWebResponseToNextApiResponse(response, res);
    } catch (error) {
      console.error("Pages Router Handler Error:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Internal server error";

      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          error: errorMessage,
        });
      }
    }
  };
}

/**
 * Convert NextApiRequest to Web Request
 */
function convertNextApiRequestToWebRequest(req: NextApiRequestLike): Request {
  // Build the full URL
  const protocol = firstValue(req.headers["x-forwarded-proto"]) || "http";
  const host = req.headers.host || "localhost:3000";
  const url = `${protocol}://${host}${req.url}`;

  // Convert headers
  const headers = new Headers();
  Object.entries(req.headers).forEach(([key, value]) => {
    if (value) {
      // Handle array values (some headers can be arrays)
      const headerValue = Array.isArray(value) ? value.join(", ") : value;
      headers.set(key, headerValue);
    }
  });

  // Handle request body
  let body: string | undefined;
  if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    // For Pages Router, body is already parsed by Next.js
    body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  }

  return new Request(url, {
    method: req.method || "GET",
    headers,
    body,
  });
}

/**
 * Convert Web Response to NextApiResponse
 */
async function convertWebResponseToNextApiResponse(
  response: Response,
  res: NextApiResponseLike,
): Promise<void> {
  // Set status code
  res.status(response.status);

  // Set headers
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });

  // Handle response body
  const contentType = response.headers.get("content-type");

  /**
   * Matches the whole `+json` structured-syntax family, not just
   * `application/json`.
   *
   * Every error this library returns is `application/problem+json` (RFC 9457),
   * which `includes("application/json")` does not match — so every failure
   * response took the text path while every success took the JSON one. The
   * bytes a client received were the same, but the two paths are not
   * equivalent to anything inspecting the response server-side, and the
   * asymmetry was accidental rather than intended.
   */
  if (contentType && /\bjson\b/i.test(contentType)) {
    // JSON response
    const data = await response.json();
    res.json(data);
  } else {
    // Text or other response
    const text = await response.text();
    res.send(text);
  }
}

/**
 * The client-facing value of a header each proxy in a chain appends to:
 * `x-forwarded-proto: https,http` means the client used https.
 */
function firstValue(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  return value?.split(",")[0].trim();
}
