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
4. Явный SIGTERM должен дать exit code 0 за Docker stop budget 10 секунд.
   OOM/SIGKILL и ошибка cleanup оставляют gate красным. Собираются logs/inspect,
   удаляются только созданный контейнер и его собственный anonymous data volume.
5. Trivy 0.69.3 проверяет vulnerabilities и secrets. HIGH/CRITICAL, включая unfixed,
   дают ненулевой exit code. Исключения и `continue-on-error` не используются.
6. CycloneDX SBOM генерируется и при красном smoke/scan, если image build завершился.
   Общий workflow при этом остаётся красным.

## Результаты

Artifact `docker-check-evidence` сохраняется на 7 дней даже при ошибке:

- `build-metadata.json`, `source-revision.txt`: build digest/identity и checkout revision;
- `image-inspect.json`, `container-inspect.json`, `container-check.json`, `container.log`;
- `trivy.json` и `sbom.cdx.json`;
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
