const fs = require('fs');
const Parser = require('rss-parser');

const parser = new Parser({
  timeout: 12000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (compatible; Pulse50Bot/1.0)'
  }
});

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
  console.error('Missing GEMINI_API_KEY environment variable.');
  process.exit(1);
}

// Fallback model rotation: each model has its own free-tier RPD bucket
const MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash'
];
const exhaustedModels = new Set();

const LANGUAGES = [
  { code: 'hi', name: 'Hindi' },
  { code: 'te', name: 'Telugu' },
  { code: 'ta', name: 'Tamil' },
  { code: 'kn', name: 'Kannada' },
  { code: 'ml', name: 'Malayalam' },
  { code: 'mr', name: 'Marathi' },
  { code: 'bn', name: 'Bengali' },
  { code: 'gu', name: 'Gujarati' }
];

const CORE_FEEDS = [
  { name: 'The Hindu', category: 'top', url: 'https://www.thehindu.com/news/national/feeder/default.rss' },
  { name: 'Indian Express', category: 'top', url: 'https://indianexpress.com/section/india/feed/' },
  { name: 'NDTV', category: 'top', url: 'https://feeds.feedburner.com/ndtvnews-india-news' },
  { name: 'Times of India', category: 'top', url: 'https://timesofindia.indiatimes.com/rssfeeds/-2128936835.cms' },
  { name: 'LiveMint Business', category: 'business', url: 'https://www.livemint.com/rss/news' },
  { name: 'Economic Times', category: 'business', url: 'https://economictimes.indiatimes.com/rssfeedstopstories.cms' },
  { name: 'TechCrunch', category: 'tech', url: 'https://techcrunch.com/feed/' },
  { name: 'Inc42', category: 'tech', url: 'https://inc42.com/feed/' },
  { name: 'ESPN Cricinfo', category: 'sports', url: 'https://www.espncricinfo.com/rss/content/story/feeds/0.xml' },
  { name: 'NDTV Sports', category: 'sports', url: 'https://sports.ndtv.com/rss/all' },
  { name: 'BBC World', category: 'world', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { name: 'Al Jazeera', category: 'world', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { name: 'Bollywood Hungama', category: 'entertainment', url: 'https://www.bollywoodhungama.com/rss/news.xml' }
];

const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal'
];

const PODCAST_CHANNELS = [
  { name: 'Nikhil Kamath (WTF)', channelId: 'UCRv467b87iL7b8K5jX4Q5Jg' },
  { name: 'Raj Shamani (Figuring Out)', channelId: 'UCzwCEE_PchiBULMnAJqhGVg' },
  { name: 'Ranveer Allahbadia', channelId: 'UCneyi-aYq4VIBYIAQgWmk_w' }
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function trimTo50Words(text) {
  const clean = (text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = clean.split(' ').filter(Boolean);
  if (words.length <= 50) return clean;
  return words.slice(0, 50).join(' ').replace(/[,;:\-]+$/, '') + '.';
}

function loadPreviousCache() {
  try {
    if (!fs.existsSync('news.json')) return new Map();
    const raw = JSON.parse(fs.readFileSync('news.json', 'utf8'));
    const items = Array.isArray(raw) ? raw : (raw.articles || raw.news || []);
    const cache = new Map();
    for (const item of items) {
      if (item && item.translations && Object.keys(item.translations).length > 0) {
        if (item.link) cache.set(item.link, item);
        if (item.title) cache.set(item.title, item);
      }
    }
    return cache;
  } catch {
    return new Map();
  }
}

async function callGemini(prompt) {
  for (const model of MODELS) {
    if (exhaustedModels.has(model)) continue;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.2,
                responseMimeType: 'application/json'
              }
            })
          }
        );

        if (res.ok) {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          return text;
        }

        const errText = await res.text();
        if (res.status === 429) {
          if (errText.includes('PerDay') || errText.includes('GenerateRequestsPerDay')) {
            console.warn(`Daily quota exhausted on ${model}. Switching model immediately (no sleep loop).`);
            exhaustedModels.add(model);
            break;
          }
          // Per-minute rate limit: brief pause once, then retry or rotate
          console.warn(`Rate limit (RPM) on ${model} attempt ${attempt}, waiting 8s...`);
          await sleep(8000);
          continue;
        }

        console.warn(`Gemini ${model} HTTP ${res.status}: ${errText.slice(0, 160)}`);
        break;
      } catch (err) {
        console.warn(`Gemini ${model} network error: ${err.message}`);
        await sleep(3000);
      }
    }
  }
  return null;
}

async function translateBatch(batch) {
  const langList = LANGUAGES.map((l) => `${l.code} (${l.name})`).join(', ');
  const payload = batch.map((item, idx) => ({
    id: idx,
    title: item.title,
    summary: item.summary
  }));

  const prompt = `Translate each news item's "title" and "summary" into all 8 Indian languages: ${langList}.
Keep summaries concise (~45-50 words) and natural in each script.
Return ONLY a valid JSON array where each element has:
{"id": number, "translations": {"hi": {"title": "...", "summary": "..."}, "te": ..., "ta": ..., "kn": ..., "ml": ..., "mr": ..., "bn": ..., "gu": ...}}

Input items:
${JSON.stringify(payload)}`;

  const raw = await callGemini(prompt);
  if (!raw) return null;

  try {
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : null;
  } catch (e) {
    console.warn('Failed to parse Gemini JSON batch:', e.message);
    return null;
  }
}

async function fetchRssSafe(label, url, extra = {}) {
  try {
    const feed = await parser.parseURL(url);
    return (feed.items || []).map((item) => ({
      title: (item.title || '').trim(),
      summary: trimTo50Words(item.contentSnippet || item.content || item.summary || item.title || ''),
      link: item.link || '',
      pubDate: item.isoDate || item.pubDate || new Date().toISOString(),
      source: label,
      ...extra
    })).filter((x) => x.title && x.link);
  } catch (err) {
    console.warn(`Skip (${label}): ${err.message}`);
    return [];
  }
}

async function main() {
  console.log('Starting Pulse50 fast feed update...');
  const prevCache = loadPreviousCache();
  const collected = [];

  // 1. Fetch core category feeds
  for (const feed of CORE_FEEDS) {
    const items = await fetchRssSafe(feed.name, feed.url, { category: feed.category, state: 'National' });
    collected.push(...items.slice(0, 6));
  }

  // 2. Fetch state-wise feeds via Google News India RSS
  for (const state of STATES) {
    const q = encodeURIComponent(`${state} India news`);
    const url = `https://news.google.com/rss/search?q=${q}&hl=en-IN&gl=IN&ceid=IN:en`;
    const items = await fetchRssSafe(state, url, { category: 'states', state });
    collected.push(...items.slice(0, 3));
  }

  // 3. Fetch podcast feeds
  const podcasts = [];
  for (const pod of PODCAST_CHANNELS) {
    const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${pod.channelId}`;
    const items = await fetchRssSafe(pod.name, url, { category: 'podcasts', state: 'National' });
    podcasts.push(...items.slice(0, 2));
  }

  // Deduplicate by link/title
  const seen = new Set();
  const uniqueStories = [];
  for (const item of collected) {
    const key = item.link || item.title;
    if (seen.has(key)) continue;
    seen.add(key);

    // Reuse cached translations if story was already translated in a prior run
    const cached = prevCache.get(item.link) || prevCache.get(item.title);
    if (cached && cached.translations) {
      item.translations = cached.translations;
    } else {
      item.translations = {};
    }
    uniqueStories.push(item);
  }

  if (uniqueStories.length < 25) {
    console.error(`Safety abort: only ${uniqueStories.length} stories fetched. Keeping existing news.json.`);
    process.exit(1);
  }

  const toTranslate = uniqueStories.filter((s) => Object.keys(s.translations).length === 0);
  console.log(`Total stories: ${uniqueStories.length} | Cached: ${uniqueStories.length - toTranslate.length} | New to translate: ${toTranslate.length}`);

  // 4. Translate in batches of 8 (no 1-by-1 infinite retry loops)
  const BATCH_SIZE = 8;
  for (let i = 0; i < toTranslate.length; i += BATCH_SIZE) {
    if (exhaustedModels.size >= MODELS.length) {
      console.warn('All Gemini models hit daily quota. Saving remaining stories in English so site still updates.');
      break;
    }
    const batch = toTranslate.slice(i, i + BATCH_SIZE);
    const results = await translateBatch(batch);
    if (results) {
      for (const entry of results) {
        if (typeof entry.id === 'number' && batch[entry.id] && entry.translations) {
          batch[entry.id].translations = entry.translations;
        }
      }
    }
    await sleep(1500);
  }

  const output = {
    updatedAt: new Date().toISOString(),
    count: uniqueStories.length,
    articles: uniqueStories,
    podcasts
  };

  fs.writeFileSync('news.json', JSON.stringify(output, null, 2));
  console.log(`Successfully wrote ${uniqueStories.length} articles and ${podcasts.length} podcasts to news.json.`);
}

main();
