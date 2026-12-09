# MarkLite — контракт между нативной частью и WebView-рендерером

Этот файл фиксирует интерфейсы. Менять сигнатуры можно только синхронно с обеих сторон
(нативный слой — `app/src/main/java/com/marklite/viewer/`, рендерер — `tools/js/src/`,
`app/src/main/assets/viewer/`).

## Как всё связано

```
ViewerActivity
  └─ MarkdownWebView (https://appassets.androidplatform.net/assets/viewer/index.html)
       ├─ /assets/viewer/*      — index.html, viewer.css, viewer.js (сборка esbuild)
       ├─ /assets/vendor/*      — mermaid.min.js (UMD, копируется tools/js/build.mjs)
       ├─ /docs/<file>.md       — InternalStoragePathHandler(cacheDir/docs)
       └─ /local/<rel path>     — картинки рядом с открытым .md (только file://)
```

* WebView-контент живёт на виртуальном https-хосте `appassets.androidplatform.net`.
* Документ всегда UTF-8. Нативный слой пишет его в `cacheDir/docs/<uuid>.md`,
  рендерер делает `fetch('/docs/<uuid>.md')`.
* Все ресурсы локальные. В сеть ходим только за `http(s)`-картинками.
* Никаких CDN, никакого `eval` из документа.

## JS API (вызывается нативной стороной через `evaluateJavascript`)

Все функции возвращают JSON-сериализуемые значения; промисы разрешаются.
Безопасный вызов: `window.ML && ML.<fn>(...)`.

| Функция | Возвращает | Смысл |
|---|---|---|
| `ML.boot(cfg)` | `Promise<{ok, ms, diagrams, warnings[]}>` | Один раз после `onPageFinished`. `cfg = {docsUrl, name, scheme, brightness, font, fontScale, localImages, baseUrl}`. Загружает md, рендерит, вешает обработчики. |
| `ML.setAppearance(schemeId, brightness)` | `void` | `schemeId` — id из `themes.json`, `brightness` — `'light' \| 'dark'`. Меняет CSS-переменные, тему mermaid (перерисовывает уже отрендеренные диаграммы) и тему hljs без перезагрузки. `ML.setTheme('light'\|'dark')` остаётся алиасом (меняет только яркость). |
| `ML.setFont(family)` | `void` | `'sans' \| 'serif' \| 'mono'` — семейство шрифта документа (`--font-doc`); код всегда моноширинный. Mermaid перерисовывается с новым `fontFamily`. |
| `ML.setFontScale(scale, focusY)` | `number` | `0.7…2.2`. Меняет `--fs`; сохраняет позицию контента под `focusY` (px от верха вьюпорта). |
| `ML.getFontScale()` | `number` | |
| `ML.getSelectionMarkdown()` | `string` | Исходный Markdown текущего выделения (см. ниже). `''` если пусто. |
| `ML.getSelectionText()` | `string` | Выделенный отрендеренный текст. |
| `ML.search(q)` | `{total, index}` | Открывает/обновляет поиск; `index = 1` при наличии совпадений, иначе `0`. |
| `ML.findNext()` / `ML.findPrev()` | `{total, index}` | |
| `ML.closeSearch()` | `void` | Убирает подсветку и панель. |
| `ML.getPosition()` | `{anchor: number, delta: number, ratio: number, y: number}` | `anchor` — `data-o` ближайшего к верху блока (или `-1`), `delta` — смещение блока относительно верха вьюпорта (px), `ratio`/`y` — запасной вариант. |
| `ML.restorePosition(pos)` | `void` | Восстанавливает по `anchor`+`delta`, иначе по `ratio`. |
| `ML.closeTopOverlay()` | `boolean` | Закрывает полноэкранную диаграмму/поиск. `true` если что-то закрыли (Activity по back не завершается). |
| `ML.shareDiagram(id)` | `Promise<boolean>` | Экспорт диаграммы в PNG (см. ниже). |
| `ML.openDiagram(id)` | `void` | Полноэкранный просмотр. |
| `ML.toast(msg)` | `void` | Короткое сообщение поверх страницы. |

## JS → нативная сторона (`window.Native`)

`@JavascriptInterface` класс `NativeBridge`:

| Метод | Смысл |
|---|---|
| `postMessage(json: String)` | Событие. `{"type":"rendered","ms":123,"diagrams":4}`, `{"type":"error","message":"..."}`, `{"type":"ready"}`, `{"type":"title","title":"..."}`. |
| `savePng(fileName: String, dataUrl: String): boolean` | `data:image/png;base64,...`. Нативная сторона пишет файл в `cacheDir/shared/`, шарит через FileProvider и возвращает `true`, если удалось. Используется для PNG-экспорта Mermaid. |
| `shareImage(src: String, alt: String): boolean` | Шаринг картинки из документа **в исходном формате**: `/local/...` (файл рядом с .md), `data:` (декодируется), `http(s)` (скачивается, лимит 30 МБ), `content://`/`file://`. Без перекодирования, MIME по исходному типу. |
| `openExternal(url: String)` | Открыть ссылку во внешнем браузере. |

`Native` может отсутствовать (открытие `index.html` в обычном браузере для отладки) — весь JS
обязан работать без него.

## Требования к рендереру (приёмочные критерии)

### Разметка
* GFM: таблицы, task lists, strikethrough, autolinks, сноски — через `remark-gfm`.
* YAML frontmatter не показывается как текст (можно свернуть или скрыть; в крайнем случае — таблица).
* Заголовкам — `id`-слаги, внутренние ссылки `#anchor` работают внутри WebView.
* Raw HTML разрешён, но **всегда** через `DOMPurify`: запрещены `script`, `style`, `iframe`,
  `object`, `embed`, `form`, `link`, `meta`, обработчики `on*`. Разрешены `img`, `details`,
  `summary`, `br`, `sub`, `sup`, `kbd`, `mark`, `a`.
* Внешние ссылки не грузятся в WebView: `a[href^=http]` перехватываются и уходят в
  `Native.openExternal` (fallback — `window.open` уже отключён нативкой).
* Изображения: `http(s)` — как есть; относительные — префикс `baseUrl` (`/local/`), если
  `cfg.localImages`; иначе плейсхолдер с `alt`.
* Код: `highlight.js` (core, языки: js, ts, jsx/tsx, json, python, java, kotlin, c, cpp, csharp,
  go, rust, php, ruby, sql, bash, yaml, xml/html, css, markdown, diff, ini, dockerfile).
  Без указанного языка — автоопределение выключено (не подсвечивать).
* Инлайн-код, цитаты, hr, списки — аккуратные стили в обеих темах.

### Копирование с разметкой
Каждый элемент, порождённый mdast-узлом, получает `data-o`/`data-e` (char offsets в исходнике);
текстовые узлы оборачиваются в `<span data-o data-e>` (кастомный handler), чтобы можно было
вычислить позицию внутри абзаца. `ML.getSelectionMarkdown()`:

1. Берёт сохранённый `Range` (обновляется на `selectionchange`, клон не теряется при `ActionMode`).
2. Находит граничные текстовые узлы, вычисляет их source-смещения через `data-o`+выравнивание
   отрендеренного текста с исходным срезом (учитывать `\*`, `&amp;`, `&#123;`).
3. Расширяет границы: если выделение начинается ровно с начала инлайн-узла с разметкой
   (`strong`, `em`, `code`, `link`, `del`), включить открывающий делимитер; симметрично для конца
   (для `link` включается и `](url)`).
4. Возвращает точный срез исходника (без ведущих/хвостовых пустых строк). Если что-то пошло
   не так — fallback: весь блок `data-o..data-e`.

Для таблиц/кода, где позиции внутри ячеек недоступны, допускается срез по ближайшему узлу.

### Таблицы, код, диаграммы
* Таблица: обёртка `.scroller` (`overflow-x:auto`), `table{width:max-content;min-width:100%}`,
  ячейки не переносятся «в столбик» уже 6 символов, `th` с фоном, зебра слабая.
* `pre` — тоже `.scroller`, без переноса строк; всегда `white-space:pre`.
* Плавные fade-тени у краёв скроллера (классы `can-left`/`can-right`, обновляются на `scroll`/`resize`).
* Вертикальный жест, начатый на таблице, должен скроллить страницу (не перехватывать).
* Mermaid: блоки рендерятся лениво (`IntersectionObserver`, rootMargin 400px), тема
  `base` с `themeVariables` под светлую/тёмную, `securityLevel:'strict'`, `htmlLabels:false`,
  `fontFamily` системный. Диаграмма шире экрана — горизонтальный скролл внутри `.scroller`.
* Ошибка mermaid — показать исходник блока + сообщение, не ломать документ.

### Полноэкранная диаграмма и картинки
* Тап по диаграмме или картинке — overlay (`position:fixed`, непрозрачный `--bg`), содержимое по центру.
* Пан и pinch-zoom (transform matrix, 0.2…12), двойной тап — сброс к fit; для картинок fit не увеличивает
  сверх натурального размера.
* Кнопки: `−`, `+`, `fit`, «PNG» (диаграмма) / «Файл» (картинка, исходный формат через `Native.shareImage`), «Закрыть».
  Back нативно вызывает `ML.closeTopOverlay()`.
* Экспорт PNG: перерисовать диаграмму с `htmlLabels:false` (если нужно), масштаб ×3
  (ограничить 8000×8000), белый/тёмный фон по теме, `canvas.toDataURL('image/png')` →
  `Native.savePng('<name>-<id>.png', dataUrl)`. Если `Native` нет — скачать через `<a download>`.

### Тема и цветовые схемы

Единый источник палитр — `app/src/main/assets/viewer/themes.json` (владелец — оркестратор,
агентам его переписывать нельзя). В нём 10 схем (`paper, slate, nord, solarized, gruvbox,
forest, ocean, rose, dracula, mono`), у каждой варианты `light` и `dark` с токенами:
`bg surface fg muted accent border codeBg tableHead tableAlt quote mark shadow` и
`hljs{keyword,string,number,comment,function,type,meta}`.

* Рендерер читает `themes.json` через `fetch('/assets/viewer/themes.json')` (кэшировать в памяти)
  и выставляет CSS-переменные на `:root`: `--bg --surface --fg --muted --accent --border
  --code-bg --table-head --table-alt --quote --mark --shadow --hljs-keyword --hljs-string
  --hljs-number --hljs-comment --hljs-function --hljs-type --hljs-meta`.
  Маппинг: `muted→--muted`, `codeBg→--code-bg`, `tableHead→--table-head`,
  `tableAlt→--table-alt`, `quote→--quote`, `mark→--mark`.
* `data-theme="light|dark"` на `<html>` + `data-scheme="<id>"`.
* Fallback, если `themes.json` не загрузился: встроенные значения light/dark (нейтральные).
* Mermaid инициализируется `theme:'base'` и `themeVariables`, собранными из токенов текущей схемы
  (`background, primaryColor, primaryTextColor, primaryBorderColor, lineColor, secondaryColor,
  tertiaryColor, mainBkg, nodeBorder, clusterBkg, clusterBorder, edgeLabelBackground, titleColor,
  actorBkg, actorBorder, noteBkg, noteTextColor, fontFamily`).
* PNG-экспорт диаграммы — фон `--bg` текущей схемы (не жёстко белый).
* Фон `html,body` — `--bg`, без белых вспышек при старте и смене темы.

### Поиск
Панель делает нативная сторона (EditText в тулбаре), JS только подсвечивает.
Подсветка — CSS Custom Highlight API (`CSS.highlights.set('ml-find', new Highlight(...))`) с
fallback на `<mark class="ml-find">`. Не ломать `data-o`-разметку. Текущее совпадение — другим цветом,
`scrollIntoView({block:'center'})`.

### Масштаб и скролл
* `--fs` = базовый размер шрифта (`16px * scale`); весь текст в em. Страница не имеет
  горизонтального скролла: `overflow-x:hidden` на `html,body`, перенос по словам,
  `overflow-wrap:anywhere` только для очень длинных URL в тексте.
* Pinch обрабатывает нативный `ScaleGestureDetector` и зовёт `ML.setFontScale`. Внутри JS
  встроенный зум WebView не используется.
* Позиция скролла переживает поворот: `getPosition`/`restorePosition`.
* `scroll-behavior: auto`, `-webkit-text-size-adjust: 100%`.

### Производительность
* Рендер документа до 2 МБ — без заметных фризов: один проход HTML-строки, затем один
  `innerHTML`; подсветка кода и mermaid — после вставки, лениво.
* Не вешать scroll-листенеры на каждый элемент без необходимости; делегирование.
* `content-visibility:auto` для тяжёлых блоков (mermaid, таблицы) допустимо, но не должно
  ломать поиск/позиции.

## Сборка рендерера

```
cd tools/js
npm install          # один раз
npm run build        # esbuild -> app/src/main/assets/viewer/viewer.js + vendor/mermaid.min.js
```

Сгенерированные файлы коммитятся. Исходники — `tools/js/src/*.js`, стили —
`app/src/main/assets/viewer/viewer.css`, разметка — `app/src/main/assets/viewer/index.html`.

## Нативная часть (ViewerActivity)

* `MarkdownWebView` — наследник `WebView`: `ScaleGestureDetector` (pinch → `ML.setFontScale`),
  встроенный зум выключен, `textZoom = 100`.
* `WebViewAssetLoader`: `/assets/` → `AssetsPathHandler`, `/docs/` → `InternalStoragePathHandler(cacheDir)`,
  `/local/` → кастомный `PathHandler` (только file://, проверка выхода за пределы папки).
* ActionMode: добавляет «Копировать Markdown» и «Поделиться фрагментом»; берёт текст через
  `ML.getSelectionMarkdown()`.
* Тема: `Prefs.theme` (`system|light|dark`), переключатель в тулбаре → `ML.setTheme` + цвета системных баров.
* Масштаб хранится в `Prefs.fontScale`.
* Поворот: `configChanges` в манифесте, сохранение позиции; пункт меню «Повернуть».
* Шаринг файла: `FileProvider` authority `${applicationId}.files`, `cacheDir/shared/`.
* Недавние: `RecentsStore` (JSON в SharedPreferences, ≤20, persistable URI permissions).