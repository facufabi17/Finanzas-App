import { NextResponse, type NextRequest } from "next/server";
import {
  buildAuthorizationServerMetadata,
  buildPublicCorsHeaders,
  getAppOrigin,
} from "@/lib/oauth/helpers";

// GET /.well-known/oauth-authorization-server (RFC 8414)
export async function GET(request: NextRequest) {
  const origin = getAppOrigin(request);
  return NextResponse.json(buildAuthorizationServerMetadata(origin), {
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
