import { ZodError, z } from "zod";
import { ApiError } from "./errors";
import { logger } from "./logger";
import { requireAuthContext, verifyCsrf, type AuthContext } from "./auth";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Authenticates an API request and enforces CSRF for unsafe methods.
 * Every protected route uses this; there is no fallback to frontend filtering.
 */
export async function requireApiContext(request: Request): Promise<AuthContext> {
  const ctx = await requireAuthContext(request);
  if (!SAFE_METHODS.has(request.method)) {
    await verifyCsrf(request, ctx.csrfHash);
  }
  return ctx;
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const allowed = new URL(process.env.APP_URL ?? "http://localhost:3000").origin;
  try {
    if (new URL(origin).origin !== allowed) {
      throw new ApiError(403, "FORBIDDEN", "Cross-origin request rejected");
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(403, "FORBIDDEN", "Invalid origin");
  }
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function jsonOk<T>(data: T, init?: ResponseInit): Response {
  return Response.json({ data }, { status: 200, ...init });
}

export function jsonCreated<T>(data: T): Response {
  return Response.json({ data }, { status: 201 });
}

export function jsonAccepted<T>(data: T): Response {
  return Response.json({ data }, { status: 202 });
}

export function jsonNoContent(): Response {
  return new Response(null, { status: 204 });
}

/**
 * Central error boundary for every route handler. Never leaks stack traces or
 * Prisma error internals to the client.
 */
/** Route context Next.js passes as the second handler argument. */
export type RouteContext = {
  params: Promise<Record<string, string | string[] | undefined>>;
};

export function apiRoute<C = RouteContext>(
  handler: (request: Request, context: C) => Promise<Response>,
): (request: Request, context: C) => Promise<Response> {
  return async (request: Request, context: C) => {
    const started = Date.now();
    try {
      const response = await handler(request, context);
      logger.debug("api_request", {
        method: request.method,
        path: new URL(request.url).pathname,
        status: response.status,
        durationMs: Date.now() - started,
      });
      return withNoStore(response);
    } catch (error) {
      if (error instanceof ApiError) {
        logger.warn("api_error", {
          method: request.method,
          path: new URL(request.url).pathname,
          status: error.status,
          code: error.code,
          message: error.message,
        });
        return withNoStore(
          Response.json(
            { error: { code: error.code, message: error.message, details: error.details } },
            { status: error.status },
          ),
        );
      }
      if (error instanceof ZodError) {
        return withNoStore(
          Response.json(
            {
              error: {
                code: "VALIDATION_ERROR",
                message: "Invalid input",
                details: error.issues.map((issue) => ({
                  path: issue.path.join("."),
                  message: issue.message,
                })),
              },
            },
            { status: 422 },
          ),
        );
      }
      if (error instanceof SyntaxError) {
        return withNoStore(
          Response.json(
            { error: { code: "BAD_REQUEST", message: "Malformed JSON body" } },
            { status: 400 },
          ),
        );
      }
      logger.error("api_unhandled_error", {
        method: request.method,
        path: new URL(request.url).pathname,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });
      return withNoStore(
        Response.json(
          { error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
          { status: 500 },
        ),
      );
    }
  };
}

function withNoStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function parseJsonBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "Request body must be valid JSON");
  }
  return schema.parse(body);
}

export function parseQuery<T extends z.ZodTypeAny>(request: Request, schema: T): z.infer<T> {
  const url = new URL(request.url);
  const object: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    object[key] = value;
  });
  return schema.parse(object);
}

export function paginationMeta(total: number, page: number, pageSize: number) {
  return { total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}
