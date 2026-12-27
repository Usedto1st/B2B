// Vercel Serverless Function: отправка отчёта в Telegram
// Настройте TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в Vercel → Settings → Environment Variables
// Опционально: TELEGRAM_SECRET (если задан, сайт спросит код подтверждения перед отправкой)

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") {
    return res.status(405).json({ detail: "Используйте POST" });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    return res.status(400).json({
      detail: "Telegram не настроен. Добавьте TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в Vercel Environment Variables.",
    });
  }

  const secret = process.env.TELEGRAM_SECRET;
  if (secret) {
    const provided = String(req.headers["x-report-pin"] || "");
    if (provided !== secret) {
      return res.status(401).json({ detail: "Неверный PIN для отправки в Telegram" });
    }
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const text = String(body?.text || "").trim().slice(0, 4000);
  if (!text) {
    return res.status(400).json({ detail: "Пустой текст отчёта" });
  }

  try {
    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    if (!tgRes.ok) {
      return res.status(502).json({ detail: `Telegram вернул HTTP ${tgRes.status}` });
    }
    return res.status(200).json({ sent: true });
  } catch {
    return res.status(502).json({ detail: "Не удалось подключиться к Telegram API" });
  }
};
