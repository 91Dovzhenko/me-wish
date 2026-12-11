-- ТЗ 005-c · Список по ссылке в приложении для вошедших (D-139, D-141, D-143, SPEC 7.8).
-- 1) list_link_followers — вошедший пользователь, открывший чужой список по ссылке /w/. Не участник:
--    видит то же, что гость (только активные желания), в «Участниках» не показывается.
-- 2) Функции для вошедших: follow_link_list (открыл ссылку), link_list_page (экран списка),
--    my_link_lists (главная и боковое меню), link_book / link_cancel (бронь от имени профиля).
-- 3) claim_guest_bookings — гостевые брони этого браузера после входа становятся бронями аккаунта.
-- Прямого доступа к lists, wishes, list_items, bookings человек «по ссылке» не получает: всё через функции,
-- фото и аватары подписывает Edge Function link-list.

create table public.list_link_followers (
  list_id uuid not null references public.lists (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (list_id, user_id)
);

create index list_link_followers_user_id_idx on public.list_link_followers (user_id);

alter table public.list_link_followers enable row level security;
revoke all on public.list_link_followers from anon, authenticated;
-- свои строки видит и удаляет («Убрать из моих») только сам; вставка — только через follow_link_list
grant select, delete on public.list_link_followers to authenticated;

create policy "list_link_followers: свои строки" on public.list_link_followers
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "list_link_followers: убрать своё" on public.list_link_followers
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ─────────────────────────────────────────────────────────────
-- Открыл ссылку /w/<slug> вошедшим. Статусы:
--   member — свой список или я участник (открыть обычный экран, запись не создаётся);
--   followed — записан как «по ссылке»; unavailable — доступ закрыт, список удалён или адрес неверный.
-- ─────────────────────────────────────────────────────────────

create function public.follow_link_list(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  l public.lists;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'unavailable');
  end if;
  select * into l from public.public_list_by_slug(p_slug);
  if l.id is null then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if public.is_list_member(l.id) then
    return jsonb_build_object('status', 'member', 'list_id', l.id);
  end if;
  insert into public.list_link_followers (list_id, user_id) values (l.id, v_uid)
  on conflict do nothing;
  return jsonb_build_object('status', 'followed', 'list_id', l.id);
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Экран списка «по ссылке» (0.25). Как guest_page, но «моя бронь» — по аккаунту (booker_user_id).
-- null — записи нет (не открывал по ссылке или убрал из моих);
-- status = closed — запись есть, но доступ закрыт или список удалён (0.25a, имя владельца для заголовка);
-- status = member — тем временем стал участником (открыть обычный экран).
-- Пути фото и аватара отдаются только Edge Function — она меняет их на подписанные ссылки.
-- ─────────────────────────────────────────────────────────────

create function public.link_list_page(p_list_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  l public.lists;
  v_owner jsonb;
begin
  if v_uid is null
     or not exists (select 1 from public.list_link_followers f where f.list_id = p_list_id and f.user_id = v_uid) then
    return null;
  end if;
  select * into l from public.lists where id = p_list_id;
  if l.id is null then
    return null;
  end if;
  select jsonb_build_object('name', p.display_name, 'avatar_url', p.avatar_url, 'avatar_path', p.avatar_path)
  into v_owner
  from public.profiles p where p.id = l.created_by;
  if public.is_list_member(l.id) then
    return jsonb_build_object('status', 'member', 'list_id', l.id);
  end if;
  if l.deleted_at is not null or l.visibility <> 'link' then
    return jsonb_build_object('status', 'closed', 'owner', jsonb_build_object('name', v_owner->>'name'));
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'list', jsonb_build_object(
      'id', l.id,
      'slug', l.public_slug,
      'title', l.title,
      'description', l.description,
      'event_date', l.event_date,
      'icon', l.icon,
      'color', l.color,
      'booking_enabled', l.booking_enabled,
      'anonymity_mode', l.anonymity_mode
    ),
    'owner', v_owner,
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
            'state', case when b.booker_user_id is not null and b.booker_user_id = v_uid then 'mine' else 'booked' end,
            'name', case
              when b.is_anonymous or l.anonymity_mode = 'anonymous_only' then null
              else b.display_name end,
            'anonymous', b.is_anonymous or l.anonymity_mode = 'anonymous_only'
          )
          when w.status = 'booked' then jsonb_build_object('state', 'booked', 'name', null, 'anonymous', false)
          else jsonb_build_object('state', 'free', 'name', null, 'anonymous', false)
        end
      ) order by li.priority desc, li.added_at desc, li.id)
      from public.list_items li
      join public.wishes w on w.id = li.wish_id
      left join public.bookings b on b.wish_id = w.id and b.status = 'active'
      where li.list_id = l.id and li.deleted_at is null and w.status in ('active', 'booked')
    ), '[]'::jsonb)
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Мои списки «по ссылке» для главной и бокового меню (0.24). Закрытые и удалённые не показываются
-- (запись остаётся — открыли доступ снова, список вернулся). Стал участником — список показывается как участника.
-- active_count — только активные (как видит гость); photos — до 4 фото активных желаний, новые первыми.
-- ─────────────────────────────────────────────────────────────

create function public.my_link_lists()
returns table (
  list_id uuid,
  slug text,
  title text,
  icon text,
  color text,
  cover_mode text,
  event_date date,
  owner_name text,
  active_count integer,
  photos text[],
  added_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id,
    l.public_slug,
    l.title,
    l.icon,
    l.color,
    l.cover_mode,
    l.event_date,
    coalesce(nullif(btrim(p.display_name), ''), 'Автор списка'),
    (
      select count(*)::integer
      from public.list_items li join public.wishes w on w.id = li.wish_id
      where li.list_id = l.id and li.deleted_at is null and w.status in ('active', 'booked')
    ),
    array(
      select w.image_path
      from public.list_items li join public.wishes w on w.id = li.wish_id
      where li.list_id = l.id and li.deleted_at is null and w.status in ('active', 'booked')
        and w.image_path is not null
      order by li.added_at desc, li.id
      limit 4
    ),
    f.added_at
  from public.list_link_followers f
  join public.lists l on l.id = f.list_id
  left join public.profiles p on p.id = l.created_by
  where f.user_id = (select auth.uid())
    and l.visibility = 'link' and l.deleted_at is null
    and not public.is_list_member(l.id)
  order by f.added_at;
$$;

-- ─────────────────────────────────────────────────────────────
-- Бронь «по ссылке» (0.27): от имени профиля, привязана к аккаунту, без гостя.
-- Статусы: ok | taken | disabled | gone | unavailable (доступ закрыт) | forbidden (нет записи «по ссылке»)
-- ─────────────────────────────────────────────────────────────

create function public.link_book(p_list_id uuid, p_wish_id uuid, p_anonymous boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  l public.lists;
  w public.wishes;
  v_anon boolean;
  v_name text;
begin
  if v_uid is null
     or not exists (select 1 from public.list_link_followers f where f.list_id = p_list_id and f.user_id = v_uid) then
    return 'forbidden';
  end if;
  select * into l from public.lists where id = p_list_id;
  if l.id is null or l.deleted_at is not null or l.visibility <> 'link' then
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
  if not v_anon then
    select left(coalesce(nullif(btrim(p.display_name), ''), 'Гость'), 60) into v_name
    from public.profiles p where p.id = v_uid;
    v_name := coalesce(v_name, 'Гость');
  end if;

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

  begin
    insert into public.bookings (wish_id, list_id, booker_user_id, display_name, is_anonymous)
    values (w.id, l.id, v_uid, v_name, v_anon);
  exception when unique_violation then
    return 'taken';
  end;

  update public.wishes set status = 'booked' where id = w.id;
  return 'ok';
end;
$$;

-- Отменить свою бронь (сделанную в аккаунте) по желанию. Статусы: ok | not_found
create function public.link_cancel(p_wish_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  b public.bookings;
begin
  if v_uid is null then
    return 'not_found';
  end if;
  select * into b from public.bookings
  where wish_id = p_wish_id and status = 'active' and booker_user_id = v_uid
  for update;
  if b.id is null then
    return 'not_found';
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now() where id = b.id;
  update public.wishes set status = 'active' where id = p_wish_id and status = 'booked';
  return 'ok';
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Перенос гостевых броней в аккаунт (D-141 п. 4): все активные брони гостя с этим токеном → мои;
-- их списки (кроме своих и тех, где я участник) — в «по ссылке». Имя и анонимность не меняются.
-- Возвращает, сколько броней перенесено (0 — нечего переносить, повторный вызов тоже 0).
-- ─────────────────────────────────────────────────────────────

create function public.claim_guest_bookings(p_token text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  g uuid;
  n integer;
begin
  if v_uid is null or p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return 0;
  end if;
  select id into g from public.guests where token_hash = public.guest_token_hash(p_token);
  if g is null then
    return 0;
  end if;

  with moved as (
    update public.bookings b
    set booker_user_id = v_uid, guest_id = null
    where b.guest_id = g and b.status = 'active'
    returning b.list_id
  ), followed as (
    insert into public.list_link_followers (list_id, user_id)
    select distinct m.list_id, v_uid
    from moved m
    where not exists (
      select 1 from public.list_members lm where lm.list_id = m.list_id and lm.user_id = v_uid
    )
    on conflict do nothing
    returning 1
  )
  select count(*)::integer into n from moved;

  update public.guests set last_seen_at = now() where id = g;
  return n;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Права на функции
-- ─────────────────────────────────────────────────────────────

revoke execute on function
  public.follow_link_list(text),
  public.link_list_page(uuid),
  public.my_link_lists(),
  public.link_book(uuid, uuid, boolean),
  public.link_cancel(uuid),
  public.claim_guest_bookings(text)
from public, anon;

grant execute on function
  public.follow_link_list(text),
  public.link_list_page(uuid),
  public.my_link_lists(),
  public.link_book(uuid, uuid, boolean),
  public.link_cancel(uuid),
  public.claim_guest_bookings(text)
to authenticated;
