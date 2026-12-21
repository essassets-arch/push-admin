import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/login', '/privacy', '/terms'];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/') {
    const hasSession =
      Boolean(request.cookies.get('ess_push_access')?.value) ||
      Boolean(request.cookies.get('ess_push_refresh')?.value);
    return NextResponse.redirect(new URL(hasSession ? '/overview' : '/login', request.url));
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const hasSessionCookie =
    Boolean(request.cookies.get('ess_push_access')?.value) ||
    Boolean(request.cookies.get('ess_push_refresh')?.value);

  if (!hasSessionCookie) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
