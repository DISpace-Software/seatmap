# Control: разработка панели

Откройте `workspaces/platform.code-workspace`. Код: `apps/control`. Подготовка и PR-процесс: [CONTRIBUTING](../../CONTRIBUTING.md).

```sh
python3 -m http.server 4311 --bind 127.0.0.1 --directory apps/control
```

Откройте http://127.0.0.1:4311. Каталог ссылок — `catalog.json`, отображение — `app.js`, стили — `style.css`. Не размещайте здесь секреты: исходники публичные.

Перед PR выполните `node --check apps/control/app.js` и `python3 -m json.tool apps/control/catalog.json`, проверьте поиск, фильтры, ссылки инструкций и мобильную ширину.

После ревью и merge Vercel собирает проект `seatmap-control`. Проверьте вход авторизованного сотрудника и защиту HTML, JS и каталога от анонимных запросов. Не отключайте Deployment Protection ради доступа коллеги. Подробности: [README панели](../../apps/control/README.md).

## EKIPO Control

`apps/control/ekipo.html` — отдельный раздел продукта с переходом с главной панели.
Использует тот же `catalog.json`: `product: "ekipo"` задаёт принадлежность,
`category: "apps" | "infrastructure"` — фильтры. Новый сервис добавляется в каталог,
без копирования интерфейса. Это навигация, не live-мониторинг и не управление сотрудниками.
При публикации раздел наследует защиту проекта Control. Не публикуйте его отдельным
незащищённым проектом. Локальный адрес: http://127.0.0.1:4311/ekipo.html.

Главная `index.html` — DISpace Software с выбором двух продуктов.
`seatmap.html` показывает компоненты SeatMap, `ekipo.html` — только EKIPO.
Оба раздела используют единый каталог и возвращают на главную по ссылке в шапке.
