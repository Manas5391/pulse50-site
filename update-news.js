import fs from 'fs';
import Parser from 'rss-parser';
import * as cheerio from 'cheerio';
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const parser = new Parser({
  timeout: 12000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  },
  customFields: {
    item: [
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
      ['media:group', 'mediaGroup'],
      ['yt:videoId', 'ytVideoId']
    ]
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LANG_CODES = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'kn', 'or'];

const CANDIDATE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3-flash-preview'
];
let ACTIVE_MODEL = CANDIDATE_MODELS[0];
const EXHAUSTED_MODELS = new Set();

const CORE_FEEDS = [
  { url: 'https://feeds.feedburner.com/ndtvnews-top-stories', category: 'General', source: 'NDTV', limit: 4 },
  { url: 'https://timesofindia.indiatimes.com/rssfeedstopstories.cms', category: 'General', source: 'Times of India', limit: 4 },
  { url: 'https://feeds.feedburner.com/ndtvnews-india-news', category: 'India National', source: 'NDTV India', limit: 4 },
  { url: 'https://timesofindia.indiatimes.com/rssfeeds/-2128936835.cms', category: 'India National', source: 'Times of India', limit: 4 },
  { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', category: 'World', source: 'BBC News', limit: 4 },
  { url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'World', source: 'Al Jazeera', limit: 4 },
  { url: 'https://www.thehindu.com/news/national/feeder/default.rss', category: 'Politics', source: 'The Hindu', limit: 4 },
  { url: 'https://news.google.com/rss/search?q=(Parliament+OR+Lok+Sabha+OR+Union+Cabinet+OR+Election+Commission+OR+Chief+Minister+OR+BJP+OR+Congress)+when:2d&hl=en-IN&gl=IN&ceid=IN:en', category: 'Politics', source: 'India Politics Desk', limit: 4 },
  { url: 'https://feeds.bbci.co.uk/sport/rss.xml', category: 'Sports', source: 'BBC Sport', limit: 4 },
  { url: 'https://feeds.feedburner.com/ndtvsports-latest', category: 'Sports', source: 'NDTV Sports', limit: 4 },
  { url: 'https://www.thehindu.com/sci-tech/science/feeder/default.rss', category: 'Science & Education', source: 'The Hindu Science', limit: 4 },
  { url: 'https://news.google.com/rss/search?q=(ISRO+OR+NASA+OR+UGC+OR+CBSE+OR+NEET+OR+JEE+OR+IIT+OR+education+policy)+when:2d&hl=en-IN&gl=IN&ceid=IN:en', category: 'Science & Education', source: 'Science & Edu Desk', limit: 4 },
  { url: 'https://www.bollywoodhungama.com/rss/news.xml', category: 'Entertainment', source: 'Bollywood Hungama', limit: 4 },
  { url: 'https://feeds.feedburner.com/ndtvmovies-latest', category: 'Entertainment', source: 'NDTV Movies', limit: 4 }
];

const ALL_STATES_QUERIES = [
  { name: 'Odisha', q: '"Odisha" (Bhubaneswar OR Cuttack OR Puri OR Sambalpur OR Berhampur OR Balasore OR Rourkela OR Koraput)', limit: 6 },
  { name: 'Telangana', q: '"Telangana" (Hyderabad OR Secunderabad OR Warangal OR Nizamabad OR Karimnagar OR Khammam)', limit: 6 },
  { name: 'Andhra Pradesh', q: '"Andhra Pradesh" (Amaravati OR Visakhapatnam OR Vijayawada OR Tirupati)', limit: 3 },
  { name: 'Maharashtra', q: '"Maharashtra" (Mumbai OR Pune OR Nagpur OR Nashik)', limit: 3 },
  { name: 'Karnataka', q: '"Karnataka" (Bengaluru OR Mysuru OR Mangaluru OR Hubballi)', limit: 3 },
  { name: 'Tamil Nadu', q: '"Tamil Nadu" (Chennai OR Coimbatore OR Madurai OR Salem)', limit: 3 },
  { name: 'West Bengal', q: '"West Bengal" (Kolkata OR Howrah OR Darjeeling OR Siliguri)', limit: 3 },
  { name: 'Uttar Pradesh', q: '"Uttar Pradesh" (Lucknow OR Varanasi OR Kanpur OR Noida)', limit: 3 },
  { name: 'Bihar', q: '"Bihar" Patna', limit: 1 },
  { name: 'Gujarat', q: '"Gujarat" Ahmedabad', limit: 1 },
  { name: 'Rajasthan', q: '"Rajasthan" Jaipur', limit: 1 },
  { name: 'Madhya Pradesh', q: '"Madhya Pradesh" Bhopal', limit: 1 },
  { name: 'Kerala', q: '"Kerala" Kochi', limit: 1 },
  { name: 'Punjab', q: '"Punjab" Chandigarh', limit: 1 },
  { name: 'Haryana', q: '"Haryana" Gurugram', limit: 1 },
  { name: 'Assam', q: '"Assam" Guwahati', limit: 1 },
  { name: 'Chhattisgarh', q: '"Chhattisgarh" Raipur', limit: 1 },
  { name: 'Jharkhand', q: '"Jharkhand" Ranchi', limit: 1 },
  { name: 'Uttarakhand', q: '"Uttarakhand" Dehradun', limit: 1 },
  { name: 'Himachal Pradesh', q: '"Himachal Pradesh" Shimla', limit: 1 },
  { name: 'Arunachal Pradesh', q: '"Arunachal Pradesh" Itanagar', limit: 1 },
  { name: 'Goa', q: '"Goa" Panaji', limit: 1 },
  { name: 'Manipur', q: '"Manipur" Imphal', limit: 1 },
  { name: 'Meghalaya', q: '"Meghalaya" Shillong', limit: 1 },
  { name: 'Mizoram', q: '"Mizoram" Aizawl', limit: 1 },
  { name: 'Nagaland', q: '"Nagaland" Kohima', limit: 1 },
  { name: 'Sikkim', q: '"Sikkim" Gangtok', limit: 1 },
  { name: 'Tripura', q: '"Tripura" Agartala', limit: 1 }
];

const PODCAST_FEEDS = [
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCzwCEE_PchiBULMnAJqhGVg', source: 'Raj Shamani • Figuring Out' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCt4t-jeY85JegMlZ-E5UWtA', source: 'ANI Podcast with Smita Prakash' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCSHZKyawb77ixDdsGog4iWA', source: 'Lex Fridman Podcast' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCGq-a57w-aPwyi3pW7XLiHw', source: 'The Diary Of A CEO' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC2D2CMWXMOVWx7giW1n3LIg', source: 'Huberman Lab' }
];

// Auto-sanitize stray scripts instead of dropping stories:
// - Strips Devanagari/Hindi characters (\u0900-\u097F) out of Odia ('or')
// - Strips Indic characters out of English ('en')
function sanitizeForLang(langCode, text = '') {
  let s = cleanHtml(text);
  if (langCode === 'or') {
    s = s.replace(/[\u0900-\u097F]+/g, '').replace(/\s+/g, ' ').trim();
    if (!/[\u0B00-\u0B7F]{3,}/.test(s)) return '';
  } else if (langCode === 'en') {
    s = s.replace(/[\u0900-\u0D7F]+/g, '').replace(/\s+/g, ' ').trim();
    if (!/[A-Za-z]{3,}/.test(s)) return '';
  } else if (langCode === 'hi' || langCode === 'mr') {
    if (!/[\u0900-\u097F]{3,}/.test(s)) return '';
  } else if (langCode === 'bn') {
    if (!/[\u0980-\u09FF]{3,}/.test(s)) return '';
  } else if (langCode === 'te') {
    if (!/[\u0C00-\u0C7F]{3,}/.test(s)) return '';
  } else if (langCode === 'ta') {
    if (!/[\u0B80-\u0BFF]{3,}/.test(s)) return '';
  } else if (langCode === 'kn') {
    if (!/[\u0C80-\u0CFF]{3,}/.test(s)) return '';
  }
  return s;
}

function hasMultilingualReady(story) {
  return Boolean(
    story?.translations?.en?.title &&
    story?.translations?.en?.summary &&
    story?.translations?.or?.title &&
    story?.translations?.or?.summary &&
    story?.translations?.hi?.title &&
    story?.translations?.hi?.summary
  );
}

function cleanHtml(raw = '') {
  return String(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&amp;|&quot;|&#39;|&apos;|&lt;|&gt;/g, ' ')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\S+@\S+\.\S+/g, '')
    .replace(/#[a-zA-Z0-9_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanRawHeadline(raw = '') {
  let t = cleanHtml(raw)
    .replace(/\s+[-|–—]\s+(The Economic Times|TradingView|Times of India|NDTV|The Hindu|ANI News|Hindustan Times|Indian Express|News18|India Today|Zee News|Mint|LiveMint|Business Standard|Moneycontrol|MSN|Yahoo).*$/i, '')
    .replace(/\s+-\s+[^-]+$/, '')
    .trim();
  if (t.endsWith('...') || t.endsWith('…')) {
    t = t.replace(/\.{2,}$|…$/, '').replace(/\s+\S*$/, '').trim();
  }
  return t;
}

function isBadImage(url = '') {
  if (!url || typeof url !== 'string' || !url.startsWith('http')) return true;
  const low = url.toLowerCase();
  return (
    low.includes('logo') ||
    low.includes('icon') ||
    low.includes('favicon') ||
    low.includes('placeholder') ||
    low.includes('default') ||
    low.includes('1x1') ||
    low.includes('googleusercontent.com') ||
    low.includes('gstatic.com') ||
    low.includes('news.google.com')
  );
}

function upgradeImageUrl(url = '') {
  if (!url) return '';
  return url
    .replace(/([?&])(w|width|h|height|size|resize|quality|q)=\d+/gi, '')
    .replace(/\/thumb\//gi, '/')
    .replace(/-\d{2,3}x\d{2,3}(\.(?:jpg|jpeg|png|webp))/gi, '$1')
    .replace(/[?&]+$/, '');
}

function extractRssImage(item) {
  if (item.enclosure?.url && !isBadImage(item.enclosure.url)) return upgradeImageUrl(item.enclosure.url);
  if (Array.isArray(item.mediaContent)) {
    for (const m of item.mediaContent) {
      const u = m?.$?.url || m?.url;
      if (u && !isBadImage(u)) return upgradeImageUrl(u);
    }
  }
  if (Array.isArray(item.mediaThumbnail)) {
    for (const t of item.mediaThumbnail) {
      const u = t?.$?.url || t?.url;
      if (u && !isBadImage(u)) return upgradeImageUrl(u);
    }
  }
  const html = item['content:encoded'] || item.content || item.description || '';
  const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  return match && !isBadImage(match[1]) ? upgradeImageUrl(match[1]) : '';
}

function extractYouTubeId(item) {
  if (item.ytVideoId) return String(item.ytVideoId).trim();
  const m = (item.link || '').match(/(?:v=|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : '';
}

async function scrapeArticleDetails(url) {
  if (!url || url.includes('news.google.com') || url.includes('youtube.com')) return { image: '', text: '' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    clearTimeout(timer);
    if (!res.ok) return { image: '', text: '' };
    const $ = cheerio.load(await res.text());
    let ogImg = $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content') || '';
    if (ogImg.startsWith('//')) ogImg = 'https:' + ogImg;
    if (isBadImage(ogImg)) ogImg = '';
    const paragraphs = [];
    $('article p, .story-content p, main p, p').each((_, el) => {
      const t = $(el).text().replace(/\s+/g, ' ').trim();
      if (t.length > 50 && !/subscription|cookie|copyright|sign in/i.test(t)) paragraphs.push(t);
    });
    return { image: upgradeImageUrl(ogImg), text: paragraphs.slice(0, 4).join(' ') };
  } catch {
    return { image: '', text: '' };
  }
}

function ensureCompleteSummary(text, fallbackTitle) {
  let cleaned = cleanHtml(text).replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned.split(/\s+/).length < 14) {
    cleaned = `${fallbackTitle.replace(/[.।]$/, '')}. Official sources have confirmed the latest developments and administrative updates on this report.`;
  }
  const words = cleaned.split(/\s+/);
  if (words.length > 52) cleaned = words.slice(0, 50).join(' ');
  const lastDot = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf('।'), cleaned.lastIndexOf('!'), cleaned.lastIndexOf('?'));
  if (lastDot > 30) cleaned = cleaned.slice(0, lastDot + 1);
  else if (!/[.।!?]$/.test(cleaned)) cleaned += '.';
  return cleaned;
}

function loadPreviousCache() {
  const map = new Map();
  try {
    if (!fs.existsSync('news.json')) return map;
    const oldData = JSON.parse(fs.readFileSync('news.json', 'utf-8'));
    if (Array.isArray(oldData)) {
      for (const item of oldData) {
        if (item?.id && hasMultilingualReady(item)) {
          map.set(item.id, item);
        }
      }
    }
  } catch (e) {
    console.warn('Cache load skipped:', e.message);
  }
  return map;
}

async function detectWorkingModel() {
  for (const modelName of CANDIDATE_MODELS) {
    try {
      const res = await ai.models.generateContent({
        model: modelName,
        contents: 'Return JSON: {"ok": true}',
        config: { responseMimeType: 'application/json' }
      });
      if (res?.text && res.text.includes('ok')) {
        console.log(`Using Gemini model: ${modelName}`);
        return modelName;
      }
    } catch (e) {
      const msg = String(e?.message || e);
      console.warn(`Model ${modelName} unavailable:`, e?.status || msg.slice(0, 100));
      if (msg.includes('429') || msg.includes('PerDay') || msg.includes('RESOURCE_EXHAUSTED')) {
        EXHAUSTED_MODELS.add(modelName);
      }
    }
  }
  return CANDIDATE_MODELS.find((m) => !EXHAUSTED_MODELS.has(m)) || null;
}

function getNextAvailableModel() {
  return CANDIDATE_MODELS.find((m) => !EXHAUSTED_MODELS.has(m)) || null;
}

function safeParseArray(rawText) {
  let cleaned = String(rawText || '[]')
    .replace(/```json\s*|```\s*/gi, '')
    .replace(/[\u0000-\u0019]+/g, ' ')
    .trim();
  const parsed = JSON.parse(cleaned);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.stories)) return parsed.stories;
  if (parsed && Array.isArray(parsed.items)) return parsed.items;
  if (parsed && Array.isArray(parsed.results)) return parsed.results;
  return [];
}

// Batch size = 4 with plain responseMimeType: 'application/json' (proven reliable on gemini-3.5-flash-lite)
async function translateBatch4Stories(batch) {
  if (!ACTIVE_MODEL) return { results: [], abortAll: true };

  const inputList = batch.map((b, i) => ({
    idx: i,
    headline: b.rawTitle,
    category: b.suggestedCategory,
    state: b.stateName || '',
    content: b.rawText.slice(0, 650)
  }));

  const prompt = `You are the chief multilingual news editor for Pulse50. For EACH story in the JSON array below, write a clean, factual headline and a 42 to 48 word summary in ALL 8 languages:
- en: Pure English ONLY (NO Hindi or Indic characters)
- hi: Pure Hindi (Devanagari script)
- bn: Pure Bengali (Bengali script)
- mr: Pure Marathi (Devanagari script)
- te: Pure Telugu (Telugu script)
- ta: Pure Tamil (Tamil script)
- kn: Pure Kannada (Kannada script)
- or: Pure Odia (Odia Unicode U+0B00-U+0B7F ONLY — ZERO Hindi/Devanagari letters)

RULES:
1. If input is in Hindi or another language, "en" MUST be rewritten in 100% pure English.
2. In Odia ("or"), use ONLY pure Odia letters (write "ବ୍ୟବସାୟୀ" and "କାର୍ଯ୍ୟାନୁଷ୍ଠାନ" using pure Odia script only).
3. Transliterate proper nouns/brands phonetically into the target script.
4. Each summary MUST be 42–48 words, end with . or ।, and NEVER repeat the headline verbatim or mention publisher names.
5. Classify from ONLY: ["India National", "World", "Politics", "Sports", "Entertainment", "Science & Education"] (or ["Podcasts"] if category is Podcasts).

Return ONLY a valid JSON array in this exact format:
[
  {
    "idx": 0,
    "categories": ["..."],
    "translations": {
      "en": { "title": "...", "summary": "..." },
      "hi": { "title": "...", "summary": "..." },
      "bn": { "title": "...", "summary": "..." },
      "mr": { "title": "...", "summary": "..." },
      "te": { "title": "...", "summary": "..." },
      "ta": { "title": "...", "summary": "..." },
      "kn": { "title": "...", "summary": "..." },
      "or": { "title": "...", "summary": "..." }
    }
  }
]

Input:
${JSON.stringify(inputList)}`;

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (!ACTIVE_MODEL) return { results: [], abortAll: true };
    try {
      const response = await ai.models.generateContent({
        model: ACTIVE_MODEL,
        contents: prompt,
        config: {
          responseMimeType: 'application/json'
        }
      });
      const parsed = safeParseArray(response?.text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { results: parsed, abortAll: false };
      }
      console.warn(`Batch (${ACTIVE_MODEL}) returned empty array on attempt ${attempt}`);
    } catch (err) {
      const msg = String(err?.message || err);
      console.error(`Batch (${ACTIVE_MODEL}) error (${err?.status || ''}):`, msg.slice(0, 180));
      if (msg.includes('429') || msg.includes('PerDay') || msg.includes('RESOURCE_EXHAUSTED')) {
        EXHAUSTED_MODELS.add(ACTIVE_MODEL);
        ACTIVE_MODEL = getNextAvailableModel();
        if (!ACTIVE_MODEL) {
          console.warn('All candidate models hit daily quota — stopping immediately.');
          return { results: [], abortAll: true };
        }
        console.log(`Switched to model: ${ACTIVE_MODEL}`);
      } else if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
        await sleep(3000);
      }
    }
  }
  return { results: [], abortAll: false };
}

function buildStoryObject(orig, found = {}) {
  const tr = found.translations || {};
  const cleanTranslations = {};

  for (const code of LANG_CODES) {
    if (tr[code]?.title && tr[code]?.summary) {
      const cleanTitle = sanitizeForLang(code, tr[code].title);
      const cleanSummary = sanitizeForLang(code, ensureCompleteSummary(tr[code].summary, tr[code].title));
      if (cleanTitle && cleanSummary) {
        cleanTranslations[code] = { title: cleanTitle, summary: cleanSummary };
      }
    }
  }

  const fallbackEnTitle = sanitizeForLang('en', orig.rawTitle) || orig.rawTitle;
  const fallbackEnSummary = sanitizeForLang('en', ensureCompleteSummary(orig.rawText, orig.rawTitle)) || ensureCompleteSummary(orig.rawText, orig.rawTitle);

  const enTitle = cleanTranslations.en?.title || fallbackEnTitle;
  const enSummary = cleanTranslations.en?.summary || fallbackEnSummary;

  if (!cleanTranslations.en) {
    cleanTranslations.en = { title: enTitle, summary: enSummary };
  }

  const tags = new Set();
  if (orig.suggestedCategory === 'State') {
    tags.add('State');
  } else if (orig.suggestedCategory === 'Podcasts') {
    tags.add('Podcasts');
  } else {
    tags.add('General');
    tags.add(orig.suggestedCategory);
    for (const c of (found.categories || [])) {
      if (['India National', 'World', 'Politics', 'Sports', 'Entertainment', 'Science & Education'].includes(c)) {
        tags.add(c);
      }
    }
  }

  const primaryCat = orig.suggestedCategory === 'General'
    ? (Array.from(tags).find((c) => c !== 'General') || 'General')
    : orig.suggestedCategory;

  return {
    id: orig.id,
    category: primaryCat,
    primaryCategory: primaryCat,
    tags: Array.from(tags),
    stateTags: orig.stateName ? [orig.stateName] : [],
    nativeLang: 'en',
    title: enTitle,
    summary: enSummary,
    translations: cleanTranslations,
    source: orig.source,
    image: orig.image,
    video: orig.video,
    link: orig.link,
    pubDate: orig.pubDate
  };
}

async function run() {
  ACTIVE_MODEL = await detectWorkingModel();
  const prevCache = loadPreviousCache();
  console.log(`Loaded ${prevCache.size} cached multilingual stories.`);

  const rawQueue = [];
  const seenTitles = new Set();

  const queueItem = (item) => {
    const key = item.rawTitle.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
    if (!key || seenTitles.has(key)) return;
    seenTitles.add(key);
    rawQueue.push(item);
  };

  for (const pod of PODCAST_FEEDS) {
    try {
      const parsed = await parser.parseURL(pod.url);
      for (const item of (parsed.items || []).slice(0, 2)) {
        const link = item.link || '';
        const rawTitle = cleanRawHeadline(item.title || '');
        if (!rawTitle || link.includes('/shorts/') || /#shorts|\blive:/i.test(rawTitle)) continue;
        const videoId = extractYouTubeId(item);
        queueItem({
          id: Buffer.from(`pod-${videoId || rawTitle}`).toString('base64').slice(0, 24),
          suggestedCategory: 'Podcasts',
          stateName: '',
          rawTitle,
          rawText: cleanHtml(item.mediaGroup?.['media:description']?.[0] || item.contentSnippet || rawTitle),
          source: pod.source,
          image: videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : extractRssImage(item),
          video: videoId ? `https://www.youtube.com/embed/${videoId}?autoplay=1` : link,
          link: link || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : ''),
          pubDate: item.isoDate || item.pubDate || new Date().toISOString()
        });
      }
    } catch (e) {
      console.warn(`Podcast skip (${pod.source}):`, e.message);
    }
  }

  for (const st of ALL_STATES_QUERIES) {
    try {
      const stateUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${st.q} when:3d`)}&hl=en-IN&gl=IN&ceid=IN:en`;
      const parsed = await parser.parseURL(stateUrl);
      for (const item of (parsed.items || []).slice(0, st.limit)) {
        const parts = cleanHtml(item.title || '').split(' - ');
        const sourceName = parts.length > 1 ? parts.pop().trim() : `${st.name} Desk`;
        const rawTitle = cleanRawHeadline(parts.join(' - ').trim());
        if (!rawTitle) continue;
        let img = extractRssImage(item);
        let bodyText = cleanHtml(item.contentSnippet || item.description || rawTitle);
        if (!img && ['Odisha', 'Telangana', 'Andhra Pradesh', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'West Bengal', 'Uttar Pradesh'].includes(st.name)) {
          const scraped = await scrapeArticleDetails(item.link);
          if (scraped.image) img = scraped.image;
          if (scraped.text.length > bodyText.length) bodyText = scraped.text;
        }
        queueItem({
          id: Buffer.from(`${st.name}-${rawTitle}`).toString('base64').slice(0, 24),
          suggestedCategory: 'State',
          stateName: st.name,
          rawTitle,
          rawText: bodyText,
          source: sourceName,
          image: img,
          video: '',
          link: item.link || '',
          pubDate: item.isoDate || item.pubDate || new Date().toISOString()
        });
      }
    } catch (e) {
      console.warn(`State skip (${st.name}):`, e.message);
    }
  }

  for (const feed of CORE_FEEDS) {
    try {
      const parsed = await parser.parseURL(feed.url);
      for (const item of (parsed.items || []).slice(0, feed.limit)) {
        const rawTitle = cleanRawHeadline(item.title || '');
        if (!rawTitle) continue;
        let img = extractRssImage(item);
        let bodyText = cleanHtml(item['content:encoded'] || item.contentSnippet || item.description || '');
        if (!img || bodyText.split(/\s+/).length < 25) {
          const scraped = await scrapeArticleDetails(item.link);
          if (!img && scraped.image) img = scraped.image;
          if (scraped.text.length > bodyText.length) bodyText = scraped.text;
        }
        queueItem({
          id: Buffer.from(rawTitle).toString('base64').slice(0, 24),
          suggestedCategory: feed.category,
          stateName: '',
          rawTitle,
          rawText: bodyText || rawTitle,
          source: feed.source,
          image: img,
          video: '',
          link: item.link || '',
          pubDate: item.isoDate || item.pubDate || new Date().toISOString()
        });
      }
    } catch (e) {
      console.warn(`Core skip (${feed.source}):`, e.message);
    }
  }

  const storyMap = new Map();
  const toTranslate = [];

  for (const item of rawQueue) {
    if (prevCache.has(item.id)) {
      storyMap.set(item.id, prevCache.get(item.id));
    } else {
      toTranslate.push(item);
    }
  }

  // Translate top 36 new stories in 9 batches of 4 (only 9 API calls per run!)
  const runSlice = toTranslate.slice(0, 36);
  console.log(`Translating ${runSlice.length} new stories in ${Math.ceil(runSlice.length / 4)} batches of 4...`);

  for (let i = 0; i < runSlice.length; i += 4) {
    const batch = runSlice.slice(i, i + 4);
    const { results, abortAll } = await translateBatch4Stories(batch);

    batch.forEach((orig, idx) => {
      const found = results.find((r) => r.idx === idx);
      const built = buildStoryObject(orig, found || {});
      storyMap.set(orig.id, built);
    });

    if (abortAll) break;
    await sleep(2500);
  }

  // Add remaining fetched stories in pure English so feed is always rich and fresh
  for (const rem of toTranslate.slice(36)) {
    if (!storyMap.has(rem.id)) {
      storyMap.set(rem.id, buildStoryObject(rem, {}));
    }
  }

  for (const [id, cachedStory] of prevCache.entries()) {
    if (!storyMap.has(id) && storyMap.size < 160) {
      storyMap.set(id, cachedStory);
    }
  }

  const allStories = Array.from(storyMap.values());
  const multiCount = allStories.filter(hasMultilingualReady).length;
  allStories.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

  console.log(`Final stories: ${allStories.length} | Multilingual 8-lang ready: ${multiCount}`);
  if (allStories.length >= 15) {
    fs.writeFileSync('news.json', JSON.stringify(allStories, null, 2), 'utf-8');
    console.log('Successfully wrote updated news.json');
  } else {
    console.warn('Too few stories fetched; preserving existing news.json.');
  }
}

run();
