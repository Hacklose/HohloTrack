> **Устарело.** Актуальная сборка, установка и привязка реального приложения — в
> [docs/run-mvp.md](../docs/run-mvp.md). Ниже сохранена прежняя инструкция Stage 02
> (локальный экран без сети); реальное приложение теперь выполняет привязку,
> телеметрию и сеансы поддержки.

# Android — Stage 02 / release 0.1 (устарело)

Первый локальный экран: заряд 0–100% либо неизвестно, статус зарядки, класс сети и время измерения UTC. Снимок создаётся при первом открытии и по кнопке «Обновить». ViewModel сохраняет его при повороте; при завершении процесса снимок не сохраняется. Сетевых запросов нет. Единственное запрошенное разрешение — ACCESS_NETWORK_STATE (проверка класса транспорта, без SSID, BSSID, IP или идентификаторов). VPN классифицируется как other, FULL как charging=true (состояние зарядки по Android, не измерение тока).

## Сборка на RHEL 10

Docker Engine и Compose используются для серверной части, которая не менялась. Android SDK и Gradle запускаются на RHEL от обычного пользователя; контейнеры Stage 01 для Stage 02 не требуются. Нужны интернет, JDK 17, Android SDK Platform 35, Build Tools 35.0.0, Platform Tools. Установи JDK и инструменты:

```bash
sudo dnf install java-17-openjdk-devel curl unzip
java -version
```

Если выбрана другая Java, укажи JAVA_HOME на установленный JDK 17. Android SDK можно установить через Android Studio (https://developer.android.com/studio), SDK Manager. Если уже установлены command-line tools, альтернативно: `sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools"`, затем `sdkmanager --licenses`. Укажи фактическую папку SDK, например:

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
```

Из каталога android (не запускать через sudo):

```bash
bash tools/bootstrap-wrapper.sh
./gradlew --version
./gradlew testDebugUnitTest assembleDebug
```

В исходном архиве нет бинарного gradle-wrapper.jar и скриптов gradlew/gradlew.bat: в среде сборки недоступны Gradle и сеть. Bootstrap скачивает официальный Gradle 8.9, сверяет ZIP и созданный wrapper JAR с опубликованными SHA-256, создаёт в android стандартные gradlew, gradlew.bat и gradle/wrapper/*. Затем добавь эти файлы в Git. Bootstrap пока проверен только синтаксически; его реальный запуск требуется на RHEL. Контрольные суммы: https://gradle.org/release-checksums/ ; совместимость AGP: https://developer.android.com/build/releases/agp-8-7-0-release-notes

APK: `app/build/outputs/apk/debug/app-debug.apk`.

## Проверка на собственном устройстве

Android 12 (API 31) или новее. Используй свой телефон с подтверждённой USB-отладкой либо Android-эмулятор. В виртуальной машине RHEL эмулятор может требовать nested virtualization/KVM; USB passthrough телефона — альтернатива. Не отключай SELinux ради этого.

```bash
adb devices
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.example.companion/.MainActivity
```

- Открой экран и убедись, что заряд совпадает со статусом ОС.
- Подключи зарядку и нажми «Обновить»; отключи и повтори.
- Переключи Wi-Fi/мобильную сеть/авиарежим и обнови экран.
- Нажми «Обновить» через несколько секунд: время должно измениться.
- Поверни экран, не обновляя: снимок остаётся, карточка читаема (прокрутка доступна).
- Проверь merged manifest или APK через `apkanalyzer manifest permissions app/build/outputs/apk/debug/app-debug.apk`: INTERNET не должен присутствовать.

## Проверка чистой Kotlin-логики без Android SDK

Если уже есть `kotlinc` (1.9+), запускай `bash tools/test-core.sh`. Те же проверки выполняются Gradle/JUnit через StatusTest. Они не заменяют сборку Android или проверку настоящих системных API.

## Архитектура

`AndroidStatusSource` читает стандартный статус батареи и активный класс транспорта. `Status.kt` хранит чистые модели и собирает снимок, не зависит от Android. `StatusViewModel` выполняет сбор в корутине на IO dispatcher и публикует StateFlow. `MainActivity` подписывает Compose на состояние с учётом жизненного цикла. Для тестов можно подменить StatusSource и часы, не запрашивая реальные системные данные.

На Stage 03 сохраняем эти модели и добавляем отдельно только синтетический debug-поток; реальный снимок пока не отправляем.
