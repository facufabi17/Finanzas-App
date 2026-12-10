import { NextResponse, type NextRequest } from "next/server";
import {
  buildProtectedResourceMetadata,
  buildPublicCorsHeaders,
  getAppOrigin,
} from "@/lib/oauth/helpers";

// GET /.well-known/oauth-protected-resource/api/mcp (RFC 9728 con subpath del recurso)
export async function GET(request: NextRequest) {
  const origin = getAppOrigin(request);
  return NextResponse.json(buildProtectedResourceMetadata(origin), {
    headers: {
      ...buildPublicCorsHeaders("GET, OPTIONS"),
      "Cache-Control": "public, max-age=300",
    },
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: buildPublicCorsHeaders("GET, OPTIONS"),
  });
}
