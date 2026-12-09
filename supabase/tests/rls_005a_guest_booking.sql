-- Доступ по ссылке, гостевая страница и бронь (ТЗ 005-a).
-- Владелец O, зритель V, посторонний S; гости — токены ta, tb (как в браузере: 43 символа base64url).
-- Функции guest_* вызывает только Edge Function (service_role) — здесь так же.
-- Запуск: supabase db query --remote --yes -f supabase/tests/rls_005a_guest_booking.sql
-- Блок завершается исключением со сводкой — транзакция откатывается.

create function pg_temp.as_user(p uuid) returns void language plpgsql as $f$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p::text, true);
  execute 'set local role authenticated';
end;
$f$;

create function pg_temp.as_anon() returns void language plpgsql as $f$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end;
$f$;

create function pg_temp.as_service() returns void language plpgsql as $f$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role service_role';
end;
$f$;

do $$
declare
  o uuid := gen_random_uuid();
  v uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  l uuid;
  w1 uuid;
  w2 uuid;
  w3 uuid;
  w4 uuid;
  i4 uuid;
  tv text;
  slug text;
  slug2 text;
  ta text := 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  tb text := 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  res text;
  pg jsonb;
  bk jsonb;
  n integer;
  r record;
  ok integer := 0;
  bad text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.email,
         json_build_object('full_name', x.name)::jsonb, now(), now()
  from (values (o, 'rls5a-o@example.test', 'Виталий'), (v, 'rls5a-v@example.test', 'Аня'),
               (s, 'rls5a-s@example.test', 'Посторонний')) as x(id, email, name);

  perform pg_temp.as_user(o);
  insert into public.lists (title) values ('Новый год') returning id into l;
  w1 := public.add_wish(null, l, 'Штатив', 11990, null, null, 5::smallint);
  w2 := public.add_wish(null, l, 'Клетка', 4990, null, null, 4::smallint);
  w3 := public.add_wish(null, l, 'Очки', 1290, null, null, 3::smallint);
  w4 := public.add_wish(null, l, 'Карабины', 349, null, null, 2::smallint);
  select id into i4 from public.list_items where wish_id = w4;
  select token into tv from public.create_invite(l, 'viewer');
  perform pg_temp.as_user(v);
  perform public.accept_invite(tv);

  -- 1. по умолчанию: приватный, бронирование вкл, «даритель выбирает», без сюрприза, без slug
  execute 'reset role';
  select * into r from public.lists where id = l;
  if r.visibility = 'private' and r.booking_enabled and r.anonymity_mode = 'choice' and not r.surprise
     and r.public_slug is null then ok := ok + 1;
  else bad := bad || ' [значения по умолчанию]'; end if;

  -- 2. приватный список гостю недоступен (по любому slug — нет slug вообще); бронь — отказ
  perform pg_temp.as_service();
  if public.guest_page('novyy-god-xxxxxxxx', null) is null
     and public.guest_book('novyy-god-xxxxxxxx', w1, ta, 'Олеся', false) = 'unavailable' then ok := ok + 1;
  else bad := bad || ' [приватный открылся]'; end if;

  -- 3. ensure_list_slug: зритель и посторонний не могут, редактор получает slug (видимость не меняется)
  perform pg_temp.as_user(v);
  begin
    perform public.ensure_list_slug(l);
    bad := bad || ' [зритель создал slug]';
  exception when insufficient_privilege then ok := ok + 1;
  end;
  perform pg_temp.as_user(o);
  slug := public.ensure_list_slug(l);
  if slug ~ '^novyy-god-[a-z0-9]{8}$' and (select visibility from public.lists where id = l) = 'private'
  then ok := ok + 1;
  else bad := bad || format(' [slug %s]', slug); end if;

  -- 4. приватный со slug — всё равно недоступен
  perform pg_temp.as_service();
  if public.guest_page(slug, null) is null then ok := ok + 1;
  else bad := bad || ' [приватный со slug открылся]'; end if;

  -- 5. зритель не включает доступ (RLS — 0 строк), редактор включает
  perform pg_temp.as_user(v);
  update public.lists set visibility = 'link' where id = l;
  execute 'reset role';
  if (select visibility from public.lists where id = l) = 'private' then ok := ok + 1;
  else bad := bad || ' [зритель включил доступ]'; end if;
  perform pg_temp.as_user(o);
  update public.lists set visibility = 'link' where id = l;

  -- 6. public_slug клиент поменять не может
  begin
    update public.lists set public_slug = 'my-own-slug' where id = l;
    bad := bad || ' [slug поменяли]';
  exception when insufficient_privilege then ok := ok + 1;
  end;

  -- 7. новый список: включили доступ сразу — slug создался сам; выключили/включили — тот же
  insert into public.lists (title) values ('День рождения Евы') returning id into r;
  execute 'reset role';
  perform pg_temp.as_user(o);
  update public.lists set visibility = 'link' where title = 'День рождения Евы' and created_by = o;
  select public_slug into slug2 from public.lists where title = 'День рождения Евы' and created_by = o;
  update public.lists set visibility = 'private' where title = 'День рождения Евы' and created_by = o;
  update public.lists set visibility = 'link' where title = 'День рождения Евы' and created_by = o;
  if slug2 ~ '^den-rozhdeniya-evy-[a-z0-9]{8}$'
     and (select public_slug from public.lists where title = 'День рождения Евы' and created_by = o) = slug2
  then ok := ok + 1;
  else bad := bad || format(' [slug2 %s]', slug2); end if;

  -- 8. аноним и вошедший не читают guests/bookings; аноним не читает lists; функции гостей им недоступны
  perform pg_temp.as_anon();
  begin perform 1 from public.bookings; bad := bad || ' [аноним читает bookings]';
  exception when insufficient_privilege then ok := ok + 1; end;
  begin perform 1 from public.guests; bad := bad || ' [аноним читает guests]';
  exception when insufficient_privilege then ok := ok + 1; end;
  begin perform 1 from public.lists; bad := bad || ' [аноним читает lists]';
  exception when insufficient_privilege then ok := ok + 1; end;
  begin perform public.guest_page(slug, null); bad := bad || ' [аноним вызвал guest_page]';
  exception when insufficient_privilege then ok := ok + 1; end;
  perform pg_temp.as_user(s);
  begin perform 1 from public.bookings; bad := bad || ' [вошедший читает bookings]';
  exception when insufficient_privilege then ok := ok + 1; end;
  begin perform public.guest_book(slug, w1, ta, 'x', false); bad := bad || ' [вошедший вызвал guest_book]';
  exception when insufficient_privilege then ok := ok + 1; end;
  begin
    insert into public.bookings (wish_id, list_id, display_name) values (w1, l, 'x');
    bad := bad || ' [вошедший вставил бронь]';
  exception when insufficient_privilege then ok := ok + 1; end;
  -- посторонний не видит список, даже открытый по ссылке
  select count(*) into n from public.lists where id = l;
  if n = 0 then ok := ok + 1; else bad := bad || ' [посторонний видит открытый список]'; end if;

  -- 9. гостевая страница: только активные, по приоритету, без путей и id участников
  perform pg_temp.as_user(o);
  update public.wishes set status = 'purchased' where id = w3;
  perform pg_temp.as_service();
  pg := public.guest_page(slug, null);
  if jsonb_array_length(pg->'wishes') = 3
     and pg->'wishes'->0->>'title' = 'Штатив' and pg->'wishes'->2->>'title' = 'Карабины'
     and pg->'owner'->>'name' = 'Виталий'
     and pg::text not like '%' || o::text || '%' and pg::text not like '%' || v::text || '%'
  then ok := ok + 1;
  else bad := bad || format(' [страница: %s]', pg); end if;

  -- 10. бронь купленного — отказ; удалённого в корзину — отказ
  if public.guest_book(slug, w3, ta, 'Олеся', false) = 'gone' then ok := ok + 1;
  else bad := bad || ' [бронь купленного]'; end if;
  perform pg_temp.as_user(o);
  perform public.trash_list_item(i4);
  perform pg_temp.as_service();
  if public.guest_book(slug, w4, ta, 'Олеся', false) = 'gone' then ok := ok + 1;
  else bad := bad || ' [бронь из корзины]'; end if;

  -- 11. с именем — имя обязательно
  if public.guest_book(slug, w1, ta, '   ', false) = 'name_required' then ok := ok + 1;
  else bad := bad || ' [бронь без имени]'; end if;

  -- 12. бронь ok → статус booked, гость создан с хэшем, токена в базе нет
  res := public.guest_book(slug, w1, ta, 'Олеся', false);
  execute 'reset role';
  if res = 'ok' and (select status from public.wishes where id = w1) = 'booked'
     and exists (select 1 from public.guests where token_hash = public.guest_token_hash(ta))
     and not exists (select 1 from public.guests where token_hash = ta)
  then ok := ok + 1;
  else bad := bad || format(' [бронь: %s]', res); end if;

  -- 13. вторая бронь того же желания — «занято» (и другим гостем, и тем же)
  perform pg_temp.as_service();
  if public.guest_book(slug, w1, tb, 'Петя', false) = 'taken'
     and public.guest_book(slug, w1, ta, 'Олеся', false) = 'taken' then ok := ok + 1;
  else bad := bad || ' [вторая бронь]'; end if;

  -- 14. вторую активную бронь не пропустит и сама база (уникальный индекс)
  execute 'reset role';
  begin
    insert into public.bookings (wish_id, list_id, display_name) values (w1, l, 'Обход');
    bad := bad || ' [две активные брони]';
  exception when unique_violation then ok := ok + 1;
  end;

  -- 15. другой гость видит «занято · Олеся», сама Олеся — «моя»; guest_id не отдаётся
  perform pg_temp.as_service();
  pg := public.guest_page(slug, tb);
  bk := (select e->'booking' from jsonb_array_elements(pg->'wishes') e where e->>'id' = w1::text);
  if bk->>'state' = 'booked' and bk->>'name' = 'Олеся'
     and pg::text not like '%' || (select id from public.guests where token_hash = public.guest_token_hash(ta))::text || '%'
  then ok := ok + 1;
  else bad := bad || format(' [чужая бронь: %s]', bk); end if;
  pg := public.guest_page(slug, ta);
  bk := (select e->'booking' from jsonb_array_elements(pg->'wishes') e where e->>'id' = w1::text);
  if bk->>'state' = 'mine' and jsonb_array_length(pg->'my_lists') = 1
     and pg->'my_lists'->0->>'slug' = slug then ok := ok + 1;
  else bad := bad || format(' [своя бронь: %s]', bk); end if;

  -- 16. анонимная бронь: имя не сохраняется и не отдаётся
  if public.guest_book(slug, w2, tb, 'Петя', true) = 'ok' then
    execute 'reset role';
    perform pg_temp.as_service();
    pg := public.guest_page(slug, ta);
    bk := (select e->'booking' from jsonb_array_elements(pg->'wishes') e where e->>'id' = w2::text);
    execute 'reset role';
    if bk->>'state' = 'booked' and bk->'name' = 'null'::jsonb and (bk->>'anonymous')::boolean
       and (select display_name from public.bookings where wish_id = w2 and status = 'active') is null
       and pg::text not like '%Петя%' then ok := ok + 1;
    else bad := bad || format(' [анонимная: %s]', bk); end if;
  else bad := bad || ' [анонимная бронь не прошла]'; end if;

  -- 17. отменить чужую бронь чужим токеном — нельзя; своим — можно, статус снова active
  perform pg_temp.as_service();
  if public.guest_cancel(w1, tb) = 'not_found' then ok := ok + 1;
  else bad := bad || ' [отменили чужую бронь]'; end if;
  res := public.guest_cancel(w1, ta);
  execute 'reset role';
  if res = 'ok' and (select status from public.wishes where id = w1) = 'active'
     and (select count(*) from public.bookings where wish_id = w1 and status = 'cancelled') = 1
  then ok := ok + 1;
  else bad := bad || format(' [отмена: %s]', res); end if;

  -- 18. «Только с именем»: анонимно нельзя, имя обязательно; «Только анонимно»: имя не сохраняется
  perform pg_temp.as_user(o);
  update public.lists set anonymity_mode = 'open_only' where id = l;
  perform pg_temp.as_service();
  if public.guest_book(slug, w1, ta, null, true) = 'name_required' then ok := ok + 1;
  else bad := bad || ' [open_only без имени]'; end if;
  perform pg_temp.as_user(o);
  update public.lists set anonymity_mode = 'anonymous_only' where id = l;
  perform pg_temp.as_service();
  res := public.guest_book(slug, w1, ta, 'Олеся', false);
  pg := public.guest_page(slug, tb);
  execute 'reset role';
  if res = 'ok' and (select is_anonymous and display_name is null from public.bookings where wish_id = w1 and status = 'active')
     and pg::text not like '%Олеся%' then ok := ok + 1;
  else bad := bad || format(' [anonymous_only: %s]', res); end if;

  -- 19. бронирование выключено: брони не отдаются, бронь — отказ
  perform pg_temp.as_user(o);
  update public.lists set booking_enabled = false where id = l;
  perform pg_temp.as_service();
  pg := public.guest_page(slug, ta);
  if public.guest_book(slug, w4, ta, 'Олеся', false) in ('disabled')
     and not exists (select 1 from jsonb_array_elements(pg->'wishes') e where e->'booking' <> 'null'::jsonb)
  then ok := ok + 1;
  else bad := bad || ' [бронирование выключено]'; end if;

  -- 20. доступ выключили — недоступен, брони на месте; включили — та же ссылка работает
  perform pg_temp.as_user(o);
  update public.lists set booking_enabled = true, visibility = 'private' where id = l;
  perform pg_temp.as_service();
  if public.guest_page(slug, ta) is null and public.guest_latest_list(ta) is null then ok := ok + 1;
  else bad := bad || ' [выключенный доступ]'; end if;
  perform pg_temp.as_user(o);
  update public.lists set visibility = 'link' where id = l;
  perform pg_temp.as_service();
  pg := public.guest_page(slug, ta);
  bk := (select e->'booking' from jsonb_array_elements(pg->'wishes') e where e->>'id' = w1::text);
  if bk->>'state' = 'mine' and public.guest_latest_list(ta) = slug then ok := ok + 1;
  else bad := bad || format(' [после включения: %s]', bk); end if;

  -- 21. неизвестный токен — ни «моих» броней, ни списка
  if public.guest_latest_list('CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC') is null
     and jsonb_array_length(public.guest_page(slug, 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC')->'my_lists') = 0
  then ok := ok + 1;
  else bad := bad || ' [неизвестный токен]'; end if;

  -- 22. зритель настроек списка не меняет (бронирование, режим, сюрприз)
  perform pg_temp.as_user(v);
  update public.lists set booking_enabled = false, anonymity_mode = 'choice', surprise = true where id = l;
  execute 'reset role';
  select * into r from public.lists where id = l;
  if r.booking_enabled and r.anonymity_mode = 'anonymous_only' and not r.surprise then ok := ok + 1;
  else bad := bad || ' [зритель поменял настройки]'; end if;

  -- 23. список удалён — недоступен
  perform pg_temp.as_user(o);
  perform public.delete_list(l);
  perform pg_temp.as_service();
  if public.guest_page(slug, ta) is null and public.guest_book(slug, w2, ta, 'x', false) = 'unavailable'
  then ok := ok + 1;
  else bad := bad || ' [удалённый список открылся]'; end if;

  execute 'reset role';
  raise exception 'RLS-ТЕСТ 005-a: пройдено %, ошибок: %', ok, coalesce(nullif(bad, ''), 'нет');
end;
$$;
