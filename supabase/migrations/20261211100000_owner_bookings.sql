-- ТЗ 005-b · Брони глазами владельца и участников (D-129, D-131…D-133, SPEC 5.6, 7.2, 7.6).
-- 1) list_bookings() — брони моих списков с маскировкой имени на сервере (имя при «Сюрпризе» редактору не уходит).
-- 2) member_book / member_cancel — бронь участника в приложении (привязка к аккаунту, без токена).
-- 3) unbook — редактор снимает любую бронь.
-- 4) Правила забронированного желания — триггерами: в корзину / «Куплено» → бронь снята, «Подарили» → закрыта;
--    статус «Забронировано» — только при активной брони.
-- Таблицы guests и bookings по-прежнему закрыты для anon и authenticated: только функции.

-- ─────────────────────────────────────────────────────────────
-- Чтение броней участником
-- ─────────────────────────────────────────────────────────────

-- Активные брони желаний в живых списках, где я участник (по одной строке на появление в списке).
-- Имя (SPEC 7.6, D-131):
--   анонимная бронь или список «Только анонимно» — без имени, anonymous = true, для всех;
--   «Сюрприз» включён и я редактор — hidden = true, ни имени, ни признака анонимности (кроме своей брони);
--   иначе — имя открытой брони.
-- Наружу не уходят: guest_id, booker_user_id, хэши. mine — бронь сделана мной в приложении.
create function public.list_bookings()
returns table (
  item_id uuid,
  wish_id uuid,
  mine boolean,
  name text,
  anonymous boolean,
  hidden boolean,
  booked_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    x.item_id,
    x.wish_id,
    x.mine,
    case when x.hidden or x.anon then null else x.display_name end,
    x.anon and not x.hidden,
    x.hidden,
    x.created_at
  from (
    select
      li.id as item_id,
      li.wish_id,
      b.booker_user_id is not null and b.booker_user_id = (select auth.uid()) as mine,
      b.display_name,
      b.is_anonymous or l.anonymity_mode = 'anonymous_only' as anon,
      m.role = 'editor' and l.surprise
        and not (b.booker_user_id is not null and b.booker_user_id = (select auth.uid())) as hidden,
      b.created_at
    from public.list_members m
    join public.lists l on l.id = m.list_id and l.deleted_at is null
    join public.list_items li on li.list_id = l.id and li.deleted_at is null
    join public.bookings b on b.wish_id = li.wish_id and b.status = 'active'
    where m.user_id = (select auth.uid())
  ) x;
$$;

-- ─────────────────────────────────────────────────────────────
-- Бронь участника. Статусы: ok | taken | disabled | gone | forbidden
-- ─────────────────────────────────────────────────────────────

create function public.member_book(p_item_id uuid, p_anonymous boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  li public.list_items;
  l public.lists;
  w public.wishes;
  v_anon boolean;
  v_name text;
begin
  if v_uid is null then
    return 'forbidden';
  end if;
  select * into li from public.list_items where id = p_item_id;
  if li.id is null or not public.is_list_member(li.list_id) then
    return 'forbidden';
  end if;
  select * into l from public.lists where id = li.list_id;
  if l.deleted_at is not null or li.deleted_at is not null then
    return 'gone';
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
    select left(coalesce(nullif(btrim(p.display_name), ''), 'Участник'), 60) into v_name
    from public.profiles p where p.id = v_uid;
    v_name := coalesce(v_name, 'Участник');
  end if;

  -- блокировка строки желания — параллельная бронь (гостя или участника) подождёт и увидит «занято»
  select * into w from public.wishes where id = li.wish_id for update;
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

-- Отменить свою бронь (сделанную в приложении). Статусы: ok | not_found
create function public.member_cancel(p_item_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  li public.list_items;
  b public.bookings;
begin
  select * into li from public.list_items where id = p_item_id;
  if v_uid is null or li.id is null or not public.is_list_member(li.list_id) then
    return 'not_found';
  end if;
  select * into b from public.bookings
  where wish_id = li.wish_id and status = 'active' and booker_user_id = v_uid
  for update;
  if b.id is null then
    return 'not_found';
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now() where id = b.id;
  update public.wishes set status = 'active' where id = li.wish_id and status = 'booked';
  return 'ok';
end;
$$;

-- «Снять бронь» (D-132): редактор списка снимает любую активную бронь желания. Статусы: ok | not_found | forbidden
create function public.unbook(p_item_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  li public.list_items;
  n integer;
begin
  select * into li from public.list_items where id = p_item_id;
  if li.id is null or not public.is_list_editor(li.list_id) or not public.is_list_alive(li.list_id) then
    return 'forbidden';
  end if;
  perform 1 from public.wishes where id = li.wish_id for update;
  update public.bookings set status = 'cancelled', cancelled_at = now()
  where wish_id = li.wish_id and status = 'active';
  get diagnostics n = row_count;
  update public.wishes set status = 'active' where id = li.wish_id and status = 'booked';
  if n = 0 and not found then
    return 'not_found';
  end if;
  return 'ok';
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Правила забронированного желания (D-133, SPEC 5.6)
-- ─────────────────────────────────────────────────────────────

-- «Забронировано» ставится только вместе с активной бронью (guest_book, member_book); вручную — нельзя.
create function public.wishes_check_booked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'booked' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'booked' then
      return new;
    end if;
  end if;
  if not exists (select 1 from public.bookings b where b.wish_id = new.id and b.status = 'active') then
    raise exception 'booked_without_booking' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger wishes_check_booked before insert or update of status on public.wishes
  for each row execute function public.wishes_check_booked();

-- Смена статуса: «Куплено» — бронь снята; «Подарили» — бронь закрыта (исполнена);
-- вернули в «В желаниях» из «Забронировано» (не через отмену брони) — бронь снята.
create function public.wishes_close_booking()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = old.status then
    return null;
  end if;
  if new.status = 'gifted' then
    update public.bookings set status = 'fulfilled'
    where wish_id = new.id and status = 'active';
  elsif new.status in ('purchased', 'active') then
    update public.bookings set status = 'cancelled', cancelled_at = now()
    where wish_id = new.id and status = 'active';
  end if;
  return null;
end;
$$;

create trigger wishes_close_booking after update of status on public.wishes
  for each row execute function public.wishes_close_booking();

-- Желание ушло в корзину (и больше нигде не лежит) — бронь снята, желание свободно.
-- После восстановления из корзины оно так и остаётся свободным.
create function public.list_items_trash_booking()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null
     and not exists (
       select 1 from public.list_items x
       where x.wish_id = new.wish_id and x.id <> new.id and x.deleted_at is null
     ) then
    update public.bookings set status = 'cancelled', cancelled_at = now()
    where wish_id = new.wish_id and status = 'active';
    update public.wishes set status = 'active' where id = new.wish_id and status = 'booked';
  end if;
  return null;
end;
$$;

create trigger list_items_trash_booking after update of deleted_at on public.list_items
  for each row execute function public.list_items_trash_booking();

-- ─────────────────────────────────────────────────────────────
-- Права на функции
-- ─────────────────────────────────────────────────────────────

revoke execute on function
  public.list_bookings(),
  public.member_book(uuid, boolean),
  public.member_cancel(uuid),
  public.unbook(uuid),
  public.wishes_check_booked(),
  public.wishes_close_booking(),
  public.list_items_trash_booking()
from public, anon, authenticated;

grant execute on function
  public.list_bookings(),
  public.member_book(uuid, boolean),
  public.member_cancel(uuid),
  public.unbook(uuid)
to authenticated;
