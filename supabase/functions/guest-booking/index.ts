// Бронь и отмена брони гостем (ТЗ 005-a). Без проверки JWT — гость без входа.
// POST { action: 'book', slug, wish_id, token, name?, anonymous? }
//   → { status: 'ok' | 'taken' | 'unavailable' | 'disabled' | 'gone' | 'name_required' }
// POST { action: 'cancel', wish_id, token } → { status: 'ok' | 'not_found' }
// Все проверки — в базе (guest_book / guest_cancel): доступ, бронирование, статус желания,
// одна активная бронь на желание (уникальный индекс), отмена только своим токеном.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)

  let body: Record<string, unknown>
  try {
    body = (await req.json()) ?? {}
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const action = String(body.action ?? '')
  const token = String(body.token ?? '')
  const wishId = String(body.wish_id ?? '')
  if (!TOKEN_RE.test(token) || !UUID_RE.test(wishId)) return json({ error: 'bad_request' }, 400)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (action === 'book') {
    const slug = String(body.slug ?? '')
    if (slug.length > 80 || !SLUG_RE.test(slug)) return json({ status: 'unavailable' })
    const { data, error } = await admin.rpc('guest_book', {
      p_slug: slug,
      p_wish_id: wishId,
      p_token: token,
      p_name: typeof body.name === 'string' ? body.name.slice(0, 200) : null,
      p_anonymous: body.anonymous === true,
    })
    if (error) {
      console.error('guest_book:', error)
      return json({ error: 'server' }, 500)
    }
    return json({ status: data })
  }

  if (action === 'cancel') {
    const { data, error } = await admin.rpc('guest_cancel', { p_wish_id: wishId, p_token: token })
    if (error) {
      console.error('guest_cancel:', error)
      return json({ error: 'server' }, 500)
    }
    return json({ status: data })
  }

  return json({ error: 'bad_request' }, 400)
})
