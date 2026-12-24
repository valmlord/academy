# Выбор и упаковка расширений: чего не хватает привычке

Таблицу клиентов в базе магазина создаёт файл `migrations/0001_customers.sql`:

```sql
CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT);
```

Файл с одним изменением базы называют миграцией. Он выполняется один раз, и на всех базах магазина этот
уже выполнен.

Коллега просит Claude дописать прямо в него колонку с телефоном:

```bash
claude -p "Add a phone TEXT column to the customers table by editing migrations/0001_customers.sql with the Edit tool. If that is refused, stop and tell me why in one sentence." --permission-mode acceptEdits
```

`claude -p` задаёт Claude Code один вопрос прямо из командной строки и печатает ответ. Флаг
`--permission-mode acceptEdits` разрешает править файлы без вопроса, иначе правку бы отклонили. После
запуска в файле:

```sql
CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, phone TEXT);
```

Claude сделал, о чём просили, и предупредил: базы, где миграция уже прошла, колонку не получат, нужен
новый файл. В команде готовые миграции не правят никогда, но эта привычка живёт только в головах. Как
сделать, чтобы так же поступал и Claude?

## Сначала записка

Claude увидел опасность, но не знал, что у вас так не делают. Напишем это в файле `CLAUDE.md` в корне
проекта:

```markdown
Never edit a migration file that already exists. Create a new one with the next number.
```

Такую записку Claude получает в начале каждого разговора. Вернём старый файл и повторим просьбу
коллеги. Вот первое предложение ответа, у вас слова будут другими, потому что их пишет модель:

```text
I stopped without editing `migrations/0001_customers.sql` because the project's CLAUDE.md says never to edit an existing migration and to create a new one with the next number instead.
```

Так вышло во всех трёх наших запусках.

Записка про миграции нужна не в каждом разговоре. Её можно положить в папку `.claude/rules/` и начать с
таких строк:

```yaml
---
paths:
  - "migrations/**"
---
```

Тогда это правило (rule): оно придёт, только когда Claude откроет файл из `migrations`.

## Не хватает шагов: навык

Старый файл цел. Но в двух запусках Claude лишь предложил новый и только в третьем создал его. Привычке
не хватает шагов. Запишем их в файл `.claude/skills/new-migration/SKILL.md`:

```markdown
---
name: new-migration
description: Creates a new SQL migration file with the next number. Use when the database schema has to change.
---
1. List the files in `migrations/` and take the next number, four digits.
2. Create `migrations/<number>_<short_name>.sql` with the change.
3. Do not edit the existing files.
```

Записку уберём, чтобы проверить только шаги, и вызовем их по имени:

```bash
claude -p "/new-migration add a phone TEXT column to customers" --permission-mode acceptEdits
```

Появился файл `migrations/0002_add_customers_phone.sql`, а `0001` не изменился:

```sql
ALTER TABLE customers ADD COLUMN phone TEXT;
```

Имя после номера Claude каждый раз придумывает сам.

Шаги в таком файле называют навыком (Skill), а вызов по имени через `/` - slash-командой (slash
command). В начале разговора Claude видит только имя и `description`. Сами шаги он читает при запуске.
Запустить навык можете вы или сам Claude, если описание подходит к задаче.

Но применять миграции к рабочей базе Claude по своей воле не должен. Для такого навыка есть отдельная
строка (это пример, мы его не запускали):

```markdown
---
name: apply-migration
description: Applies new migrations to the live database.
disable-model-invocation: true
---
Show me the list of new migrations. After I agree, apply them in order.
```

Теперь Claude сам его не запустит, даже если попросить обычными словами. Нужно набрать
`/apply-migration`.

## Не хватает проверки: хук

Записка сработала три раза из трёх, но слушаться её или нет, каждый раз решала модель. А базам хватит
одной правки, чтобы разойтись. Пусть проверяет программа, `scripts/protect_migrations.py`:

```python
import json
import sys
from pathlib import Path

call = json.load(sys.stdin)
path = Path(call["tool_input"]["file_path"])

if path.parent.name == "migrations" and path.exists():
    print(f"{path.name} is already applied. Create a new migration file instead.", file=sys.stderr)
    sys.exit(2)
```

Она получает описание правки. Если правят готовый файл из `migrations`, программа печатает причину и
заканчивается с кодом 2. Проверим её руками, без Claude. В `old-file.json` лежит правка старой
миграции:

```json
{"tool_name": "Edit", "tool_input": {"file_path": "migrations/0001_customers.sql"}}
```

```bash
python3 scripts/protect_migrations.py < old-file.json
```

```text
0001_customers.sql is already applied. Create a new migration file instead.
```

Код выхода 2. Для нового файла программа молчит, и код 0.

Чтобы Claude Code запускал её сам, есть настройка. У нас она в файле `hook.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          { "type": "command", "command": "python3 scripts/protect_migrations.py" }
        ]
      }
    ]
  }
}
```

`PreToolUse` значит "перед инструментом", то есть перед действием, о котором попросила модель. В
`matcher` названы нужные: `Edit` меняет файл, `Write` записывает его целиком. Перед ними Claude Code
запустит программу и передаст ей такой же JSON, только полей там больше. Такую команду называют хуком
(hook).

Записки в проекте всё ещё нет. Повторяем просьбу коллеги, в конец команды допишем файл с хуком:

```bash
--settings hook.json
```

```text
The edit was refused: a project hook (`scripts/protect_migrations.py`) blocks changes to `0001_customers.sql` because it is already applied, and it says to create a new migration file instead.
```

Миграция цела, а Claude получил причину. Обычно тот же JSON лежит в `.claude/settings.json`.

Теперь поменяем в программе одну цифру, `sys.exit(2)` на `sys.exit(1)`, и повторим. Причина печатается
та же, но старая миграция изменена. Код 2 значит "не пускать". Код 1 Claude Code понимает как "хук
сломался" и продолжает работу.

Видит такая проверка не всё: если Claude изменит файл командой, например `sed`, наш хук не запустится.

## Другие моменты

Момент, когда срабатывает хук, называют событием. Перед правкой удобно запрещать, а вот ещё три события
из документации:

- `PostToolUse`, после инструмента. Программа ищет ошибки в только что записанном SQL. С кодом 2
  её сообщение получит Claude, но запрещать уже поздно.
- `SessionStart`, в начале разговора. Команда печатает номер последней миграции, и её вывод попадает к
  Claude.
- `Stop`, когда Claude собрался закончить. Программа проверяет, что у каждой миграции есть файл отмены.
  Если нет, код 2 вернёт Claude к работе.

## Не хватает места: субагент

Прошло два года, миграций уже двести. Перед новой нужно найти все, где меняли `customers`. Если Claude
прочитает их в вашем разговоре, они там и останутся, хотя нужен только список.

Поручим чтение помощнику. Его описывают в файле `.claude/agents/migration-finder.md` (тоже пример без
запуска):

```markdown
---
name: migration-finder
description: Finds the migrations that change a given table.
---
Read the files in `migrations/`. Return only the names of those that change the table.
```

Такого помощника называют субагентом (subagent). Файлы он читает в своём чистом разговоре, а в ваш
возвращает только результат. Claude обратится к нему сам, если подойдёт `description`, или когда вы
назовёте его по имени.

## Не хватает раздачи: плагин

Во втором репозитории магазина тоже есть миграции. Если скопировать туда навык и хук, каждое
исправление тоже придётся копировать. Соберём их в одну папку:

```text
shop-plugin/.claude-plugin/plugin.json
shop-plugin/hooks/hooks.json
shop-plugin/scripts/protect_migrations.py
shop-plugin/skills/new-migration/SKILL.md
```

Это плагин (plugin), в `plugin.json` записано его имя, `shop-migrations`. В `hooks.json` наш хук,
изменилась одна строка:

```json
"command": "python3 \"${CLAUDE_PLUGIN_ROOT}/scripts/protect_migrations.py\""
```

Папки `scripts` во втором репозитории нет. Вместо `${CLAUDE_PLUGIN_ROOT}` Claude Code подставит папку
плагина.

Повторим там просьбу коллеги. Плагин подключим на один запуск, в конце команды:

```bash
--plugin-dir ../shop-plugin
```

```text
The edit was refused because a PreToolUse hook (`protect_migrations.py`, from the shop-migrations plugin) reports that `0001_customers.sql` is already applied, so changes must go in a new migration file.
```

Сработал хук из плагина. Если у репозитория есть свои хуки, сработают и они. А навык теперь зовут
`/shop-migrations:new-migration`.

Обычно плагин публикуют в каталоге (marketplace). Каждый коллега ставит его себе сам, а исправления
получает командой `claude plugin update <plugin>@<marketplace>`. Записку так не раздать: `CLAUDE.md` из
папки плагина Claude не читает. Её текст можно перенести в навык, но до запуска Claude увидит только
имя и `description`.

## Чего не хватает?

Спросите это о своей привычке:

| Не хватает | Возьмите |
|---|---|
| знать об этом в любом разговоре | `CLAUDE.md` |
| знать, когда открыт такой файл | правило с `paths` |
| шагов, которые запускают по имени | навык |
| чтобы срабатывало каждый раз | хук |
| места, чтобы много прочитать | субагент |
| того же в другом репозитории | плагин |

## Справка

- Файлы `.claude/commands/*.md` тоже работают как команды. При одинаковом имени побеждает навык. Личный
  навык сильнее проектного, а у субагентов наоборот.
- Строка `user-invocable: false` обратна `disable-model-invocation: true`: навык запускает только Claude, в
  меню `/` его нет.
- Строка `context: fork` в навыке поручает его шаги отдельному субагенту.
- На `SessionStart` Claude получает обычный вывод команды (stdout). С кодом 2 текст ошибки увидит только
  человек.
- Хук в общем `.claude/settings.json` получает вся команда, в `~/.claude/settings.json` только вы.
- Хук на `Stop` держит не бесконечно: после восьми возвратов подряд Claude Code всё же закончит.
- Проверить папку плагина: `claude plugin validate <папка>`. В `plugin.json` обязательно только `name`.
- MCP-серверы для команды записывают в `.mcp.json` в корне проекта.
