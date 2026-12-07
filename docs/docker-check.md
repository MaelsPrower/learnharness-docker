# Проверка Docker без публикации

Workflow `.github/workflows/docker-check.yml` запускается автоматически для PR.
После попадания файла в default branch доступен также ручной **Docker check → Run
workflow** с выбором ветки. Для текущего draft PR достаточно отправить commit:
`pull_request` запускает новый workflow до merge.

Runner — GitHub-hosted Ubuntu 24.04, целевая платформа — Linux amd64. Используются
обычный `Dockerfile`, закреплённые upstream/patches/base digest и локальный tag
`learnharness:docker-check`. Registry login и push отсутствуют, permissions — только
`contents: read`; инфраструктурные endpoints, профили и ключи не передаются.

## Проверки

1. Тесты сборочного репозитория и сборка настоящего образа с `SOURCE_REVISION` checkout.
2. `scripts/check-docker-image.mjs` сверяет Linux/amd64, non-root default и OCI revision,
   затем запускает проверенный image ID с init, сетью `none`, лимитами 4 GiB / 3 CPU
   и без опубликованных портов.
3. Реальный процесс должен работать как UID 1000, писать в отдельный `/data` и `/tmp`,
   обслуживать `/`, `/api/settings`, `/api/models`, `/api/graph`, `/api/plugins`.
   Все запросы выполняются из контейнера через loopback. Это проверка запуска,
   а не готовности внешней модели.
4. Явный SIGTERM должен дать exit code 0 или стандартный POSIX `128 + SIGTERM = 143`
   за Docker stop budget 10 секунд.
   OOM/SIGKILL и ошибка cleanup оставляют gate красным. Собираются logs/inspect,
   удаляются только созданный контейнер и его собственный anonymous data volume.
5. Trivy 0.69.3 проверяет vulnerabilities и secrets. HIGH/CRITICAL, включая unfixed,
   дают ненулевой exit code. Исключения и `continue-on-error` не используются.
   Release binary загружается один раз с ограниченным retry и проверяется по
   закреплённому `config/trivy-linux-amd64.sha256`; installer из mutable `main` не исполняется.
6. CycloneDX SBOM генерируется и при красном smoke/scan, если image build завершился.
   Общий workflow при этом остаётся красным.

## Результаты

Artifact `docker-check-evidence` сохраняется на 7 дней даже при ошибке:

- `build-metadata.json`, `source-revision.txt`: build digest/identity и checkout revision;
- `image-inspect.json`, `container-inspect.json`, `container-check.json`, `container.log`;
- `trivy.json` и `sbom.cdx.json`;
- `summary.md`: читаемый результат smoke, counts HIGH/CRITICAL/secrets и доступные fix versions;
- `trivy-version.txt`, `trivy-linux-amd64.sha256`: версия и checksum инструмента;
- Docker driver и свободное место runner до/после сборки.

Если build не создал image, downstream smoke/scan/SBOM отсутствуют; один artifact
сам по себе не означает успешной проверки. Локальный image ID и build digest не
объявляются registry RepoDigest: образ не публикуется. Этот workflow не продвигает
candidate/stable и не заменяет остальные Milestone 1 acceptance gates.

На подходящем локальном Docker host тот же smoke запускается так:

```sh
node scripts/check-docker-image.mjs learnharness:local .build/docker-evidence "$(git rev-parse HEAD)"
```

До этого образ должен быть собран с тем же `SOURCE_REVISION`, как в README.

## Первый запуск, 7 декабря 2026 года

[Docker check #1](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47817050101)
для PR head `66b29d5` собрал настоящий image на GitHub-hosted runner. В artifact
`docker-check-evidence` сохранены inspect/logs, Trivy JSON и CycloneDX SBOM.

- Image config ID: `sha256:a0647d5c30eae4e1c5415b73e6a4bf002077dfff6163dc4ccd89bf39e02fc1b6`.
- Build manifest digest: `sha256:a1e953d5c20d2737580c9b1fe619f837443ecbb4a952d3665ffc43a7a9239664`.
- Checkout/OCI revision: PR merge commit `e86fe42a5a78d9d707537b5bd2039d2e31e19e2c`.
- UID 1000, writable data/temp и все пять HTTP routes прошли с первой попытки.
  SIGTERM завершил процесс за 57 ms с exit code **143**, без OOM и cleanup errors.
  Первоначальный smoke ошибочно требовал только 0; исправлена проверка стандартного
  POSIX signal exit, при этом 137/SIGKILL, OOM и посторонние ошибки остаются failures.
- Scan: **140 HIGH + 4 CRITICAL package findings**, **80 unique CVEs**, **0 secrets**.
  Это записи scanner, не отдельное доказательство эксплуатируемости каждого CVE.
  124 записи относятся к Debian packages, 20 HIGH — к `tar@7.5.22` в глобальном npm
  (`usr/local/lib/node_modules/npm/node_modules/tar/package.json`).
- Для 26 записей указаны fixed versions; для 118 — нет. Доступные исправления
  относятся к PAM, libzstd1, zlib1g и npm tar. Автоматический major update npm/tar,
  удаление пакетов, vulnerability exclusions и `ignore-unfixed` не применялись.

Critical записи первого scan: `CVE-2026-58016` (libglib2.0-0), `CVE-2025-7458`
(libsqlite3-0), `CVE-2026-6653` (libxml2), `CVE-2023-45853` (zlib1g). Scanner не
указал fixed version для них. Следующая отдельная задача — исправление доступных
обновлений и разбор remaining base-image findings/применимости по пакетам.
До этого scan gate должен оставаться красным; публикация этим workflow невозможна.

[Запуск #2](https://github.com/MaelsPrower/learnharness-docker/actions/runs/47818432487)
подтвердил smoke PASS: те же пять routes, UID 1000, SIGTERM 143 за 52 ms, без OOM
и cleanup errors. SBOM и summary сохранены, но Trivy scan не состоялся: установка
бинарника через action завершилась curl timeout (exit 28) через 300 секунд.
Отсутствие `trivy.json` правильно показано в summary как «scan is not confirmed».
После этого установка заменена единственной checksummed release download с retry;
security gate по findings не изменён.
