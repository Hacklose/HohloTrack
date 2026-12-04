#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
kotlinc app/src/main/java/com/example/companion/support/ProjectionRun.kt tools/ProjectionCheckMain.kt -include-runtime -d "$work/checks.jar"
java -jar "$work/checks.jar"
