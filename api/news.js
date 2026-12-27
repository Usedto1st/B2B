// Vercel Serverless Function: RSS новости + фильтр релевантности + словарный сентимент
const TICKER_RE = /^[A-Z0-9.\-^=]{1,15}$/;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const TICKER_KEYWORDS = {
  NVDA: ["nvidia", "nvda", "geforce", "jensen huang", "blackwell", "cuda"],
  AAPL: ["apple", "aapl", "iphone", "ipad", "macbook", "tim cook"],
  TSLA: ["tesla", "tsla", "cybertruck", "model y", "model 3", "elon musk"],
  MSFT: ["microsoft", "msft", "azure", "copilot", "satya nadella"],
  AMZN: ["amazon", "amzn", "aws", "prime video", "andy jassy"],
  GOOGL: ["google", "alphabet", "googl", "gemini", "youtube", "sundar pichai"],
  META: ["meta", "facebook", "instagram", "whatsapp", "zuckerberg"],
  "BTC-USD": ["bitcoin", "btc"],
  "ETH-USD": ["ethereum", "eth"],
  AMD: ["amd", "ryzen", "radeon", "lisa su"],
};

const POSITIVE = new Set(
  "beat beats beating surge surges surged gain gains rally rallies jump jumps soar soars upgrade upgraded record growth profit profits strong bullish outperform raises raised boost boosts boom breakout buy higher rebound".split(" ")
);
const NEGATIVE = new Set(
  "miss misses missed fall falls fell drop drops dropped plunge plunges slump downgrade downgraded loss losses weak lawsuit probe recall layoffs bearish cut cuts decline declines sink sinks warning tariff tariffs selloff crash lower risk fear".split(" ")
);

function decodeEntities(str) {
  return String(str || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  return m ? decodeEntities(m[1]) : "";
}

function parseRss(xml, source, limit) {
  const items = [];
  const matches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of matches) {
    if (items.length >= limit) break;
    let title = extractTag(block, "title");
    if (!title) continue;
    let link = extractTag(block, "link");
    if (!link) {
      const attr = block.match(/<link[^>]*href=["']([^"']+)["']/i);
      link = attr ? decodeEntities(attr[1]) : "";
    }
    if (!/^https?:\/\//i.test(link)) link = "";
    const rawDate = extractTag(block, "pubDate") || extractTag(block, "dc:date") || "";
    const parsedDate = rawDate ? new Date(rawDate) : null;
    const published = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : "";
    items.push({ title, source, link, published });
  }
  return items;
}

function scoreLexicon(title) {
  const words = title.toLowerCase().match(/[a-z]+/g) || [];
  let pos = 0;
  let neg = 0;
  for (const w of words) {
    if (POSITIVE.has(w)) pos++;
    if (NEGATIVE.has(w)) neg++;
  }
  const total = pos + neg;
  const score = total ? (pos - neg) / total : 0;
  const label = score > 0 ? "positive" : score < 0 ? "negative" : "neutral";
  return { label, score: Math.round(score * 10000) / 10000 };
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function filterRelevant(ticker, items) {
  const base = ticker.split("-")[0].toLowerCase();
  const keys = TICKER_KEYWORDS[ticker] || [base];
  const pattern = new RegExp(`\\b(${keys.map(escapeRe).join("|")})\\b`, "i");
  const tagged = items.map((i) => ({ ...i, relevant: pattern.test(i.title) }));
  const onlyRel = tagged.filter((i) => i.relevant);
  return onlyRel.length >= 3 ? onlyRel : tagged;
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method === "OPTIONS") return res.status(204).end();

  const ticker = String(req.query.ticker || "NVDA").trim().toUpperCase();
  if (!TICKER_RE.test(ticker)) {
    return res.status(400).json({ detail: "Некорректный тикер" });
  }
  const limit = Math.max(5, Math.min(40, Number(req.query.limit) || 25));
  const queryTerm = ticker === "BTC-USD" ? "bitcoin BTC when:7d" : ticker === "ETH-USD" ? "ethereum ETH when:7d" : `${ticker} stock when:7d`;
  const feeds = [
    ["Google News", `https://news.google.com/rss/search?q=${encodeURIComponent(queryTerm)}&hl=en-US&gl=US&ceid=US:en`],
    ["Yahoo Finance", `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(ticker)}&region=US&lang=en-US`],
  ];

  const settled = await Promise.allSettled(
    feeds.map(async ([source, url]) => parseRss(await fetchText(url), source, limit))
  );

  const seen = new Set();
  let items = [];
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    for (const item of r.value) {
      const key = item.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
  }

  items.sort((a, b) => (a.published < b.published ? 1 : -1));
  items = filterRelevant(ticker, items).slice(0, limit);

  const scored = items.map((i) => ({ ...i, ...scoreLexicon(i.title) }));
  const relScored = scored.filter((i) => i.relevant);
  const pool = relScored.length >= 2 ? relScored : scored;
  const meanScore = pool.length ? pool.reduce((s, r) => s + r.score, 0) / pool.length : null;
  const counts = {
    positive: scored.filter((r) => r.label === "positive").length,
    neutral: scored.filter((r) => r.label === "neutral").length,
    negative: scored.filter((r) => r.label === "negative").length,
  };

  res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=900");
  return res.status(200).json({
    engine_mode: scored.length ? "lexicon" : "no_news",
    source: scored.length ? "live" : "unavailable",
    n: scored.length,
    mean_score: meanScore,
    counts,
    items: scored,
  });
};
