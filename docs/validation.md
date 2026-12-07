# Результаты разработки Milestone 1

Дата: 6 декабря 2026 года. **Статус: локальный development candidate, этап не принят.**
Рабочий Gatekeeper, Strata, SearXNG, существующие volumes и тег latest не изменялись.
Обновление 7 декабря: коммиты опубликованы в GitHub, ветка `server-edition-milestone-1`,
draft PR https://github.com/MaelsPrower/learnharness-docker/pull/1. Результат Linux CI
и продолжение в Cloud приведены ниже; исторические Windows-результаты сохранены.

## Продолжение в Linux Cloud, 7 декабря

Итоговый quality [CI commit 9535f39](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47758440884)
прошёл полностью: **5816 pass, 0 fail, 0 cancelled, 4 skipped**, включая оба browser
smoke и upload evidence. Для снятия отдельного Docker-блокера добавлен
[Docker check без публикации](docker-check.md). Его результаты оцениваются отдельно
от quality CI; наличие workflow ещё не доказывает прохождение image/scan/SBOM gates.
Первый [Docker check #1](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47817050101)
уже собрал image и сохранил SBOM/scan evidence на GitHub-hosted runner. HTTP/runtime
проверки прошли; исправлено ошибочное требование smoke exit code 0 вместо допустимого
POSIX SIGTERM 143. Scan обнаружил 140 HIGH / 4 CRITICAL package findings (80 unique
CVEs), 0 secrets и остаётся release blocker. Подробности и digest — в [отчёте](docker-check.md).

Проверен [CI исходного PR commit 6e13d77](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47752431377).
Полный Linux regression: **5820 tests, 5816 pass, 0 fail, 4 skipped**. Production
dependency audits root/плагинов, typecheck, lint, production build, provider-runtime,
standalone packaging и Managed browser smoke прошли. Единственный красный шаг —
`smoke-server.mjs --isolated --browser`, остановившийся на plugin Markdown.

Причина воспроизведена в Cloud: `waitMarkdownPlain` ожидал замены диаграммы, а fixture
запускал замену только после `aria-busy`. Закреплённый upstream уже использует
синхронный Pele: в failure DOM был готовый SVG «Updated finish», без `aria-busy`.
Патч 0016 требует наблюдения настоящего SVG перед заменой на plain snapshot и
сохраняет проверки отсутствия старой диаграммы, изображений/controls, abort/dispose,
remount и teardown при отключении плагина.

После открытия следующих browser stages обнаружены другие устаревшие ожидания
этого же upstream smoke. Page-origin picker проверяется как main-pane view;
dialog/Settings-origin по-прежнему требует modal boundary. Settings должен сохранять
тот же picker/selection, изолировать его через host `aria-hidden`/`inert`, удерживать
клавиатурный фокус и возвращать его после закрытия. Surface title проверяется как
accessible name без добавленного host heading — это контракт `PluginSurfaceProps`.
Многострочный ответ вставляется через Puppeteer `sendCharacter`, без клавиатурных
Enter от `Locator.fill`; Shift+Enter редактирует, Mod+Enter отправляет точные bytes
ответа с отдельным thinking. Проверки результата/истории/повторной отправки сохранены.
Fake `/models` явно объявляет image input только у `session-fixture`, реально
принимающего PNG; admission/question fixtures остаются text-only. До этого
отсутствие modality metadata корректно вызывало M1 image refusal на HTTP boundary.
Reading/answer thinking images различаются по отдельным host containers, а не
устаревшей подписи: оба блока теперь штатно называются `YOUR THINKING`.

Патч 0017 делает два mock-only helper-lifecycle tests независимыми от установленного
Electron: override задаёт только синтетический путь для уже подменённого spawn.
Electron 44 больше не пытается скачать бинарник при `require` внутри этих tests.
Оба tests прошли локально; override восстанавливается после fixture.

Локальная среда: Linux amd64, Node **26.14.0**, Chromium **156.0.8078.79** со штатной
песочницей. Typecheck, lint, production build, provider-runtime, build-server и
Managed browser smoke прошли. Actionlint **1.7.12** проверил workflows; shellcheck
в этом запуске не выполнялся. Plugin smoke сохраняет JSON и screenshots через
`--evidence-dir`; CI загружает evidence после обоих smoke с `if: always()`.

Итоговый `--isolated --browser` **прошёл полностью**: 23 итоговых assertions,
16 Markdown proof records, native questions, image-only message/Practice,
три image channels в persisted result и actual provider payload, retry, stale-target
refusal и teardown при disable. Evidence: `.build/evidence/plugin-browser-passed/`;
Managed proof: `.build/evidence/managed/`; логи: `.build/evidence/logs/`.
Каталоги содержат синтетические данные и не коммитятся. Все 17 патчей строго
применены в новом checkout, четыре изменённых файла совпали побайтно с проверенными.
Тесты сборочного репозитория: **3/3 pass**.

Первый локальный полный прогон до исправления Electron fixture: **5820 tests,
5813 pass, 2 fail, 1 cancelled, 4 skipped**. Один fail и связанная cancellation
относятся к попытке скачать Electron; оба исправленных helper tests затем прошли
**2/2**. Второй fail — process-group cleanup в Cloud без reaper, разобран ниже.
Этот первый прогон не выдаётся за зелёный полный regression итогового commit;
для него остаётся обязательным новый GitHub-hosted CI.

Cloud PID 1 не подбирает orphan zombie-процессы: исходный process-group test получил
ошибку при ожидании `ESRCH` после SIGKILL. Без изменения test или production cleanup
все **4/4** tests `learner-image-smoke-lifetime` прошли под временным Linux subreaper
(`PR_SET_CHILD_SUBREAPER`), который выполняет обычный `waitpid` для принятых потомков.
Это отдельное ограничение локальной среды, не исключение из CI gate.

Первый Docker build остановлен во время установки системных зависимостей: на диске
Cloud осталось менее 1 GiB. После проверок удалены созданные здесь `node_modules`
и `.next`, освобождено 6.2 GiB. Повторный build commit `c4c683d` строго восстановил
17 патчей, но VFS daemon получил `ResourceExhausted` / `no space left on device`
при подготовке слоя `WORKDIR /source`, ещё до `npm ci`. Для доверия Cloud proxy
использовался временный Dockerfile с secret-mounted CA; проверка TLS не отключалась.
Удалён только cache этих build по точным IDs; прежний образ/volumes не менялись.
Финальный образ, container smoke, scan и SBOM **не получены**: Docker gates требуют
другого daemon/большего диска. Лог: `.build/evidence/logs/lh-docker-final.log`.
Milestone 1 остаётся development candidate; acceptance blockers ниже сохраняются.

## Исходники

Upstream v0.8.0 закреплён на `0aecb368fd47d4ad679949664c581cff74f9cce2`.
Изменения распространяются только упорядоченными патчами из `patches/series`.
Чистый checkout восстановлен скриптом, Git-дерево после патчей сравнивается с рабочим
checkout. Это проверка восстановления исходников, не доказательство побитовой повторяемости Docker layers.

## Выполненные проверки

Среда разработки: Windows, отдельный Node **26.14.0**, npm из этого дистрибутива,
синтетические временные профили и fake loopback endpoints.

| Проверка | Фактический результат |
|---|---|
| Подготовка закреплённого upstream и строгие patches | Успешно; конфликтующий/повторный патч останавливает подготовку |
| Тесты сборочного репозитория | 3/3 успешно |
| Actionlint 1.7.12 | YAML/workflow expressions проверены; shellcheck отдельно не запускался |
| Целевые проверки новых функций и связанных регрессий | 268/268 успешно |
| Дополнительные search/managed-policy проверки | 47/47 успешно, включая отсутствие paid search fallback |
| Allowlist: ранее включённый backend не исполняется, direct enable запрещён, reviewed ID допускается | Успешно на реальном plugin host с marker fixture |
| Native Vision slot validation для четырёх OpenRouter fixtures | 5/5 успешно; текстовые модели отвергаются только для Vision |
| Typecheck и lint | Успешно; после последних небольших изменений дополнительно проверены затронутые файлы |
| Production build | Успешно; сохраняются upstream tracing warnings о динамических файловых путях |
| Provider-runtime smoke | Успешно: 10 native chat implementations, OAuth transport initialization, zero network attempts |
| build-server.mjs | Успешно: curated payload, secrets/data refusal, core plugins, static assets |
| Managed standalone/browser smoke | Успешно: пустой профиль, env key/binding, Strong/Cheap без Vision, native вопрос, выбор и сохранение ответа, повторный запуск с историей, Practice problem tool |
| Upstream isolated server probes | Запуск и `/api/graph`, `/api/models`, `/api/settings`, `/api/plugins` подтверждены; core/community plugin runtime проверки прошли |
| Upstream `--isolated --browser` | **Неуспешно**: timeout 30000 ms на `public display-only Markdown in view and dialog`; gate не ослаблялся |
| Полный прогон на восстановленных исходниках | **5776 тестов: 5700 pass, 58 fail, 18 skipped**; общий gate красный |
| Аудит production npm dependencies | Root и все пять source-plugin packages: **0** найденных уязвимостей после точечных lockfile updates |
| Полный npm audit, включая dev-toolchain | 14: 13 Moderate, 1 High (`tar` в Electron toolchain), 0 Critical |
| Docker build/container scan/SBOM | Не запускались локально: Docker недоступен; настроены отдельными CI gates |
| GitHub Linux amd64 CI | 7 декабря запущен через PR; результат доступен в GitHub Actions |
| Реальная Strata/SearXNG, Gatekeeper load, rollback | Не выполнялись |

Полный прогон относится к snapshot с патчами 0001–0014. Последующие ограничения
поиска/catalog refresh проверены целевыми тестами и typecheck; полный Linux прогон
всё равно обязателен. Выводы проверок не следует переносить на непроверенные реальные endpoints.

## Что проверяет Managed browser smoke

`scripts/smoke-server-edition.mjs` запускает собранный standalone с новым temp profile
и fake OpenAI-compatible сервером. В окружение дочернего процесса не наследуются реальные
provider keys, subscriptions и debug flags. Fake transport проверяет Bearer, язык,
отсутствие image payloads и недоступных инструментов в реальном request tool registry.

Браузер открывает сохранённый вопрос без setup dialog, выбирает Linux, отправляет ответ
и дожидается следующей реплики. После остановки/старта проверяются история и неизменность
settings. Затем Practice создаёт native problem с заранее сохранённым решением.
Граф extraction отключён только в этом узком fixture, чтобы не смешивать foreground proof
с отдельными graph/extraction regression suites. Поиск имеет отдельные fake-server unit/integration tests.

Локальные снимки: `C:/LearnHarness/packaging/.build/evidence/managed-text-question.png`
и `managed-answer-saved.png`. Это синтетические данные; каталог .build не коммитится.
CI сохраняет такие screenshots как отдельный artifact.

## Неуспешные проверки и границы доказательства

Большая часть Windows failures связана с недоступными symlinks (`EPERM`), POSIX file modes,
SIGTERM/CLI fixtures, Windows child-env/TMP и абсолютными путями импорта. Их не отключали
и не выдавали за успешные security tests. По результатам полного прогона были исправлены
устаревшие контракты тестов для optional Vision/keyless SearXNG и отдельно перепроверены.
Нет доказательства, что все оставшиеся 58 failures являются только особенностями Windows:
для этого нужен Linux прогон и разбор каждого оставшегося сбоя.

Browser smoke дважды воспроизвёл timeout на обновлении plugin Markdown; основные API,
native plugin loading и предыдущие browser stages прошли. Причина timeout не установлена.
Наличие рабочего главного экрана и отдельного успешного Managed smoke не заменяет этот gate.

После dependency updates production audit root и plugin locks чист, но это не scan финального
образа. Оставшийся dev `tar` требует отдельного решения по Electron toolchain до заявления
о полностью закрытом dependency gate. Автоматический unsafe major update не выполнялся.

## Скан опубликованного MVP

7 декабря 2026 года Trivy 0.69.3 проверил опубликованный образ
`ghcr.io/maelsprower/learnharness-mvp@sha256:957e3f52ea132d53c75eef1231fab61fe48961920926772c458ce42db6c9407c`.
Результат: 140 HIGH и 4 CRITICAL по пакетам, 80 уникальных CVE, 0 найденных
секретов. У 118 находок сканер не указал исправленную версию. Все четыре
CRITICAL относятся к пакетам Debian: libglib2.0-0, libsqlite3-0, libxml2
и zlib1g. JSON сохранён в локальном `.build/mvp-security/trivy.json`.
Результат относится к этому дайджесту. Обновления пакетов требуют
повторного скана будущего образа.

## Разделение данных в пилоте

Хранилище LearnHarness привязано к процессу. Для изолированного пилота
используйте отдельный экземпляр контейнера на учащегося, с собственным
томом `/data` и отдельным доступом через прокси. Не подключайте один
том, общий каталог материалов или Docker socket к разным экземплярам.
Контейнер хранит рабочие данные в `/data/learning` и конфигурацию ключей
в `/data/auth.json`. Существующие данные остаются в томе владельца.

[Проверка GitHub Actions](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47886187437)
подтвердила разделение томов: каждый контейнер видел только свои
синтетические маркеры после повторного запуска.

Для входа пилот использует Caddy и HTTPS. Каждому аккаунту назначаются
свой DNS-адрес, хеш пароля, внутренний контейнер и том. Шлюз проверяет
пароль до передачи запросов страниц, API и потоков событий. Заголовок
Authorization удаляется перед передачей в LearnHarness. Каждый контейнер
принимает запросы через шлюз, его порты наружу не публикуются. Укажите
соответствующий DNS-адрес в LH_ALLOWED_HOSTS. Зарезервируйте отдельные
адреса и используйте разные пароли для аккаунтов.

Конфигурация шлюза находится в `deploy/Caddyfile`. Локальная проверка
Caddy 2.10.2 с двумя синтетическими серверами подтвердила ответы 401
без учётных данных и с паролем соседнего аккаунта. Запросы к странице,
API настроек и API событий со своими данными попадали только на свой
сервер, без передачи заголовка Authorization. Проверка через HTTPS
с реальными экземплярами LearnHarness остаётся частью приёмки. Конфигурацию
можно встроить в один Compose при финальной упаковке для Dockhand.

## Шаблон Dockhand для приёмки

`deploy/compose.dockhand.yaml` содержит встроенную конфигурацию Caddy,
два изолированных профиля, русскую локаль и параметры провайдера.
Docker Compose 2.40.3 разобрал шаблон без файла .env, а контейнер
Caddy 2.10.2 успешно выполнил `caddy validate` для встроенной конфигурации
с синтетическими хешами паролей. Для выпуска нужно закрепить дайджест
проверенного образа и прогнать стек целиком.

[Docker Check для e80cdc1](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47890965131):
сборка, запуск и изоляция томов прошли. Скан оставил 114 HIGH и
4 CRITICAL по пакетам, 57 уникальных CVE и 0 найденных секретов. Для
всех 118 находок сканер не указал исправленную версию.

## Проверка Debian 13 и HTTPS-шлюза

[Docker Check для 1c889dc](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47893350889)
подтвердил сборку Debian 13, запуск, SIGTERM, изоляцию томов и HTTPS-вход
через встроенную конфигурацию Dockhand с двумя реальными контейнерами.
Запросы к страницам и API настроек без пароля и с учётными данными соседа
получили 401. Со своим паролем оба аккаунта получили 200.

Trivy обнаружил 75 HIGH и 1 CRITICAL по пакетам, 34 уникальных CVE и
0 секретов. Для всех 76 находок не указана исправленная версия.
Оставшаяся CRITICAL: CVE-2026-6653, libxml2
`2.12.7+dfsg+really2.9.14-2.1+deb13u3`. Отчёт и SBOM сохранены в
`docker-check-evidence`. Проверка безопасности остаётся красной.

Симуляция APT на закреплённой базе Debian 13 подтвердила, что и
`chromium`, и `chromium-headless-shell` устанавливают затронутую
версию libxml2 через Mesa и LLVM. У полной сборки дополнительно есть
цепочка через shared-mime-info. Замена Chromium на headless-shell
сама по себе не закрывает CVE. Chromium сохранён для функций, которым
нужен локальный браузер.

## Текстовый образ без Chromium

[Docker Check для 15865ef](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47894912406)
собрал вариант `INSTALL_CHROMIUM=false` и подтвердил отсутствие Chromium
и libxml2, запуск, SIGTERM, изоляцию томов и HTTPS-вход на двух
реальных экземплярах. Скан показал 0 CRITICAL, 46 HIGH, 11 уникальных
CVE и 0 секретов. Для всех 46 HIGH сканер не указал исправленную версию.
Этот вариант предназначен для сценариев без локального браузера.
Docker Check отдельно собирает и сканирует обычный образ с Chromium.

## Блокеры приёмки и публикации

1. Выполнить GitHub-hosted Linux amd64 CI на итоговом commit и разобраться с красными gates.
2. Устранить или доказательно локализовать plugin Markdown browser timeout, сохранив проверку.
3. Собрать и просканировать реальный финальный Docker image, сохранить SBOM/digest,
   проверить запуск, native dependencies, writable paths, SIGTERM и память/CPU.
4. Проверить два чистых image builds: apt packages/timestamps пока не закреплены до
   доказанной побитовой воспроизводимости.
5. Провести отдельные synthetic/live тесты Strata и SearXNG из сети тестового контейнера.
   Ни токена, ни доступа к LAN в публичном CI не требуется.
6. Закрыть безопасность browser execution. Generated demo сейчас заблокирован в Managed,
   а не объявлен безопасным. Не запускать его с `--no-sandbox` для обхода gate.
7. Продолжить отрицательные filesystem/SSRF/plugin/resource tests на Linux, включая гонки.
   Existing canonical-path guards не являются доказанным filesystem sandbox.
8. Проверить backup/restore/rollback на отдельном volume и настроить GitHub stable reviewers.

Аутентификация, независимые учащиеся и общий межпроцессный admission control не реализованы:
это согласованный Milestone 3. Полная русификация UI и образовательные профили — Milestone 2.
До закрытия соответствующих security gates не открывать этот экземпляр независимым пользователям.

## Продолжение работы

GitHub подключён, права записи подтверждены, история локальных коммитов опубликована.
Для нового облачного checkout см. [cloud-development.md](cloud-development.md).
Непроверенный candidate и latest не публиковались.
