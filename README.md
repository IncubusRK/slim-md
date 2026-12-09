# Slim MD

Лёгкий просмотрщик Markdown для Android: GFM-таблицы, Mermaid, подсветка кода, светлая/тёмная тема,
поиск, копирование исходного Markdown из выделения, шаринг файла и диаграмм (PNG).

- `minSdk 31`, `targetSdk 36`, Kotlin + AppCompat, без Compose и Material.
- Рендеринг — WebView с полностью офлайн-сборкой: remark + DOMPurify + highlight.js + mermaid.
- Регистрируется в системе для `.md` и `text/plain` (VIEW/SEND/OPEN_DOCUMENT).
- 22 цветовые схемы, три шрифта, поиск, полноэкранный просмотр диаграмм и картинок,
  шаринг `.md` и изображений в исходном формате, недавние с возможностью отключить историю.

## Скриншоты

| Светлая тема | Тёмная тема |
|---|---|
| ![Читалка, светлая тема](docs/screenshots/viewer-light.webp) | ![Читалка, тёмная тема](docs/screenshots/viewer-dark.webp) |

## Ограничения

- Только чтение: файлы не редактируются.
- Документы до 25 МБ; файлы больше — понятная ошибка.
- Внешние картинки — только `https` (cleartext запрещён), относительные картинки рядом с `.md`
  подгружаются при открытии по `file://`; для `content://` (SAF) соседние файлы недоступны —
  показывается аккуратная заглушка.
- Поиск подсвечивает первые 2000 совпадений на документ (защита от OOM на больших файлах).
- Экспорт PNG ограничен 8000 px по стороне и 24 Мп площади; для гигантских схем показывается отказ.

## Проверка

- `tools/js/test/smoke.mjs` — рендерер: offsets, копирование, поиск, темы, mermaid, PNG, скелетон.
- `scripts/smoke.ps1` — эмулятор: открытие `content://`, светлая/тёмная тема, поворот, логи.
- `scripts/stress-doc.ps1` — генератор документа ~950 КБ для проверки загрузки/скелетона.

## Сборка

```powershell
# JDK 21 и Gradle 8.14 прописаны в gradle.properties / wrapper
.\gradlew.bat assembleDebug
# APK: app\build\outputs\apk\debug\app-debug.apk

# пересобрать JS-рендерер после правок tools/js/src
cd tools\js
npm run build
```

## Тесты на эмуляторе

```powershell
.\scripts\emulator.ps1   # поднять AVD Pixel_10_Pro и дождаться загрузки
.\scripts\install.ps1    # собрать и установить debug APK
.\scripts\smoke.ps1      # открыть sample.md, снять скриншоты, проверить кэш/логи
```

## Структура

- `app/src/main/java/com/Slim MD/viewer` — нативная оболочка.
- `app/src/main/assets/viewer` — HTML/CSS/JS страница просмотра (`viewer.js` — сборка).
- `tools/js` — исходники рендерера и сборка (esbuild).
- `docs/CONTRACT.md` — интерфейсы нативной части и WebView.
- `sample` — демо-документы для проверки.

## Публикация на GitHub и релизная сборка

1. git init, первый коммит, затем создать репозиторий и запушить:
   `powershell
   git init
   git add .
   git commit -m "Slim MD 1.0"
   git remote add origin https://github.com/<user>/Slim MD.git
   git push -u origin main
   `
2. CI уже настроен (.github/workflows/android.yml): на push/PR собираются debug и release APK,
   на тег * они прикрепляются к GitHub Release.
3. Подпись релиза. Сгенерировать ключ (один раз, хранить в тайне):
   `powershell
   keytool -genkeypair -v -keystore release.jks -alias Slim MD -keyalg RSA -keysize 4096 -validity 10000
   `
   Локально — скопировать keystore.properties.example в keystore.properties и указать путь/пароли
   (keystore.properties и *.jks в .gitignore). Для CI — добавить secrets:
   KEYSTORE_BASE64 ([Convert]::ToBase64String([IO.File]::ReadAllBytes("release.jks"))),
   KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD.
4. Выпуск версии: поднять ersionCode/ersionName в pp/build.gradle.kts, затем
   `powershell
   git tag v1.0.0
   git push origin v1.0.0
   `
   Workflow соберёт APK и создаст релиз.

Без keystore.properties релизная сборка подписывается debug-ключом — удобно для личных сборок,
но для публичного релиза нужен свой ключ (иначе обновления не установятся поверх).
