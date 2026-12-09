# Картинки

Локальная относительная (SVG):

![Локальная схема](assets/pic.svg)

Внешняя по https:

![Внешняя](https://upload.wikimedia.org/wikipedia/commons/thumb/4/48/Markdown-mark.svg/320px-Markdown-mark.svg.png)

Data-URI (встроенная SVG):

![Data-картинка](data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNDAiIGhlaWdodD0iMTIwIj48cmVjdCB3aWR0aD0iMjQwIiBoZWlnaHQ9IjEyMCIgcng9IjE2IiBmaWxsPSIjN2FhMmY3Ii8+PHRleHQgeD0iMTIwIiB5PSI3MCIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZm9udC1mYW1pbHk9InNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMjgiIGZpbGw9IiNmZmZmZmYiPmRhdGE8L3RleHQ+PC9zdmc+)

Битая ссылка (должен быть аккуратный fallback, без «сломанной картинки»):

![Недоступная картинка](https://example.invalid/nope.png)

Маленькая иконка (не должна растягиваться):

![Точка](data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCI+PGNpcmNsZSBjeD0iMTIiIGN5PSIxMiIgcj0iMTAiIGZpbGw9IiMzZTZlOWUiLz48L3N2Zz4=)

Картинка-ссылка (тап должен открывать просмотр, а не внешнюю ссылку):

[![Ссылка-картинка](assets/pic.svg)](https://example.com)

Конец.