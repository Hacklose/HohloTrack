# Stage 02 — план
1. Чистая Kotlin-модель и источник показателей, тесты граничных значений и времени; сначала RED, затем GREEN.
2. Android-адаптер BatteryManager/ConnectivityManager; ViewModel с корутинами и Compose-экран. Только локальные показатели, без INTERNET.
3. Gradle Android project minSdk 31; проверяемый bootstrap официального Gradle Wrapper 8.9; инструкции RHEL.
4. Проверить Kotlin-тесты, XML, Bash, неизменность Stage 01. Android сборку/ручные проверки отметить ожидающими SDK и устройства.
