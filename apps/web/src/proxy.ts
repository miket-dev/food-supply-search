import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

// Every page needs the shared password (todo-FS-6, D2), except the login page and static files.
export function proxy(request: NextRequest) {
  const config = authConfig();
  if ("error" in config) {
    // Never serve supplier data (contacts, personal data of ИП) without a password configured.
    return new NextResponse(`Access is not configured: ${config.error}. See .env.example.`, {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  const { pathname, search } = request.nextUrl;
  if (pathname === "/login") return NextResponse.next();
  if (verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value, config)) return NextResponse.next();

  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  else if (search) login.searchParams.set("next", `/${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
