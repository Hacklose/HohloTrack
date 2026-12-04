#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
kotlinc app/src/main/java/com/example/companion/Status.kt app/src/test/java/com/example/companion/StatusChecks.kt tools/CoreTestMain.kt -include-runtime -d "$work/checks.jar"
java -jar "$work/checks.jar"
