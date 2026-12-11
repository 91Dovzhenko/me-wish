# Доступ по ссылке, гостевая страница и бронь (ТЗ 005-a)

Миграция `supabase/migrations/20261210100000_guest_booking.sql`, Edge Functions `public-list` и `guest-booking`, тест `supabase/tests/rls_005a_guest_booking.sql` (36 проверок).

## Адреса
- `/w/<slug>` — гостевая страница списка (`src/pages/GuestPage.tsx`), вне `RequireAuth` и `AppLayout`: без входа, без бокового меню. Свой `ToastProvider`.
- `/b/<токен>` — личная ссылка гостя (`src/pages/PersonalLinkPage.tsx`). Спрашивает у сервера список с последней бронью, сохраняет токен на устройстве и делает `navigate('/w/<slug>', { replace, state: { personal: true } })` — токен не остаётся в адресной строке. Режим «личная ссылка» (плашка 0.9, включённый чип «Мои брони», ссылки на другие списки с бронями) держится в `history.state` и переживает перезагрузку вкладки.
- Прямые ссылки на GitHub Pages работают тем же приёмом с `404.html` (`docs/tech/routing.md`).
- **Превью в мессенджерах (D-130):** Open Graph-теги в `index.html` **и** в `public/404.html` — на `/w/…` GitHub отдаёт именно `404.html`, а роботы мессенджеров скрипт-перенаправление не выполняют. Картинка — `icons/icon-512.png` по абсолютному адресу (при смене домена поменять в обоих файлах).

## База
- **`lists`:** `visibility` (`private`|`link`), `public_slug` (unique), `booking_enabled`, `anonymity_mode` (`choice`|`open_only`|`anonymous_only`), `surprise`. Редакторы меняют `visibility, booking_enabled, anonymity_mode, surprise` (column grant). `public_slug` клиенту не доступен на запись.
- **Slug:** `new_list_slug(title)` — транслит (`slug_translit`, до 40 символов) + `-` + 8 символов `[a-z0-9]` из `gen_random_uuid()` (~41 бит). Ставится триггером `lists_ensure_slug` при первом `visibility = 'link'`; дальше тот же триггер не даёт его поменять никому (`coalesce(old, new)`). `ensure_list_slug(list)` — создать slug заранее, не меняя видимость (настройки показывают ссылку сразу после переключателя).
- **`guests`:** `id, token_hash, created_at, last_seen_at`. Гость создаётся при первой брони.
- **`bookings`:** `id, wish_id, list_id, guest_id, booker_user_id (005-b), display_name, is_anonymous, status, created_at, cancelled_at`. Уникальный частичный индекс `bookings_one_active_per_wish (wish_id) where status = 'active'`. У анонимной брони имя не хранится вовсе (check).
- RLS включена на `guests` и `bookings`, политик нет, все права у `anon`/`authenticated` отозваны.

## Функции (только `service_role`)
| Функция | Что делает |
|---|---|
| `guest_page(slug, token)` → jsonb | список (только `visibility='link'` и не удалён), автор (имя, аватар-путь), активные желания (`active`, `booked`, не в корзине) по приоритету, бронь каждого: `state` free/booked/mine, имя открытой брони или `null` + `anonymous`; `my_lists` — списки с активными бронями этого гостя |
| `guest_latest_list(token)` → slug | список с последней бронью (сначала активные), открытый гостям |
| `guest_book(slug, wish, token, name, anonymous)` | статусы `ok / taken / unavailable / disabled / gone / name_required`. Блокирует строку желания (`for update`), гость — `insert … on conflict`, бронь — `insert` с перехватом `unique_violation` → `taken`. `wishes.status → booked` |
| `guest_cancel(wish, token)` | `ok / not_found`; только своя активная бронь; `wishes.status → active`, только если всё ещё `booked` |

Имена: в списке «Только анонимно» имя не отдаётся ни у одной брони, даже сделанной раньше с именем. Бронирование выключено — `booking: null` у всех желаний (ни меток, ни имён). `status = 'booked'` без брони (поставили иначе) — «Забронировано» без имени.

Бронь синхронна во всех списках желания (бронь на `wish_id`); в каком списке сделана — `list_id`.

## Edge Functions
- `public-list` (без JWT): `{slug, token?}` → страница; пути фото и аватара меняет на подписанные ссылки (2 часа) и отдаёт `photo_key` — первые 8 байт sha256 пути, чтобы браузер держал прежнюю ссылку, пока фото то же (не мигает при тихих обновлениях). `{token}` без slug → `{status:'personal', slug}` или `invalid`.
- `guest-booking` (без JWT): `{action:'book'|'cancel', …}`. Проверяет формат (slug, uuid, токен 43 символа base64url), остальное — в базе.
- Деплой: `supabase functions deploy <имя> --no-verify-jwt --yes` (CLI в агентском режиме требует `--yes`).

## Браузер
- `src/features/guest/guestLinks.ts`: токен устройства `me-wish:guest-token` (32 байта `crypto.getRandomValues`, base64url), имя гостя `me-wish:guest-name`, последний открытый список `me-wish:guest-last-list` (кнопка «Открыть список» на «Ссылка не действует»).
- Личная ссылка с другого устройства **заменяет** токен этого устройства (один токен на устройство). Если на нём уже были свои брони под другим токеном, управлять ими можно будет только по их личной ссылке.
- Обновление — при возвращении на вкладку (`visibilitychange`, `focus`) и после каждого действия. Realtime для гостей нет.
- Сетка «как в Pinterest» — `Masonry` в `GuestPage.tsx`: колонки по ширине (`floor((w+gap)/(180+gap))`, 2…6), карточка i — в колонку `i % cols`.
- «Включить и скопировать»: Safari даёт буфер только сразу после нажатия, поэтому копирование идёт через `ClipboardItem` с обещанием (`copyTextLater` в `inviteLinks.ts`), запасной путь — копирование после ответа.

## Приложение
- `ListSummary` получил `publicSlug, linkAccess, bookingEnabled, anonymityMode, surprise`; `ListFields.sharing` — только из «Настроек списка», сохраняется вместе с формой.
- `SharingSettings` (0.13) — блоки в «Настройках списка»; `ShareWindow` (0.17/0.18) — `Panel`; пункт меню «Поделиться ссылкой» и пометка «Доступ по ссылке» (0.14) — только для редактора.

## Проверка без входа через Google
Гостевая часть проверялась на настоящих данных временного тестового аккаунта (создан SQL-ом, удалён после проверки). Экраны владельца — с подставной сессией и подменённым `fetch` в консоли браузера (как в этапе 1).

# Брони у владельца и участников (ТЗ 005-b)

Миграция `supabase/migrations/20261211100000_owner_bookings.sql`, тест `supabase/tests/rls_005b_owner_bookings.sql` (37 проверок).

## Функции (для вошедших, `authenticated`)
| Функция | Что делает |
|---|---|
| `list_bookings()` | активные брони желаний в живых списках, где я участник: `item_id, wish_id, mine, name, anonymous, hidden, booked_at`. Маскировка на сервере: анонимная бронь или «Только анонимно» → `name = null, anonymous = true`; «Сюрприз» и я редактор → `hidden = true`, ни имени, ни признака анонимности (кроме моей брони). `guest_id`, `booker_user_id` наружу не уходят |
| `member_book(item, anonymous)` | бронь участника (зритель или редактор), `booker_user_id = auth.uid()`, имя — из профиля (`display_name`, иначе «Участник»); режим имён списка как у гостя. Статусы `ok / taken / disabled / gone / forbidden`. Доступ по ссылке не нужен — только «Бронирование» включено |
| `member_cancel(item)` | отменить свою бронь (`booker_user_id = я`) → `ok / not_found` |
| `unbook(item)` | «Снять бронь» (D-132): любой редактор живого списка, любую активную бронь → `ok / not_found / forbidden` |

Таблицы `bookings`, `guests` для `anon`/`authenticated` по-прежнему закрыты.

## Правила — триггеры
- `wishes_check_booked` (before insert/update of status): статус `booked` ставится только при активной брони (её создают `guest_book`/`member_book` до смены статуса). Вручную — ошибка `booked_without_booking` (23514).
- `wishes_close_booking` (after update of status): `gifted` → бронь `fulfilled`; `purchased` или `active` → `cancelled`. Вернули «Подарили» обратно — бронь уже закрыта, желание свободно.
- `list_items_trash_booking` (after update of deleted_at): желание ушло в корзину и больше нигде не лежит → бронь `cancelled`, `booked → active`. Удаление списка (`soft_delete_list`) кладёт желания в корзину — срабатывает тот же триггер. После восстановления желание свободно.
- Правка полей и перемещение (`update_wish`, смена `list_items.list_id`) статус не трогают — бронь остаётся (она на `wish_id`).

## Приложение
- `WishItem.booking` (`Booking | null`) из `list_bookings` — в том же снимке, что и сетка (`load()` в `AppData.tsx`). Новая бронь или отмена гостем меняет `wishes.status` → событие Realtime по `wishes` → `sync()` перечитывает всё, включая брони. Включили «Сюрприз» — событие по `lists`.
- `unbook`, `memberCancel` — сразу на экране (`freeWish`), `memberBook` ждёт ответ (нужен «занято»).
- Сетка «как в Pinterest» — общий `src/components/Masonry.tsx` (гостевая страница и все сетки списка). Колонки по ширине: телефон — 2, компьютер — от 190 px (гость — от 180 px).
- `WishCard` получил `booking` (метки 0.12 без приглушения фото, имя под карточкой); при метке брони аватар добавившего переезжает в правый верхний угол фото.
- Карточка (`WishSheet.tsx`): у редактора блок брони под ценой (0.19), кнопки брони — под статусом; у зрителя — блок и кнопки как у гостя внизу шторки. Статус `booked` показывается как «В желаниях», выбор «В желаниях» ничего не меняет; «Куплено» — через диалог 0.23; удаление — через диалог 0.22 (без «Отменить»).
- Форма брони и «Готово» — те же компоненты, что у гостя (`BookForm` с `profileName`, `DoneSheet` без `url`).
