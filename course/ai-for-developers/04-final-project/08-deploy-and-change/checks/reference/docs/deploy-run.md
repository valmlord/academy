# Репетиция развёртывания в рабочем окружении

Docker в рабочем окружении нет, поэтому я прогнал то, что запустят два контейнера из `compose.yaml`, прямо в нём:

- `api`: сервер собран командой сборки из `backend/Dockerfile` и запущен под `env -i` только с теми переменными,
  которые задают `backend/Dockerfile` и `compose.yaml`: `ENV` последней стадии (`HOST=0.0.0.0`, `PORT=8080`)
  плюс `environment` сервиса `api` из `compose.yaml` (`HOST=0.0.0.0`, `PORT=8080`, `CALENDAR_DATA_DIR=/tmp`,
  совпадающие имена берутся из compose), без тестовых переменных. Проверка здоровья та же, что в `healthcheck` compose: подкоманда `healthcheck` самого сервера.
  Пока сервер работает, она завершается с кодом 0, после остановки сервера с кодом 1.
- `web`: страница собрана командой сборки из `frontend/Dockerfile`, но с `CALENDAR_API_URL=http://127.0.0.1:8080`
  вместо `http://api:8080`: имя `api` есть только в сети compose. Запущена командой последней стадии
  (`node .output/server/index.mjs`) под `env -i` с `HOST` и `PORT` из Dockerfile и переменными `web` из
  `compose.yaml`, где адрес API тоже заменён на `127.0.0.1:8080` (`PATH` оставлен, чтобы нашёлся `node`). `curl`
  в окружении нет, запрос через страницу сделан из Node.

Вывод, без сокращений (образ рабочего окружения, Go 1.27.3, Node 22.23.4, 2026-12-23):

```text
$ cd backend && CGO_ENABLED=0 go build -trimpath -o /tmp/app/server ./cmd/server; echo "exit $?"; cd ..
exit 0
$ env -i HOST=0.0.0.0 PORT=8080 CALENDAR_DATA_DIR=/tmp /tmp/app/server &
2026/12/23 07:03:48 listening on 0.0.0.0:8080, now 2026-12-23T07:03:48Z
$ HOST=0.0.0.0 PORT=8080 /tmp/app/server healthcheck; echo "exit $?"
exit 0
$ cd frontend && CALENDAR_API_URL=http://127.0.0.1:8080 node node_modules/nuxt/bin/nuxt.mjs build > /tmp/nuxt-build.log 2>&1; echo "exit $?"; tail -n 3 /tmp/nuxt-build.log
exit 0
[nitro] ✔ You can preview this build using node .output/server/index.mjs
config 264ms · modules 71ms · app 676ms · types 402ms · client 970ms · server 245ms · nitro 2.55s
◆ ✨ Build complete in 5.18s!
$ env -i PATH="$PATH" HOST=0.0.0.0 PORT=3000 CALENDAR_API_URL=http://127.0.0.1:8080 NUXT_API_BASE=http://127.0.0.1:8080 node .output/server/index.mjs &
Listening on http://0.0.0.0:3000
$ node -e 'fetch("http://127.0.0.1:3000/api/event-types").then(async (r) => console.log(r.status, r.headers.get("content-type"), await r.text()))'
200 application/json {"items":[]}

$ kill %1; wait %1
$ HOST=0.0.0.0 PORT=8080 /tmp/app/server healthcheck; echo "exit $?"
healthcheck: Get "http://127.0.0.1:8080/event-types": dial tcp 127.0.0.1:8080: connect: connection refused
exit 1
$ kill %2; wait %2
$ jobs
```

Список пустой: данных я не создавал. Ответ 200 с `{"items":[]}` на запрос к странице показывает, что цепочка
страница -> прокси `/api/` -> api работает.

В конце остановлена и страница (`kill %2`), поэтому `jobs` ничего не выводит и порт 3000 свободен.

Чего репетиция не показывает: что образы собираются (скачивание базовых образов, пути `COPY`, `.dockerignore`), что
сервер работает в distroless без оболочки, что `web` находит `api` по имени в сети compose и ждёт его через
`depends_on: service_healthy`.
