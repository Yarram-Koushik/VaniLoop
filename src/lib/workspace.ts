import type { NextRequest } from "next/server";

const WORKSPACE_RE = /^[a-zA-Z0-9_-]{3,40}$/;

export function resolveWorkspaceId(req: NextRequest): string {
  const header = req.headers.get("x-vaniloop-workspace")?.trim();
  if (header && WORKSPACE_RE.test(header)) {
    return header;
  }
  return "judge-sandbox";
}
