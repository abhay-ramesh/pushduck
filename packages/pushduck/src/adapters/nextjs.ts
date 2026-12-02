/**
 * Next.js Adapter for Universal Handlers
 *
 * Converts Web Standard Request/Response handlers to Next.js compatible format.
 * Works with both App Router and Pages Router.
 */
export function toNextJsHandler(handlers: {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
}) {
  return {
    // Typed as the Web `Request` rather than imported `NextRequest`: a
    // NextRequest is a Request, so Next accepts this signature, and pushduck
    // needs no dependency on Next to declare it.
    GET: async (req: Request) => {
      const response = await handlers.GET(req);
      return response; // Response is compatible with NextResponse
    },
    POST: async (req: Request) => {
      const response = await handlers.POST(req);
      return response; // Response is compatible with NextResponse
    },
  };
}
