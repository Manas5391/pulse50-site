import fs from 'fs';
import Parser from 'rss-parser';
import * as cheerio from 'cheerio';
import { GoogleGenAI, Type } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const parser = new Parser({
  timeout: 15000,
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

const CORE_FEEDS = [
  { url: 'https://feeds.feedburner.com/ndtvnews-top-stories', category: 'General', source: 'NDTV', limit: 5 },
  { url: 'https://timesofindia.indiatimes.com/rssfeedstopstories.cms', category: 'General', source: 'Times of India', limit: 5 },
  { url: 'https://feeds.feedburner.com/ndtvnews-india-news', category: 'India National', source: 'NDTV India', limit: 5 },
  { url: 'https://timesofindia.indiatimes.com/rssfeeds/-2128936835.cms', category: 'India National', source: 'Times of India', limit: 5 },
  { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', category: 'World', source: 'BBC News', limit: 5 },
  { url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'World', source: 'Al Jazeera', limit: 5 },
  { url: 'https://www.thehindu.com/news/national/feeder/default.rss', category: 'Politics', source: 'The Hindu', limit: 5 },
  { url: 'https://news.google.com/rss/search?q=(Parliament+OR+Lok+Sabha+OR+Union+Cabinet+OR+Election+Commission+OR+Chief+Minister+OR+BJP+OR+Congress)+when:2d&hl=en-IN&gl=IN&ceid=IN:en', category: 'Politics', source: 'India Politics Desk', limit: 5 },
  { url: 'https://feeds.bbci.co.uk/sport/rss.xml', category: 'Sports', source: 'BBC Sport', limit: 5 },
  { url: 'https://feeds.feedburner.com/ndtvsports-latest', category: 'Sports', source: 'NDTV Sports', limit: 5 },
  { url: 'https://www.thehindu.com/sci-tech/science/feeder/default.rss', category: 'Science & Education', source: 'The Hindu Science', limit: 5 },
  { url: 'https://news.google.com/rss/search?q=(ISRO+OR+NASA+OR+UGC+OR+CBSE+OR+NEET+OR+JEE+OR+IIT+OR+education+policy)+when:2d&hl=en-IN&gl=IN&ceid=IN:en', category: 'Science & Education', source: 'Science & Edu Desk', limit: 5 },
  { url: 'https://www.bollywoodhungama.com/rss/news.xml', category: 'Entertainment', source: 'Bollywood Hungama', limit: 5 },
  { url: 'https://feeds.feedburner.com/ndtvmovies-latest', category: 'Entertainment', source: 'NDTV Movies', limit: 5 }
];

const ALL_STATES_QUERIES = [
  { name: 'Odisha', q: '"Odisha" (Bhubaneswar OR Cuttack OR Puri OR Sambalpur OR Berhampur OR Balasore OR Rourkela OR Koraput OR Mayurbhanj OR Jajpur OR Bhadrak OR Angul)', limit: 8 },
  { name: 'Telangana', q: '"Telangana" (Hyderabad OR Secunderabad OR Warangal OR Nizamabad OR Karimnagar OR Khammam OR Nalgonda)', limit: 8 },
  { name: 'Andhra Pradesh', q: '"Andhra Pradesh" (Amaravati OR Visakhapatnam OR Vijayawada OR Tirupati OR Guntur OR Kurnool)', limit: 5 },
  { name: 'Maharashtra', q: '"Maharashtra" (Mumbai OR Pune OR Nagpur OR Nashik OR Aurangabad OR Kolhapur)', limit: 5 },
  { name: 'Karnataka', q: '"Karnataka" (Bengaluru OR Mysuru OR Mangaluru OR Hubballi OR Belagavi OR Kalaburagi)', limit: 5 },
  { name: 'Tamil Nadu', q: '"Tamil Nadu" (Chennai OR Coimbatore OR Madurai OR Tiruchirappalli OR Salem OR Tirunelveli)', limit: 5 },
  { name: 'West Bengal', q: '"West Bengal" (Kolkata OR Howrah OR Darjeeling OR Siliguri OR Durgapur OR Asansol)', limit: 5 },
  { name: 'Uttar Pradesh', q: '"Uttar Pradesh" (Lucknow OR Varanasi OR Kanpur OR Agra OR Noida OR Prayagraj OR Gorakhpur)', limit: 5 },
  { name: 'Bihar', q: '"Bihar" (Patna OR Gaya OR Muzaffarpur OR Bhagalpur OR Darbhanga)', limit: 3 },
  { name: 'Gujarat', q: '"Gujarat" (Ahmedabad OR Surat OR Vadodara OR Rajkot OR Gandhinagar)', limit: 3 },
  { name: 'Rajasthan', q: '"Rajasthan" (Jaipur OR Jodhpur OR Udaipur OR Kota OR Ajmer)', limit: 3 },
  { name: 'Madhya Pradesh', q: '"Madhya Pradesh" (Bhopal OR Indore OR Gwalior OR Jabalpur OR Ujjain)', limit: 3 },
  { name: 'Kerala', q: '"Kerala" (Thiruvananthapuram OR Kochi OR Kozhikode OR Thrissur OR Kannur)', limit: 3 },
  { name: 'Punjab', q: '"Punjab" (Amritsar OR Ludhiana OR Jalandhar OR Patiala OR Mohali)', limit: 3 },
  { name: 'Haryana', q: '"Haryana" (Gurugram OR Faridabad OR Ambala OR Hisar OR Rohtak)', limit: 3 },
  { name: 'Assam', q: '"Assam" (Guwahati OR Dibrugarh OR Silchar OR Jorhat OR Tezpur)', limit: 3 },
  { name: 'Chhattisgarh', q: '"Chhattisgarh" (Raipur OR Bilaspur OR Durg OR Bastar OR Korba)', limit: 2 },
  { name: 'Jharkhand', q: '"Jharkhand" (Ranchi OR Jamshedpur OR Dhanbad OR Bokaro)', limit: 2 },
  { name: 'Uttarakhand', q: '"Uttarakhand" (Dehradun OR Haridwar OR Nainital OR Haldwani)', limit: 2 },
  { name: 'Himachal Pradesh', q: '"Himachal Pradesh" (Shimla OR Manali OR Dharamshala OR Kangra)', limit: 2 },
  { name: 'Arunachal Pradesh', q: '"Arunachal Pradesh" (Itanagar OR Tawang OR Pasighat)', limit: 2 },
  { name: 'Goa', q: '"Goa" (Panaji OR Margao OR Vasco)', limit: 2 },
  { name: 'Manipur', q: '"Manipur" (Imphal OR Churachandpur)', limit: 2 },
  { name: 'Meghalaya', q: '"Meghalaya" (Shillong OR Tura)', limit: 2 },
  { name: 'Mizoram', q: '"Mizoram" (Aizawl OR Lunglei)', limit: 2 },
  { name: 'Nagaland', q: '"Nagaland" (Kohima OR Dimapur)', limit: 2 },
  { name: 'Sikkim', q: '"Sikkim" (Gangtok OR Namchi)', limit: 2 },
  { name: 'Tripura', q: '"Tripura" (Agartala OR Udaipur)', limit: 2 }
];

const PODCAST_FEEDS = [
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCzwCEE_PchiBULMnAJqhGVg', source: 'Raj Shamani • Figuring Out' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCt4t-jeY85JegMlZ-E5UWtA', source: 'ANI Podcast with Smita Prakash' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCSHZKyawb77ixDdsGog4iWA', source: 'Lex Fridman Podcast' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCGq-a57w-aPwyi3pW7XLiHw', source: 'The Diary Of A CEO' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC2D2CMWXMOVWx7giW1n3LIg', source: 'Huberman Lab' }
];

// ============================================================================
// STRICT SCRIPT-PURITY VALIDATOR (Prevents Hindi letters in Odia & Indic in EN)
// ============================================================================
const SCRIPT_RULES = {
  en: {
    mustHave: /[A-Za-z]{3,}/,
    mustNotHave: /[\u0900-\u0D7F]/
  },
  hi: {
    mustHave: /[\u0900-\u097F]{3,}/,
    mustNotHave: /[A-Za-z]{3,}|[\u0980-\u0D7F]/
  },
  mr: {
    mustHave: /[\u0900-\u097F]{3,}/,
    mustNotHave: /[A-Za-z]{3,}|[\u0980-\u0D7F]/
  },
  bn: {
    mustHave: /[\u0980-\u09FF]{3,}/,
    mustNotHave: /[A-Za-z]{3,}|[\u0900-\u097F\u0A00-\u0D7F]/
  },
  te: {
    mustHave: /[\u0C00-\u0C7F]{3,}/,
    mustNotHave: /[A-Za-z]{3,}|[\u0900-\u0BFF\u0C80-\u0D7F]/
  },
  ta: {
    mustHave: /[\u0B80-\u0BFF]{3,}/,
    mustNotHave: /[A-Za-z]{3,}|[\u0900-\u0B7F\u0C00-\u0D7F]/
  },
  kn: {
    mustHave: /[\u0C80-\u0CFF]{3,}/,
    mustNotHave: /[A-Za-z]{3,}|[\u0900-\u0C7F\u0D00-\u0D7F]/
  },
  or: {
    mustHave: /[\u0B00-\u0B7F]{3,}/,
    mustNotHave: /[\u0900-\u097F]|[\u0980-\u0AFF]|[\u0B80-\u0D7F]|[A-Za-z]{3,}/
  }
};

function isPureScript(langCode, text = '') {
  const clean = String(text || '').trim();
  if (!clean || clean.length < 8) return false;
  const rule = SCRIPT_RULES[langCode];
  if (!rule) return true;
  if (!rule.mustHave.test(clean)) return false;
  if (rule.mustNotHave.test(clean)) return false;
  return true;
}

function hasAll8CleanLanguages(story) {
  if (!story || !story.translations) return false;
  for (const code of LANG_CODES) {
    const entry = story.translations[code];
    if (!entry || !entry.title || !entry.summary) return false;
    if (!isPureScript(code, entry.title) || !isPureScript(code, entry.summary)) {
      return false;
    }
  }
  return true;
}

// Strict Gemini JSON schema so Indic quotes never corrupt JSON syntax
const langPairSchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    summary: { type: Type.STRING }
  },
  required: ['title', 'summary']
};

const batchResponseSchema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      idx: { type: Type.INTEGER },
      categories: { type: Type.ARRAY, items: { type: Type.STRING } },
      translations: {
        type: Type.OBJECT,
        properties: {
          en: langPairSchema,
          hi: langPairSchema,
          bn: langPairSchema,
          mr: langPairSchema,
          te: langPairSchema,
          ta: langPairSchema,
          kn: langPairSchema,
          or: langPairSchema
        },
        required: ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'kn', 'or']
      }
    },
    required: ['idx', 'categories', 'translations']
  }
};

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
    const timer = setTimeout(() => controller.abort(), 5000);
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
    return { image: upgradeImageUrl(ogImg), text: paragraphs.slice(0, 5).join(' ') };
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
        if (item?.id && hasAll8CleanLanguages(item)) {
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
      console.warn(`Model ${modelName} unavailable:`, e?.status || e?.message);
    }
  }
  return CANDIDATE_MODELS[0];
}

function rotateModel(current) {
  const idx = CANDIDATE_MODELS.indexOf(current);
  return CANDIDATE_MODELS[(idx + 1) % CANDIDATE_MODELS.length];
}

function safeParseArray(rawText) {
  let cleaned = String(rawText || '[]')
    .replace(/```json\s*|```\s*/gi, '')
    .replace(/[\u0000-\u0019]+/g, ' ')
    .trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start !== -1 && end !== -1 && end > start) {
    cleaned = cleaned.slice(start, end + 1);
  }
  return JSON.parse(cleaned);
}

async function translateItems8Lang(batch) {
  const inputList = batch.map((b, i) => ({
    idx: i,
    headline: b.rawTitle,
    category: b.suggestedCategory,
    state: b.stateName || '',
    content: b.rawText.slice(0, 850)
  }));

  const prompt = `You are the chief multilingual news editor for Pulse50. For EACH story in the JSON array below, write a clean, factual headline and a 44 to 50 word journalistic summary in ALL 8 languages:
- en: Pure English (Latin script only, NO Hindi/Indic characters)
- hi: Pure Hindi (Devanagari script only)
- bn: Pure Bengali (Bengali script only)
- mr: Pure Marathi (Devanagari script only)
- te: Pure Telugu (Telugu script only)
- ta: Pure Tamil (Tamil script only)
- kn: Pure Kannada (Kannada script only)
- or: Pure Odia (Odia Unicode block U+0B00-U+0B7F ONLY — STRICTLY ZERO Hindi/Devanagari characters like य, व, र, क, म, न, श, स and ZERO stray English words)

CRITICAL QUALITY RULES:
1. Even if the input headline or content is in Hindi or another language, "en" MUST be rewritten in 100% pure, fluent English.
2. In Odia ("or"), verify every single character so NO Devanagari/Hindi glyph is mixed inside Odia words (e.g., write "ବ୍ୟବସାୟୀ" and "କାର୍ଯ୍ୟାନୁଷ୍ଠାନ" using pure Odia letters only).
3. NEVER use double quotes (") inside any title or summary text—use single quotes (') if needed.
4. NEVER translate proper nouns, company names, film studios, brands, or personal names by dictionary meaning—transliterate them phonetically (e.g., "Colour Yellow" -> "କଲର୍ ୟେଲୋ" in Odia / "कलर येलो" in Hindi; "Mindtree" -> "ମାଇଣ୍ଡଟ୍ରୀ").
5. Each summary MUST be 44–50 words, end with . or ।, add real factual context, and NEVER repeat the headline verbatim or mention publisher names.
6. Classify each item from ONLY: ["India National", "World", "Politics", "Sports", "Entertainment", "Science & Education"] (or ["Podcasts"] if category is Podcasts).
7. When "state" is provided, highlight the specific city/district and local impact in that state.

Input:
${JSON.stringify(inputList)}`;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: ACTIVE_MODEL,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: batchResponseSchema
        }
      });
      const parsed = safeParseArray(response?.text);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch (err) {
      const msg = String(err?.message || err);
      console.error(`Batch attempt ${attempt} (${ACTIVE_MODEL}) failed (${err?.status || ''}):`, msg.slice(0, 180));
      if (
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('PerDay') ||
        msg.includes('RESOURCE_EXHAUSTED')
      ) {
        ACTIVE_MODEL = rotateModel(ACTIVE_MODEL);
        console.log(`Rotated model to: ${ACTIVE_MODEL}`);
      }
      await sleep(attempt * 3500);
    }
  }
  return [];
}

function buildStoryObject(orig, found = {}) {
  const tr = found.translations || {};
  const cleanTranslations = {};

  for (const code of LANG_CODES) {
    if (tr[code]?.title && tr[code]?.summary) {
      const cleanTitle = cleanHtml(tr[code].title);
      const cleanSummary = ensureCompleteSummary(tr[code].summary, tr[code].title);
      if (isPureScript(code, cleanTitle) && isPureScript(code, cleanSummary)) {
        cleanTranslations[code] = {
          title: cleanTitle,
          summary: cleanSummary
        };
      }
    }
  }

  const enTitle = cleanTranslations.en?.title || orig.rawTitle;
  const enSummary = cleanTranslations.en?.summary || ensureCompleteSummary(orig.rawText, orig.rawTitle);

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
  console.log(`Loaded ${prevCache.size} verified 8-language stories from cache.`);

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

  console.log(`Translating ${toTranslate.length} new stories in batches of 3 (with strict schema + script-purity check)...`);
  const missedQueue = [];

  for (let i = 0; i < toTranslate.length; i += 3) {
    const batch = toTranslate.slice(i, i + 3);
    const aiResults = await translateItems8Lang(batch);

    batch.forEach((orig, idx) => {
      const found = aiResults.find((r) => r.idx === idx);
      const built = buildStoryObject(orig, found || {});
      if (hasAll8CleanLanguages(built)) {
        storyMap.set(orig.id, built);
      } else {
        missedQueue.push(orig);
      }
    });

    await sleep(3000);
  }

  if (missedQueue.length > 0) {
    console.log(`Retrying ${Math.min(missedQueue.length, 30)} stories 1-by-1...`);
    for (const orig of missedQueue.slice(0, 30)) {
      const singleRes = await translateItems8Lang([orig]);
      if (singleRes[0]) {
        const built = buildStoryObject(orig, singleRes[0]);
        if (hasAll8CleanLanguages(built)) {
          storyMap.set(orig.id, built);
        }
      }
      await sleep(3500);
    }
  }

  for (const [id, cachedStory] of prevCache.entries()) {
    if (!storyMap.has(id) && storyMap.size < 140 && hasAll8CleanLanguages(cachedStory)) {
      storyMap.set(id, cachedStory);
    }
  }

  const allStories = Array.from(storyMap.values()).filter(hasAll8CleanLanguages);
  allStories.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

  console.log(`Final verified 8-language stories: ${allStories.length}`);
  if (allStories.length >= 25) {
    fs.writeFileSync('news.json', JSON.stringify(allStories, null, 2), 'utf-8');
    console.log('Successfully wrote pure-script multilingual news.json');
  } else {
    console.error('Too few verified stories; preserving existing news.json');
    process.exit(1);
  }
}

run();
