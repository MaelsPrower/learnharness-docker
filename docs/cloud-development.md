# Продолжение разработки в Codex Cloud

Актуально на 7 декабря 2026 года.

Репозиторий: https://github.com/MaelsPrower/learnharness-docker

Рабочая ветка: `server-edition-milestone-1`.
Draft PR: https://github.com/MaelsPrower/learnharness-docker/pull/1
В `main` пока находится старая версия. Для продолжения выбирайте рабочую ветку.
История разработки сохранена в GitHub; локальные `.build`, зависимости и временные
профили не требуются для восстановления исходников и не входят в Git.

## Контекст и ближайшая задача

Заказчик согласовал реализацию Milestone 1 по `docs/architecture-audit-0.8.0.md`.
Реализован development candidate; этап ещё не принят. Текущие функции, ограничения
и фактические проверки описаны в README и `docs/validation.md`.

Исходный Linux CI PR проверен: unit/integration tests, typecheck, lint, build и
Managed smoke прошли; последним упал upstream plugin Markdown browser smoke.
Продолжение разбора и фактические новые результаты записываются в `docs/validation.md`.
Следующая задача после закрытия browser gate — выполнить Docker gates.
Для этого добавлен отдельный [Docker check](docker-check.md), автоматически
запускаемый на GitHub-hosted runner для PR. Он не публикует образ; Candidate/Stable
остаются отдельными workflow. Это позволяет продолжать проверки при Cloud Docker VFS
и недостаточном локальном диске.
Не ослаблять проверки для получения зелёного статуса. Production, секреты,
Gatekeeper/Strata/SearXNG и `latest` не изменять. Стабильная публикация требует
отдельного явного одобрения администратора.

## Подготовка чистого Linux checkout

Нужны Git, Node **26.14.0**, npm и доступ к публичным исходникам/реестрам пакетов.
Рабочая директория команд — корень этого репозитория. Сначала подтвердите ветку:

```sh
git status --short --branch
git switch server-edition-milestone-1
node --version
node --test tests/*.test.mjs
node scripts/prepare-source.mjs .build/upstream
cd .build/upstream
npm ci
npm run plugins:setup
```

`prepare-source.mjs` требует НЕСУЩЕСТВУЮЩИЙ каталог назначения. При повторной
подготовке используйте новый путь, сохраняя незакоммиченные изменения старого.
Скрипт получает только закреплённый upstream v0.8.0 и строго применяет 17 патчей.
Полученный каталог — отдельный Git checkout; изменения приложения экспортируйте
новым патчем в родительский `patches/` и добавляйте в `patches/series`.

Полный порядок проверок находится в `.github/workflows/ci.yml`. Browser smoke
использует Puppeteer/Chrome; для него нужны браузер и системные библиотеки.
Установленный Chromium можно выбрать через `CHROME_PATH=/usr/bin/chromium`.
Для сохранения plugin browser evidence используйте
`node scripts/smoke-server.mjs --isolated --browser --evidence-dir ../evidence/plugin-browser`
из `.build/upstream`. В CI evidence обоих browser smoke загружается даже при ошибке.
Docker проверки требуют отдельного доступного Docker daemon. Наличие этих
возможностей в конкретной облачной среде следует проверить при её подготовке.
Тесты новых функций используют синтетические профили и loopback fake endpoints;
реальные ключи провайдеров для них не нужны.

## Начальный запрос для облачного чата

> Продолжи LearnHarness Server Edition в репозитории
> MaelsPrower/learnharness-docker, ветка server-edition-milestone-1.
> Прочитай AGENTS.md, docs/cloud-development.md, docs/validation.md и
> docs/architecture-audit-0.8.0.md. Подготовь Linux среду с Node 26.14.0,
> проверь результат CI PR #1 и разбери оставшиеся ошибки Milestone 1.
> Сохраняй изменения через Git в этой ветке. Не публикуй latest и не обращайся
> к рабочей инфраструктуре. Отчитывайся только о фактически выполненных проверках.

После работы коммитьте и отправляйте изменения в GitHub: файлы, оставшиеся только
в одном checkout, недоступны из другого чистого checkout. Этот документ сохраняет
контекст проекта для нового чата; полный текст предыдущего диалога в Git не хранится.
