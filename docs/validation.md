# Результаты разработки Milestone 1

Дата: 6 декабря 2026 года. **Статус: локальный development candidate, этап не принят.**
Рабочий Gatekeeper, Strata, SearXNG, существующие volumes и тег latest не изменялись.
Коммиты находятся локально в `C:/LearnHarness/packaging`; публикация и GitHub Actions ещё не выполнялись.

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
| GitHub Linux amd64 CI | Не выполнялся: GitHub ещё не установлен/подключён в этой сессии |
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

GitHub-интеграция найдена, но её установка/подключение не подтверждены. После предоставления
доступа можно опубликовать review branch и запустить подготовленный Linux CI. До этого
исходники, локальные коммиты, конфигурация и инструкции полностью доступны в рабочем каталоге.
Непроверенный candidate и latest не публиковались.
