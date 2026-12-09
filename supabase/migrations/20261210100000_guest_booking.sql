-- ТЗ 005-a · Доступ по ссылке, гостевая страница и бронь (D-014…D-019, D-127, D-131, D-134, D-137).
-- 1) lists: видимость «по ссылке», постоянный slug, бронирование, режим имён, «Сюрприз».
-- 2) guests (в базе только sha256 токена) и bookings (одна активная бронь на желание — уникальный индекс).
-- 3) Функции для Edge Functions public-list и guest-booking (только service_role). Клиентам приложения
--    и анониму таблицы guests/bookings недоступны вовсе; гости ходят только через функции.

-- ─────────────────────────────────────────────────────────────
-- lists: настройки доступа и бронирования
-- ─────────────────────────────────────────────────────────────

alter table public.lists
  add column visibility text not null default 'private' check (visibility in ('private', 'link')),
  add column public_slug text unique check (public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column booking_enabled boolean not null default true,
  add column anonymity_mode text not null default 'choice'
    check (anonymity_mode in ('choice', 'open_only', 'anonymous_only')),
  add column surprise boolean not null default false;

-- редакторы меняют настройки (политика «lists: менять редакторам» уже ограничивает строки);
-- public_slug клиент не меняет — его ставит сервер один раз
grant update (visibility, booking_enabled, anonymity_mode, surprise) on public.lists to authenticated;

-- Транслит названия для адреса: «Новый год» → novyy-god (до 40 символов).
create function public.slug_translit(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(left(btrim(regexp_replace(
    translate(
      replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
        lower(coalesce(p, '')),
        'щ', 'shch'), 'ж', 'zh'), 'х', 'kh'), 'ц', 'ts'), 'ч', 'ch'), 'ш', 'sh'),
        'ю', 'yu'), 'я', 'ya'), 'ё', 'yo'), 'ъ', ''), 'ь', ''), 'й', 'y'),
      'абвгдезиклмнопрстуфыэ', 'abvgdeziklmnoprstufye'),
    '[^a-z0-9]+', '-', 'g'), '-'), 40), '-');
$$;

-- Новый свободный slug: транслит + «-» + 8 случайных символов [a-z0-9] (~41 бит).
-- Байты 6 и 8 uuid v4 не случайны (версия и вариант) — их пропускаем.
create function public.new_list_slug(p_title text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'abcdefghijklmnopqrstuvwxyz0123456789';
  base text := public.slug_translit(p_title);
  b bytea;
  tail text;
  s text;
  idx int[] := array[0, 1, 2, 3, 4, 5, 7, 9];
  k int;
begin
  if base = '' then
    base := 'wishlist';
  end if;
  loop
    b := uuid_send(gen_random_uuid());
    tail := '';
    foreach k in array idx loop
      tail := tail || substr(alphabet, (get_byte(b, k) % 36) + 1, 1);
    end loop;
    s := base || '-' || tail;
    exit when not exists (select 1 from public.lists where public_slug = s);
  end loop;
  return s;
end;
$$;

-- Включили доступ по ссылке впервые — slug создаётся сам; дальше не меняется (D-137).
create function public.lists_ensure_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.public_slug := coalesce(old.public_slug, new.public_slug);
  end if;
  if new.visibility = 'link' and new.public_slug is null then
    new.public_slug := public.new_list_slug(new.title);
  end if;
  return new;
end;
$$;

create trigger lists_ensure_slug before insert or update on public.lists
  for each row execute function public.lists_ensure_slug();

-- Slug для показа ссылки в настройках до сохранения (переключатель «Доступ по ссылке»).
-- Видимость не меняет. Только редактор живого списка.
create function public.ensure_list_slug(p_list_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.lists;
begin
  select * into l from public.lists where id = p_list_id for update;
  if l.id is null or l.deleted_at is not null or not public.is_list_editor(p_list_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if l.public_slug is null then
    update public.lists set public_slug = public.new_list_slug(l.title)
    where id = p_list_id
    returning public_slug into l.public_slug;
  end if;
  return l.public_slug;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Гости и брони
-- ─────────────────────────────────────────────────────────────

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  wish_id uuid not null references public.wishes (id) on delete cascade,
  list_id uuid not null references public.lists (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  booker_user_id uuid references auth.users (id) on delete set null, -- бронь участника, 005-b
  display_name text check (display_name is null or char_length(btrim(display_name)) between 1 and 60),
  is_anonymous boolean not null default false,
  status text not null default 'active' check (status in ('active', 'cancelled', 'fulfilled')),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  -- имя анонимного дарителя не храним вовсе
  check (not is_anonymous or display_name is null)
);

-- Одна активная бронь на желание — гарантирует база (D-134)
create unique index bookings_one_active_per_wish on public.bookings (wish_id) where status = 'active';
create index bookings_list_id_idx on public.bookings (list_id);
create index bookings_guest_id_idx on public.bookings (guest_id);

alter table public.guests enable row level security;
alter table public.bookings enable row level security;
-- политик нет: ни аноним, ни вошедший напрямую не читают и не меняют (чтение для владельца — 005-b)
revoke all on public.guests from anon, authenticated;
revoke all on public.bookings from anon, authenticated;

create function public.guest_token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Список, открытый гостям: доступ по ссылке включён и список не удалён.
create function public.public_list_by_slug(p_slug text)
returns public.lists
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.lists
  where public_slug = p_slug and visibility = 'link' and deleted_at is null;
$$;

-- ─────────────────────────────────────────────────────────────
-- Гостевая страница: данные по slug. Возвращает null, если список недоступен.
-- Пути фото (image_path, avatar_path) отдаются только Edge Function — она меняет их на подписанные ссылки.
-- Имена: открытая бронь — display_name; анонимная или список «Только анонимно» — без имени.
-- guest_id, хэши, участники — никогда. «Моя бронь» — только по токену вызывающего.
-- ─────────────────────────────────────────────────────────────

create function public.guest_page(p_slug text, p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.lists;
  g uuid;
begin
  select * into l from public.public_list_by_slug(p_slug);
  if l.id is null then
    return null;
  end if;
  if p_token is not null then
    select id into g from public.guests where token_hash = public.guest_token_hash(p_token);
  end if;

  return jsonb_build_object(
    'list', jsonb_build_object(
      'slug', l.public_slug,
      'title', l.title,
      'description', l.description,
      'event_date', l.event_date,
      'icon', l.icon,
      'color', l.color,
      'booking_enabled', l.booking_enabled,
      'anonymity_mode', l.anonymity_mode
    ),
    'owner', (
      select jsonb_build_object('name', p.display_name, 'avatar_url', p.avatar_url, 'avatar_path', p.avatar_path)
      from public.profiles p where p.id = l.created_by
    ),
    'wishes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'title', w.title,
        'price', w.price,
        'description', w.description,
        'source_url', w.source_url,
        'priority', li.priority,
        'image_path', w.image_path,
        'booking', case
          when not l.booking_enabled then null
          when b.id is not null then jsonb_build_object(
            'state', case when g is not null and b.guest_id = g then 'mine' else 'booked' end,
            'name', case
              when b.is_anonymous or l.anonymity_mode = 'anonymous_only' then null
              else b.display_name end,
            'anonymous', b.is_anonymous or l.anonymity_mode = 'anonymous_only'
          )
          -- «Забронировано» без брони (статус поставили иначе) — занято, без имени
          when w.status = 'booked' then jsonb_build_object('state', 'booked', 'name', null, 'anonymous', false)
          else jsonb_build_object('state', 'free', 'name', null, 'anonymous', false)
        end
      ) order by li.priority desc, li.added_at desc, li.id)
      from public.list_items li
      join public.wishes w on w.id = li.wish_id
      left join public.bookings b on b.wish_id = w.id and b.status = 'active'
      where li.list_id = l.id and li.deleted_at is null and w.status in ('active', 'booked')
    ), '[]'::jsonb),
    -- списки, где у этого гостя активные брони (для «личной ссылки»), последние сверху
    'my_lists', coalesce((
      select jsonb_agg(jsonb_build_object('slug', x.public_slug, 'title', x.title) order by x.last_at desc)
      from (
        select ml.public_slug, ml.title, max(mb.created_at) as last_at
        from public.bookings mb
        join public.lists ml on ml.id = mb.list_id
        where g is not null and mb.guest_id = g and mb.status = 'active'
          and ml.visibility = 'link' and ml.deleted_at is null and ml.public_slug is not null
        group by ml.id, ml.public_slug, ml.title
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- Личная ссылка /b/<токен>: список с последней бронью (сначала активные, потом любые), открытый гостям.
create function public.guest_latest_list(p_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select l.public_slug
  from public.guests g
  join public.bookings b on b.guest_id = g.id
  join public.lists l on l.id = b.list_id
  where g.token_hash = public.guest_token_hash(p_token)
    and l.visibility = 'link' and l.deleted_at is null and l.public_slug is not null
  order by (b.status = 'active') desc, b.created_at desc
  limit 1;
$$;

-- ─────────────────────────────────────────────────────────────
-- Бронь гостя. Статусы: ok | taken | unavailable | disabled | gone | name_required
-- ─────────────────────────────────────────────────────────────

create function public.guest_book(
  p_slug text,
  p_wish_id uuid,
  p_token text,
  p_name text,
  p_anonymous boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.lists;
  w public.wishes;
  v_anon boolean;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  g uuid;
begin
  select * into l from public.public_list_by_slug(p_slug);
  if l.id is null then
    return 'unavailable';
  end if;
  if not l.booking_enabled then
    return 'disabled';
  end if;

  v_anon := case l.anonymity_mode
    when 'anonymous_only' then true
    when 'open_only' then false
    else coalesce(p_anonymous, false)
  end;
  if v_anon then
    v_name := null;
  elsif v_name is null then
    return 'name_required';
  else
    v_name := left(v_name, 60);
  end if;

  -- желание в этом списке, не в корзине; блокировка строки — параллельная бронь подождёт и увидит «занято»
  select w0.* into w
  from public.list_items li
  join public.wishes w0 on w0.id = li.wish_id
  where li.list_id = l.id and li.wish_id = p_wish_id and li.deleted_at is null
  for update of w0;
  if w.id is null then
    return 'gone';
  end if;
  if w.status = 'booked' or exists (select 1 from public.bookings where wish_id = w.id and status = 'active') then
    return 'taken';
  end if;
  if w.status <> 'active' then
    return 'gone';
  end if;

  insert into public.guests as x (token_hash) values (public.guest_token_hash(p_token))
  on conflict (token_hash) do update set last_seen_at = now()
  returning x.id into g;

  begin
    insert into public.bookings (wish_id, list_id, guest_id, display_name, is_anonymous)
    values (w.id, l.id, g, v_name, v_anon);
  exception when unique_violation then
    return 'taken';
  end;

  update public.wishes set status = 'booked' where id = w.id;
  return 'ok';
end;
$$;

-- Отмена своей брони (по токену). Статусы: ok | not_found
create function public.guest_cancel(p_wish_id uuid, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings;
begin
  select bk.* into b
  from public.bookings bk
  join public.guests g on g.id = bk.guest_id
  where bk.wish_id = p_wish_id and bk.status = 'active'
    and g.token_hash = public.guest_token_hash(p_token)
  for update of bk;
  if b.id is null then
    return 'not_found';
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now() where id = b.id;
  update public.guests set last_seen_at = now() where id = b.guest_id;
  -- обратно в «В желаниях», только если статус всё ещё «Забронировано»
  update public.wishes set status = 'active' where id = p_wish_id and status = 'booked';
  return 'ok';
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Права на функции
-- ─────────────────────────────────────────────────────────────

revoke execute on function
  public.new_list_slug(text),
  public.lists_ensure_slug(),
  public.ensure_list_slug(uuid),
  public.public_list_by_slug(text),
  public.guest_page(text, text),
  public.guest_latest_list(text),
  public.guest_book(text, uuid, text, text, boolean),
  public.guest_cancel(uuid, text)
from public, anon, authenticated;

grant execute on function public.ensure_list_slug(uuid) to authenticated;

grant execute on function
  public.public_list_by_slug(text),
  public.guest_page(text, text),
  public.guest_latest_list(text),
  public.guest_book(text, uuid, text, text, boolean),
  public.guest_cancel(uuid, text)
to service_role;
