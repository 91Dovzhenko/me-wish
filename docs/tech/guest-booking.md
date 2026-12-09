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
