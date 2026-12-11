-- Брони глазами владельца и участников (ТЗ 005-b).
-- Владелец O, второй редактор E, зритель V (Аня), посторонний S; гость — токен ta (как в браузере).
-- Запуск: supabase db query --remote --yes -f supabase/tests/rls_005b_owner_bookings.sql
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

-- бронь желания w в выдаче list_bookings() для текущего пользователя (null — нет строки)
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
  e uuid := gen_random_uuid();
  v uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  l uuid;
  w1 uuid; w2 uuid; w3 uuid; w4 uuid; w5 uuid;
  i1 uuid; i2 uuid; i3 uuid; i4 uuid; i5 uuid;
  tv text;
  te text;
  slug text;
  ta text := 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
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
  from (values (o, 'rls5b-o@example.test', 'Виталий'), (e, 'rls5b-e@example.test', 'Олеся'),
               (v, 'rls5b-v@example.test', 'Аня'), (s, 'rls5b-s@example.test', 'Посторонний')) as x(id, email, name);

  perform pg_temp.as_user(o);
  insert into public.lists (title, visibility) values ('Новый год', 'link') returning id, public_slug into l, slug;
  w1 := public.add_wish(null, l, 'Штатив', 11990, null, null, 5::smallint);
  w2 := public.add_wish(null, l, 'Клетка', 4990, null, null, 4::smallint);
  w3 := public.add_wish(null, l, 'Очки', 1290, null, null, 3::smallint);
  w4 := public.add_wish(null, l, 'Карабины', 349, null, null, 2::smallint);
  w5 := public.add_wish(null, l, 'Кружка', 500, null, null, 1::smallint);
  select id into i1 from public.list_items where wish_id = w1;
  select id into i2 from public.list_items where wish_id = w2;
  select id into i3 from public.list_items where wish_id = w3;
  select id into i4 from public.list_items where wish_id = w4;
  select id into i5 from public.list_items where wish_id = w5;
  select token into tv from public.create_invite(l, 'viewer');
  select token into te from public.create_invite(l, 'editor');
  perform pg_temp.as_user(v);
  perform public.accept_invite(tv);
  perform pg_temp.as_user(e);
  perform public.accept_invite(te);

  -- гость «Тест» бронирует w1 с именем, w2 — анонимно
  perform pg_temp.as_service();
  if public.guest_book(slug, w1, ta, 'Тест', false) = 'ok' and public.guest_book(slug, w2, ta, null, true) = 'ok'
  then ok := ok + 1;
  else bad := bad || ' [гостевая бронь]'; end if;

  -- 1. владелец («Сюрприз» выключен) видит имя открытой брони и дату
  perform pg_temp.as_user(o);
  j := pg_temp.bk(w1);
  if j->>'name' = 'Тест' and not (j->>'hidden')::boolean and not (j->>'anonymous')::boolean
     and not (j->>'mine')::boolean and j->>'booked_at' is not null and j->>'item_id' = i1::text
  then ok := ok + 1;
  else bad := bad || format(' [владелец видит: %s]', j); end if;

  -- 2. анонимная бронь — «Анонимно» и владельцу, и зрителю
  j := pg_temp.bk(w2);
  perform pg_temp.as_user(v);
  if j->'name' = 'null'::jsonb and (j->>'anonymous')::boolean
     and pg_temp.bk(w2)->'name' = 'null'::jsonb and (pg_temp.bk(w2)->>'anonymous')::boolean
  then ok := ok + 1;
  else bad := bad || format(' [анонимная: %s]', j); end if;

  -- 3. в ответе нет guest_id, booker_user_id и прочего — только оговорённые поля
  perform pg_temp.as_user(o);
  select string_agg(k, ',' order by k) into t
  from jsonb_object_keys(pg_temp.bk(w1)) k;
  if t = 'anonymous,booked_at,hidden,item_id,mine,name,wish_id' then ok := ok + 1;
  else bad := bad || format(' [поля: %s]', t); end if;

  -- 4. таблицы bookings и guests напрямую не читают ни владелец, ни зритель
  foreach t in array array['bookings', 'guests'] loop
    perform pg_temp.as_user(o);
    begin
      execute format('select count(*) from public.%I', t) into n;
      bad := bad || format(' [владелец прочитал %s]', t);
    exception when insufficient_privilege then ok := ok + 1;
    end;
    perform pg_temp.as_user(v);
    begin
      execute format('select count(*) from public.%I', t) into n;
      bad := bad || format(' [зритель прочитал %s]', t);
    exception when insufficient_privilege then ok := ok + 1;
    end;
  end loop;

  -- 5. посторонний броней списка не видит
  perform pg_temp.as_user(s);
  if (select count(*) from public.list_bookings()) = 0 then ok := ok + 1;
  else bad := bad || ' [посторонний видит брони]'; end if;

  -- 6. «Сюрприз»: редакторы (O и E) не получают имя — ни в одном поле ответа; зритель получает
  perform pg_temp.as_user(o);
  update public.lists set surprise = true where id = l;
  select coalesce(string_agg(to_jsonb(b)::text, ''), '') into t from public.list_bookings() b;
  j := pg_temp.bk(w1);
  if (j->>'hidden')::boolean and j->'name' = 'null'::jsonb and t not like '%Тест%'
     and not (pg_temp.bk(w2)->>'anonymous')::boolean
  then ok := ok + 1;
  else bad := bad || format(' [сюрприз у владельца: %s]', t); end if;
  perform pg_temp.as_user(e);
  select coalesce(string_agg(to_jsonb(b)::text, ''), '') into t from public.list_bookings() b;
  if t not like '%Тест%' and (pg_temp.bk(w1)->>'hidden')::boolean then ok := ok + 1;
  else bad := bad || ' [сюрприз у второго редактора]'; end if;
  perform pg_temp.as_user(v);
  j := pg_temp.bk(w1);
  if j->>'name' = 'Тест' and not (j->>'hidden')::boolean then ok := ok + 1;
  else bad := bad || format(' [зритель при сюрпризе: %s]', j); end if;
  -- гость при «Сюрпризе» тоже видит имя
  perform pg_temp.as_service();
  if pg_temp.gbk(slug, w1)->>'name' = 'Тест' then ok := ok + 1;
  else bad := bad || ' [гость при сюрпризе]'; end if;

  -- 7. «Только анонимно» — имени нет ни у кого (зритель, гость), даже у старой открытой брони
  perform pg_temp.as_user(o);
  update public.lists set surprise = false, anonymity_mode = 'anonymous_only' where id = l;
  j := pg_temp.bk(w1);
  perform pg_temp.as_user(v);
  if j->'name' = 'null'::jsonb and (j->>'anonymous')::boolean
     and pg_temp.bk(w1)->'name' = 'null'::jsonb and (pg_temp.bk(w1)->>'anonymous')::boolean
  then ok := ok + 1;
  else bad := bad || format(' [только анонимно: %s]', j); end if;
  perform pg_temp.as_user(o);
  update public.lists set anonymity_mode = 'choice' where id = l;

  -- 8. «Снять бронь»: зритель и посторонний не могут (бронь цела), второй редактор может
  perform pg_temp.as_user(v);
  res := public.unbook(i1);
  perform pg_temp.as_user(s);
  t := public.unbook(i1);
  execute 'reset role';
  if res = 'forbidden' and t = 'forbidden'
     and (select status from public.wishes where id = w1) = 'booked'
     and exists (select 1 from public.bookings where wish_id = w1 and status = 'active')
  then ok := ok + 1;
  else bad := bad || format(' [чужое снятие: %s/%s]', res, t); end if;
  perform pg_temp.as_user(e);
  res := public.unbook(i1);
  execute 'reset role';
  if res = 'ok' and (select status from public.wishes where id = w1) = 'active'
     and not exists (select 1 from public.bookings where wish_id = w1 and status = 'active')
     and (select status from public.bookings where wish_id = w1) = 'cancelled'
  then ok := ok + 1;
  else bad := bad || format(' [редактор снял: %s]', res); end if;
  -- у гостя подарок снова свободен
  perform pg_temp.as_service();
  if pg_temp.gbk(slug, w1)->>'state' = 'free' then ok := ok + 1;
  else bad := bad || ' [после снятия у гостя не свободно]'; end if;

  -- 9. снять бронь при «Сюрпризе» тоже можно
  perform pg_temp.as_service();
  perform public.guest_book(slug, w1, ta, 'Тест', false);
  perform pg_temp.as_user(o);
  update public.lists set surprise = true where id = l;
  if public.unbook(i1) = 'ok' then ok := ok + 1;
  else bad := bad || ' [снятие при сюрпризе]'; end if;
  update public.lists set surprise = false where id = l;

  -- 10. зритель бронирует в приложении: имя из профиля, привязка к аккаунту, «моя»
  perform pg_temp.as_user(v);
  res := public.member_book(i1, false);
  j := pg_temp.bk(w1);
  execute 'reset role';
  if res = 'ok' and (select status from public.wishes where id = w1) = 'booked'
     and (select booker_user_id from public.bookings where wish_id = w1 and status = 'active') = v
     and (select guest_id from public.bookings where wish_id = w1 and status = 'active') is null
     and j->>'name' = 'Аня' and (j->>'mine')::boolean
  then ok := ok + 1;
  else bad := bad || format(' [бронь зрителя: %s %s]', res, j); end if;

  -- 11. у владельца — имя участника, не «моя»; у гостей — «Забронировано · Аня»
  perform pg_temp.as_user(o);
  j := pg_temp.bk(w1);
  perform pg_temp.as_service();
  if j->>'name' = 'Аня' and not (j->>'mine')::boolean
     and pg_temp.gbk(slug, w1)->>'state' = 'booked' and pg_temp.gbk(slug, w1)->>'name' = 'Аня'
  then ok := ok + 1;
  else bad := bad || format(' [бронь зрителя у других: %s]', j); end if;

  -- 12. занято: второй участник и гость получают «занято»
  perform pg_temp.as_user(e);
  res := public.member_book(i1, false);
  perform pg_temp.as_service();
  t := public.guest_book(slug, w1, ta, 'Тест', false);
  if res = 'taken' and t = 'taken' then ok := ok + 1;
  else bad := bad || format(' [занято: %s/%s]', res, t); end if;

  -- 13. чужую бронь участник не отменяет (ни бронь Ани, ни гостевую); свою — отменяет
  perform pg_temp.as_user(e);
  res := public.member_cancel(i1);
  t := public.member_cancel(i2);
  execute 'reset role';
  if res = 'not_found' and t = 'not_found'
     and (select booker_user_id from public.bookings where wish_id = w1 and status = 'active') = v
     and exists (select 1 from public.bookings where wish_id = w2 and status = 'active')
  then ok := ok + 1;
  else bad := bad || format(' [чужая отмена: %s/%s]', res, t); end if;
  perform pg_temp.as_user(v);
  res := public.member_cancel(i1);
  execute 'reset role';
  if res = 'ok' and (select status from public.wishes where id = w1) = 'active'
     and not exists (select 1 from public.bookings where wish_id = w1 and status = 'active')
  then ok := ok + 1;
  else bad := bad || format(' [своя отмена: %s]', res); end if;

  -- 14. анонимная бронь участника: имени не хранится; «Только с именем» — имя обязательно
  perform pg_temp.as_user(v);
  res := public.member_book(i1, true);
  execute 'reset role';
  if res = 'ok' and (select display_name is null and is_anonymous from public.bookings where wish_id = w1 and status = 'active')
  then ok := ok + 1;
  else bad := bad || format(' [анонимная участника: %s]', res); end if;
  perform pg_temp.as_user(v);
  perform public.member_cancel(i1);
  perform pg_temp.as_user(o);
  update public.lists set anonymity_mode = 'open_only' where id = l;
  perform pg_temp.as_user(v);
  res := public.member_book(i1, true);
  execute 'reset role';
  if res = 'ok' and (select display_name = 'Аня' and not is_anonymous from public.bookings where wish_id = w1 and status = 'active')
  then ok := ok + 1;
  else bad := bad || format(' [только с именем: %s]', res); end if;
  perform pg_temp.as_user(v);
  perform public.member_cancel(i1);
  perform pg_temp.as_user(o);
  update public.lists set anonymity_mode = 'choice' where id = l;

  -- 15. посторонний не бронирует; бронирование выключено — «disabled»
  perform pg_temp.as_user(s);
  res := public.member_book(i1, false);
  perform pg_temp.as_user(o);
  update public.lists set booking_enabled = false where id = l;
  perform pg_temp.as_user(v);
  t := public.member_book(i1, false);
  if res = 'forbidden' and t = 'disabled' then ok := ok + 1;
  else bad := bad || format(' [посторонний/выключено: %s/%s]', res, t); end if;
  perform pg_temp.as_user(o);
  update public.lists set booking_enabled = true where id = l;

  -- 16. исполненное не бронируется
  perform pg_temp.as_user(o);
  update public.wishes set status = 'purchased' where id = w5;
  perform pg_temp.as_user(v);
  res := public.member_book(i5, false);
  if res = 'gone' then ok := ok + 1;
  else bad := bad || format(' [исполненное: %s]', res); end if;
  perform pg_temp.as_user(o);
  update public.wishes set status = 'active' where id = w5;

  -- 17. «Забронировано» вручную поставить нельзя
  perform pg_temp.as_user(o);
  begin
    update public.wishes set status = 'booked' where id = w5;
    bad := bad || ' [booked вручную]';
  exception when check_violation then ok := ok + 1;
  end;

  -- 18. удаление в корзину снимает бронь; восстановленное — свободно
  perform pg_temp.as_service();
  perform public.guest_book(slug, w3, ta, 'Тест', false);
  perform pg_temp.as_user(o);
  perform public.trash_list_item(i3);
  execute 'reset role';
  if (select status from public.wishes where id = w3) = 'active'
     and (select status from public.bookings where wish_id = w3) = 'cancelled'
  then ok := ok + 1;
  else bad := bad || ' [корзина не сняла бронь]'; end if;
  perform pg_temp.as_user(o);
  perform public.restore_list_item(i3);
  perform pg_temp.as_service();
  if pg_temp.gbk(slug, w3)->>'state' = 'free' then ok := ok + 1;
  else bad := bad || ' [восстановленное не свободно]'; end if;

  -- 19. «Куплено» снимает бронь; вернули в желания — свободно
  perform pg_temp.as_user(o);
  update public.wishes set status = 'purchased' where id = w2;
  execute 'reset role';
  if (select status from public.bookings where wish_id = w2) = 'cancelled' then ok := ok + 1;
  else bad := bad || ' [куплено не сняло бронь]'; end if;
  perform pg_temp.as_user(o);
  update public.wishes set status = 'active' where id = w2;
  perform pg_temp.as_service();
  if pg_temp.gbk(slug, w2)->>'state' = 'free' then ok := ok + 1;
  else bad := bad || ' [после «Куплено» не свободно]'; end if;

  -- 20. «Подарили» закрывает бронь (fulfilled); вернули — свободно, бронь не восстановилась
  perform public.guest_book(slug, w4, ta, 'Тест', false);
  perform pg_temp.as_user(o);
  update public.wishes set status = 'gifted' where id = w4;
  execute 'reset role';
  if (select status from public.bookings where wish_id = w4) = 'fulfilled' then ok := ok + 1;
  else bad := bad || ' [подарили не закрыло бронь]'; end if;
  perform pg_temp.as_user(o);
  update public.wishes set status = 'active' where id = w4;
  execute 'reset role';
  if (select status from public.wishes where id = w4) = 'active'
     and not exists (select 1 from public.bookings where wish_id = w4 and status = 'active')
  then ok := ok + 1;
  else bad := bad || ' [бронь вернулась после «Подарили»]'; end if;

  -- 21. правка и перемещение бронь не трогают
  perform pg_temp.as_service();
  perform public.guest_book(slug, w4, ta, 'Тест', false);
  perform pg_temp.as_user(o);
  update public.wishes set title = 'Карабины, 5 шт.', price = 399 where id = w4;
  execute 'reset role';
  if (select status from public.wishes where id = w4) = 'booked'
     and exists (select 1 from public.bookings where wish_id = w4 and status = 'active')
  then ok := ok + 1;
  else bad := bad || ' [правка сняла бронь]'; end if;

  -- 22. зритель не меняет статус желания (бронь цела)
  perform pg_temp.as_user(v);
  update public.wishes set status = 'purchased' where id = w4;
  execute 'reset role';
  if (select status from public.wishes where id = w4) = 'booked' then ok := ok + 1;
  else bad := bad || ' [зритель поменял статус]'; end if;

  -- 23. удаление списка — брони сняты
  perform pg_temp.as_user(o);
  insert into public.lists (title) values ('Запасной');
  perform public.delete_list(l);
  execute 'reset role';
  if not exists (select 1 from public.bookings where list_id = l and status = 'active') then ok := ok + 1;
  else bad := bad || ' [удаление списка не сняло брони]'; end if;

  execute 'reset role';
  raise exception 'RLS-ТЕСТ 005-b: пройдено %, ошибок: %', ok, coalesce(nullif(bad, ''), 'нет');
end;
$$;
