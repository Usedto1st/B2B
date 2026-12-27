// Vercel Serverless Function: прокси к Yahoo Finance Chart API (без CORS и без Python-зависимостей)
const ALLOWED_INTERVALS = {
  "1d": new Set(["6mo", "1y", "2y", "5y", "10y", "max"]),
  "1wk": new Set(["2y", "5y", "10y", "max"]),
};

const TICKER_RE = /^[A-Z0-9.\-^=]{1,15}$/;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function normalizeError(err) {
  return err && err.message ? String(err.message) : "Ошибка загрузки данных";
}

async function fetchYahooChart(ticker, period, interval) {
  const query = `range=${encodeURIComponent(period)}&interval=${encodeURIComponent(interval)}&events=div,splits`;
  const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
  let lastErr = null;

  for (const host of hosts) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?${query}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(url, {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        if (res.status === 404) throw new Error(`Тикер ${ticker} не найден`);
        throw new Error(`Yahoo Finance HTTP ${res.status}`);
      }
      const data = await res.json();
      if (data?.chart?.error) {
        throw new Error(data.chart.error.description || `Тикер ${ticker} не найден`);
      }
      const result = data?.chart?.result?.[0];
      if (!result) throw new Error(`Нет данных по ${ticker}`);
      return result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Yahoo Finance недоступен");
}

function parseChart(result, ticker, period, interval) {
  const ts = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const adj = result.indicators?.adjclose?.[0]?.adjclose || null;
  const rows = new Map();

  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i];

    if (![t, o, h, l, c].every((x) => typeof x === "number" && Number.isFinite(x)) || o <= 0 || h <= 0 || l <= 0 || c <= 0) {
      continue;
    }
    let factor = 1;
    if (adj && typeof adj[i] === "number" && Number.isFinite(adj[i]) && adj[i] > 0) {
      factor = adj[i] / c;
    }
    const iso = new Date(t * 1000).toISOString().slice(0, 10);
    rows.set(iso, {
      date: iso,
      open: o * factor,
      high: h * factor,
      low: l * factor,
      close: c * factor,
      volume: typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0,
    });
  }

  const sorted = Array.from(rows.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (sorted.length < 60) {
    throw new Error(`Слишком мало данных по ${ticker}: ${sorted.length} баров`);
  }

  const meta = result.meta || {};
  return {
    ticker,
    period,
    interval,
    source: "live",
    meta: {
      name: meta.shortName || meta.longName || ticker,
      currency: meta.currency || "USD",
      exchange: meta.exchangeName || "",
    },
    dates: sorted.map((r) => r.date),
    open: sorted.map((r) => r.open),
    high: sorted.map((r) => r.high),
    low: sorted.map((r) => r.low),
    close: sorted.map((r) => r.close),
    volume: sorted.map((r) => r.volume),
  };
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  try {
    const ticker = String(req.query.ticker || "NVDA").trim().toUpperCase();
    const period = String(req.query.period || "5y").trim();
    const interval = String(req.query.interval || "1d").trim();

    if (!TICKER_RE.test(ticker)) {
      return res.status(400).json({ detail: "Некорректный тикер" });
    }
    if (!ALLOWED_INTERVALS[interval] || !ALLOWED_INTERVALS[interval].has(period)) {
      return res.status(400).json({ detail: `Недопустимая пара период/таймфрейм: ${period}/${interval}` });
    }

    const result = await fetchYahooChart(ticker, period, interval);
    const payload = parseChart(result, ticker, period, interval);
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json(payload);
  } catch (err) {
    return res.status(502).json({ detail: normalizeError(err) });
  }
};
