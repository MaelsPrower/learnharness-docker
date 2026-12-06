# LearnHarness Server Edition: архитектурный аудит и план

Дата: 6 декабря 2026 года. Статус: предложение для согласования, реализация не начата.

## 1. Границы и воспроизводимость исследования

Изучены публичные исходники, а не работающий сервер организации:

- upstream `amosblomqvist/learnharness`, тег `v0.8.0`, commit `0aecb368fd47d4ad679949664c581cff74f9cce2` (объект аннотированного тега `7053a9adac6f2d02a0eb55576df2ef060623021e`);
- сборочный репозиторий `MaelsPrower/learnharness-docker`, commit `97715df64c9b8a5fc071b85f6d27c54e4e2434ad`;
- локальные копии: `C:/LearnHarness/upstream` и `C:/LearnHarness/packaging`.

Прочитаны AGENTS.md, основные архитектурные и development guides, custom providers, getting started, композиция промптов, документация plugin host, package.json, основные поля lockfile, next.config.ts, build-server.mjs, Dockerfile и build workflow. Проверены ключевые реализации и найден существующий тестовый охват. Это статический аудит; полное построчное исследование всех маршрутов и всех сторонних зависимостей должно продолжиться в соответствующих этапах реализации.

Рабочие Gatekeeper, Strata, SearXNG, volumes, сети и latest не изменялись. К частным адресам не обращались. Доступность SearXNG именно из контейнерной сети пока не проверена. Реальные возможности модели, производительность и безопасность всей системы этим аудитом не сертифицированы.

## 2. Итоговое архитектурное предложение

Сохранить Next.js, Pi Agent Framework, существующие JSON/JSONL-форматы и upstream-разделение слоёв. Начать с упорядоченных патчей к закреплённому commit. Не хранить вторую изменённую копию приложения в сборочном репозитории. Пересмотреть переход на fork после MVP и инвентаризации объёма локализации; полный перевод frontend может сделать патчи слишком дорогими в сопровождении.

Managed Mode реализовать как серверную административную политику поверх существующих настроек с единым механизмом конфигурации custom provider. Блокировки обязательны на сервере и при вызовах plugin inference, а UI показывает эффективные значения и источник управления. Нельзя ограничиться readonly полями frontend.

Первый многопользовательский пилот: два отдельных процесса/контейнера, два data/auth profile, проверенная личность на защищённом proxy и статическое соответствие личности backend. Ни переключения глобального data root, ни нового tenant ID во всех записях для первой версии не требуется.

## 3. Фактическая структура и точки изменения

| Область | Фактические файлы / ответственность | Предполагаемые изменения |
|---|---|---|
| HTTP и страницы | `app/api/`, `app/page.tsx`, `app/chat/`, `proxy.ts` | readiness, managed mutations, диагностика, политика доступа |
| UI | `components/setup-dialog.tsx`, `components/settings/{agent-section,keys-section,model-menu}.tsx`, `components/chat.tsx` | optional Vision, Search availability, readonly infrastructure, перевод |
| Контракты | `src/core/settings.ts`, `settings-resolution.ts`, `search.ts`, `auth-keys.ts`, `custom-provider-auth.ts` | административные контракты, capabilities, keyless search |
| Composition | `src/server/stores.ts`, `chat-handler.ts`, `jobs.ts`, `model-catalog.ts` | effective managed policy, readiness, recovery |
| Custom provider | `src/server/custom-provider.ts`, `custom-provider-http.ts`, `custom-provider-auth.ts` | общий connect service, bootstrap без подделки binding |
| Inference | `src/agent/models.ts`, `worker-request-admission.ts` | image capability guard, настройки лимита, будущий общий admission |
| Tools/workers | `src/agent/tools.ts`, `tools/{jobs,read,show-image,pdf-read,web,safe-fetch,fs-shared,file-access}.ts`, `subagents/` | фактическое исключение инструментов, boundary checks, восстановление jobs |
| Persistence | `config.ts`, `src/store/{settings,auth,chats,jobs,graph,prompt-overrides}.ts` | строгий bootstrap, сохранность неизвестных полей, backup contract |
| Prompts | `src/agent/prompt-segments.ts`, `teacher-agent.ts`, `side-chat.ts`, `prompts/`, worker implementations | единая языковая настройка и профиль без замены методологии |
| Plugins | `src/server/{plugins,plugin-host}.ts`, plugin inference/submission contracts, `plugins/`, `core-plugins.json` | административный allowlist, image/file/network policy |
| Упаковка | `next.config.ts`, `scripts/{build-server,smoke-server,smoke-provider-runtime}.mjs` | curated standalone payload, Linux native/browser gates |
| Поставка | Dockerfile, `.github/workflows/build.yml` | строгие патчи, CI/candidate/stable, provenance |

Новые модули для разбора env и server policy следует добавить в server/core с соблюдением ESLint import boundaries. Имена новых файлов и публичные контракты уточняются в плане конкретного изменения.

## 4. Конфигурация и LH-001

`UserSettings` — delta record; `resolveSettings()` дополняет фабричными значениями, но модели по умолчанию отсутствуют. `src/server/stores.ts` связывает хранилища и вызывает `syncCustomProvider()`. Конфигурация custom endpoint хранится в settings, авторизация и binding — в auth. Ключ из настоящего окружения имеет приоритет; это уже реализовано в `customAuthState()` через `authEnvRecord().realEnv`.

Существующий HTTP connect уже выполняет нормализацию URL, discovery, merge ручных IDs, проверку ревизии и запись пары auth/settings. `commit()` приватен в HTTP-модуле: не вызывать собственный HTTP endpoint из bootstrap и не копировать эту логику. Выделить общий application service и использовать его из HTTP и административной инициализации.

Сохранить порядок публикации auth → settings, штатный случайный binding ID и fail-closed при несовпадении пары. Сбой между файлами не является транзакцией с fsync. Ключ окружения не записывать в settings, логи или bootstrap manifest. При смене endpoint без административного разрешения запрещён даже discovery с прежним ключом.

Discovery имеет штатные ограничения 15 с, 8 MiB, 10000 моделей. 401/403, redirect и нарушения лимитов фатальны даже при ручных IDs; нефatal discovery допускает штатный fallback. Context pin задаёт бюджет запроса, а не размер контекста backend. Reasoning capability и выбранный thinking level — разные параметры: значение `LH_MODEL_REASONING=off` требует точного документированного отображения на эти две сущности.

Особый риск: `readSettings()` возвращает null и при отсутствии файла, и при повреждении/ошибке чтения; sanitizer и повторная запись не гарантируют сохранение неизвестных полей. Managed bootstrap обязан различать ENOENT, повреждение и неподдерживаемую версию, не начинать «первый запуск» поверх испорченного профиля и сохранять несвязанные raw-поля. Это требует отдельного тестируемого механизма merge/validation, а не прямого `writeSettings({...readSettings()})`.

Предлагаемый порядок: parse/validate env → строгая загрузка профиля → сверка административного target → discovery/валидация моделей → штатная публикация binding → назначение Strong/Cheap → health status. Повторный запуск с тем же effective config не переписывает профиль и binding. Ошибка сети оставляет данные и последнюю допустимую конфигурацию, показывает безопасную диагностику, без restart loop и автоматического fallback к другим провайдерам. При изменении административного target несовпадающий старый target не должен продолжать получать новые запросы.

Manual сохраняет штатное поведение. Managed защищает endpoint, auth mode, модельные ограничения, search target, provider allowlist и file policy; сервер отклоняет изменения защищённых полей во всех mutation routes. Требуется явное решение о том, какие модельные роли пользователь вправе переназначать.

## 5. Vision: зависимости и требуемые ограничения

`slotsConfigured()` в `src/core/settings.ts:320` требует три слота. Его используют SSR страницы home/new/chat и setup UI. Проверки отдельных операций уже разрешают роли независимо: `resolveRoleSpec()` возвращает undefined без слота, скрытой обязательной подстановки Strong вместо Vision в этом resolver нет.

`ROLE_SLOT`: Teacher/Prober/SideQuestion — Strong; Researcher/DemoBuilder/Extractor/Auditor — Cheap; VisualMaker/PdfReader — Vision. Переопределения ролей и явная модель сохранённого чата должны проверяться отдельно от наличия Vision-слота.

Критическая особенность: `piEngineForSpec()` в `src/agent/models.ts` использует `permitImages()` и при создании engine, и при каждом custom request. Это разрешает image payload независимо от заявленной модальности. Изменить только onboarding недостаточно.

| Путь | Поведение в текстовом режиме |
|---|---|
| Teaching, probing, practice, extraction, audit, side chat | Работают на своих текстовых ролях |
| Visual maker, PDF annotation, визуальная проверка | Не регистрировать модельные инструменты без подходящего image-capable engine |
| PdfReader worker с render/inspect | Недоступен без image capability; recovery возвращает явное состояние, не переназначает модель |
| Researcher `pdf_info`, `pdf_extract`, `pdf_search` | Сохранить: `tools/pdf-read.ts` уже отделяет их от `pdf_render` |
| Graph PDF import | Сохранить локальную конверсию текста; OCR отсутствует, image-only страницы пропускаются |
| `read`, show_image, learner images, plugin submission images | Проверять реальный получающий engine; не отправлять неподдерживаемый payload |
| Сохранённые snapshots/artifacts | Сохранять просмотр и историю независимо от текущего Vision |
| DemoBuilder | Cheap-роль сама по себе не доказывает text-only совместимость: screenshot feedback требует отдельного capability gate |
| Plugin tools/workers/inference | Проверять capabilities на общей границе запроса и при регистрации инструментов |

Предлагается единый расчёт доступных capabilities из фактической модели роли и административной политики. Наличие любой Vision-модели не разрешает изображения текстовой модели основного диалога. Защита на границе запроса обязательна также для истории старой сессии с изображениями: отказ с понятным предложением выбрать совместимую модель, без изменения сохранённой истории и без молчаливого удаления изображений.

Полноту Vision-аудита подтвердить тестами цепочек `teacher-agent → tools/jobs → runner → worker → models`, plugin contributions и восстановленных jobs. Найденные paths — карта для реализации, не доказательство отсутствия иных image-producing paths.

## 6. SearXNG: LH-003

Существующая точка расширения — `SearchProvider` в `src/core/search.ts`, адаптеры и выбор в `src/server/search.ts`, injected `web_search` в `src/agent/tools/web.ts`. Сейчас activation строго основан на API key, resolver возвращает key, а `searchProvider()` требует его для любого backend. Нужна отдельная доступность keyless backend, а не фиктивная запись в auth.

Текущий `SearchHit` содержит только title/url/snippet. Не расширять его произвольными датами и метаданными. `content` преобразовать в ограниченный snippet; engine/реальную дату можно добавить как optional provenance только при наличии потребителя и согласованной схемы. Сохранить порядок автоопределения пяти штатных backend и отсутствие fallback при явно выбранном недоступном backend.

Добавить валидируемый конфиг, `searxngProvider`, status и UI Providers/Search. URL строить через URL/URLSearchParams, `q`, `format=json`, language и safesearch. Внешний signal сейчас отсутствует в `search(query,count)`: расширить порт optional options с AbortSignal и передать его от tool execution, сохранив совместимость старых адаптеров.

На чтении ограничить поток байтов, число результатов и длины строк; не доверять одному Content-Length. Валидировать объекты, HTTP(S) URL, удалять дубли, обрабатывать пустые результаты и частичный отказ engines. Использовать фиксированные безопасные сообщения для 403/429/5xx, invalid JSON, timeout/cancel; не включать response body или запрос пользователя в логи. Не следовать redirect на произвольный адрес. Административный private endpoint доступен лишь специализированному адаптеру, а не model-controlled fetch.

Официальная API-документация подтверждает GET `/search`, необходимость включить JSON format и 403 для отключённого формата: https://docs.searxng.org/dev/search_api.html . Реальное значение language и доступность JSON проверить на установленном сервере из изолированного тестового контейнера, не из публичного CI.

## 7. Production runtime и образ

package.json — 0.8.0, Pi 1.7.0; lockfile v3 фиксирует Next 16.4.6. `npm test` содержит POSIX assignment `NODE_ENV=test`: полноценные gates лучше выполнять в Linux amd64 на Node 26 с locked dependencies, не менять test script ради Windows-аудита.

Dockerfile запускает `next start` через npm при `output: standalone` и копирует весь build tree. `scripts/build-server.mjs` уже добавляет public/static, plugin-loader, core plugins и authoring bundle, проверяет утечки data/auth/env, удаляет build-only payload и проверяет external-module links. Использовать этот механизм после build и provider-runtime smoke; в final stage копировать curated standalone и запускать `node server.js`, HOSTNAME=0.0.0.0, PORT=3000.

Нельзя механически исключать все dist/data: next.config.ts документирует потерю runtime Pi/provider dependencies из-за широких tracing excludes. Сохранить PDF worker/fonts, canvas/resvg native binaries, Photon WASM, prompts, Puppeteer dependencies и plugin payload. Не делать слепой `npm prune` внутри curated tree.

Сначала доказать функциональную эквивалентность, затем оптимизировать. Закрепить base image digest, Node и целевой amd64; runtime node UID 1000, init и проверка SIGTERM/дочерних Chromium. Writable paths: data/auth, temp/jobs/browser profiles, при необходимости Next cache — определить трассировкой тестового запуска. Read-only rootfs проверять после этого. Healthcheck отделить от готовности модели: недоступный Strata не должен вызывать бесконечные рестарты.

## 8. Хранение и фоновые задачи

`config.ts` определяет глобальные пути из env при загрузке модуля; stores — один владелец профиля. Chats/jobs хранят JSON, graph — связанные JSON/JSONL ledgers, настройки/overrides/plugin data — отдельные файлы. Atomic rename отдельных записей не даёт транзакций между файлами. Более новые версии chat/graph отвергаются; counters формата не равны версии приложения.

`subagents/runner.ts` запускает независимые workers, `server/jobs.ts` доставляет результат живому агенту или будит сессию. Завершение worker не равно доставке; saved marker подтверждает доставку. Restart recovery может восстановить builtin worker; exactly-once внешних вызовов не гарантируется. `/api/events` — недолговечные уведомления, stream чата — отдельный канал. Отключение браузера не отменяет агент.

Существующий `worker-request-admission.ts` ограничивает фоновые model streams, по умолчанию 8; permit освобождается до выполнения инструментов/ожидания детей. LH_WORKER_CONCURRENCY=1 связать с этим механизмом. Он не ограничивает foreground и другие контейнеры. Для общего admission сначала выяснить возможности существующего шлюза; лимитировать отдельный model request до окончания stream, а не весь turn, иначе вложенные workers могут заблокироваться. Добавить отменяемую bounded queue, отдельные классы foreground/background и понятные статусы ожидания.

Backup: остановить единственного writer, сохранить полный data/auth profile, права, checksum manifest, app revision и версии форматов; зашифровать/ограничить доступ. Проверять восстановление на отдельном volume без реальных inference вызовов. Не импортировать production stores для «чтения версии»: инициализация graph может удалять retired ledgers. Rollback образа допускается только при совместимых форматах, иначе восстановить согласованную резервную копию. Старые records не удалять автоматически.

## 9. Безопасность: фактические границы

1. `proxy.ts` вызывает `apiRequestRefusal()`. Web-mode проверяет Host/Origin, но не личность; IP literals допускаются, а non-browser writes без Origin/Sec-Fetch-Site проходят эту проверку. `LH_ALLOWED_HOSTS` не является авторизацией. Маршрут plugin document conversion исключён из proxy matcher и проверяет границу в handler — включить в отрицательные тесты.
2. `src/server/file-access.ts` уже имеет seam для allowed folders, но отсутствие preferences означает restricted=false. `fs-shared.ts` блокирует известные secrets/canonical aliases, что не заменяет deny-by-default. Managed policy должна аддитивно ограничивать все readers и не позволять пользователю снять ограничение. Для symlink/TOCTOU нужны тесты фактического открытия, не только path.resolve prefix.
3. `safe-fetch.ts` уже проверяет фактический remoteAddress через undici connector до отправки HTTP bytes; учитывает DNS, redirect и mapped IPv6. Сохранить это для model-controlled web/PDF fetch. Проверка не запрещает само установление TCP-соединения; для строгого сетевого запрета нужна egress граница.
4. `tools/web.ts` имеет Jina Reader fallback `r.jina.ai`. Это дополнительный внешний сервис даже при локальных AI/search. В серверном профиле отключить по умолчанию или явно разрешать политикой. Ответ web fetch также требует реального streaming byte limit: текущая проверка Content-Length недостаточна.
5. `subagents/headless.ts` фильтрует схемы generated HTML, но разрешает все HTTP(S) адреса; это не блокировка LAN/metadata. Chromium fallback запускается с `--no-sandbox`. Нужны Linux sandbox feasibility test и независимое ограничение сети/файлов browser execution. Контейнер с доступом к Strata/SearXNG сам по себе не изолирует Chrome от этих API.
6. Backend плагинов — доверенный Node-код в процессе с доступом к env/fs/network. Ограничения Plugin API не изолируют вредоносный backend. В пилоте только проверенный административный allowlist; запрет установки/включения неразрешённых пакетов и произвольного backend-кода на сервере. Core plugins также проверить по коду и image flows.
7. Отдельные volumes не защищают от неправильной identity routing или proxy bypass. Backend-порты не публиковать наружу, удалить недоверенные identity headers, авторизовать каждый запрос, SSE, assets и logout/reconnect; forwarded headers доверять только известному proxy.

До закрытия этих gates MVP допускается лишь в изолированном тестовом окружении. Ограничения модели в prompt не считать механизмом безопасности.

## 10. Локализация и образовательные профили

В изученной settings resolution нет locale/learningLanguage. Предлагается typed dictionary en/ru без привязки маршрутов к locale: frontend уже компонентный, перевод не требует смены маршрутизации. Выбор библиотеки утвердить после небольшого прототипа SSR/client hydration, pluralization и plugin integration. Использовать Intl для дат/чисел, CI для одинаковых ключей и параметров; локализовать API errors через стабильные codes, не переводить persisted statuses и tool schemas.

Learning language отдельно от UI locale. Общий language context передавать через agent/worker composition, включая side questions и compaction. Простое добавление нового shared fragment не покрывает Practice: там явный allowlist; фоновые инструкции также находятся в реализации workers. Сохранить override switches и файлы, не редактировать десятки prompt-текстов. Удалить Docker printf только одновременно с новым механизмом.

Образовательный профиль — дополнительный ограниченный контекст поверх штатных ролей, с возможностью выключения. Тексты и правила приоритета language/profile/пользовательских override согласовать отдельно. Профиль не выдаёт доступ к инфраструктуре и не меняет модель оценки знаний.

## 11. Сопровождение и CI/CD

Текущий build.yml ежедневно запрашивает последний upstream release, использует actions по mutable tags и сразу публикует latest и upstream tag. Отдельных test/publish jobs нет; permissions packages:write выданы workflow целиком. Это первый риск поставки, который следует устранить до публикации собственных изменений.

Предлагаемая структура: `UPSTREAM_VERSION` + upstream commit manifest, `patches/series`, strict apply script, `config/`, `deploy/`, `tests/`, `docs/`; workflow CI, candidate build, stable release, upstream-check. `git apply --check` и применение в указанном порядке без пропуска, fuzzy patch fallback и загрузки main. CI проверяет чистое восстановление модифицированного дерева из commit+patches.

Upstream-check только сообщает о стабильном релизе. Candidate зависит от всех gates и публикует immutable revision tag/digest; mutable candidate лишь указатель. Stable после административного утверждения продвигает уже проверенный digest, без новой непроверенной пересборки. GH environment protection и право утверждения отдельно согласовать. Сохранять прежние stable digest и проверять откат.

Все actions закрепить полными проверенными SHA, build secrets не передавать аргументами, registry token доступен только publish job. Генерировать SBOM/provenance, проверять зависимости и образ, определить политику исключений уязвимостей. Закреплённые версии сами по себе не доказывают побитовую воспроизводимость: провести две чистые сборки и сравнить manifests/содержимое, учесть timestamps и package downloads. OCI labels должны связывать образ с обеими ревизиями и исходным кодом.

Сохранить LICENSE/авторство, распространять точный соответствующий исходный код с патчами, lockfiles, инструкциями и модификациями. В сетевой редакции предусмотреть доступное предложение получить исходники соответствующей версии. Это технический план выполнения требований лицензии; релизная проверка лицензирования ещё не проводилась.

## 12. Порядок реализации и проверки

| Изменение | Результат и основной gate |
|---|---|
| M1-A: фиксация исходников и CI | strict patches, baseline checks; нет автопубликации latest |
| M1-B: standalone runtime | curated Linux amd64 image, provider/server/browser smoke, graceful stop |
| M1-C: managed provider | env parser, общий connect service, idempotency, binding/crash/key rotation tests |
| M1-D: optional Vision | readiness + registry + transport/recovery/plugin gates, text Teaching/Practice |
| M1-E: SearXNG | keyless activation, fake JSON server, cancel/limits/status/UI regression |
| M1-F: learning language | все роли и override compatibility, без изменения методологии |
| M1-G: серверная политика | deny-by-default, external providers/plugins lock, browser isolation, отрицательные security tests |
| M1 acceptance | полный offline regression и изолированный deployment; реальный Strata отдельно |
| M2 | оптимизация после эквивалентности, UI en/ru, согласованные профили |
| M3 | identity/proxy, два профиля, global admission, administration/backup/restore, two-user negative E2E |

Каждый пункт — отдельное reviewable изменение/коммит с документацией и проверками; не публиковать latest в рамках реализации.

Baseline и каждый release candidate: `npm ci`, `npm run plugins:setup`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`; затем `node scripts/smoke-provider-runtime.mjs`, `node scripts/build-server.mjs`, `node scripts/smoke-server.mjs --isolated --browser`. Проверить local Chromium prerequisites и использовать Linux amd64/Node26. Smoke проверяет exercised runtime, а не все сценарии учебной методологии.

Использовать существующие suites `custom-provider-{boundaries,route,restart,lifecycle}`, `settings-{pure,resolution,body,store}`, `agent-image-paths`, `native-input-images`, `learner-image-snapshots`, `pdf-{reader,ops}`, `researcher-pdf`, `practice-flow`, `chat-flow`, `job-delivery-recovery`, `worker-request-admission`, `worker-admission-integration`, `search`, `web-search`, `golden-fixtures`, `prompt-overrides`, `plugin-*`. Добавить focused tests новых требований, не подменять регрессии snapshot-обновлениями.

Fake OpenAI server: models, SSE, tool calls/results, отказ, cancel, большой контекст, compaction, queue/restart. Fake search: Unicode, JSON403, 429/5xx, timeout/cancel, broken JSON, oversized/chunked body, duplicates, partial engines. Никаких запросов к production LAN в GitHub Actions.

Browser E2E: пустой profile → Teaching → probing → ответ → plan → question → Practice → research → graph → reopen/reconnect/restart; без Vision и с Vision. M2 добавляет ru/en и layout. M3 добавляет две identity, чужие chat/job/file/event IDs, forged headers, direct backend bypass, CSRF/logout/expired session. Security tests также проверяют secrets, managed writes, symlink/traversal, redirect/DNS SSRF, browser egress, plugins и bounded resources.

Live Strata и фактический SearXNG — только после offline gates на отдельном экземпляре с синтетическими данными. Измерять TTFT, tokens/s, calls/turn, tool errors, queue wait, CPU/RAM и влияние на Gatekeeper. Успешные технические сценарии не являются подтверждением педагогического качества.

### Фактически выполненные проверки

Клонированы оба публичных репозитория; разрешены commits; upstream оставлен на v0.8.0 detached HEAD. Проверены ключевые контракты, scripts и test entry points. Исходники приложения, Dockerfile и workflows не изменялись. Автотесты, сборка Docker, smoke, browser E2E и live API checks не запускались: этот этап ограничен статическим аудитом и согласованием плана. Это не результат «все проверки пройдены».

## 13. Решения заказчика перед реализацией

1. Утвердить M1 и patch-based сопровождение с пересмотром решения о fork перед массовой локализацией.
2. Managed: какие настройки доступны учащемуся; разрешены ли role overrides, смена языка/profile и какие core/community plugins нужны пилоту? Рекомендуется закрыть инфраструктуру, оставить пользовательский язык и разрешённые учебные параметры.
3. Как администратор явно разрешает перенос env key на новый endpoint? Рекомендуется отдельное подтверждаемое административное действие, по умолчанию отказ.
4. `LH_MODEL_REASONING=off` означает отключение request thinking, декларацию отсутствия capability или оба? Также подтвердить фактический backend context и допустимый output budget.
5. Есть ли OIDC/защищённый proxy и существующий inference gateway с admission/queue/cancel? Нужны их возможности и доверенная сетевая схема до выбора конкретной интеграции; новую систему автоматически не разворачивать.
6. Какие домены, stable user IDs, каталоги учебных материалов и разрешённые внешние сервисы использовать? Разрешён ли Jina? Предлагается запрет по умолчанию.
7. Допустим ли отдельный изолированный browser worker для generated demos, если безопасный Chromium в основном контейнере не удаётся подтвердить? До решения соответствующий сценарий не считать прошедшим security gate.
8. Кто утверждает stable release, политика vulnerability exceptions, сроки/место/шифрование backup и ожидаемые RPO/RTO?

Адреса и ключи в публичный образ не зашивать. Доступ к production серверу для утверждения этого плана не требуется. Переход к изменениям приложения — после согласования архитектуры, как прямо предусмотрено техническим заданием.
