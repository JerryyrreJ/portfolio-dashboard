import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config, proxy } from '@/proxy'

const origin = 'https://folio.example.test'
const auth = 'https://demo.supabase.test'
const key = 'sb-demo-auth-token'
const user = { id: 'synthetic-user', factors: [] }
const fetchAuth = vi.fn()

function request(cookie = '', method = 'GET') {
  return new NextRequest(origin + '/?next=https://elsewhere.test', {
    method, headers: { cookie },
  })
}

function session(expiresIn = 3600) {
  return {
    access_token: 'test-token',
    refresh_token: 'test-refresh',
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user,
  }
}

function cookieValue(expiresIn?: number) {
  return 'base64-' + Buffer.from(JSON.stringify(session(expiresIn))).toString('base64url')
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', auth)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'local-test-only')
  vi.stubGlobal('fetch', fetchAuth.mockReset())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Folio entry point', () => {
  it('matches the root only, not its destination or deep links', () => {
    const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url })
    expect(matches('/')).toBe(true)
    expect(matches('/?campaign=welcome')).toBe(true)
    for (const path of ['/app', '/stock/AAPL', '/login', '/settings', '/privacy', '/terms', '/api/auth/confirm']) {
      expect(matches(path)).toBe(false)
    }
  })

  it.each(['', 'NEXT_LOCALE=zh-CN', key + '-code-verifier=proof'])(
    'keeps the public page without an Auth request for %s', async (cookie) => {
      const response = await proxy(request(cookie))
      expect(response.headers.get('x-middleware-next')).toBe('1')
      expect(fetchAuth).not.toHaveBeenCalled()
    }
  )

  it('never forwards a POST body to the dashboard', async () => {
    expect((await proxy(request(key + '=' + cookieValue(), 'POST'))).status).toBe(200)
    expect(fetchAuth).not.toHaveBeenCalled()
  })

  it('redirects a verified, chunked session only to the same-origin dashboard', async () => {
    fetchAuth.mockResolvedValueOnce(Response.json(user))
    const value = cookieValue()
    const response = await proxy(request(key + '.0=' + value.slice(0, 64) + '; ' + key + '.1=' + value.slice(64)))
    expect(fetchAuth).toHaveBeenCalledTimes(1)
    expect(fetchAuth.mock.calls[0][0]).toBe(auth + '/auth/v1/user')
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(origin + '/app')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('does not trust rejected sessions or cookie-supplied MFA status', async () => {
    fetchAuth.mockResolvedValueOnce(Response.json({ message: 'revoked' }, { status: 401 }))
    expect((await proxy(request(key + '=' + cookieValue()))).headers.has('location')).toBe(false)
    fetchAuth.mockResolvedValueOnce(Response.json({ ...user, factors: [{ status: 'verified' }] }))
    expect((await proxy(request(key + '=' + cookieValue()))).headers.has('location')).toBe(false)
  })

  it('sends the new cookie to the dashboard after an expired token is refreshed', async () => {
    fetchAuth.mockResolvedValueOnce(Response.json({ ...session(), expires_in: 3600, refresh_token: 'rotated' }))
    fetchAuth.mockResolvedValueOnce(Response.json(user))
    const response = await proxy(request(key + '=' + cookieValue(-60)))
    expect(response.status).toBe(307)
    const cookie = response.cookies.get(key)
    expect(cookie?.path).toBe('/')
    expect(JSON.parse(Buffer.from(cookie!.value.slice(7), 'base64url').toString()).refresh_token).toBe('rotated')
  })
})
