# Сторонние компоненты

| Компонент | Версия | Лицензия | Где используется |
|---|---|---|---|
| remark / remark-parse / remark-gfm / remark-frontmatter | 11.x / 4.x / 5.x | MIT | парсинг Markdown в WebView |
| mdast-util-to-hast, hast-util-to-html, unified, unist-util-visit | актуальные | MIT | построение HTML, source-позиции |
| DOMPurify | 3.x | MPL-2.0 OR Apache-2.0 | санитайз raw HTML |
| highlight.js | 11.x | BSD-3-Clause | подсветка кода |
| Mermaid | 12.x | MIT | диаграммы |
| elkjs (в составе mermaid) | 0.12 | EPL-2.0 (выбрана из EPL-2.0 OR GPL-3.0-or-later) | раскладка ELK; исходники: github.com/kieler/elkjs |
| Lucide (lucide-static) | 1.x | ISC | иконки интерфейса (`assets/licenses/lucide.txt`) |
| khroma (в составе mermaid) | 2.1 | MIT | работа с цветом в mermaid |
| AndroidX (core, appcompat, recyclerview, webkit) | актуальные | Apache-2.0 | нативная оболочка |
| Kotlin stdlib | 2.3 | Apache-2.0 | нативная оболочка |

Цветовые схемы сгенерированы из тем OpenCode (`tools/theme/gen-themes.mjs`), сами значения —
это палитры соответствующих открытых тем (Tokyo Night, Catppuccin, Gruvbox, Nord, Solarized,
Kanagawa, Everforest, Rosé Pine, One Dark, Material, Monokai, Dracula, Zenburn, Vesper, Flexoki,
Palenight, Synthwave '84, Cobalt2, Osaka Jade, Matrix, GitHub, OpenCode).

Полные тексты лицензий для показа в приложении: `app/src/main/assets/licenses/`.

Иконка приложения и иллюстрация пустого состояния сгенерированы для проекта (Qwen Image 3.0 Pro,
оригинальные промпты). Иконка интерфейса — Lucide; шрифты — системные (Roboto/Noto), в APK не
поставляются. Подробности и обоснование по правам — `NOTICE.md` в корне репозитория.