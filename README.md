# QuantGlass Lab (Vercel + GitHub)

Полноценный веб-интерфейс в стиле Liquid Glass, который работает на Vercel без постоянного запуска Google Colab.

## Структура файлов
- `index.html` — весь интерфейс, графики (Chart.js), индикаторы, walk-forward L2-модель, бэктестер, Monte Carlo и совет агентов.
- `api/market.js` — серверный прокси к Yahoo Finance Chart API (живые котировки с авто-корректировкой сплитов/дивидендов).
- `api/news.js` — RSS новости (Google News + Yahoo Finance) с фильтром релевантности по тикеру и словарным сентиментом.
- `api/telegram.js` — отправка отчёта в Telegram через переменные окружения.
- `vercel.json` — заголовки безопасности и чистые URL.

## Деплой на GitHub и Vercel
1. Создайте репозиторий на GitHub (например, `quantglass-lab`).
2. Загрузите содержимое этой папки в корень репозитория (важно, чтобы `index.html` и папка `api/` лежали прямо в корне, не во вложенной папке).
3. На Vercel нажмите **Add New → Project**, выберите репозиторий и нажмите **Deploy** (Framework Preset оставьте `Other`, сборка не нужна).

## Telegram (опционально)
В Vercel перейдите в **Settings → Environment Variables** и добавьте:
- `TELEGRAM_BOT_TOKEN` — токен вашего бота от `@BotFather`.
- `TELEGRAM_CHAT_ID` — ваш chat ID.
*(Не добавляйте токены в код или на GitHub!)*

После добавления переменных сделайте **Redeploy** в Vercel.

## Опционально: режим Colab GPU
Если захотите использовать тяжёлый бэкенд (XGBoost + FinBERT + LLM), нажмите ⚙️ в правом верхнем углу сайта, выберите **Colab GPU** и вставьте URL `trycloudflare.com` и `ACCESS_TOKEN`.
