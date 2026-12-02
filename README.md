# Food Supply Search

Сервис для поиска и сравнения поставщиков продуктов питания для менеджера по закупкам. Данные о
поставщиках собираются из открытых источников. ТЗ — [`DEFINITION.md`](DEFINITION.md), задачи и
их статусы — [`skills/tasks.md`](skills/tasks.md).

Стек: TypeScript (Next.js на [ONREZA](https://onreza.ru), при необходимости NestJS), Python
(скраперы), PostgreSQL + Prisma. Хостинг и база — в РФ (152-ФЗ). Проект на ранней стадии:
есть импорт реестра МСП и площадок и веб-интерфейс прототипа (`apps/web`).

## Структура

| Путь | Что там |
|---|---|
| `apps/db` | Prisma: схема БД и миграции |
| `apps/scraper` | Python: импорт и скрапинг данных о поставщиках |
| `apps/web` | Next.js-приложение: поиск, карточка поставщика, сравнение |
| `docker-compose.yml` | Локальный PostgreSQL |
| `scripts/` | Вспомогательные скрипты (скачивание датасетов) |
| `data/raw/` | Скачанные датасеты — **не в git**, скачиваются скриптами |
| `docs/sources/` | Описание источников данных, их схемы и откуда взята локальная копия |
| `skills/` | Пайплайн разработки: задачи, todo-файлы, стандарты, уроки |

## Интерфейс

```bash
cp .env.example .env     # APP_ACCESS_PASSWORD и APP_SESSION_SECRET (≥ 32 символа) — свои
npm install
npm run db:up && npm run db:deploy
npm run web:dev          # http://localhost:3000, вход по общему паролю
```

Данные в базу загружают импортёры из `apps/scraper` (ниже). Без `APP_ACCESS_PASSWORD` и
`APP_SESSION_SECRET` приложение отвечает 503: открыть его без пароля нельзя.

## Данные: реестр МСП ФНС

Первый источник — открытый датасет ФНС «Единый реестр субъектов МСП»
([страница датасета](https://www.nalog.gov.ru/opendata/7707329152-rsmp/)). ФНС публикует его
ежемесячно, около 10-го числа, одним ZIP-архивом с XML-файлами по всей стране (~2,2 ГБ,
~23 ГБ в распакованном виде).

Архив скачивается скриптом `scripts/download-rmsp.sh` в `data/raw/rmsp/`:

```bash
# самый свежий архив со страницы датасета
bash scripts/download-rmsp.sh

# конкретный месяц
bash scripts/download-rmsp.sh data-10112026-structure-12052026.zip
```

Что делает скрипт:
- находит на странице датасета самый свежий архив (или берёт указанное имя);
- докачивает прерванную загрузку и пропускает уже полностью скачанный файл;
- сверяет размер с сервером и проверяет целостность ZIP;
- предупреждает, если у архива новая версия схемы (`structure-…` в имени): тогда нужно
  сохранить новую XSD в `docs/sources/rmsp/` и обновить парсер перед импортом.

Нужны `bash`, `curl` и `unzip` или Python (для проверки ZIP). На Windows — Git Bash.

## Данные: доходы и расходы организаций (ФНС)

Второй источник — открытый датасет ФНС «Сведения о суммах доходов и расходов по данным
бухгалтерской отчётности» ([страница датасета](https://www.nalog.gov.ru/opendata/7707329152-revexp/)):
доходы и расходы каждой организации за прошлый год (~99 МБ, ежемесячно). По нему отличаем
работающие юрлица от «спящих». Скачивается так же:

```bash
bash scripts/download-revexp.sh                                       # самый свежий архив
bash scripts/download-revexp.sh data-20261125-structure-20180110.zip  # конкретный
```

Скрипт ведёт себя как `download-rmsp.sh` (докачка, проверка размера и ZIP, предупреждение о
новой схеме) и кладёт архив в `data/raw/revexp/`.

## Общее для датасетов

Скачивать нужно только когда понадобился новый месяц: вся разработка идёт на локальной копии.
После скачивания обнови раздел «Локальная копия» в [`docs/sources/README.md`](docs/sources/README.md).
Архив и XML-файлы в git не попадают (`data/` в `.gitignore`).

## Локальный запуск и импорт

Нужны Docker, Node.js 22+, [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env
npm install
npm run db:up        # PostgreSQL в Docker
npm run db:deploy    # миграции
cd apps/scraper
uv sync
uv run python -m scraper.rmsp import --archive ../../data/raw/rmsp/data-10112026-structure-12052026.zip
uv run python -m scraper.revexp import --archive ../../data/raw/revexp/data-20261125-structure-20180110.zip
```

Импорт отбирает оптовиков продуктов питания (ОКВЭД 46.3x, кроме табака 46.35) и производителей
продуктов и напитков (10.1–10.8 и 11, включая алкоголь; без кормов) — юрлиц, ИП и глав КФХ — и
пишет их в таблицу `companies` с типом поставщика (оптовик / производитель). Повторный запуск на архиве следующего месяца
обновляет записи; компании, выбывшие из реестра, помечаются, а не удаляются. `--dry-run`
только считает, ничего не записывая; `--exclude-ip` — без ИП и КФХ.

Второй импорт (после первого) по доходам из бухотчётности ставит юрлицам признак «активна»
(`companies.is_active`: доходы за прошлый год больше нуля). У ИП и КФХ признак пустой — открытых
данных о их доходах нет. Подробнее —
[`skills/coding.md`](skills/coding.md).

## Цены поставщиков: productcenter.ru

Третий шаг — предложения с ценами из каталога productcenter.ru (раздел «Продукты питания»).
Сайт обходится вежливо (один поток, пауза между запросами, robots.txt); при признаках
блокировки обход останавливается. Полный обход ~14 тыс. карточек занимает несколько часов, его
можно прерывать: повторный запуск продолжит с места остановки.

```bash
cd apps/scraper
uv run python -m scraper.productcenter crawl --limit 200   # часть карточек; без --limit — все
uv run python -m scraper.productcenter parse               # сохранённые страницы → offers
uv run python -m scraper.productcenter status              # сводка
```

Скачанные страницы лежат сжатыми в `data/raw/productcenter/` (вне git), поэтому `parse` можно
перезапускать без обращения к сайту. Предложения пишутся в `offers` (с ссылкой на карточку и
датой получения), публичные контакты — в `supplier_contacts`; поставщик сверяется с
`companies` по ИНН.

## Цены поставщиков: napolke.ru — не для production

> **Только для тестового задания.** Условия napolke.ru не разрешают использовать контент сайта
> вне сервиса. Данные доступны только авторизованным пользователям прототипа и удаляются после
> сдачи. Для production нужно разрешение площадки или лицензия.

Оптовый маркетплейс дистрибьюторов: прайсы ~240 поставщиков в 11 регионах с ценой за единицу,
кратностью упаковки и условиями поставщика (мин. заказ, доставка, оплата). У поставщиков есть
ИНН — они сверяются с `companies`.

```bash
cd apps/scraper
uv run python -m scraper.napolke crawl     # ~1 ч; повторный запуск пропускает свежие прайсы
uv run python -m scraper.napolke parse     # → marketplace_suppliers, offers
uv run python -m scraper.napolke status
```

## Ориентир рынка: цены Росстата

Средние потребительские цены и цены производителей (сельхозпродукция, пищевая промышленность) за
последний месяц — по России, округам и регионам. Это «коридор»: оптовая цена обычно между ценой
производителей и ценой в магазине.

```bash
bash scripts/download-rosstat.sh sred_potreb_cen_10-2026.xlsx cena_sx_09-2026.xlsx Proizvoditeli_Cena_09-2026.xlsx
cd apps/scraper
uv run python -m scraper.rosstat import --file ../../data/raw/rosstat/sred_potreb_cen_10-2026.xlsx   --file ../../data/raw/rosstat/cena_sx_09-2026.xlsx --file ../../data/raw/rosstat/Proizvoditeli_Cena_09-2026.xlsx
```

Имена файлов меняются каждый месяц — актуальные на https://rosstat.gov.ru/statistics/price.

## Карта: координаты по городу

Точки поставщиков — центр города по справочнику [hflabs/city](https://github.com/hflabs/city)
(CC BY-SA 4.0); у сёл и посёлков — центр региона (помечается как приблизительная).

```bash
bash scripts/download-places.sh
cd apps/scraper
uv run python -m scraper.places import
uv run python -m scraper.places geocode   # повторять после импорта реестра и площадок
```

## Категории

Единый двухуровневый справочник (23 группы, 100 подгрупп), к которому сопоставлены категории
productcenter и napolke, основной ОКВЭД компаний и товары Росстата. Справочник и правила хранятся в
базе; после импортов категории проставляются заново.

```bash
cd apps/scraper
uv run python -m scraper.categories seed    # один раз, в пустую базу
uv run python -m scraper.categories apply   # после каждого импорта и правки правил
```

## Копия базы для хостинга

Хостинг прототипа — небольшой PostgreSQL (0,25 vCPU, 1 ГиБ RAM). Полная локальная база ~10 ГБ, из
них ~9,4 ГБ — таблица `company_okveds` (все ОКВЭД всех компаний), которую интерфейс не использует.
Копия для хостинга выгружается со всей схемой, но без данных этой таблицы (~725 МБ):

```bash
bash scripts/export-hosting-db.sh   # → data/export/fss-hosting.dump (~73 МБ, вне git)
pg_restore --no-owner --no-privileges -d "$HOSTING_DATABASE_URL" data/export/fss-hosting.dump
```

В дампе есть персональные данные ИП и контакты — только для базы в РФ за паролем приложения.
