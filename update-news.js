import fs from 'fs';
import Parser from 'rss-parser';
import * as cheerio from 'cheerio';
import { GoogleGenAI } from '@google/genai';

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

const CANDIDATE_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite'
];

// Top 5 Indian Podcasters + Top 5 World Podcasters (Direct YouTube RSS + Google News Fallback)
const PODCAST_FEEDS = [
  // Top 5 India
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCzwCEE_PchiBULMnAJqhGVg', source: 'Raj Shamani • Figuring Out' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCneyi-aYq4VIBYIAQgWmk_w', source: 'Ranveer Allahbadia • TRS' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCnC8SAZzQiB2XlFBwpMq17g', source: 'Nikhil Kamath • WTF is' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCt4t-jeY85JegMlZ-E5UWtA', source: 'ANI Podcast • Smita Prakash' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCOa238yO2e4-T6d4q5x8X6Q', source: 'Prakhar Ke Pravachan' },

  // Top 5 World
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCzQUP1qoWDoEbmsQxvdjxgQ', source: 'Joe Rogan Experience' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCGq-a57w-aPwyi3pW7XLiHw', source: 'The Diary Of A CEO' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCSHZKyawb77ixDdsGog4iWA', source: 'Lex Fridman Podcast' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC2D2CMWXMOVWx7giW1n3LIg', source: 'Huberman Lab' },
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC1vU6n2w3mN0j1H8C4t6r9w', source: 'Shawn Ryan Show' },

  // Guaranteed Google News Podcast Fallback (if YouTube throttles GitHub IPs)
  { url: 'https://news.google.com/rss/search?q=(%22Raj+Shamani%22+OR+%22Ranveer+Allahbadia%22+OR+%22Nikhil+Kamath%22+OR+%22ANI+Podcast%22+OR+%22Joe+Rogan%22+OR+%22Lex+Fridman%22+OR+%22Diary+of+a+CEO%22+OR+%22Huberman+Lab%22)+podcast+when:7d&hl=en-IN&gl=IN&ceid=IN:en', source: 'Global & India Podcasts Desk' }
];

// Core News + Live Political Debates
const CORE_FEEDS = [
  // Live & Latest Political Debates (Sansad TV, Prime Time Debates)
  { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC6RJ7rioCSXg6qwGAWWoffset', category: 'Politics', source: 'Sansad TV Live Debate', limit: 3 },
  { url: 'https://news.google.com/rss/search?q=(%22live+debate%22+OR+%22prime+time+debate%22+OR+%22Lok+Sabha+live%22+OR+%22Parliament+debate%22+OR+%22political+debate%22)+India+when:2d&hl=en-IN&gl=IN&ceid=IN:en', category: 'Politics', source: 'Live Political Debates', limit: 5 },

  // General & National
  { url: 'https://feeds.feedburner.com/ndtvnews-top-stories', category: 'General', source: 'NDTV', limit: 5 },
  { url: 'https://timesofindia.indiatimes.com/rssfeedstopstories.cms', category: 'General', source: 'Times of India', limit: 5 },
  { url: 'https://www.thehindu.com/news/national/feeder/default.rss', category: 'India National', source: 'The Hindu', limit: 5 },
  { url: 'https://feeds.feedburner.com/ndtvnews-india-news', category: 'India National', source: 'NDTV India', limit: 5 },

  // World
  { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', category: 'World', source: 'BBC News', limit: 5 },
  { url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'World', source: 'Al Jazeera', limit: 5 },

  // Politics
  { url: 'https://www.thehindu.com/news/national/politics/feeder/default.rss', category: 'Politics', source: 'The Hindu', limit: 5 },
  { url: 'https://news.google.com/rss/search?q=(Parliament+OR+Lok+Sabha+OR+Union+Cabinet+OR+Election+Commission+OR+Chief+Minister+OR+BJP+OR+Congress)+when:2d&hl=en-IN&gl=IN&ceid=IN:en', category: 'Politics', source: 'India Politics Desk', limit: 5 },

  // Sports
  { url: 'https://feeds.bbci.co.uk/sport/rss.xml', category: 'Sports', source: 'BBC Sport', limit: 5 },
  { url: 'https://feeds.feedburner.com/ndtvsports-latest', category: 'Sports', source: 'NDTV Sports', limit: 5 },

  // Science & Education
  { url: 'https://www.thehindu.com/sci-tech/science/feeder/default.rss', category: 'Science & Education', source: 'The Hindu Science', limit: 5 },
  { url: 'https://news.google.com/rss/search?q=(ISRO+OR+NASA+OR+UGC+OR+CBSE+OR+NEET+OR+JEE+OR+IIT+OR+education+policy)+when:2d&hl=en-IN&gl=IN&ceid=IN:en', category: 'Science & Education', source: 'Science & Edu Desk', limit: 5 },

  // Entertainment
  { url: 'https://www.bollywoodhungama.com/rss/news.xml', category: 'Entertainment', source: 'Bollywood Hungama', limit: 5 },
  { url: 'https://feeds.feedburner.com/ndtvmovies-latest', category: 'Entertainment', source: 'NDTV Movies', limit: 5 }
];

const ALL_STATES_QUERIES = [
  { name: 'Odisha', q: '"Odisha" (Bhubaneswar OR Cuttack OR Puri OR Sambalpur OR Berhampur OR Balasore OR Rourkela OR Koraput OR Mayurbhanj)', limit: 6 },
  { name: 'Telangana', q: '"Telangana" (Hyderabad OR Secunderabad OR Warangal OR Nizamabad OR Karimnagar OR Khammam OR Nalgonda)', limit: 5 },
  { name: 'Andhra Pradesh', q: '"Andhra Pradesh" (Amaravati OR Visakhapatnam OR Vijayawada OR Tirupati OR Guntur)', limit: 2 },
  { name: 'Maharashtra', q: '"Maharashtra" (Mumbai OR Pune OR Nagpur OR Nashik OR Aurangabad)', limit: 2 },
  { name: 'Karnataka', q: '"Karnataka" (Bengaluru OR Mysuru OR Mangaluru OR Hubballi OR Belagavi)', limit: 2 },
  { name: 'Tamil Nadu', q: '"Tamil Nadu" (Chennai OR Coimbatore OR Madurai OR Tiruchirappalli OR Salem)', limit: 2 },
  { name: 'West Bengal', q: '"West Bengal" (Kolkata OR Howrah OR Darjeeling OR Siliguri OR Durgapur)', limit: 2 },
  { name: 'Uttar Pradesh', q: '"Uttar Pradesh" (Lucknow OR Varanasi OR Kanpur OR Agra OR Noida OR Prayagraj)', limit: 2 },
  { name: 'Bihar', q: '"Bihar" (Patna OR Gaya OR Muzaffarpur OR Bhagalpur)', limit: 1 },
  { name: 'Gujarat', q: '"Gujarat" (Ahmedabad OR Surat OR Vadodara OR Rajkot)', limit: 1 },
  { name: 'Rajasthan', q: '"Rajasthan" (Jaipur OR Jodhpur OR Udaipur OR Kota)', limit: 1 },
  { name: 'Madhya Pradesh', q: '"Madhya Pradesh" (Bhopal OR Indore OR Gwalior OR Jabalpur)', limit: 1 },
  { name: 'Kerala', q: '"Kerala" (Thiruvananthapuram OR Kochi OR Kozhikode OR Thrissur)', limit: 1 },
  { name: 'Punjab', q: '"Punjab" (Amritsar OR Ludhiana OR Jalandhar OR Patiala)', limit: 1 },
  { name: 'Haryana', q: '"Haryana" (Gurugram OR Faridabad OR Ambala OR Hisar)', limit: 1 },
  { name: 'Assam', q: '"Assam" (Guwahati OR Dibrugarh OR Silchar OR Jorhat)', limit: 1 },
  { name: 'Chhattisgarh', q: '"Chhattisgarh" (Raipur OR Bilaspur OR Durg OR Korba)', limit: 1 },
  { name: 'Jharkhand', q: '"Jharkhand" (Ranchi OR Jamshedpur OR Dhanbad)', limit: 1 },
  { name: 'Uttarakhand', q: '"Uttarakhand" (Dehradun OR Haridwar OR Nainital)', limit: 1 },
  { name: 'Himachal Pradesh', q: '"Himachal Pradesh" (Shimla OR Manali OR Dharamshala)', limit: 1 },
  { name: 'Arunachal Pradesh', q: '"Arunachal Pradesh" (Itanagar OR Tawang)', limit: 1 },
  { name: 'Goa', q: '"Goa" (Panaji OR Margao OR Vasco)', limit: 1 },
  { name: 'Manipur', q: '"Manipur" (Imphal OR Churachandpur)', limit: 1 },
  { name: 'Meghalaya', q: '"Meghalaya" (Shillong OR Tura)', limit: 1 },
  { name: 'Mizoram', q: '"Mizoram" (Aizawl OR Lunglei)', limit: 1 },
  { name: 'Nagaland', q: '"Nagaland" (Kohima OR Dimapur)', limit: 1 },
  { name: 'Sikkim', q: '"Sikkim" (Gangtok OR Namchi)', limit: 1 },
  { name: 'Tripura', q: '"Tripura" (Agartala OR Udaipur)', limit: 1 }
];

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

function isBadImage(url = '') {
  if (!url || typeof url !== 'string' || !url.startsWith('http')) return true;
  const low = url.toLowerCase();
  return low.includes('logo') || low.includes('icon') || low.includes('favicon') || low.includes('placeholder') || low.includes('default') || low.includes('1x1') || low.includes('googleusercontent.com/proxy') || low.includes('gstatic.com');
}

function upgradeImageUrl(url = '') {
  if (!url) return '';
  return url.replace(/([?&])(w|width|h|height|size|resize|quality|q)=\d+/gi, '').replace(/\/thumb\//gi, '/').replace(/-\d{2,3}x\d{2,3}(\.(?:jpg|jpeg|png|webp))/gi, '$1');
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
    return { image: upgradeImageUrl(ogImg), text: paragraphs.slice(0, 4).join(' ') };
  } catch {
    return { image: '', text: '' };
  }
}

function ensureCompleteSummary(text, fallbackTitle) {
  let cleaned = cleanHtml(text).replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned.split(/\s+/).length < 12) {
    cleaned = `${fallbackTitle.replace(/[.।]$/, '')}. Official sources and correspondents have confirmed the latest developments on this report.`;
  }
  const words = cleaned.split(/\s+/);
  if (words.length > 52) cleaned = words.slice(0, 50).join(' ');
  const lastDot = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf('।'), cleaned.lastIndexOf('!'), cleaned.lastIndexOf('?'));
  if (lastDot > 25) cleaned = cleaned.slice(0, lastDot + 1);
  else if (!/[.।!?]$/.test(cleaned)) cleaned += '.';
  return cleaned;
}

function parseJsonSafe(rawText = '') {
  const cleaned = String(rawText).replace(/```json\s*|```\s*/gi, '').trim();
  return JSON.parse(cleaned);
}

function loadPreviousCache() {
  const cache = new Map();
  try {
    if (fs.existsSync('news.json')) {
      const prev = JSON.parse(fs.readFileSync('news.json', 'utf-8'));
      if (Array.isArray(prev)) {
        for (const item of prev) {
          if (item?.id && hasAll8Languages(item)) {
            cache.set(item.id, item);
          }
        }
      }
    }
  } catch (e) {
    console.warn('Could not read previous news.json cache:', e.message);
  }
  return cache;
}

async function detectWorkingModel(exhaustedModels) {
  for (const model of CANDIDATE_MODELS) {
    if (exhaustedModels.has(model)) continue;
    try {
      const res = await ai.models.generateContent({
        model,
        contents: 'Return JSON: [{"ok": true}]',
        config: { responseMimeType: 'application/json' }
      });
      if (res?.text) {
        console.log(`Using working Gemini model: ${model}`);
        return model;
      }
    } catch (err) {
      const msg = String(err?.message || err);
      if (msg.includes('PerDay') || msg.includes('GenerateRequestsPerDay') || msg.includes('404')) {
        exhaustedModels.add(model);
      }
    }
  }
  return null;
}

async function translateItems8Lang(itemsBatch, activeModel, exhaustedModels) {
  const inputList = itemsBatch.map((b, i) => ({
    idx: i,
    headline: b.rawTitle,
    category: b.suggestedCategory,
    state: b.stateName || '',
    content: b.rawText.slice(0, 750)
  }));

  const prompt = `You are the chief multilingual news editor for Pulse50. For EACH story in the input JSON array, write:
1. A clean English headline and factual 44-50 word English summary.
2. Natural, idiomatic translations in ALL 7 Indian languages: hi (Hindi), bn (Bengali), mr (Marathi), te (Telugu), ta (Tamil), kn (Kannada), or (Odia).

CRITICAL RULES:
- NEVER translate proper nouns, brand names, film studios, or people literally by dictionary meaning. Always transliterate them phonetically (e.g., "Colour Yellow" -> "କଲର୍ ୟେଲୋ" in Odia / "कलर येलो" in Hindi).
- Format Indian currency properly (e.g., ₹2.30 crore -> ₹୨.୩୦ କୋଟି / ₹2.30 करोड़). Never split numbers.
- Every summary must be 44-50 words, end with . or ।, and never repeat the headline verbatim.
- Classify categories from ONLY: ["India National", "World", "Politics", "Sports", "Entertainment", "Science & Education"] (or ["Podcasts"] for Podcasts).

Return ONLY a valid JSON array matching each "idx":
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

  let modelToUse = activeModel;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (!modelToUse || exhaustedModels.has(modelToUse)) {
      modelToUse = await detectWorkingModel(exhaustedModels);
      if (!modelToUse) return { results: [], newModel: null };
    }
    try {
      const response = await ai.models.generateContent({
        model: modelToUse,
        contents: prompt,
        config: { responseMimeType: 'application/json' }
      });
      const parsed = parseJsonSafe(response?.text || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { results: parsed, newModel: modelToUse };
      }
    } catch (err) {
      const msg = String(err?.message || err);
      if (msg.includes('PerDay') || msg.includes('GenerateRequestsPerDay') || msg.includes('404')) {
        exhaustedModels.add(modelToUse);
        modelToUse = null;
      } else {
        await sleep(attempt * 5000);
      }
    }
  }
  return { results: [], newModel: modelToUse };
}

function buildStoryObject(orig, found = {}) {
  const tr = found.translations || {};
  const cleanTranslations = {};
  for (const code of ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'kn', 'or']) {
    if (tr[code]?.title && tr[code]?.summary) {
      cleanTranslations[code] = {
        title: cleanHtml(tr[code].title),
        summary: ensureCompleteSummary(tr[code].summary, tr[code].title)
      };
    }
  }
  if (!cleanTranslations.en) {
    cleanTranslations.en = {
      title: orig.rawTitle,
      summary: ensureCompleteSummary(orig.rawText, orig.rawTitle)
    };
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
    title: cleanTranslations.en.title,
    summary: cleanTranslations.en.summary,
    translations: cleanTranslations,
    source: orig.source,
    image: orig.image,
    video: orig.video,
    link: orig.link,
    pubDate: orig.pubDate
  };
}

function hasAll8Languages(story) {
  const t = story?.translations || {};
  return Boolean(t.en && t.hi && t.bn && t.mr && t.te && t.ta && t.kn && t.or);
}

async function run() {
  const rawQueue = [];
  const seenTitles = new Set();

  const queueItem = (item) => {
    const key = item.rawTitle.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
    if (!key || seenTitles.has(key)) return;
    seenTitles.add(key);
    rawQueue.push(item);
  };

  console.log('1. Gathering Top 5 India + Top 5 World Podcasts (Prioritized)...');
  for (const pod of PODCAST_FEEDS) {
    try {
      const parsed = await parser.parseURL(pod.url);
      for (const item of (parsed.items || []).slice(0, 2)) {
        const link = item.link || '';
        const parts = cleanHtml(item.title || '').split(' - ');
        const rawTitle = (parts.length > 1 && !link.includes('youtube.com') ? parts.slice(0, -1).join(' - ') : parts.join(' - ')).trim();
        if (!rawTitle || link.includes('/shorts/') || /#shorts/i.test(rawTitle)) continue;
        const videoId = extractYouTubeId(item);
        queueItem({
          id: Buffer.from(`pod-${videoId || rawTitle}`).toString('base64').slice(0, 24),
          suggestedCategory: 'Podcasts',
          stateName: '',
          rawTitle,
          rawText: cleanHtml(item.mediaGroup?.['media:description']?.[0] || item.contentSnippet || item.description || rawTitle),
          source: pod.source,
          image: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : extractRssImage(item),
          video: videoId ? `https://www.youtube.com/embed/${videoId}?autoplay=1` : link,
          link: link || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : ''),
          pubDate: item.isoDate || item.pubDate || new Date().toISOString()
        });
      }
    } catch (e) {
      console.warn(`Podcast skip (${pod.source}):`, e.message);
    }
  }

  console.log('2. Gathering Core News & Live Political Debates...');
  for (const feed of CORE_FEEDS) {
    try {
      const parsed = await parser.parseURL(feed.url);
      for (const item of (parsed.items || []).slice(0, feed.limit)) {
        const rawTitle = cleanHtml(item.title || '').replace(/\s+-\s+[^-]+$/, '').trim();
        if (!rawTitle) continue;
        const videoId = extractYouTubeId(item);
        let img = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : extractRssImage(item);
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
          video: videoId ? `https://www.youtube.com/embed/${videoId}?autoplay=1` : '',
          link: item.link || '',
          pubDate: item.isoDate || item.pubDate || new Date().toISOString()
        });
      }
    } catch (e) {
      console.warn(`Core skip (${feed.source}):`, e.message);
    }
  }

  console.log('3. Gathering 28 States Feeds...');
  for (const st of ALL_STATES_QUERIES) {
    try {
      const stateUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${st.q} when:3d`)}&hl=en-IN&gl=IN&ceid=IN:en`;
      const parsed = await parser.parseURL(stateUrl);
      for (const item of (parsed.items || []).slice(0, st.limit)) {
        const parts = cleanHtml(item.title || '').split(' - ');
        const sourceName = parts.length > 1 ? parts.pop().trim() : `${st.name} Desk`;
        const rawTitle = parts.join(' - ').trim();
        if (!rawTitle) continue;
        queueItem({
          id: Buffer.from(`${st.name}-${rawTitle}`).toString('base64').slice(0, 24),
          suggestedCategory: 'State',
          stateName: st.name,
          rawTitle,
          rawText: cleanHtml(item.contentSnippet || item.description || rawTitle),
          source: sourceName,
          image: extractRssImage(item),
          video: '',
          link: item.link || '',
          pubDate: item.isoDate || item.pubDate || new Date().toISOString()
        });
      }
    } catch (e) {
      console.warn(`State skip (${st.name}):`, e.message);
    }
  }

  const prevCache = loadPreviousCache();
  const storyMap = new Map();
  const toTranslate = [];

  for (const orig of rawQueue) {
    const cached = prevCache.get(orig.id);
    if (cached && hasAll8Languages(cached)) {
      storyMap.set(orig.id, { ...cached, pubDate: orig.pubDate, image: orig.image || cached.image });
    } else {
      toTranslate.push(orig);
    }
  }

  console.log(`Reused ${storyMap.size} cached 8-lang stories; translating ALL ${toTranslate.length} new stories...`);

  const exhaustedModels = new Set();
  let activeModel = await detectWorkingModel(exhaustedModels);
  const missedQueue = [];

  const BATCH_SIZE = 6;
  for (let i = 0; i < toTranslate.length; i += BATCH_SIZE) {
    if (!activeModel) break;
    const slice = toTranslate.slice(i, i + BATCH_SIZE);
    const { results, newModel } = await translateItems8Lang(slice, activeModel, exhaustedModels);
    activeModel = newModel;

    slice.forEach((orig, idx) => {
      const found = results.find((r) => r.idx === idx);
      const built = buildStoryObject(orig, found || {});
      if (hasAll8Languages(built)) {
        storyMap.set(orig.id, built);
      } else {
        missedQueue.push(orig);
      }
    });

    await sleep(4500);
  }

  if (missedQueue.length > 0 && activeModel) {
    console.log(`Retrying ${missedQueue.length} missed cards 1-by-1...`);
    for (const orig of missedQueue) {
      if (!activeModel) break;
      const { results, newModel } = await translateItems8Lang([orig], activeModel, exhaustedModels);
      activeModel = newModel;
      const built = buildStoryObject(orig, results[0] || {});
      if (hasAll8Languages(built)) {
        storyMap.set(orig.id, built);
      }
      await sleep(4000);
    }
  }

  // Rolling archive: keep up to 250 100%-translated stories in news.json across runs
  for (const [id, cachedStory] of prevCache.entries()) {
    if (storyMap.size >= 250) break;
    if (!storyMap.has(id) && hasAll8Languages(cachedStory)) {
      storyMap.set(id, cachedStory);
    }
  }

  const allStories = Array.from(storyMap.values()).filter(hasAll8Languages);
  allStories.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  console.log(`Final 100% 8-language translated stories ready: ${allStories.length}`);

  if (allStories.length >= 15) {
    fs.writeFileSync('news.json', JSON.stringify(allStories, null, 2), 'utf-8');
    console.log('Successfully wrote 250-cap 100%-translated news.json');
  } else {
    console.error('Insufficient translated stories; preserving existing news.json');
    process.exit(1);
  }
}

run();
