import { createServerClient, type SetAllCookies } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getMfaAuthenticatedUser } from '@/lib/session-auth'

// Decide before rendering the landing page. Never add an auth round trip to
// /app (which verifies its own user), other public pages, or API requests.
export const config = { matcher: '/' }

export async function proxy(request: NextRequest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.next()
  }

  // Cookie presence is only a fast path for guests, never proof of sign-in.
  const hasSessionCookie = request.cookies.getAll().some(
    ({ name }) => /^sb-.+-auth-token(?:\.\d+)?$/.test(name)
  )
  if (!hasSessionCookie) return NextResponse.next()

  // A refresh can rotate or remove multiple cookie chunks. Carry them onto
  // whichever response we send, including the redirect to the dashboard.
  const updates: Parameters<SetAllCookies>[0] = []
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(changes) {
          for (const change of changes) {
            request.cookies.set(change.name, change.value)
            updates.push(change)
          }
        },
      },
    }
  )

  const user = await getMfaAuthenticatedUser(supabase).catch(() => null)
  const response = user
    ? NextResponse.redirect(new URL('/app', request.url))
    : NextResponse.next({ request })

  response.headers.set('Cache-Control', 'private, no-store')
  for (const { name, value, options } of updates) {
    response.cookies.set(name, value, options)
  }
  return response
}
