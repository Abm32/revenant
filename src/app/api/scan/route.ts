// POST /api/scan — streams a graveyard as newline-delimited JSON.
// Contract: see .kiro/specs/revenant-core/design.md (`src/app/api/scan/route.ts`)
// and Requirements 1.2, 1.3, 1.4, 1.6, 4.4, 10.1, 10.4 in
// .kiro/specs/revenant-core/requirements.md.
//
// This file is the thin HTTP edge: it reads the body, enforces the per-address
// rate limit, and turns `scanStream` into a streamed NDJSON Response. All scan
// logic lives in `scan-core.ts` so it can be tested without HTTP. Secrets stay
// server-side; nothing about the client address or any token is echoed back
// (Requirement 10.4).

import type { NextRequest } from "next/server";
import { RateLimiter } from "@/lib/rate-limit";
import { ScanInputError, scanStream } from "./scan-core";

// Node runtime: the scan uses global fetch and (later) the worker's child
// processes; it is not an edge function.
export const runtime = "nodejs";

/** One limiter per server instance, shared across requests (Requirement 10.1). */
const limiter = new RateLimiter();

/** Best-effort client address from proxy headers, falling back to a constant
 *  so a missing header throttles as a single shared bucket rather than
 *  bypassing the limit. */
function clientAddress(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function jsonError(message: string, status: number, extraHeaders: HeadersInit = {}): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

export async function POST(req: NextRequest): Promise<Response> {
  // Rate limit first (Requirement 10.1): a throttled caller does no work.
  const decision = limiter.check(clientAddress(req));
  if (!decision.allowed) {
    return jsonError("Too many scans. Please retry later.", 429, {
      "retry-after": String(decision.retryAfterSeconds),
    });
  }

  // Parse the request body.
  let input: unknown;
  try {
    const body = (await req.json()) as { input?: unknown };
    input = body.input;
  } catch {
    return jsonError("Request body must be JSON of the form { input: string }.", 400);
  }
  if (typeof input !== "string") {
    return jsonError('Expected a string "input" field.', 400);
  }

  // Resolving the input (which may fetch package.json from GitHub) can reject
  // with a ScanInputError before any stream begins. Start the generator and
  // pull its first value here so a validation failure becomes a clean non-200
  // response rather than a half-streamed body (Requirement 1.3).
  const stream = scanStream(input);
  let first: IteratorResult<import("@/lib/types").ScanLine>;
  try {
    first = await stream.next();
  } catch (err) {
    if (err instanceof ScanInputError) {
      return jsonError(err.message, err.status);
    }
    return jsonError("Scan failed to start.", 500);
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        if (!first.done) {
          controller.enqueue(encoder.encode(JSON.stringify(first.value) + "\n"));
        }
        for await (const line of stream) {
          controller.enqueue(encoder.encode(JSON.stringify(line) + "\n"));
        }
      } catch {
        // scanStream only throws before the first value; a late failure is a
        // backstop. Close the stream rather than crash the server.
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
