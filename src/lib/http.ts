import { NextResponse } from "next/server";
export function jsonError(message: string, status = 400) { return NextResponse.json({ error: message }, { status }); }
export function handleAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected error";
  if (message === "UNAUTHORIZED") return jsonError("Please sign in to continue.", 401);
  if (message === "FORBIDDEN") return jsonError("Administrator access required.", 403);
  return jsonError("The request could not be completed. Please try again.", 500);
}
export function centsToNumber(value: bigint | number | string) { return Number(value) / 100; }

export function sameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host).split(",")[0].trim().toLowerCase();
    return originHost === requestHost;
  } catch { return false; }
}
export function rejectCrossOrigin(request: Request) {
  return sameOriginRequest(request) ? null : jsonError("Cross-origin request rejected.", 403);
}
