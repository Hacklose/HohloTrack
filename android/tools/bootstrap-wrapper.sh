#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
root="$PWD"
version=8.9
sha=d725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab
jarsha=498495120a03b9a6ab5d155f5de3c8f0d986a449153702fb80fc80e134484f17
if [[ -f gradle/wrapper/gradle-wrapper.jar && -f gradlew && -f gradlew.bat && -f gradle/wrapper/gradle-wrapper.properties ]]; then
    printf '%s  %s\n' "$jarsha" gradle/wrapper/gradle-wrapper.jar | sha256sum -c -
    exit 0
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
curl --fail --location --retry 2 --output "$work/gradle.zip" "https://services.gradle.org/distributions/gradle-${version}-bin.zip"
printf '%s  %s\n' "$sha" "$work/gradle.zip" | sha256sum -c -
unzip -q "$work/gradle.zip" -d "$work"
mkdir "$work/project"
printf 'rootProject.name = "wrapper-bootstrap"\n' > "$work/project/settings.gradle.kts"
"$work/gradle-$version/bin/gradle" --no-daemon -p "$work/project" wrapper --gradle-version "$version" --distribution-type bin --gradle-distribution-sha256-sum "$sha"
printf '%s  %s\n' "$jarsha" "$work/project/gradle/wrapper/gradle-wrapper.jar" | sha256sum -c -
mkdir -p "$root/gradle/wrapper"
cp "$work/project/gradlew" "$work/project/gradlew.bat" "$root/"
cp "$work/project/gradle/wrapper/"* "$root/gradle/wrapper/"
chmod +x "$root/gradlew"
