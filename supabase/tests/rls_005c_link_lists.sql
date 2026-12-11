-- Список по ссылке в приложении для вошедших (ТЗ 005-c).
-- Владелец O, зритель V (по приглашению), «по ссылке» F (Олеся) и F2, посторонний S; гость — токен ta.
-- Запуск: supabase db query --remote --yes -f supabase/tests/rls_005c_link_lists.sql
-- Блок завершается исключением со сводкой — транзакция откатывается.

create function pg_temp.as_user(p uuid) returns void language plpgsql as $f$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p::text, true);
  execute 'set local role authenticated';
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

-- бронь желания w на экране «по ссылке» текущего пользователя
create function pg_temp.lbk(l uuid, w uuid) returns jsonb language sql as $f$
  select e->'booking' from jsonb_array_elements(public.link_list_page(l)->'wishes') e
  where e->>'id' = w::text;
$f$;

-- бронь желания w у владельца/участника (005-b)
create function pg_temp.bk(w uuid) returns jsonb language sql as $f$
  select to_jsonb(b) from public.list_bookings() b where b.wish_id = w limit 1;
$f$;

-- бронь желания на гостевой странице
create function pg_temp.gbk(p_slug text, w uuid) returns jsonb language sql as $f$
  select e->'booking' from jsonb_array_elements(public.guest_page(p_slug, null)->'wishes') e
  where e->>'id' = w::text;
$f$;

do $$
declare
  o uuid := gen_random_uuid();
  v uuid := gen_random_uuid();
  f uuid := gen_random_uuid();
  f2 uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  l uuid; l2 uuid; lp uuid;
  w1 uuid; w2 uuid; w3 uuid; w4 uuid; w5 uuid; x1 uuid; x2 uuid;
  slug text; slug2 text; slugp text;
  tv text;
  ta text := 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  tb text := 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
  res text;
  j jsonb;
  t text;
  n integer;
  ok integer := 0;
  bad text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.email,
         json_build_object('full_name', x.name)::jsonb, now(), now()
  from (values (o, 'rls5c-o@example.test', 'Виталий'), (v, 'rls5c-v@example.test', 'Аня'),
               (f, 'rls5c-f@example.test', 'Олеся'), (f2, 'rls5c-f2@example.test', 'Бабушка Таня'),
               (s, 'rls5c-s@example.test', 'Посторонний')) as x(id, email, name);

  perform pg_temp.as_user(o);
  insert into public.lists (title, visibility) values ('Новый год', 'link') returning id, public_slug into l, slug;
  w1 := public.add_wish(null, l, 'Штатив', 11990, null, null, 5::smallint);
  w2 := public.add_wish(null, l, 'Клетка', 4990, null, null, 4::smallint);
  w3 := public.add_wish(null, l, 'Очки', 1290, null, null, 3::smallint);
  w4 := public.add_wish(null, l, 'Карабины', 349, null, null, 2::smallint);
  w5 := public.add_wish(null, l, 'Кружка', 500, null, null, 1::smallint);
  -- исполненное и в корзине — человеку «по ссылке» не видны
  update public.wishes set status = 'gifted' where id = w4;
  update public.list_items set deleted_at = now() where wish_id = w5 and list_id = l;
  insert into public.lists (title, visibility) values ('Другой', 'link') returning id, public_slug into l2, slug2;
  x1 := public.add_wish(null, l2, 'Книга', 900, null, null, 3::smallint);
  x2 := public.add_wish(null, l2, 'Чай', 300, null, null, 3::smallint);
  insert into public.lists (title) values ('Личный') returning id, public_slug into lp, slugp;
  select token into tv from public.create_invite(l, 'viewer');
  perform pg_temp.as_user(v);
  perform public.accept_invite(tv);

  -- 1. посторонний без записи не читает список и не бронирует
  perform pg_temp.as_user(s);
  if public.link_list_page(l) is null and public.link_book(l, w1, false) = 'forbidden' then ok := ok + 1;
  else bad := bad || ' [посторонний без записи читает]'; end if;

  -- 2. follow: чужой список — followed, запись создана
  perform pg_temp.as_user(f);
  j := public.follow_link_list(slug);
  if j->>'status' = 'followed' and j->>'list_id' = l::text
     and exists (select 1 from public.list_link_followers where list_id = l and user_id = f)
  then ok := ok + 1;
  else bad := bad || format(' [follow: %s]', j); end if;

  -- 3. повторный follow не ломается
  j := public.follow_link_list(slug);
  if j->>'status' = 'followed' and (select count(*) from public.list_link_followers where list_id = l) = 1
  then ok := ok + 1;
  else bad := bad || ' [повторный follow]'; end if;

  -- 4. после follow читает только активные желания (без исполненного и корзины), по приоритету
  j := public.link_list_page(l);
  select string_agg(e->>'title', ',') into t from jsonb_array_elements(j->'wishes') e;
  if j->>'status' = 'ok' and t = 'Штатив,Клетка,Очки' and j->'list'->>'slug' = slug
     and j->'owner'->>'name' = 'Виталий'
  then ok := ok + 1;
  else bad := bad || format(' [чтение: %s / %s]', j->>'status', t); end if;

  -- 5. в ответе нет участников, авторов, гостей — только поля гостевой страницы
  select string_agg(k, ',' order by k) into t from jsonb_object_keys(j->'wishes'->0) k;
  if t = 'booking,description,id,image_path,price,priority,source_url,title'
     and not (j ? 'members') and not (j ? 'my_lists')
  then ok := ok + 1;
  else bad := bad || format(' [поля: %s]', t); end if;

  -- 6. человек «по ссылке» не участник: нет в list_members, участники его не видят
  execute 'reset role';
  if not exists (select 1 from public.list_members where list_id = l and user_id = f) then ok := ok + 1;
  else bad := bad || ' [стал участником]'; end if;
  perform pg_temp.as_user(o);
  select count(*) into n from public.list_members where list_id = l;
  if n = 2 then ok := ok + 1;
  else bad := bad || format(' [владелец видит участников: %s]', n); end if;

  -- 7. прямого доступа к lists / wishes / list_items нет
  perform pg_temp.as_user(f);
  if not exists (select 1 from public.lists where id = l)
     and not exists (select 1 from public.wishes where id = w1)
     and not exists (select 1 from public.list_items where list_id = l)
  then ok := ok + 1;
  else bad := bad || ' [прямое чтение списка]'; end if;

  -- 8. bookings и guests напрямую не читаются
  foreach t in array array['bookings', 'guests'] loop
    begin
      execute format('select count(*) from public.%I', t) into n;
      bad := bad || format(' [прочитал %s]', t);
    exception when insufficient_privilege then ok := ok + 1;
    end;
  end loop;

  -- 9. list_bookings у него пустой (не участник)
  if not exists (select 1 from public.list_bookings() b where b.wish_id in (w1, w2, w3)) then ok := ok + 1;
  else bad := bad || ' [list_bookings у «по ссылке»]'; end if;

  -- 10. бронь «по ссылке»: ok, привязана к аккаунту, без гостя, имя из профиля
  res := public.link_book(l, w1, false);
  execute 'reset role';
  if res = 'ok' and exists (
       select 1 from public.bookings
       where wish_id = w1 and status = 'active' and booker_user_id = f and guest_id is null
         and display_name = 'Олеся' and not is_anonymous)
     and (select status from public.wishes where id = w1) = 'booked'
  then ok := ok + 1;
  else bad := bad || format(' [бронь: %s]', res); end if;

  -- 11. у себя — «моя»
  perform pg_temp.as_user(f);
  j := pg_temp.lbk(l, w1);
  if j->>'state' = 'mine' then ok := ok + 1;
  else bad := bad || format(' [моя: %s]', j); end if;

  -- 12. второй человек «по ссылке» получает «занято» и видит имя
  perform pg_temp.as_user(f2);
  perform public.follow_link_list(slug);
  res := public.link_book(l, w1, false);
  j := pg_temp.lbk(l, w1);
  if res = 'taken' and j->>'state' = 'booked' and j->>'name' = 'Олеся' then ok := ok + 1;
  else bad := bad || format(' [второй: %s %s]', res, j); end if;

  -- 13. гость получает «занято», видит «Забронировано · Олеся»
  perform pg_temp.as_service();
  res := public.guest_book(slug, w1, ta, 'Гость', false);
  j := pg_temp.gbk(slug, w1);
  if res = 'taken' and j->>'state' = 'booked' and j->>'name' = 'Олеся' then ok := ok + 1;
  else bad := bad || format(' [гость: %s %s]', res, j); end if;

  -- 14. отменить чужую бронь нельзя (ни link_cancel, ни member_cancel)
  perform pg_temp.as_user(f2);
  if public.link_cancel(w1) = 'not_found' then ok := ok + 1;
  else bad := bad || ' [чужая отмена]'; end if;
  execute 'reset role';
  if exists (select 1 from public.bookings where wish_id = w1 and status = 'active' and booker_user_id = f)
  then ok := ok + 1;
  else bad := bad || ' [бронь пропала]'; end if;

  -- 15. владелец видит бронь по правилам 005-b: имя; при «Сюрпризе» — скрыто; зритель — видит
  perform pg_temp.as_user(o);
  j := pg_temp.bk(w1);
  if j->>'name' = 'Олеся' and not (j->>'hidden')::boolean then ok := ok + 1;
  else bad := bad || format(' [владелец: %s]', j); end if;
  update public.lists set surprise = true where id = l;
  j := pg_temp.bk(w1);
  perform pg_temp.as_user(v);
  if (j->>'hidden')::boolean and pg_temp.bk(w1)->>'name' = 'Олеся' then ok := ok + 1;
  else bad := bad || format(' [сюрприз: %s]', j); end if;

  -- 16. «Сюрприз» на экран «по ссылке» не влияет
  perform pg_temp.as_user(f2);
  if pg_temp.lbk(l, w1)->>'name' = 'Олеся' then ok := ok + 1;
  else bad := bad || ' [сюрприз у «по ссылке»]'; end if;
  perform pg_temp.as_user(o);
  update public.lists set surprise = false where id = l;

  -- 17. анонимная бронь: без имени у всех
  perform pg_temp.as_user(f2);
  res := public.link_book(l, w2, true);
  perform pg_temp.as_user(f);
  j := pg_temp.lbk(l, w2);
  execute 'reset role';
  if res = 'ok' and j->>'state' = 'booked' and j->'name' = 'null'::jsonb and (j->>'anonymous')::boolean
     and (select display_name from public.bookings where wish_id = w2 and status = 'active') is null
  then ok := ok + 1;
  else bad := bad || format(' [анонимно: %s %s]', res, j); end if;

  -- 18. режим «Только открыто» — анонимность игнорируется
  perform pg_temp.as_user(o);
  update public.lists set anonymity_mode = 'open_only' where id = l;
  perform pg_temp.as_user(f);
  res := public.link_book(l, w3, true);
  execute 'reset role';
  if res = 'ok' and (select not is_anonymous from public.bookings where wish_id = w3 and status = 'active')
  then ok := ok + 1;
  else bad := bad || format(' [только открыто: %s]', res); end if;

  -- 19. отменить свою можно — желание снова свободно
  perform pg_temp.as_user(f);
  res := public.link_cancel(w3);
  execute 'reset role';
  if res = 'ok' and (select status from public.wishes where id = w3) = 'active'
     and not exists (select 1 from public.bookings where wish_id = w3 and status = 'active')
  then ok := ok + 1;
  else bad := bad || format(' [отмена: %s]', res); end if;

  -- 20. бронирование выключено — disabled
  perform pg_temp.as_user(o);
  update public.lists set booking_enabled = false, anonymity_mode = 'choice' where id = l;
  perform pg_temp.as_user(f);
  if public.link_book(l, w3, false) = 'disabled' and pg_temp.lbk(l, w1) = 'null'::jsonb then ok := ok + 1;
  else bad := bad || ' [бронирование выключено]'; end if;
  perform pg_temp.as_user(o);
  update public.lists set booking_enabled = true where id = l;

  -- 21. мои списки «по ссылке» на главной: владелец, число активных, без своих
  perform pg_temp.as_user(f);
  select count(*) into n from public.my_link_lists();
  select to_jsonb(m) into j from public.my_link_lists() m where m.list_id = l;
  if n = 1 and j->>'owner_name' = 'Виталий' and (j->>'active_count')::int = 3 and j->>'slug' = slug
  then ok := ok + 1;
  else bad := bad || format(' [главная: %s %s]', n, j); end if;

  -- 22. выключили доступ: чтение — closed, бронь — unavailable, на главной нет, запись сохранилась
  perform pg_temp.as_user(o);
  update public.lists set visibility = 'private' where id = l;
  perform pg_temp.as_user(f);
  j := public.link_list_page(l);
  if j->>'status' = 'closed' and j->'owner'->>'name' = 'Виталий' and not (j ? 'wishes')
     and public.link_book(l, w3, false) = 'unavailable'
     and not exists (select 1 from public.my_link_lists())
     and exists (select 1 from public.list_link_followers where list_id = l and user_id = f)
  then ok := ok + 1;
  else bad := bad || format(' [закрыт: %s]', j); end if;

  -- 23. закрытый список нельзя открыть по ссылке заново
  perform pg_temp.as_user(s);
  j := public.follow_link_list(slug);
  if j->>'status' = 'unavailable' and not exists (
       select 1 from public.list_link_followers where list_id = l and user_id = s)
  then ok := ok + 1;
  else bad := bad || format(' [follow закрытого: %s]', j); end if;

  -- 24. включили снова — читает, список вернулся, бронь на месте
  perform pg_temp.as_user(o);
  update public.lists set visibility = 'link' where id = l;
  perform pg_temp.as_user(f);
  if public.link_list_page(l)->>'status' = 'ok' and pg_temp.lbk(l, w1)->>'state' = 'mine'
     and exists (select 1 from public.my_link_lists() m where m.list_id = l)
  then ok := ok + 1;
  else bad := bad || ' [включили снова]'; end if;

  -- 25. follow своего списка и списка, где я участник, — member, запись не создаётся
  perform pg_temp.as_user(o);
  j := public.follow_link_list(slug);
  perform pg_temp.as_user(v);
  if j->>'status' = 'member' and j->>'list_id' = l::text and public.follow_link_list(slug)->>'status' = 'member'
     and not exists (select 1 from public.list_link_followers where user_id in (o, v))
  then ok := ok + 1;
  else bad := bad || format(' [follow своего: %s]', j); end if;

  -- 26. неверный адрес и личный (закрытый) список — unavailable
  perform pg_temp.as_user(f);
  if public.follow_link_list('net-takogo-spiska')->>'status' = 'unavailable'
     and public.follow_link_list(coalesce(slugp, 'x'))->>'status' = 'unavailable'
  then ok := ok + 1;
  else bad := bad || ' [неверный адрес]'; end if;

  -- 27. чужую запись не удалить и не вставить напрямую
  perform pg_temp.as_user(f2);
  delete from public.list_link_followers where user_id = f;
  begin
    insert into public.list_link_followers (list_id, user_id) values (l2, f2);
    bad := bad || ' [прямая вставка]';
  exception when insufficient_privilege then ok := ok + 1;
  end;
  execute 'reset role';
  if exists (select 1 from public.list_link_followers where list_id = l and user_id = f) then ok := ok + 1;
  else bad := bad || ' [удалил чужую запись]'; end if;

  -- 28. чужие записи не видны
  perform pg_temp.as_user(f2);
  if not exists (select 1 from public.list_link_followers where user_id = f) then ok := ok + 1;
  else bad := bad || ' [видит чужие записи]'; end if;

  -- 29. «Убрать из моих» — удаляется только своя запись, бронь остаётся; чтение больше не доступно
  perform pg_temp.as_user(f);
  delete from public.list_link_followers where list_id = l;
  execute 'reset role';
  if not exists (select 1 from public.list_link_followers where list_id = l and user_id = f)
     and exists (select 1 from public.list_link_followers where list_id = l and user_id = f2)
     and exists (select 1 from public.bookings where wish_id = w1 and status = 'active' and booker_user_id = f)
  then ok := ok + 1;
  else bad := bad || ' [убрать из моих]'; end if;
  perform pg_temp.as_user(f);
  if public.link_list_page(l) is null and public.link_book(l, w3, false) = 'forbidden' then ok := ok + 1;
  else bad := bad || ' [читает после «Убрать»]'; end if;

  -- 30. открыл ссылку снова — список вернулся вместе с бронью
  perform public.follow_link_list(slug);
  if pg_temp.lbk(l, w1)->>'state' = 'mine' then ok := ok + 1;
  else bad := bad || ' [вернулся без брони]'; end if;

  -- 31. перенос: гость (токен ta) бронирует x1 открыто, x2 анонимно; второй гость (tb) — w3
  perform pg_temp.as_service();
  if public.guest_book(slug2, x1, ta, 'Олеся из Safari', false) = 'ok'
     and public.guest_book(slug2, x2, ta, null, true) = 'ok'
     and public.guest_book(slug, w3, tb, 'Чужой гость', false) = 'ok'
  then ok := ok + 1;
  else bad := bad || ' [гостевые брони для переноса]'; end if;
  -- и одну отменённую — она не переносится
  perform public.guest_cancel(x2, ta);
  perform public.guest_book(slug2, x2, ta, null, true);

  -- 32. невошедший перенос сделать не может
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  begin
    perform public.claim_guest_bookings(ta);
    bad := bad || ' [anon перенёс]';
  exception when insufficient_privilege then ok := ok + 1;
  end;

  -- 33. перенос: активные брони гостя стали моими, имя и анонимность прежние, список в «по ссылке»
  perform pg_temp.as_user(f2);
  n := public.claim_guest_bookings(ta);
  execute 'reset role';
  if n = 2
     and exists (select 1 from public.bookings where wish_id = x1 and status = 'active'
                 and booker_user_id = f2 and guest_id is null and display_name = 'Олеся из Safari')
     and exists (select 1 from public.bookings where wish_id = x2 and status = 'active'
                 and booker_user_id = f2 and guest_id is null and is_anonymous)
     and exists (select 1 from public.bookings where wish_id = x2 and status = 'cancelled'
                 and booker_user_id is null)
     and exists (select 1 from public.list_link_followers where list_id = l2 and user_id = f2)
  then ok := ok + 1;
  else bad := bad || format(' [перенос: %s]', n); end if;

  -- 34. токен больше не находит перенесённые брони, чужие брони не затронуты
  perform pg_temp.as_service();
  j := pg_temp.gbk(slug2, x1);
  execute 'reset role';
  if (select e->'booking'->>'state' from jsonb_array_elements(public.guest_page(slug2, ta)->'wishes') e
      where e->>'id' = x1::text) = 'booked'
     and jsonb_array_length(public.guest_page(slug2, ta)->'my_lists') = 0
     and exists (select 1 from public.bookings b join public.guests g on g.id = b.guest_id
                 where b.wish_id = w3 and b.status = 'active' and g.token_hash = public.guest_token_hash(tb))
  then ok := ok + 1;
  else bad := bad || ' [токен после переноса]'; end if;

  -- 35. на экране «по ссылке» перенесённая бронь — «моя»
  perform pg_temp.as_user(f2);
  if pg_temp.lbk(l2, x1)->>'state' = 'mine' and pg_temp.lbk(l2, x2)->>'state' = 'mine' then ok := ok + 1;
  else bad := bad || ' [перенесённая не моя]'; end if;

  -- 36. повторный перенос, неизвестный и кривой токен — 0, ничего не меняется
  if public.claim_guest_bookings(ta) = 0 and public.claim_guest_bookings(tb || 'x') = 0
     and public.claim_guest_bookings('DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD') = 0
  then ok := ok + 1;
  else bad := bad || ' [повторный перенос]'; end if;

  -- 37. перенос в свой список: бронь моя, но запись «по ссылке» не создаётся
  perform pg_temp.as_service();
  perform public.guest_book(slug2, x1, tb, 'x', false); -- занято — не создаст
  perform pg_temp.as_user(o);
  insert into public.lists (title, visibility) values ('Свой', 'link') returning id, public_slug into lp, slugp;
  x1 := public.add_wish(null, lp, 'Своё', 100, null, null, 3::smallint);
  perform pg_temp.as_service();
  perform public.guest_book(slugp, x1, 'EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE', 'Я', false);
  perform pg_temp.as_user(o);
  n := public.claim_guest_bookings('EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE');
  execute 'reset role';
  if n = 1 and not exists (select 1 from public.list_link_followers where user_id = o) then ok := ok + 1;
  else bad := bad || format(' [перенос в свой: %s]', n); end if;

  -- 38. удаление списка — записи «по ссылке» уходят каскадом при окончательном удалении; мягкое — closed
  perform pg_temp.as_user(o);
  perform public.delete_list(l2);
  perform pg_temp.as_user(f2);
  if public.link_list_page(l2)->>'status' = 'closed'
     and not exists (select 1 from public.my_link_lists() m where m.list_id = l2)
  then ok := ok + 1;
  else bad := bad || ' [удалённый список]'; end if;

  execute 'reset role';
  raise exception 'RLS-ТЕСТ 005-c: пройдено %, ошибок: %', ok, coalesce(nullif(bad, ''), 'нет');
end;
$$;
