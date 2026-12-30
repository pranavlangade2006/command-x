import { NextRequest, NextResponse } from "next/server";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const headers = new Headers(request.headers);
  headers.delete("x-cx-profile");
  if (["/", "/login", "/register"].includes(path)) {
    return NextResponse.next({ request: { headers } });
  }
  const login = new URL("/login", request.url);
  login.searchParams.set("next", path);
  const access = request.cookies.get("cx_access")?.value;
  if (!access) return NextResponse.redirect(login);

  try {
    const response = await fetch("http://127.0.0.1:5001/api/v1/auth/me", {
      headers: { Cookie: "cx_access=" + encodeURIComponent(access) },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return NextResponse.redirect(login);
    const { id, displayName, role } = await response.json();
    if (path.startsWith("/instructor") && !["ADMIN", "INSTRUCTOR"].includes(role)) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    headers.set("x-cx-profile", encodeURIComponent(JSON.stringify({ id, displayName, role })));
    const next = NextResponse.next({ request: { headers } });
    next.headers.set("Cache-Control", "private, no-store");
    return next;
  } catch {
    return NextResponse.redirect(login);
  }
}

export const config = {
  matcher: [
    "/", "/login", "/register",
    "/dashboard/:path*", "/training/:path*", "/team/:path*",
    "/instructor/:path*", "/aar/:path*",
  ],
};
