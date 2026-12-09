// Гостевая страница списка (ТЗ 005-a). Без проверки JWT — открывается без входа.
// POST { slug, token? } → данные страницы /w/<slug> или { status: 'unavailable' } (доступ выключен,
//   список удалён, адрес неверный — одинаково, без подробностей).
// POST { token } (без slug) → личная ссылка /b/<токен>: { status: 'personal', slug } — список с последней бронью,
//   или { status: 'invalid' }.
// Наружу — минимум: никаких id участников, email, путей к файлам — только подписанные ссылки на фото.
// «Моя бронь» — только по токену вызывающего; в базе хранится лишь sha256 токена.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// страница может долго быть открытой; при возвращении на вкладку данные перечитываются
const SIGN_SECONDS = 2 * 60 * 60
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

type Booking = { state: 'free' | 'booked' | 'mine'; name: string | null; anonymous: boolean }
type WishRow = {
  id: string
  title: string
  price: number | null
  description: string | null
  source_url: string | null
  priority: number
  image_path: string | null
  booking: Booking | null
}
type PageRow = {
  list: Record<string, unknown>
  owner: { name: string; avatar_url: string | null; avatar_path: string | null } | null
  wishes: WishRow[]
  my_lists: { slug: string; title: string }[]
}

async function photoKey(path: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path))
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)

  let slug = ''
  let token: string | null = null
  try {
    const body = await req.json()
    slug = String(body?.slug ?? '')
    const t = String(body?.token ?? '')
    token = TOKEN_RE.test(t) ? t : null
  } catch {
    return json({ error: 'bad_request' }, 400)
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // личная ссылка без адреса списка
  if (!slug) {
    if (!token) return json({ status: 'invalid' })
    const { data, error } = await admin.rpc('guest_latest_list', { p_token: token })
    if (error) {
      console.error('guest_latest_list:', error)
      return json({ error: 'server' }, 500)
    }
    return json(data ? { status: 'personal', slug: data } : { status: 'invalid' })
  }

  if (slug.length > 80 || !SLUG_RE.test(slug)) return json({ status: 'unavailable' })

  const { data, error } = await admin.rpc('guest_page', { p_slug: slug, p_token: token })
  if (error) {
    console.error('guest_page:', error)
    return json({ error: 'server' }, 500)
  }
  const page = data as PageRow | null
  if (!page) return json({ status: 'unavailable' })

  const paths = page.wishes.map((w) => w.image_path).filter((p): p is string => !!p)
  const urls = new Map<string, string>()
  if (paths.length > 0) {
    const signed = await admin.storage.from('wish-photos').createSignedUrls(paths, SIGN_SECONDS)
    for (const s of signed.data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl)
  }

  let ownerAvatar = page.owner?.avatar_url ?? null
  if (page.owner?.avatar_path) {
    const a = await admin.storage.from('avatars').createSignedUrl(page.owner.avatar_path, SIGN_SECONDS)
    if (a.data?.signedUrl) ownerAvatar = a.data.signedUrl
  }

  const wishes = await Promise.all(
    page.wishes.map(async (w) => ({
      id: w.id,
      title: w.title,
      price: w.price,
      description: w.description,
      source_url: w.source_url,
      priority: w.priority,
      photo: w.image_path ? (urls.get(w.image_path) ?? null) : null,
      // по ключу браузер понимает, что фото то же, и не перезагружает его при каждом обновлении
      photo_key: w.image_path ? await photoKey(w.image_path) : null,
      booking: w.booking,
    })),
  )

  return json({
    status: 'ok',
    list: page.list,
    owner: { name: page.owner?.name || 'Автор списка', avatar: ownerAvatar },
    wishes,
    my_lists: page.my_lists,
  })
})
