# Android Device Companion — Stage 01 + Stage 02

Stage 01 сохранён без изменения серверных файлов; прежние PowerShell-скрипты не нужны на RHEL. Для запуска сервера используйте Docker Engine и Docker Compose из Bash, не Podman. Stage 02 — независимый локальный Android-экран. Инструкции: [android/README.md](android/README.md). Отчёт: [docs/stage02-verification.md](docs/stage02-verification.md). План: [docs/stage02-plan.md](docs/stage02-plan.md).

При обновлении существующего проекта скопируйте только android/, docs/stage02-*.md и README_STAGE02.md. Не заменяйте локальный .env, не удаляйте том PostgreSQL. Не публикуйте API во внешнюю сеть.
