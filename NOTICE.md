# NOTICE — лицензии и права

## Собственный код

Код MarkLite (Kotlin-оболочка, WebView-рендерер, скрипты и ресурсы) — **MIT**,
см. `LICENSE`. Это не меняет лицензии сторонних компонентов: APK — дистрибутив,
в котором каждый компонент распространяется под своей лицензией.

## Графика

- Иконка приложения и иллюстрация пустого состояния сгенерированы для проекта
  (Qwen Image 3.0 Pro, оригинальные промпты, без чужих изображений и логотипов).
  Иконка — авторская композиция «документ + M + стрелка», не копия логотипа Markdown.
- Иконки интерфейса: [Lucide](https://lucide.dev) — ISC,
  текст: `app/src/main/assets/licenses/lucide.txt`.

## Цветовые схемы

Сгенерированы из тем OpenCode (репозиторий `anomalyco/opencode`, ветка `dev`,
лицензия MIT, Copyright (c) 2025 opencode) скриптом `tools/theme/gen-themes.mjs`.
Используются только значения цветов открытых тем: Tokyo Night, Catppuccin,
Gruvbox, Nord, Solarized, Kanagawa, Everforest, Rosé Pine, One Dark, Material,
Monokai, Dracula, Zenburn, Vesper, Flexoki, Palenight, Synthwave '84, Cobalt2,
Osaka Jade, Matrix, GitHub, OpenCode.

## Библиотеки

| Компонент | Лицензия | Примечание |
|---|---|---|
| remark / unified / mdast / hast / unist | MIT | парсинг и сборка HTML |
| DOMPurify | **Apache-2.0** (выбрано из MPL-2.0 OR Apache-2.0) | санитайз HTML |
| highlight.js | BSD-3-Clause | подсветка кода |
| Mermaid | MIT | диаграммы |
| elkjs 0.12.2 | **EPL-2.0** (выбрано из EPL-2.0 OR GPL-3.0-or-later) | включён без модификаций внутри `mermaid.min.js` (Mermaid 12.4.1) |
| khroma | MIT | цвет в Mermaid |
| d3 и др. (транзитивно в Mermaid) | ISC/BSD/MIT | тексты в общем файле лицензий |
| AndroidX, Kotlin stdlib | Apache-2.0 | нативная оболочка |
| Lucide (lucide-static) | ISC | иконки интерфейса |

### elkjs — доступность исходников (EPL-2.0)

`elkjs 0.12.2` поставляется без изменений в составе `mermaid.min.js` (Mermaid 12.4.1).
Исходный код этой версии доступен под EPL-2.0:

- репозиторий: <https://github.com/kieler/elkjs/tree/0.12.2>
- архив исходников: <https://codeload.github.com/kieler/elkjs/zip/refs/tags/0.12.2>
- полный текст EPL-2.0 — в `app/src/main/assets/licenses/THIRD_PARTY_LICENSES.txt`
  и в разделе «О программе → Лицензии».

Модификации elkjs в MarkLite не вносились. Если они появятся, изменённые исходники
будут опубликованы под EPL-2.0.

## Полные тексты

`app/src/main/assets/licenses/THIRD_PARTY_LICENSES.txt` (генерируется
`node tools/js/collect-licenses.mjs`) и `.../lucide.txt`; показываются в приложении
в разделе «О программе → Лицензии».