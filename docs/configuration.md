# Контракт Milestone 1

Новые параметры реализованы патчами этой редакции. В неизменённом upstream они не работают.
Значения адресов и моделей из примера нужно заменить административными значениями.

## Режимы и модели

| Переменная | Поведение |
|---|---|
| `LH_MANAGED_CONFIG` | Только `true` или `false`. Отсутствие — Manual. Некорректное значение блокирует Managed inference. |
| `LH_CUSTOM_BASE_URL` | Полный HTTP(S) base URL, включая `/v1`, если этого требует backend. Без credentials/query/fragment. |
| `LH_CUSTOM_AUTH_MODE` | `api-key` или `keyless`. В api-key Managed требует реальный ключ окружения. |
| `CUSTOM_OPENAI_API_KEY` | Только runtime env. Не записывается bootstrap в auth/settings, не передаётся build args. |
| `LH_MODEL_STRONG`, `LH_MODEL_CHEAP` | Обязательные IDs. Совпадающие IDs допустимы. |
| `LH_MODEL_VISION` | Пустое/отсутствующее значение отключает слот. Модель должна объявлять image capability при discovery. |
| `LH_MODEL_CONTEXT` | Положительный safe integer, должен соответствовать реальной конфигурации backend. Явно задайте для Managed. |
| `LH_MODEL_MAX_OUTPUT` | Положительный output budget; по умолчанию до 4096. Не может занять весь context. |
| `LH_MODEL_REASONING` | `off` (по умолчанию) задаёт thinking preference Off; `reported` сохраняет выбор по metadata. Не подделывает reasoning capability. Off не гарантирует отключения внутреннего thinking backend. |
| `LH_WORKER_CONCURRENCY` | Лимит фоновых модельных streams на процесс; по умолчанию 1. Не охватывает foreground/другие контейнеры. |
| `LH_COMPACTION_THRESHOLD` | По умолчанию 32768, не меньше upstream floor 32000 и не больше context минус output. Малое context window с таким порогом отклоняется. |
| `LH_ALLOW_ENDPOINT_CHANGE` | По умолчанию false. Явное административное разрешение переноса эффективного env key при смене endpoint/auth mode. После применения убрать true. |
| `LH_DEFAULT_LEARNING_LANGUAGE` | BCP47 language tag, по умолчанию ru. Явный выбор General → Язык обучения имеет приоритет над default. |

Контекстные pins задают бюджеты запроса/компактизации, а не перенастраивают Strata.
На каждой новой операции проверяются provider policy и актуальная авторизация.
Текущий запущенный запрос сохраняет свой snapshot. При ошибке bootstrap сервер продолжает
отдавать данные/диагностику, но новые Managed модельные операции блокируются.

Ручные IDs используют штатную discovery fallback-логику. 401/403, redirects и нарушения
лимитов не обходятся ручными IDs. Нефатальная ошибка каталога допускает ручные IDs,
поэтому `ready` означает валидную конфигурацию, а не доказанный успешный inference.

`GET /api/settings` возвращает `serverEdition` со статусом и безопасной ошибкой,
а Settings показывает диагностическую строку. API-ключ не возвращается.

## Поиск

| Переменная | Значение |
|---|---|
| `LH_SEARCH_ENGINE` | В Managed поддерживается `searxng`; явный выбор не переключается на платный fallback. |
| `SEARXNG_BASE_URL` | Административный HTTP(S) адрес; keyless. |
| `SEARXNG_TIMEOUT_MS` | 1–120000, по умолчанию 15000. |
| `SEARXNG_LANGUAGE` | По умолчанию ru-RU, либо безопасный language code/`all`. |
| `SEARXNG_MAX_RESULTS` | 1–100, по умолчанию 10. |
| `SEARXNG_SAFESEARCH` | 0, 1 или 2; по умолчанию 1. |

Ответ ограничен 2 МиБ, query — 4096 символами, title/snippet — 500 символами;
HTTP(S) URLs нормализуются и дедуплицируются. Существующий SearchHit не расширен:
engine/date не передаются, поскольку текущий потребитель их не использует.
JSON format должен быть разрешён на реальном SearXNG. Availability показывает наличие
конфигурации, а не постоянную проверку здоровья. Остальные backend сохраняются в Manual.

## Административная политика

- Из UI/API нельзя менять keys/custom provider, agent/models/compaction/dictation/claudeCode,
  обновлять внешние model catalogs и управлять пакетами.
- Внешние subscriptions, Claude Code, STT и plugin catalog недоступны в Managed.
- Inference допускает только custom provider и административно выбранные IDs.
- `LH_PLUGIN_ALLOWLIST` — перечисленные через запятую проверенные plugin IDs. Пустое значение
  блокирует исполнение всех плагинов, включая ранее включённые core/community packages.
  Установка/включение — административное действие вне пользовательского API. Изменение требует рестарта.
- Backend allowlisted plugin остаётся доверенным Node-кодом с доступом к env/fs/network.
  Этот список не является sandbox. Перед включением требуется проверка конкретной версии кода.
- `LH_ALLOWED_FILE_ROOTS` — JSON-массив абсолютных путей. По умолчанию только
  `<LH_DATA_DIR>/materials`. Невалидная настройка блокирует доступ. Корень filesystem недопустим.
- Штатные чувствительные пути остаются запрещены независимо от roots. Канонизация и symlink
  checks upstream сохраняются; защита от всех файловых гонок ещё не доказана.
- Managed main chat request ограничен 1 МиБ. Для больших image payloads потребуется
  отдельное проектирование лимита; текстовый MVP на них не рассчитан.
- Generated demo execution в Managed заблокирован до browser isolation gate.
- Сохранённые сессии, snapshots и текстовые PDF-операции не удаляются при отсутствии Vision.

`LH_DEFAULT_LOCALE` и полная русификация UI пока не реализованы: это Milestone 2.
Язык обучения применяется на общей Pi request boundary, не переписывает source prompts,
пользовательские overrides, схемы инструментов и историю.
