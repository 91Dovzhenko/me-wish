// Список «по ссылке» для вошедшего пользователя (ТЗ 005-c).
// Данные читаются функциями базы от имени пользователя (его JWT из заголовка Authorization проверяет база):
// чужой человек без записи «по ссылке» ничего не получит. Сервисный ключ нужен только, чтобы подписать фото
// и аватар владельца — у человека «по ссылке» нет прямого доступа к файлам (он не участник).
// POST { list_id } → экран списка 0.25: { status: 'ok', list, owner, wishes } | { status: 'closed', owner }
//                   | { status: 'member', list_id } | { status: 'gone' } (нет записи — убрал из моих или не открывал)
// POST { home: true } → { lists: [...] } — мои списки «по ссылке» для главной и бокового меню (0.24).
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// как у гостевой страницы: экран может долго быть открытым, при возвращении данные перечитываются
const SIGN_SECONDS = 2 * 60 * 60
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type WishRow = {
  id: string
  title: string
  price: number | null
  description: string | null
  source_url: string | null
  priority: number
  image_path: string | null
  booking: unknown
}
type PageRow =
  | {
      status: 'ok'
      list: Record<string, unknown>
      owner: { name: string | null; avatar_url: string | null; avatar_path: string | null } | null
      wishes: WishRow[]
    }
  | { status: 'closed'; owner: { name: string | null } | null }
  | { status: 'member'; list_id: string }
type HomeRow = {
  list_id: string
  slug: string
  title: string
  icon: string
  color: string
  cover_mode: string
  event_date: string | null
  owner_name: string
  active_count: number
  photos: string[]
}

// недействительный или просроченный JWT — PostgREST отвечает кодами PGRST3xx
const authFailed = (e: { code?: string }) => !!e.code?.startsWith('PGRST3')

async function photoKey(path: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path))
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)

  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401)

  let listId = ''
  let home = false
  try {
    const body = await req.json()
    listId = String(body?.list_id ?? '')
    home = body?.home === true
  } catch {
    return json({ error: 'bad_request' }, 400)
  }

  const url = Deno.env.get('SUPABASE_URL')!
  const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const sign = async (paths: string[]) => {
    const urls = new Map<string, string>()
    const uniq = [...new Set(paths)]
    if (uniq.length > 0) {
      const signed = await admin.storage.from('wish-photos').createSignedUrls(uniq, SIGN_SECONDS)
      for (const s of signed.data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl)
    }
    return urls
  }

  if (home) {
    const { data, error } = await user.rpc('my_link_lists')
    if (error) {
      console.error('my_link_lists:', error)
      return authFailed(error) ? json({ error: 'unauthorized' }, 401) : json({ error: 'server' }, 500)
    }
    const rows = (data ?? []) as HomeRow[]
    const urls = await sign(rows.flatMap((r) => r.photos ?? []))
    const lists = await Promise.all(
      rows.map(async (r) => ({
        id: r.list_id,
        slug: r.slug,
        title: r.title,
        icon: r.icon,
        color: r.color,
        cover_mode: r.cover_mode,
        event_date: r.event_date,
        owner_name: r.owner_name,
        active_count: r.active_count,
        photos: await Promise.all(
          (r.photos ?? []).map(async (p) => ({ url: urls.get(p) ?? null, key: await photoKey(p) })),
        ),
      })),
    )
    return json({ lists })
  }

  if (!UUID_RE.test(listId)) return json({ status: 'gone' })

  const { data, error } = await user.rpc('link_list_page', { p_list_id: listId })
  if (error) {
    console.error('link_list_page:', error)
    return authFailed(error) ? json({ error: 'unauthorized' }, 401) : json({ error: 'server' }, 500)
  }
  const page = data as PageRow | null
  if (!page) return json({ status: 'gone' })
  if (page.status === 'member') return json({ status: 'member', list_id: page.list_id })
  if (page.status === 'closed') return json({ status: 'closed', owner: { name: page.owner?.name || 'Автор списка' } })

  const urls = await sign(page.wishes.map((w) => w.image_path).filter((p): p is string => !!p))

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
      photo_key: w.image_path ? await photoKey(w.image_path) : null,
      booking: w.booking,
    })),
  )

  return json({
    status: 'ok',
    list: page.list,
    owner: { name: page.owner?.name || 'Автор списка', avatar: ownerAvatar },
    wishes,
  })
})
