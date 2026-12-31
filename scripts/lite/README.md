# Быстрый старт MediaPipe Hands

Готовый файл `public/model/start.bin` входит в репозиторий. Для обычной сборки приложения достаточно Node.js. `scripts/assets.mjs` проверяет SHA-256 стартового файла и исходной полной модели.

Для пересборки стартовой модели из корня проекта на macOS с Python 3.9 и Node.js 24 выполните

```sh
tools_dir="$(mktemp -d)"
python3 -m venv "$tools_dir/env"
"$tools_dir/env/bin/python" -m pip install numpy==2.0.2 tflite==2.18.0 flatbuffers==26.12.11
npm install --prefix "$tools_dir" --ignore-scripts --no-audit --no-fund assemblyscript@0.28.9
"$tools_dir/env/bin/python" scripts/lite/pack.py "$tools_dir" --output "$tools_dir/start.bin"
cmp public/model/start.bin "$tools_dir/start.bin"
```

Скрипт получает [детектор ладони](https://storage.googleapis.com/mediapipe-assets/palm_detection_lite.tflite) и [модель суставов](https://storage.googleapis.com/mediapipe-assets/hand_landmark_lite.tflite) Google MediaPipe Hands Lite, сверяет обе контрольные суммы и компилирует только операции этих двух графов. Лицензия Apache-2.0. Установленные инструменты и исходные файлы остаются во временной папке. Для замены проверенной версии укажите при сборке путь `public/model/start.bin` и обновите ожидаемую контрольную сумму после проверки.

Первые четыре байта задают размер модуля WebAssembly в little-endian. Затем идут сам модуль без внешних функций и его параметры. При запуске параметры разворачиваются в float32 в памяти WASM. Смещения и выходные слои хранятся в исходной точности float16. Для свёрток 1 × 1 масштаб подбирается отдельно на каждый выходной канал, 7 бит для ладони и 8 для суставов. Для поканальных свёрток используется 8 бит. Выход с координатами в метрах исключён, инструменту нужны только нормализованные x, y, z.

`kernels.ts` и `ops.ts` написаны на AssemblyScript. Модуль использует фиксированные 20 МиБ линейной памяти. Сети выполняются поочерёдно с общим буфером входа и повторно используют память промежуточных тензоров. Для параллельной обработки двух рук второй экземпляр получает копию параметров в памяти без запроса к сети. После перехода на основную модель оба экземпляра Lite освобождаются.
