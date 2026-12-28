/**
 * The parts of Fastify's `FastifyRequest` this adapter reads.
 *
 * Declared structurally rather than imported from `fastify` so that pushduck
 * carries no dependency on Fastify, for the same reason `pushduck/svelte`
 * declares the store contract itself. A real Fastify request satisfies it,
 * which `framework-conformance.test-d.ts` checks against Fastify's own types.
 */
export interface FastifyRequestLike {
  method: string;
  url: string;
  protocol?: string;
  headers: Record<string, string | string[] | undefined> & { host?: string };
  body?: unknown;
}

/** The parts of Fastify's `FastifyReply` this adapter writes. */
export interface FastifyReplyLike {
  readonly sent: boolean;
  status(code: number): FastifyReplyLike;
  header(name: string, value: string): unknown;
  send(payload?: unknown): unknown;
}

/**
 * Fastify Adapter for Universal Handlers
 *
 * Converts Web Standard Request/Response handlers to Fastify handler format.
 * Works with Fastify applications.
 */
export function toFastifyHandler(handlers: {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
}) {
  return async (
    request: FastifyRequestLike,
    reply: FastifyReplyLike,
  ): Promise<void> => {
    try {
      const method = request.method as "GET" | "POST";

      if (!method || !(method in handlers)) {
        reply.status(405).send({ error: "Method not allowed" });
        return;
      }

      // Convert Fastify Request to Web Request
      const webRequest = convertFastifyToWebRequest(request);

      // Call the universal handler
      const response = await handlers[method](webRequest);

      // Convert Web Response back to Fastify Reply
      await convertWebResponseToFastify(response, reply);
    } catch (error) {
      console.error("Fastify Handler Error:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Internal server error";

      if (!reply.sent) {
        reply.status(500).send({
          success: false,
          error: errorMessage,
        });
      }
    }
  };
}

/**
 * Convert Fastify Request to Web Request
 */
function convertFastifyToWebRequest(request: FastifyRequestLike): Request {
  // Build the full URL
  const protocol = request.protocol || "http";
  const host = request.headers.host || "localhost:3000";
  const url = `${protocol}://${host}${request.url}`;

  // Convert headers
  const headers = new Headers();
  Object.entries(request.headers).forEach(([key, value]) => {
    if (value) {
      // Handle array values (some headers can be arrays)
      const headerValue = Array.isArray(value) ? value.join(", ") : value;
      headers.set(key, headerValue);
    }
  });

  // Handle request body
  let body: string | undefined;
  if (
    request.method === "POST" ||
    request.method === "PUT" ||
    request.method === "PATCH"
  ) {
    // Fastify body is already parsed
    body =
      typeof request.body === "string"
        ? request.body
        : JSON.stringify(request.body);
  }

  return new Request(url, {
    method: request.method || "GET",
    headers,
    body,
  });
}

/**
 * Convert Web Response to Fastify Reply
 */
async function convertWebResponseToFastify(
  response: Response,
  reply: FastifyReplyLike,
): Promise<void> {
  // Set status code
  reply.status(response.status);

  // Set headers
  response.headers.forEach((value, key) => {
    reply.header(key, value);
  });

  // Handle response body
  const contentType = response.headers.get("content-type");

  if (contentType && contentType.includes("application/json")) {
    // JSON response
    const data = await response.json();
    reply.send(data);
  } else {
    // Text or other response
    const text = await response.text();
    reply.send(text);
  }
}

/**
 * Alternative Fastify adapter that returns route options
 * for use with Fastify's route registration
 */
export function toFastifyRouteHandler(handlers: {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
}) {
  const fastifyHandler = toFastifyHandler(handlers);

  return {
    method: ["GET", "POST"] as const,
    handler: fastifyHandler,
  };
}
