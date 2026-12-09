# LearnHarness Server Edition

Серверная редакция LearnHarness на базе **v0.8.0**, commit
`0aecb368fd47d4ad679949664c581cff74f9cce2`. Разработка Milestone 1; стабильный релиз не опубликован.

Приложение восстанавливается из закреплённого upstream и упорядоченных патчей.
Единственный распространяемый источник изменений — `patches/series` и перечисленные патчи.
Pi Agent Framework и исходная педагогическая методология сохранены.

## Реализовано

- Managed bootstrap OpenAI-compatible provider с discovery, штатным credential binding,
  приоритетом ключа окружения и запретом неявного переноса ключа на другой endpoint.
- Текстовое обучение с Strong/Cheap без Vision; проверка image capability на границе запроса.
- SearXNG без API-ключа, ограничение ответа, таймаут и отмена.
- Отдельная настройка языка обучения, русский по умолчанию, выбор в General.
- Curated standalone runtime `node server.js`, непривилегированный пользователь, healthcheck.
- Административные ограничения provider/settings/plugins/file roots; отключён Jina fallback.
- CI, candidate и stable promotion разделены. Планировщик upstream только формирует отчёт.

## Текущие ограничения

Generated demo отключён в Managed Mode до проверки безопасного browser runtime.
Локализация всего интерфейса относится к Milestone 2. Аутентификация, независимые пользователи
и общий admission control относятся к Milestone 3. До соответствующих security gates
приложение используется только в отдельном изолированном тестовом экземпляре.

Фактические результаты проверок и оставшиеся блокеры: [docs/validation.md](docs/validation.md).
Отчёт не означает, что весь Milestone 1 принят или что образ готов для production.

## Исходники и проверка

Для продолжения с другого компьютера или в Codex Cloud:
[состояние разработки и подготовка среды](docs/cloud-development.md).

Node 26.14.0 и Git:

```sh
node --test tests/*.test.mjs
node scripts/prepare-source.mjs .build/upstream
cd .build/upstream
npm ci
npm run plugins:setup
npm test
npm run typecheck
npm run lint
npm run build
node scripts/smoke-provider-runtime.mjs
node scripts/build-server.mjs
node scripts/smoke-server.mjs --isolated --browser
cd ../..
node scripts/smoke-server-edition.mjs .build/upstream/.next/standalone --browser
```

Скрипт подготовки отказывается изменять существующий каталог. Для следующей проверки
укажите новый пустой путь. Конфликтующий, повторный, отсутствующий или неуказанный в series
патч останавливает подготовку. Тег проверяется относительно закреплённого commit.
Windows-проверки полезны для разработки; целевой release gate — Linux amd64 на GitHub-hosted runner.

Для PR отдельный [Docker check без публикации](docs/docker-check.md) собирает образ
на GitHub-hosted runner, проверяет offline API/SIGTERM, запускает Trivy и сохраняет SBOM.

Локальная Docker-сборка для разработчика:

```sh
docker build --platform linux/amd64 --build-arg SOURCE_REVISION="$(git rev-parse HEAD)" -t learnharness:local .
```

В образ не передаются инфраструктурные секреты. Lockfile фиксирован патчами, base image — digest.
Побитовая воспроизводимость ещё не подтверждена: Debian apt packages и build timestamps
требуют отдельного сравнения двух чистых Linux-сборок.

## Конфигурация и эксплуатация

- [Контракт конфигурации](docs/configuration.md).
- [Отдельный пилот, поставка и откат](docs/deployment.md).
- [Архитектурный аудит и согласованный план](docs/architecture-audit-0.8.0.md).
- [Пример Compose](deploy/compose.yml) и [шаблон окружения](deploy/.env.example).

Пилотный Compose использует порт `127.0.0.1:3101`, отдельный project/volume и обязательный
выбор digest. Он не заменяет рабочий контейнер `learnharness` на порту 3100.

## Лицензия и авторство

Upstream LearnHarness — Amos Blomqvist, **AGPL-3.0-only**, см. [LICENSE](LICENSE).
Сведения об авторстве в upstream сохраняются; авторство custom-provider workflow также
сохранено в исходниках. Исходники серверных изменений доступны в этом репозитории.

Для каждого распространяемого образа необходимо сделать доступными точный commit этого
репозитория, закреплённый upstream, все патчи и lockfiles, а также инструкции сборки.
OCI revision указывает commit сборочного репозитория. При сетевой эксплуатации ссылка
на соответствующие исходники должна оставаться доступной пользователям, включая изменения
администратора. Секреты и реальные учебные профили в соответствующий исходный код не входят.
