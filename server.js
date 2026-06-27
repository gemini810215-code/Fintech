'use strict';

const http = require('http');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const CACHE_TTL_MS = Number(process.env.CACHE_TTL_SECONDS || 180) * 1000;
const cache = new Map();

function send(res, status, body, type) {
  res.writeHead(status, {
    'content-type': type || 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.time > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  cache.set(key, { time: Date.now(), value });
  return value;
}

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise,
    new Promise(resolve => setTimeout(() => resolve(fallback), ms))
  ]).catch(() => fallback);
}

async function fetchText(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 3500);
  try {
    const r = await fetch(url, {
      signal: controller.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 AIStockResearchDashboard/4.0',
        'accept': '*/*'
      }
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, timeoutMs) {
  const text = await fetchText(url, timeoutMs || 3500);
  return JSON.parse(text);
}

function n(v) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return null;
  return Number(v);
}

function rawValue(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'object' && v.raw !== undefined) return n(v.raw);
  return n(v);
}

function str(v, fallback) {
  if (v === null || v === undefined || v === '') return fallback || null;
  return String(v);
}

function pct(v) {
  const num = n(v);
  if (num === null) return null;
  return Math.round(num * 1000) / 10;
}

function safeLower(s) {
  return String(s || '').trim().toLowerCase();
}

const TW_ALIASES = {
  '台積電': { symbol: '2330.TW', name: '台灣積體電路製造股份有限公司', shortName: '台積電', exchange: 'TWSE', industry: '半導體' },
  'tsmc': { symbol: '2330.TW', name: '台灣積體電路製造股份有限公司', shortName: '台積電', exchange: 'TWSE', industry: '半導體' },
  '台達電': { symbol: '2308.TW', name: '台達電子工業股份有限公司', shortName: '台達電', exchange: 'TWSE', industry: '電子零組件 / 電源管理' },
  'delta': { symbol: '2308.TW', name: '台達電子工業股份有限公司', shortName: '台達電', exchange: 'TWSE', industry: '電子零組件 / 電源管理' },
  '鴻海': { symbol: '2317.TW', name: '鴻海精密工業股份有限公司', shortName: '鴻海', exchange: 'TWSE', industry: '電子製造服務' },
  '富士康': { symbol: '2317.TW', name: '鴻海精密工業股份有限公司', shortName: '鴻海', exchange: 'TWSE', industry: '電子製造服務' },
  '聯發科': { symbol: '2454.TW', name: '聯發科技股份有限公司', shortName: '聯發科', exchange: 'TWSE', industry: 'IC 設計' },
  '廣達': { symbol: '2382.TW', name: '廣達電腦股份有限公司', shortName: '廣達', exchange: 'TWSE', industry: '電腦及週邊設備' },
  '緯創': { symbol: '3231.TW', name: '緯創資通股份有限公司', shortName: '緯創', exchange: 'TWSE', industry: '電腦及週邊設備' },
  '仁寶': { symbol: '2324.TW', name: '仁寶電腦工業股份有限公司', shortName: '仁寶', exchange: 'TWSE', industry: '電腦及週邊設備' },
  '和碩': { symbol: '4938.TW', name: '和碩聯合科技股份有限公司', shortName: '和碩', exchange: 'TWSE', industry: '電腦及週邊設備' },
  '華碩': { symbol: '2357.TW', name: '華碩電腦股份有限公司', shortName: '華碩', exchange: 'TWSE', industry: '電腦及週邊設備' },
  '宏碁': { symbol: '2353.TW', name: '宏碁股份有限公司', shortName: '宏碁', exchange: 'TWSE', industry: '電腦及週邊設備' },
  '中華電': { symbol: '2412.TW', name: '中華電信股份有限公司', shortName: '中華電', exchange: 'TWSE', industry: '電信服務' },
  '台灣大': { symbol: '3045.TW', name: '台灣大哥大股份有限公司', shortName: '台灣大', exchange: 'TWSE', industry: '電信服務' },
  '遠傳': { symbol: '4904.TW', name: '遠傳電信股份有限公司', shortName: '遠傳', exchange: 'TWSE', industry: '電信服務' },
  '富邦金': { symbol: '2881.TW', name: '富邦金融控股股份有限公司', shortName: '富邦金', exchange: 'TWSE', industry: '金融保險' },
  '國泰金': { symbol: '2882.TW', name: '國泰金融控股股份有限公司', shortName: '國泰金', exchange: 'TWSE', industry: '金融保險' },
  '中信金': { symbol: '2891.TW', name: '中國信託金融控股股份有限公司', shortName: '中信金', exchange: 'TWSE', industry: '金融保險' },
  '玉山金': { symbol: '2884.TW', name: '玉山金融控股股份有限公司', shortName: '玉山金', exchange: 'TWSE', industry: '金融保險' },
  '兆豐金': { symbol: '2886.TW', name: '兆豐金融控股股份有限公司', shortName: '兆豐金', exchange: 'TWSE', industry: '金融保險' },
  '第一金': { symbol: '2892.TW', name: '第一金融控股股份有限公司', shortName: '第一金', exchange: 'TWSE', industry: '金融保險' },
  '長榮': { symbol: '2603.TW', name: '長榮海運股份有限公司', shortName: '長榮', exchange: 'TWSE', industry: '航運' },
  '陽明': { symbol: '2609.TW', name: '陽明海運股份有限公司', shortName: '陽明', exchange: 'TWSE', industry: '航運' },
  '萬海': { symbol: '2615.TW', name: '萬海航運股份有限公司', shortName: '萬海', exchange: 'TWSE', industry: '航運' },
  '長榮航': { symbol: '2618.TW', name: '長榮航空股份有限公司', shortName: '長榮航', exchange: 'TWSE', industry: '航空' },
  '華航': { symbol: '2610.TW', name: '中華航空股份有限公司', shortName: '華航', exchange: 'TWSE', industry: '航空' },
  '台塑': { symbol: '1301.TW', name: '台灣塑膠工業股份有限公司', shortName: '台塑', exchange: 'TWSE', industry: '塑膠' },
  '南亞': { symbol: '1303.TW', name: '南亞塑膠工業股份有限公司', shortName: '南亞', exchange: 'TWSE', industry: '塑膠' },
  '台化': { symbol: '1326.TW', name: '台灣化學纖維股份有限公司', shortName: '台化', exchange: 'TWSE', industry: '塑膠 / 化纖' },
  '中鋼': { symbol: '2002.TW', name: '中國鋼鐵股份有限公司', shortName: '中鋼', exchange: 'TWSE', industry: '鋼鐵' },
  '統一': { symbol: '1216.TW', name: '統一企業股份有限公司', shortName: '統一', exchange: 'TWSE', industry: '食品' },
  '台泥': { symbol: '1101.TW', name: '台灣水泥股份有限公司', shortName: '台泥', exchange: 'TWSE', industry: '水泥' },
  '大立光': { symbol: '3008.TW', name: '大立光電股份有限公司', shortName: '大立光', exchange: 'TWSE', industry: '光學鏡頭' },
  '世芯': { symbol: '3661.TW', name: '世芯電子股份有限公司', shortName: '世芯-KY', exchange: 'TWSE', industry: 'IC 設計服務' },
  '創意': { symbol: '3443.TW', name: '創意電子股份有限公司', shortName: '創意', exchange: 'TWSE', industry: 'IC 設計服務' },
  '欣興': { symbol: '3037.TW', name: '欣興電子股份有限公司', shortName: '欣興', exchange: 'TWSE', industry: 'PCB' },
  '南電': { symbol: '8046.TW', name: '南亞電路板股份有限公司', shortName: '南電', exchange: 'TWSE', industry: 'PCB' }
};

const COMPANY_HINTS = {
  'AAPL': { products: 'iPhone、Mac、iPad、Apple Watch、AirPods 與服務收入', model: '硬體銷售搭配高毛利服務與生態系訂閱', markets: '全球消費電子、數位服務與企業採購', management: 'Tim Cook 與核心產品、營運、服務管理團隊', founded: '1976', headquarters: 'Cupertino, California, USA', competitors: ['MSFT','GOOGL','SSNLF','SONY'], industry: '消費電子 / 軟體服務' },
  'MSFT': { products: 'Windows、Microsoft 365、Azure、GitHub、Xbox 與 AI 服務', model: '企業軟體訂閱、雲端基礎設施與平台服務', markets: '全球企業、開發者、政府與消費者', management: 'Satya Nadella 與雲端、AI、產品管理團隊', founded: '1975', headquarters: 'Redmond, Washington, USA', competitors: ['GOOGL','AMZN','ORCL','AAPL'], industry: '軟體 / 雲端服務' },
  'GOOGL': { products: 'Google Search、YouTube、Android、Google Cloud、廣告技術', model: '廣告為主，搭配雲端、訂閱與硬體', markets: '全球網路廣告、雲端與消費者服務', management: 'Sundar Pichai 與 Alphabet 管理團隊', founded: '1998', headquarters: 'Mountain View, California, USA', competitors: ['MSFT','META','AMZN','AAPL'], industry: '網路服務 / 廣告 / 雲端' },
  'NVDA': { products: 'GPU、AI 加速器、資料中心平台、遊戲顯卡、車用運算', model: '高階晶片、平台軟體與生態系方案', markets: '資料中心、AI、遊戲、專業視覺與車用市場', management: 'Jensen Huang 與半導體、平台、AI 生態系團隊', founded: '1993', headquarters: 'Santa Clara, California, USA', competitors: ['AMD','AVGO','INTC','QCOM'], industry: '半導體 / AI 加速運算' },
  'TSLA': { products: '電動車、能源儲存、充電網路、自動駕駛軟體', model: '整車銷售、能源產品、軟體與服務收入', markets: '全球電動車、能源與自動駕駛市場', management: 'Elon Musk 與汽車、能源、AI 團隊', founded: '2003', headquarters: 'Austin, Texas, USA', competitors: ['F','GM','TM','BYDDY'], industry: '電動車 / 能源科技' },
  'AMD': { products: 'CPU、GPU、資料中心晶片與嵌入式晶片', model: '半導體設計、晶片銷售與平台合作', markets: '資料中心、PC、遊戲主機與嵌入式市場', management: 'Lisa Su 與半導體研發、銷售團隊', founded: '1969', headquarters: 'Santa Clara, California, USA', competitors: ['NVDA','INTC','QCOM','AVGO'], industry: '半導體' }
};

const TW_HINTS = {
  '2330.TW': { products: '晶圓代工、先進製程、特殊製程與封裝服務', model: '為全球 IC 設計與科技公司提供晶圓代工產能', markets: '全球半導體、AI、高效能運算、智慧手機與車用電子', management: '董事長暨總裁與全球營運、研發、業務團隊', founded: '1987', headquarters: '新竹科學園區', competitors: ['2303.TW','2337.TW','5347.TWO','INTC'], advantages: ['先進製程規模領先', '客戶結構多元', '高資本支出形成進入障礙'], risks: ['景氣循環與庫存修正', '地緣政治與供應鏈集中', '資本支出壓力'] },
  '2308.TW': { products: '電源供應器、電源管理、散熱、工業自動化、電動車與能源基礎設施', model: '提供高效率電源、散熱與自動化解決方案，收入來自電子零組件與系統方案', markets: '資料中心、電動車、工業自動化、通訊、消費電子與能源基礎設施', management: '鄭平與電源、基礎設施、自動化管理團隊', founded: '1971', headquarters: '台北市內湖區', competitors: ['2301.TW','6412.TW','2357.TW','2317.TW'], advantages: ['電源管理與散熱技術深厚', 'AI 伺服器與資料中心需求受惠', '產品線分散且全球化'], risks: ['電子景氣循環', '匯率與供應鏈成本', '高成長題材帶來估值波動'] },
  '2317.TW': { products: '電子製造服務、伺服器、通訊設備、消費電子組裝與電動車布局', model: '大規模製造、供應鏈整合與客戶專案代工', markets: '全球消費電子、伺服器、雲端、通訊與車用電子', management: '劉揚偉與全球製造、雲端網通、車用管理團隊', founded: '1974', headquarters: '新北市土城區', competitors: ['4938.TW','2324.TW','2382.TW','3231.TW'], advantages: ['全球製造規模龐大', '供應鏈整合能力強', 'AI 伺服器與車用布局'], risks: ['毛利率相對較低', '主要客戶集中', '地緣政治與產能配置'] },
  '2454.TW': { products: '手機晶片、智慧電視晶片、Wi-Fi、物聯網與車用晶片', model: 'IC 設計與授權，委外製造後銷售晶片', markets: '全球手機、消費電子、通訊、車用與 IoT', management: '蔡力行與 IC 設計、產品線管理團隊', founded: '1997', headquarters: '新竹科學園區', competitors: ['QCOM','NVDA','AMD','2379.TW'], advantages: ['通訊晶片與消費電子布局廣', '研發能力強', '產品線覆蓋多元'], risks: ['手機市場循環', '高階晶片競爭', '庫存與價格壓力'] }
};

const SECTOR_COMPETITORS = {
  '半導體': ['2330.TW','2454.TW','NVDA','AMD'],
  'IC 設計': ['2454.TW','2379.TW','3661.TW','QCOM'],
  '電子零組件 / 電源管理': ['2308.TW','2301.TW','6412.TW','2357.TW'],
  '電腦及週邊設備': ['2382.TW','3231.TW','2324.TW','4938.TW'],
  '金融保險': ['2881.TW','2882.TW','2891.TW','2884.TW'],
  '航運': ['2603.TW','2609.TW','2615.TW','2606.TW'],
  '電信服務': ['2412.TW','3045.TW','4904.TW'],
  '消費電子 / 軟體服務': ['AAPL','MSFT','GOOGL','SSNLF'],
  '半導體 / AI 加速運算': ['NVDA','AMD','AVGO','INTC'],
  '電動車 / 能源科技': ['TSLA','F','GM','TM']
};

function isChinese(s) {
  return /[\u4e00-\u9fff]/.test(s || '');
}

function normalizeSymbolFromInput(input) {
  const q = String(input || '').trim();
  const compact = q.replace(/\s+/g, '');
  const lower = compact.toLowerCase();
  if (TW_ALIASES[compact]) return TW_ALIASES[compact];
  if (TW_ALIASES[lower]) return TW_ALIASES[lower];
  if (/^\d{4}$/.test(compact)) return { symbol: compact + '.TW', name: null, shortName: null, exchange: 'TWSE', industry: null };
  if (/^\d{4}\.(tw|two)$/i.test(compact)) return { symbol: compact.toUpperCase(), name: null, shortName: null, exchange: compact.toUpperCase().endsWith('.TWO') ? 'TPEx' : 'TWSE', industry: null };
  if (/^[A-Za-z.\-]{1,12}$/.test(compact)) return { symbol: compact.toUpperCase(), name: null, shortName: null, exchange: null, industry: null };
  return null;
}

async function yahooSearch(query) {
  const key = 'ys:' + query;
  const hit = cacheGet(key);
  if (hit) return hit;
  const url = 'https://query2.finance.yahoo.com/v1/finance/search?q=' + encodeURIComponent(query) + '&quotesCount=12&newsCount=8&enableFuzzyQuery=true&quotesQueryId=tss_match_phrase_query&multiQuoteQueryId=multi_quote_single_token_query&newsQueryId=news_cie_vespa';
  try {
    return cacheSet(key, await fetchJson(url, 3200));
  } catch (err) {
    return cacheSet(key, { quotes: [], news: [], error: err.message });
  }
}



function pickField(obj, keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') return String(obj[k]).trim();
  }
  return null;
}

function normalizeTwCode(code) {
  const m = String(code || '').match(/\d{4}/);
  return m ? m[0] : null;
}

async function fetchTaiwanOpenDataset(kind) {
  const key = 'tw-open:' + kind;
  const hit = cacheGet(key);
  if (hit) return hit;
  const urls = kind === 'tpex'
    ? [
        'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes',
        'https://www.tpex.org.tw/openapi/v1/tpex_esb_latest_statistics'
      ]
    : [
        'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',
        'https://openapi.twse.com.tw/v1/opendata/t187ap03_L'
      ];
  for (const u of urls) {
    try {
      const data = await fetchJson(u, 2500);
      if (Array.isArray(data) && data.length) return cacheSet(key, data);
    } catch (e) {}
  }
  return cacheSet(key, []);
}

async function findTaiwanByName(query) {
  const compact = String(query || '').replace(/\s+/g, '');
  if (!compact || !isChinese(compact)) return null;
  const cacheKey = 'tw-name:' + compact;
  const hit = cacheGet(cacheKey);
  if (hit) return hit;
  const datasets = [
    { exchange: 'TWSE', suffix: '.TW', data: await fetchTaiwanOpenDataset('twse') },
    { exchange: 'TPEx', suffix: '.TWO', data: await fetchTaiwanOpenDataset('tpex') }
  ];
  const nameKeys = ['Name','name','公司名稱','公司簡稱','證券名稱','有價證券名稱','股票名稱','SecuritiesName','SecuritiesCompanyName','CompanyName'];
  const codeKeys = ['Code','code','公司代號','證券代號','股票代號','SecuritiesCompanyCode','SecuritiesCode'];
  for (const ds of datasets) {
    for (const row of ds.data || []) {
      const name = pickField(row, nameKeys);
      const code = normalizeTwCode(pickField(row, codeKeys));
      if (!name || !code) continue;
      const n1 = name.replace(/\s+/g, '');
      if (n1 === compact || n1.includes(compact) || compact.includes(n1)) {
        return cacheSet(cacheKey, { symbol: code + ds.suffix, name, shortName: name, exchange: ds.exchange, industry: null });
      }
    }
  }
  return cacheSet(cacheKey, null);
}

async function getTaiwanQuoteFallback(symbol) {
  const code = normalizeTwCode(symbol);
  if (!code) return null;
  const isTpex = String(symbol).toUpperCase().endsWith('.TWO');
  const data = await fetchTaiwanOpenDataset(isTpex ? 'tpex' : 'twse');
  const codeKeys = ['Code','code','公司代號','證券代號','股票代號','SecuritiesCompanyCode','SecuritiesCode'];
  const nameKeys = ['Name','name','公司名稱','公司簡稱','證券名稱','有價證券名稱','股票名稱','SecuritiesName','SecuritiesCompanyName','CompanyName'];
  const priceKeys = ['ClosingPrice','收盤價','Close','close','最新成交價','LatestPrice','成交價'];
  const changeKeys = ['Change','漲跌價差','漲跌','PriceChange','ChangePrice'];
  for (const row of data || []) {
    const c = normalizeTwCode(pickField(row, codeKeys));
    if (c !== code) continue;
    const price = parseTwNumber(pickField(row, priceKeys));
    const change = parseTwNumber(pickField(row, changeKeys));
    return {
      currentPrice: price,
      change,
      changePercent: null,
      name: pickField(row, nameKeys),
      shortName: pickField(row, nameKeys),
      exchange: isTpex ? 'TPEx' : 'TWSE',
      currency: 'TWD'
    };
  }
  return null;
}

function parseTwNumber(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/,/g, '').replace(/[+%]/g, '').trim();
  if (!s || s === '--' || s === '-') return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}

async function resolveSymbol(input) {
  const query = String(input || '').trim();
  if (!query) throw new Error('請輸入股票代碼或公司名稱');
  const direct = normalizeSymbolFromInput(query);
  if (direct) return direct;
  const compact = query.replace(/\s+/g, '');
  if (isChinese(compact)) {
    const aliasKey = Object.keys(TW_ALIASES).find(k => k.includes(compact) || compact.includes(k));
    if (aliasKey) return TW_ALIASES[aliasKey];
    const twOpen = await withTimeout(findTaiwanByName(compact), 2800, null);
    if (twOpen) return twOpen;
  }
  const search = await yahooSearch(query);
  const quotes = Array.isArray(search.quotes) ? search.quotes : [];
  let selected = null;
  if (isChinese(query)) {
    selected = quotes.find(q => String(q.symbol || '').endsWith('.TW') || String(q.symbol || '').endsWith('.TWO')) || null;
  }
  if (!selected) {
    selected = quotes.find(q => ['EQUITY','ETF'].includes(String(q.quoteType || '').toUpperCase())) || quotes[0] || null;
  }
  if (!selected || !selected.symbol) throw new Error('找不到符合的股票，請確認股票代碼或公司名稱是否正確。');
  return {
    symbol: String(selected.symbol).toUpperCase(),
    name: selected.longname || selected.shortname || selected.name || null,
    shortName: selected.shortname || selected.name || null,
    exchange: selected.exchange || selected.exchDisp || null,
    industry: null
  };
}


function toStooqSymbol(symbol) {
  const s = String(symbol || '').toLowerCase();
  if (/^\d{4}\.tw$/.test(s)) return s;
  if (/^\d{4}\.two$/.test(s)) return s.replace('.two', '.tw');
  if (/^[a-z.\-]+$/.test(s) && !s.includes('.')) return s + '.us';
  return s;
}

async function getStooqChart(symbol, range) {
  const key = 'stooq:' + symbol + ':' + (range || '1y');
  const hit = cacheGet(key);
  if (hit) return hit;
  const stooq = toStooqSymbol(symbol);
  const url = 'https://stooq.com/q/d/l/?s=' + encodeURIComponent(stooq) + '&i=d';
  try {
    const csv = await fetchText(url, 3200);
    const lines = csv.trim().split(/\r?\n/).slice(1);
    let points = lines.map(line => {
      const parts = line.split(',');
      return { date: parts[0], value: n(parts[4]) };
    }).filter(p => p.date && p.value !== null);
    if (range === '5d') points = points.slice(-5);
    else if (range === '1mo') points = points.slice(-24);
    else if (range === '3mo') points = points.slice(-66);
    else if (range === '1y') points = points.slice(-260);
    else if (range === '5y') points = points.slice(-1300);
    if (!points.length) throw new Error('stooq unavailable');
    return cacheSet(key, { meta: { currency: symbol.endsWith('.TW') || symbol.endsWith('.TWO') ? 'TWD' : 'USD' }, points, source: 'stooq' });
  } catch (err) {
    return cacheSet(key, { meta: {}, points: [], error: err.message });
  }
}

async function getChart(symbol, range, interval) {
  const key = 'chart:' + symbol + ':' + range + ':' + interval;
  const hit = cacheGet(key);
  if (hit) return hit;
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?range=' + encodeURIComponent(range || '1y') + '&interval=' + encodeURIComponent(interval || '1d') + '&includePrePost=false&events=div%2Csplits';
  try {
    const data = await fetchJson(url, 3200);
    const result = data && data.chart && data.chart.result && data.chart.result[0];
    if (!result) throw new Error('chart unavailable');
    const timestamps = result.timestamp || [];
    const close = result.indicators && result.indicators.quote && result.indicators.quote[0] && result.indicators.quote[0].close || [];
    const points = timestamps.map((t, i) => ({ date: new Date(t * 1000).toISOString().slice(0, 10), value: n(close[i]) })).filter(p => p.value !== null);
    return cacheSet(key, { meta: result.meta || {}, points });
  } catch (err) {
    const fallback = await getStooqChart(symbol, range || '1y');
    if (fallback && Array.isArray(fallback.points) && fallback.points.length) return cacheSet(key, fallback);
    return cacheSet(key, { meta: {}, points: [], error: err.message });
  }
}

async function getQuoteSummary(symbol) {
  const key = 'summary:' + symbol;
  const hit = cacheGet(key);
  if (hit) return hit;
  const modules = 'assetProfile,summaryDetail,financialData,defaultKeyStatistics,price,incomeStatementHistory,balanceSheetHistory,cashflowStatementHistory,earnings,calendarEvents';
  const url = 'https://query1.finance.yahoo.com/v10/finance/quoteSummary/' + encodeURIComponent(symbol) + '?modules=' + encodeURIComponent(modules);
  try {
    const data = await fetchJson(url, 3500);
    const result = data && data.quoteSummary && data.quoteSummary.result && data.quoteSummary.result[0];
    if (!result) throw new Error('summary unavailable');
    return cacheSet(key, result);
  } catch (err) {
    return cacheSet(key, { error: err.message });
  }
}

function quoteFromSummaryAndChart(symbol, summary, chart) {
  summary = summary || {};
  chart = chart || { meta: {}, points: [] };
  const meta = chart.meta || {};
  const price = summary.price || {};
  const detail = summary.summaryDetail || {};
  const stats = summary.defaultKeyStatistics || {};
  const financialData = summary.financialData || {};
  const current = rawValue(price.regularMarketPrice) || n(meta.regularMarketPrice) || lastValue(chart.points);
  const previous = rawValue(price.regularMarketPreviousClose) || n(meta.previousClose) || null;
  const change = current !== null && previous !== null ? current - previous : rawValue(price.regularMarketChange);
  const changePercent = current !== null && previous ? ((current - previous) / previous) * 100 : rawValue(price.regularMarketChangePercent);
  return {
    symbol,
    name: price.longName || price.shortName || meta.longName || meta.shortName || null,
    shortName: price.shortName || meta.shortName || null,
    exchange: price.exchangeName || price.exchange || meta.exchangeName || meta.exchange || null,
    currency: price.currency || meta.currency || null,
    currentPrice: current,
    previousClose: previous,
    change,
    changePercent,
    marketCap: rawValue(price.marketCap) || rawValue(detail.marketCap),
    pe: rawValue(detail.trailingPE) || rawValue(stats.trailingPE),
    forwardPe: rawValue(detail.forwardPE) || rawValue(stats.forwardPE),
    pb: rawValue(stats.priceToBook),
    eps: rawValue(stats.trailingEps),
    beta: rawValue(detail.beta),
    dividendYield: rawValue(detail.dividendYield),
    profitMargin: rawValue(financialData.profitMargins),
    grossMargin: rawValue(financialData.grossMargins),
    revenueGrowth: rawValue(financialData.revenueGrowth),
    earningsGrowth: rawValue(financialData.earningsGrowth),
    totalCash: rawValue(financialData.totalCash),
    totalDebt: rawValue(financialData.totalDebt)
  };
}


async function getYahooQuoteFast(symbol) {
  const key = 'quote-fast:' + symbol;
  const hit = cacheGet(key);
  if (hit) return hit;
  const url = 'https://query1.finance.yahoo.com/v7/finance/quote?symbols=' + encodeURIComponent(symbol);
  try {
    const data = await fetchJson(url, 2600);
    const row = data && data.quoteResponse && data.quoteResponse.result && data.quoteResponse.result[0];
    return cacheSet(key, row || null);
  } catch (err) {
    return cacheSet(key, null);
  }
}

function mergeQuoteFast(quote, row) {
  if (!row) return quote;
  quote.name = quote.name || row.longName || row.shortName || row.displayName || null;
  quote.shortName = quote.shortName || row.shortName || row.displayName || null;
  quote.exchange = quote.exchange || row.fullExchangeName || row.exchange || null;
  quote.currency = quote.currency || row.currency || null;
  quote.currentPrice = quote.currentPrice ?? n(row.regularMarketPrice);
  quote.previousClose = quote.previousClose ?? n(row.regularMarketPreviousClose);
  quote.change = quote.change ?? n(row.regularMarketChange);
  quote.changePercent = quote.changePercent ?? n(row.regularMarketChangePercent);
  quote.marketCap = quote.marketCap ?? n(row.marketCap);
  quote.pe = quote.pe ?? n(row.trailingPE);
  quote.forwardPe = quote.forwardPe ?? n(row.forwardPE);
  quote.eps = quote.eps ?? n(row.epsTrailingTwelveMonths);
  quote.pb = quote.pb ?? n(row.priceToBook);
  quote.fiftyTwoWeekHigh = n(row.fiftyTwoWeekHigh);
  quote.fiftyTwoWeekLow = n(row.fiftyTwoWeekLow);
  quote.averageVolume = n(row.averageDailyVolume3Month || row.averageDailyVolume10Day);
  return quote;
}

async function getFinancialTimeseries(symbol) {
  const key = 'fin-ts:' + symbol;
  const hit = cacheGet(key);
  if (hit) return hit;
  const now = Math.floor(Date.now() / 1000);
  const period1 = now - 60 * 60 * 24 * 365 * 7;
  const types = [
    'annualTotalRevenue',
    'annualGrossProfit',
    'annualOperatingIncome',
    'annualNetIncome',
    'annualDilutedEPS',
    'annualBasicEPS',
    'annualOperatingCashFlow',
    'annualFreeCashFlow',
    'annualCapitalExpenditure',
    'annualTotalAssets',
    'annualTotalLiabilitiesNetMinorityInterest',
    'annualStockholdersEquity'
  ].join(',');
  const url = 'https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' + encodeURIComponent(symbol) + '?symbol=' + encodeURIComponent(symbol) + '&type=' + encodeURIComponent(types) + '&period1=' + period1 + '&period2=' + now;
  try {
    const data = await fetchJson(url, 3300);
    return cacheSet(key, data || {});
  } catch (err) {
    return cacheSet(key, { error: err.message });
  }
}

function buildFinancialsFromTimeseries(data) {
  const result = data && data.timeseries && Array.isArray(data.timeseries.result) ? data.timeseries.result : [];
  const map = {};
  result.forEach(block => {
    const type = (block.meta && Array.isArray(block.meta.type) && block.meta.type[0]) || Object.keys(block).find(k => /^annual/.test(k));
    const rows = type && Array.isArray(block[type]) ? block[type] : [];
    rows.forEach(row => {
      const date = row.asOfDate || row.period || row.endDate || row.date;
      const year = date ? String(date).slice(0, 4) : null;
      const value = rawValue(row.reportedValue || row.value || row.raw || row);
      if (!year || value === null) return;
      map[year] = map[year] || { year };
      if (type === 'annualTotalRevenue') map[year].revenue = value;
      if (type === 'annualGrossProfit') map[year].grossProfit = value;
      if (type === 'annualOperatingIncome') map[year].operatingIncome = value;
      if (type === 'annualNetIncome') map[year].netIncome = value;
      if (type === 'annualDilutedEPS' || type === 'annualBasicEPS') map[year].eps = map[year].eps ?? value;
      if (type === 'annualOperatingCashFlow') map[year].cashFlow = value;
      if (type === 'annualFreeCashFlow') map[year].freeCashFlow = value;
      if (type === 'annualCapitalExpenditure') map[year].capex = value;
      if (type === 'annualTotalAssets') map[year].assets = value;
      if (type === 'annualTotalLiabilitiesNetMinorityInterest') map[year].liabilities = value;
      if (type === 'annualStockholdersEquity') map[year].equity = value;
    });
  });
  return Object.keys(map).sort().slice(-5).map(y => finalizeFinancialRow(map[y]));
}

function finalizeFinancialRow(row) {
  if (!row) return row;
  if (row.revenue && row.grossProfit !== null && row.grossProfit !== undefined) row.grossMargin = row.grossProfit / row.revenue;
  if (row.revenue && row.netIncome !== null && row.netIncome !== undefined) row.netMargin = row.netIncome / row.revenue;
  if (row.assets && row.liabilities !== null && row.liabilities !== undefined) row.debtRatio = row.liabilities / row.assets;
  if (row.equity && row.netIncome !== null && row.netIncome !== undefined) row.roe = row.netIncome / row.equity;
  if (row.assets && row.netIncome !== null && row.netIncome !== undefined) row.roa = row.netIncome / row.assets;
  if ((row.freeCashFlow === null || row.freeCashFlow === undefined) && row.cashFlow !== null && row.cashFlow !== undefined) row.freeCashFlow = row.cashFlow + (row.capex || 0);
  return row;
}

function mergeFinancialRows(primary, fallback) {
  const map = {};
  (fallback || []).forEach(r => { if (r && r.year) map[r.year] = Object.assign({}, r); });
  (primary || []).forEach(r => { if (r && r.year) map[r.year] = Object.assign({}, map[r.year] || {}, r); });
  return Object.keys(map).sort().slice(-5).map(y => finalizeFinancialRow(map[y]));
}

async function getQuote(symbol) {
  const [chart, summary] = await Promise.all([
    getChart(symbol, '5d', '1d'),
    getQuoteSummary(symbol)
  ]);
  return quoteFromSummaryAndChart(symbol, summary, chart);
}

function lastValue(points) {
  if (!Array.isArray(points) || !points.length) return null;
  return points[points.length - 1].value;
}

function rowYear(row) {
  const d = row && row.endDate && row.endDate.fmt;
  if (!d) return null;
  return String(d).slice(0, 4);
}

function buildFinancials(summary) {
  const inc = summary.incomeStatementHistory && summary.incomeStatementHistory.incomeStatementHistory || [];
  const bal = summary.balanceSheetHistory && summary.balanceSheetHistory.balanceSheetStatements || [];
  const cash = summary.cashflowStatementHistory && summary.cashflowStatementHistory.cashflowStatements || [];
  const years = [];
  const map = {};
  inc.forEach(r => {
    const y = rowYear(r);
    if (!y) return;
    map[y] = map[y] || { year: y };
    map[y].revenue = rawValue(r.totalRevenue);
    map[y].grossProfit = rawValue(r.grossProfit);
    map[y].operatingIncome = rawValue(r.operatingIncome);
    map[y].netIncome = rawValue(r.netIncome);
    map[y].eps = rawValue(r.basicEPS) || rawValue(r.dilutedEPS);
    if (map[y].revenue && map[y].grossProfit !== null) map[y].grossMargin = map[y].grossProfit / map[y].revenue;
    if (map[y].revenue && map[y].netIncome !== null) map[y].netMargin = map[y].netIncome / map[y].revenue;
  });
  bal.forEach(r => {
    const y = rowYear(r);
    if (!y) return;
    map[y] = map[y] || { year: y };
    map[y].assets = rawValue(r.totalAssets);
    map[y].liabilities = rawValue(r.totalLiab) || rawValue(r.totalLiabilitiesNetMinorityInterest);
    map[y].equity = rawValue(r.totalStockholderEquity) || rawValue(r.stockholdersEquity);
    if (map[y].assets && map[y].liabilities !== null) map[y].debtRatio = map[y].liabilities / map[y].assets;
    if (map[y].equity && map[y].netIncome !== null) map[y].roe = map[y].netIncome / map[y].equity;
    if (map[y].assets && map[y].netIncome !== null) map[y].roa = map[y].netIncome / map[y].assets;
  });
  cash.forEach(r => {
    const y = rowYear(r);
    if (!y) return;
    map[y] = map[y] || { year: y };
    map[y].cashFlow = rawValue(r.totalCashFromOperatingActivities) || rawValue(r.operatingCashflow);
    map[y].capex = rawValue(r.capitalExpenditures);
    if (map[y].cashFlow !== null) map[y].freeCashFlow = map[y].cashFlow + (map[y].capex || 0);
  });
  Object.keys(map).sort().slice(-5).forEach(y => years.push(finalizeFinancialRow(map[y])));
  return years;
}

async function getNews(symbol, companyName) {
  const search = await yahooSearch(companyName || symbol);
  const news = Array.isArray(search.news) ? search.news : [];
  const cats = ['營運相關新聞','財報相關新聞','產業相關新聞','法規或訴訟風險','市場情緒相關新聞'];
  return news.slice(0, 10).map((item, idx) => {
    const title = item.title || '新聞標題暫時無法取得';
    const text = item.summary || title;
    const sentiment = judgeSentiment(title + ' ' + text);
    return {
      title,
      source: item.publisher || item.providerPublishTime || 'Yahoo Finance',
      date: item.providerPublishTime ? new Date(item.providerPublishTime * 1000).toISOString().slice(0, 10) : null,
      summary: trimText(text, 100),
      impact: impactFromNews(title + ' ' + text, sentiment),
      sentiment,
      category: cats[idx % cats.length],
      url: item.link || null
    };
  });
}

function judgeSentiment(text) {
  const t = safeLower(text);
  const pos = ['beat','growth','surge','record','strong','upgrade','profit','higher','bullish','ai','demand','突破','成長','創高','上修','看好','獲利','強勁','擴產'];
  const neg = ['miss','fall','drop','risk','lawsuit','investigation','recall','slowdown','cut','weak','bearish','下滑','衰退','訴訟','調查','風險','降評','虧損','放緩'];
  let score = 0;
  pos.forEach(w => { if (t.includes(w)) score += 1; });
  neg.forEach(w => { if (t.includes(w)) score -= 1; });
  if (score > 0) return '正面';
  if (score < 0) return '負面';
  return '中性';
}

function impactFromNews(text, sentiment) {
  if (sentiment === '正面') return '可能改善市場信心，需觀察是否能反映在營收、毛利率或訂單動能。';
  if (sentiment === '負面') return '可能壓抑短期評價或增加不確定性，需追蹤管理層說明與後續數據。';
  return '目前較偏資訊面，對基本面影響需搭配財報與產業趨勢判斷。';
}

function trimText(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + '…';
}

function getHints(symbol, resolved, quote) {
  const base = symbol.toUpperCase();
  const usKey = base.replace(/\..+$/, '');
  const tw = TW_HINTS[base] || {};
  const us = COMPANY_HINTS[usKey] || {};
  const alias = Object.values(TW_ALIASES).find(x => x.symbol === base) || {};
  const profile = quote.profile || {};
  return Object.assign({}, us, tw, {
    industry: tw.industry || us.industry || alias.industry || profile.industry || quote.industry || resolved.industry || '資料暫時無法取得',
    products: tw.products || us.products || '資料暫時無法取得',
    model: tw.model || us.model || '以公司公告與財報揭露為準，目前免費資料源無法完整取得商業模式細節。',
    markets: tw.markets || us.markets || '資料暫時無法取得',
    management: tw.management || us.management || '資料暫時無法取得',
    founded: tw.founded || us.founded || '資料暫時無法取得',
    headquarters: tw.headquarters || us.headquarters || profile.city || '資料暫時無法取得',
    competitors: tw.competitors || us.competitors || null
  });
}

async function buildCompetitors(symbol, hints) {
  const base = symbol.toUpperCase();
  let symbols = (hints.competitors || SECTOR_COMPETITORS[hints.industry] || []).filter(s => s !== base).slice(0, 4);
  if (!symbols.length) symbols = ['AAPL','MSFT','NVDA','GOOGL'].filter(s => s !== base).slice(0, 4);
  const fallbackRows = symbols.map(s => {
    const hint = getHints(s, { industry: null }, {});
    return {
      name: hint.shortName || hint.name || s,
      symbol: s,
      marketCap: null,
      revenue: null,
      grossMargin: null,
      netMargin: null,
      eps: null,
      pe: null,
      roe: null,
      growth: null,
      position: hint.industry || '同業 / 相關市場',
      advantage: primaryAdvantage(s, hint),
      risk: primaryRisk(s, hint)
    };
  });
  const tasks = symbols.map(async (s, i) => {
    const [q, sum, ts] = await Promise.all([
      withTimeout(getQuote(s), 1800, null),
      withTimeout(getQuoteSummary(s), 1800, {}),
      withTimeout(getFinancialTimeseries(s), 1800, {})
    ]);
    if (!q) return fallbackRows[i];
    const fin = mergeFinancialRows(buildFinancials(sum || {}), buildFinancialsFromTimeseries(ts || {}));
    const latest = fin[fin.length - 1] || {};
    const prev = fin[fin.length - 2] || {};
    const hint = getHints(s, { industry: null }, q);
    return Object.assign({}, fallbackRows[i], {
      name: q.name || fallbackRows[i].name || s,
      marketCap: q.marketCap,
      revenue: latest.revenue,
      grossMargin: q.grossMargin ?? latest.grossMargin,
      netMargin: q.profitMargin ?? latest.netMargin,
      eps: q.eps ?? latest.eps,
      pe: q.pe || q.forwardPe,
      roe: latest.roe,
      growth: q.revenueGrowth ?? (latest.revenue && prev.revenue ? (latest.revenue - prev.revenue) / prev.revenue : null),
      position: hint.industry || fallbackRows[i].position,
      advantage: primaryAdvantage(s, hint),
      risk: primaryRisk(s, hint)
    });
  });
  return await withTimeout(Promise.all(tasks), 2600, fallbackRows);
}

function primaryAdvantage(symbol, hints) {
  const list = hints.advantages || [];
  if (list.length) return list[0];
  if (String(hints.industry || '').includes('半導體')) return '技術門檻與客戶黏著度較高';
  if (String(hints.industry || '').includes('金融')) return '規模與資本基礎有助營運穩定';
  if (String(hints.industry || '').includes('電動車')) return '品牌與垂直整合能力';
  return '品牌、規模或通路優勢';
}

function primaryRisk(symbol, hints) {
  const list = hints.risks || [];
  if (list.length) return list[0];
  if (String(hints.industry || '').includes('半導體')) return '景氣循環與資本支出壓力';
  if (String(hints.industry || '').includes('金融')) return '利率、信用與市場波動';
  if (String(hints.industry || '').includes('電動車')) return '競爭加劇與價格壓力';
  return '景氣循環與競爭壓力';
}

function describeCompany(symbol, quote, hints, technical) {
  const name = quote.name || quote.shortName || symbol;
  const products = hints.products || '主要產品或服務資料暫時無法取得';
  const model = hints.model || '商業模式資料暫時無法取得';
  const industry = hints.industry || '資料暫時無法取得';
  const pricePart = quote.currentPrice ? '目前股價約 ' + fmtMoney(quote.currentPrice, quote.currency) + '，今日變動約 ' + displayPercent((quote.changePercent || 0) / 100) + '。' : '';
  const trendPart = technical && technical.return1y !== null ? '近一年股價報酬約 ' + displayPercent(technical.return1y) + '，可作為市場預期變化的參考。' : '';
  return name + ' 屬於 ' + industry + ' 相關公司，主要產品或服務包含 ' + products + '。其商業模式可概括為：' + model + '。' + pricePart + trendPart + '本頁以免費公開資料整理股價、財報、同業與新聞訊號；若部分欄位缺漏，代表資料源暫時無法取得或該公司未完整揭露。';
}

function computeTechnical(points, quote) {
  const vals = (points || []).map(p => n(p.value)).filter(v => v !== null);
  if (!vals.length) {
    return { hasPriceHistory: false, return1y: null, return3m: null, maxDrawdown: null, volatility: null, ma50: null, ma200: null, distanceToMa200: null, latest: quote.currentPrice ?? null };
  }
  const latest = vals[vals.length - 1];
  const first = vals[0];
  const at = idx => vals[Math.max(0, Math.min(vals.length - 1, idx))];
  const return1y = first ? (latest - first) / first : null;
  const return3m = vals.length > 63 && at(vals.length - 64) ? (latest - at(vals.length - 64)) / at(vals.length - 64) : return1y;
  let peak = vals[0], maxDrawdown = 0;
  vals.forEach(v => { peak = Math.max(peak, v); if (peak) maxDrawdown = Math.min(maxDrawdown, (v - peak) / peak); });
  const rets = [];
  for (let i = 1; i < vals.length; i++) if (vals[i-1]) rets.push((vals[i] - vals[i-1]) / vals[i-1]);
  const avg = rets.length ? rets.reduce((a,b)=>a+b,0)/rets.length : 0;
  const variance = rets.length ? rets.reduce((a,b)=>a+Math.pow(b-avg,2),0)/rets.length : 0;
  const volatility = Math.sqrt(variance) * Math.sqrt(252);
  const avgN = count => vals.slice(-count).reduce((a,b)=>a+b,0) / Math.min(count, vals.length);
  const ma50 = vals.length >= 20 ? avgN(Math.min(50, vals.length)) : null;
  const ma200 = vals.length >= 80 ? avgN(Math.min(200, vals.length)) : null;
  return {
    hasPriceHistory: vals.length >= 20,
    points: vals.length,
    latest,
    return1y,
    return3m,
    maxDrawdown,
    volatility,
    ma50,
    ma200,
    distanceToMa200: ma200 ? (latest - ma200) / ma200 : null,
    fiftyTwoWeekRangePos: quote.fiftyTwoWeekHigh && quote.fiftyTwoWeekLow && quote.fiftyTwoWeekHigh !== quote.fiftyTwoWeekLow ? (latest - quote.fiftyTwoWeekLow) / (quote.fiftyTwoWeekHigh - quote.fiftyTwoWeekLow) : null
  };
}

function computeScore(quote, financials, news, technical) {
  technical = technical || computeTechnical([], quote);
  const latest = financials[financials.length - 1] || {};
  const prev = financials[financials.length - 2] || {};
  const revenueGrowth = quote.revenueGrowth !== null && quote.revenueGrowth !== undefined ? quote.revenueGrowth : (latest.revenue && prev.revenue ? (latest.revenue - prev.revenue) / prev.revenue : null);
  const profitMargin = quote.profitMargin !== null && quote.profitMargin !== undefined ? quote.profitMargin : latest.netMargin;
  const grossMargin = quote.grossMargin !== null && quote.grossMargin !== undefined ? quote.grossMargin : latest.grossMargin;
  const debtRatio = latest.debtRatio;
  const pe = quote.pe || quote.forwardPe;
  const hasFinancials = financials.some(r => r.revenue || r.netIncome || r.cashFlow || r.assets);
  const newsScoreRaw = news.length ? news.reduce((acc, x) => acc + (x.sentiment === '正面' ? 1 : x.sentiment === '負面' ? -1 : 0), 0) / news.length : 0;

  const trendBoost = numOr(technical.return1y, 0) * 42 + numOr(technical.return3m, 0) * 24 + numOr(technical.distanceToMa200, 0) * 18;
  const riskPenalty = Math.max(0, Math.abs(numOr(technical.maxDrawdown, 0)) - 0.22) * 55 + Math.max(0, numOr(technical.volatility, 0.28) - 0.35) * 42;

  const growthBase = revenueGrowth !== null && revenueGrowth !== undefined
    ? 52 + revenueGrowth * 150 + numOr(quote.earningsGrowth, 0) * 70 + numOr(technical.return3m, 0) * 18
    : 50 + trendBoost * 0.9;
  const profitabilityBase = profitMargin !== null || grossMargin !== null || latest.netIncome !== undefined
    ? 48 + numOr(profitMargin, 0) * 155 + numOr(grossMargin, 0) * 42 + (latest.netIncome > 0 ? 8 : latest.netIncome < 0 ? -10 : 0) + (quote.eps > 0 ? 5 : quote.eps < 0 ? -10 : 0)
    : 47 + (quote.eps > 0 ? 8 : 0) + (pe && pe > 0 ? 4 : 0) + Math.max(-10, Math.min(10, numOr(technical.return1y, 0) * 18));
  const safetyBase = debtRatio !== null && debtRatio !== undefined
    ? 72 - debtRatio * 42 + (latest.freeCashFlow > 0 ? 10 : latest.freeCashFlow < 0 ? -10 : 0) - riskPenalty * 0.35
    : 63 - riskPenalty + (technical.hasPriceHistory ? 3 : -6);
  const moatBase = 55 + (quote.marketCap ? Math.min(18, Math.log10(Math.max(quote.marketCap, 1)) - 8) * 3 : 0) + (grossMargin && grossMargin > 0.4 ? 8 : 0) + (quote.averageVolume ? 3 : 0);
  const valuationBase = pe
    ? 75 - Math.max(0, pe - 18) * 1.25 + Math.max(0, 18 - pe) * 0.45 + (revenueGrowth && revenueGrowth > 0.15 ? 6 : 0)
    : 55 - Math.max(0, numOr(technical.return1y, 0) - 0.8) * 18;
  const newsSentiment = clampScore(55 + newsScoreRaw * 34 + (news.length >= 5 ? 2 : -3));

  const growth = clampScore(growthBase);
  const profitability = clampScore(profitabilityBase);
  const safety = clampScore(safetyBase);
  const moat = clampScore(moatBase);
  const valuation = clampScore(valuationBase);
  const longTerm = clampScore(growth * 0.28 + profitability * 0.24 + safety * 0.22 + moat * 0.18 + Math.max(-8, Math.min(8, numOr(technical.return1y, 0) * 10)));
  const confidence = clampScore((hasFinancials ? 42 : 18) + (technical.hasPriceHistory ? 24 : 0) + (quote.currentPrice ? 12 : 0) + (quote.marketCap ? 8 : 0) + (news.length ? 10 : 0));
  const overall = Math.round((growth * 0.18 + profitability * 0.18 + safety * 0.16 + moat * 0.15 + valuation * 0.14 + newsSentiment * 0.08 + longTerm * 0.11));
  return {
    overall,
    confidence,
    items: [
      { label: '成長性', score: Math.round(growth), note: growthNote(revenueGrowth, technical) },
      { label: '獲利能力', score: Math.round(profitability), note: marginNote(profitMargin, grossMargin, quote.eps) },
      { label: '財務安全性', score: Math.round(safety), note: debtNote(debtRatio, technical, latest.freeCashFlow) },
      { label: '競爭優勢', score: Math.round(moat), note: moatNote(quote, grossMargin) },
      { label: '估值合理性', score: Math.round(valuation), note: valuationNote(pe, revenueGrowth, technical) },
      { label: '新聞情緒', score: Math.round(newsSentiment), note: news.length ? '近 ' + news.length + ' 則新聞情緒均值為 ' + (newsScoreRaw > 0 ? '偏正面' : newsScoreRaw < 0 ? '偏負面' : '中性') + '。' : '新聞資料不足，暫以中性偏低信心處理。' },
      { label: '長期潛力', score: Math.round(longTerm), note: '綜合基本面、價格趨勢、風險與護城河；資料信心約 ' + confidence + '/100。' }
    ]
  };
}

function clampScore(v) { return Math.max(0, Math.min(100, Math.round(v))); }
function numOr(v, fallback) { const x = n(v); return x === null ? fallback : x; }
function round(v, d) { const p = Math.pow(10, d || 0); return Math.round(v * p) / p; }
function growthNote(v, technical) { if (v !== null && v !== undefined) { if (v > 0.15) return '營收成長約 ' + displayPercent(v) + '，成長動能較強。'; if (v > 0) return '營收仍成長約 ' + displayPercent(v) + '，但幅度需追蹤。'; return '營收成長約 ' + displayPercent(v) + '，目前偏弱或處於修正。'; } if (technical && technical.return1y !== null) return '完整營收資料不足，改用一年股價趨勢輔助；一年報酬約 ' + displayPercent(technical.return1y) + '。'; return '成長資料暫時無法取得。'; }
function marginNote(v, gm, eps) { if (v !== null && v !== undefined) return v > 0.2 ? '淨利率約 ' + displayPercent(v) + '，獲利品質較佳。' : v > 0.05 ? '淨利率約 ' + displayPercent(v) + '，具備獲利能力但需看費用控制。' : '淨利率約 ' + displayPercent(v) + '，獲利空間偏薄。'; if (gm !== null && gm !== undefined) return '缺淨利率資料，毛利率約 ' + displayPercent(gm) + '，可初步觀察產品定價能力。'; if (eps !== null && eps !== undefined) return '利潤率不足，EPS 約 ' + displayNum(eps) + '，僅能粗略判斷是否具獲利。'; return '利潤率資料暫時無法取得。'; }
function debtNote(v, technical, fcf) { if (v !== null && v !== undefined) return v < 0.45 ? '負債比約 ' + displayPercent(v) + '，資產負債結構相對穩健。' : v < 0.7 ? '負債比約 ' + displayPercent(v) + '，需搭配現金流觀察。' : '負債比約 ' + displayPercent(v) + '，財務槓桿偏高。'; if (fcf !== null && fcf !== undefined) return '負債資料不足，自由現金流為 ' + fmtMoney(fcf) + '，可作為安全性輔助訊號。'; if (technical && technical.maxDrawdown !== null) return '資產負債資料不足，改以股價最大回撤 ' + displayPercent(technical.maxDrawdown) + ' 觀察市場風險。'; return '負債比資料暫時無法取得。'; }
function moatNote(quote, gm) { const parts=[]; if (quote.marketCap) parts.push('市值規模 ' + fmtMoney(quote.marketCap, quote.currency)); if (gm) parts.push('毛利率 ' + displayPercent(gm)); if (quote.averageVolume) parts.push('流動性較佳'); return parts.length ? parts.join('，') + '。' : '依產業地位與產品差異化做保守評估。'; }
function valuationNote(pe, growth, technical) { if (pe) return '本益比約 ' + round(pe, 1) + ' 倍' + (growth ? '，搭配營收成長 ' + displayPercent(growth) + ' 判斷估值支撐。' : '，需與同業及成長率比較。'); if (technical && technical.return1y !== null) return '缺少本益比資料，若一年漲幅已達 ' + displayPercent(technical.return1y) + '，需留意預期是否過熱。'; return '估值資料暫時無法取得。'; }


function buildAdvantages(symbol, quote, hints, financials, technical) {
  const latest = financials[financials.length - 1] || {};
  const list = [];
  if (hints.advantages) hints.advantages.forEach(x => list.push({ title: x, text: '此項是公司相對同業的重要差異化來源，需搭配訂單、毛利率與現金流驗證。' }));
  if (quote.marketCap) list.push({ title: '市場地位', text: '目前市值約 ' + fmtMoney(quote.marketCap, quote.currency) + '，代表資本市場關注度與流動性具一定基礎。' });
  const gm = quote.grossMargin ?? latest.grossMargin;
  if (gm !== null && gm !== undefined) list.push({ title: gm > 0.35 ? '毛利率優勢' : '毛利率觀察', text: '毛利率約 ' + displayPercent(gm) + '，可用來判斷產品差異化與議價能力。' });
  const rg = quote.revenueGrowth ?? (financials.length > 1 && latest.revenue && financials[financials.length-2].revenue ? (latest.revenue - financials[financials.length-2].revenue) / financials[financials.length-2].revenue : null);
  if (rg !== null && rg !== undefined) list.push({ title: rg > 0 ? '成長動能' : '成長修正後的觀察點', text: '營收成長約 ' + displayPercent(rg) + '，可追蹤是否能延續到 EPS 與現金流。' });
  if (technical && technical.return1y !== null) list.push({ title: '市場趨勢訊號', text: '一年股價報酬約 ' + displayPercent(technical.return1y) + '，相對反映市場對基本面與題材的定價變化。' });
  if (latest.freeCashFlow !== null && latest.freeCashFlow !== undefined) list.push({ title: '自由現金流', text: '最新自由現金流為 ' + fmtMoney(latest.freeCashFlow, quote.currency) + '，可觀察公司自我造血能力。' });
  if (hints.products && hints.products !== '資料暫時無法取得') list.push({ title: '產品競爭力', text: '核心產品涵蓋：' + hints.products + '。' });
  if (!list.length) list.push({ title: '資料待補', text: '免費資料源目前不足，建議補充年報、法說會與財報資料後再做完整判斷。' });
  return dedupeByTitle(list).slice(0, 8);
}

function dedupeByTitle(list) {
  const seen = new Set();
  return list.filter(x => { if (seen.has(x.title)) return false; seen.add(x.title); return true; });
}

function buildRisks(symbol, quote, hints, financials, technical) {
  const latest = financials[financials.length - 1] || {};
  const pe = quote.pe || quote.forwardPe;
  const rg = quote.revenueGrowth ?? (financials.length > 1 && latest.revenue && financials[financials.length-2].revenue ? (latest.revenue - financials[financials.length-2].revenue) / financials[financials.length-2].revenue : null);
  const short = [];
  const mid = [];
  const long = [];
  if (pe && pe > 35) short.push({ title: '估值偏高', impact: '本益比較高，若成長不如預期，評價可能快速收斂。' });
  if (technical && technical.return3m !== null && technical.return3m < -0.12) short.push({ title: '短線動能轉弱', impact: '近三個月股價修正較明顯，可能反映市場預期降溫或資金移轉。' });
  if (technical && technical.volatility !== null && technical.volatility > 0.45) short.push({ title: '波動度偏高', impact: '年化波動度約 ' + displayPercent(technical.volatility) + '，短期價格震盪可能較大。' });
  if (!short.length) short.push({ title: '市場情緒與消息面', impact: '即使基本面穩定，利率、匯率、產業消息與資金流仍可能造成短線波動。' });
  if (rg !== null && rg < 0) mid.push({ title: '成長放緩', impact: '營收成長約 ' + displayPercent(rg) + '，若持續下滑可能壓抑 EPS 與估值。' });
  if (latest.grossMargin !== null && latest.grossMargin !== undefined && latest.grossMargin < 0.2) mid.push({ title: '毛利率壓力', impact: '毛利率偏低，若價格競爭或成本上升，獲利彈性可能受限。' });
  mid.push({ title: '競爭加劇', impact: '同業新品、價格競爭或客戶轉單可能影響市占率與毛利率。' });
  if (latest.debtRatio !== null && latest.debtRatio !== undefined && latest.debtRatio > 0.65) mid.push({ title: '財務槓桿偏高', impact: '負債比偏高時，升息或景氣下行會降低財務彈性。' });
  if (String(hints.industry || '').includes('半導體')) long.push({ title: '半導體循環與資本支出', impact: '需求循環、庫存調整與先進製程投資都可能造成長期獲利波動。' });
  else if (String(hints.industry || '').includes('金融')) long.push({ title: '利率與信用循環', impact: '金融股長期受利率、信用成本、資本適足率與市場波動影響。' });
  else if (String(hints.industry || '').includes('電動車')) long.push({ title: '技術替代與價格戰', impact: '電動車產業競爭快速，價格、電池技術與自動駕駛進展會影響長期市占。' });
  else long.push({ title: '產業週期與技術替代', impact: '長期需持續投入研發、品牌或通路，否則可能被新技術或新競爭者取代。' });
  long.push({ title: '法規與地緣政治', impact: '跨國營運、供應鏈與出口管制可能影響營收、成本與客戶結構。' });
  if (latest.freeCashFlow !== null && latest.freeCashFlow !== undefined && latest.freeCashFlow < 0) long.push({ title: '自由現金流轉弱', impact: '自由現金流為負代表投資或營運資金壓力較高，需觀察是否為一次性因素。' });
  return { short: short.slice(0,3), mid: mid.slice(0,3), long: long.slice(0,3) };
}

function buildReport(symbol, quote, hints, financials, news, score, competitors, technical) {
  const name = quote.name || quote.shortName || symbol;
  const latest = financials[financials.length - 1] || {};
  const prev = financials[financials.length - 2] || {};
  const rg = latest.revenue && prev.revenue ? (latest.revenue - prev.revenue) / prev.revenue : quote.revenueGrowth;
  const highlights = buildAdvantages(symbol, quote, hints, financials, technical).slice(0, 5).map(x => x.title + '：' + x.text);
  const risks = buildRisks(symbol, quote, hints, financials, technical);
  const allRisks = risks.short.concat(risks.mid).concat(risks.long).slice(0, 6).map(x => x.title + '：' + x.impact);
  const newsText = news.length ? news.slice(0, 5).map(x => x.title + '（' + x.sentiment + '）').join('；') : '近期新聞資料暫時無法取得。';
  const compText = competitors.length ? competitors.map(c => c.symbol + (c.pe ? ' PE ' + round(c.pe,1) : '')).join('、') : '資料暫時無法取得';
  const trendText = technical && technical.return1y !== null ? '一年股價報酬約 ' + displayPercent(technical.return1y) + '，最大回撤約 ' + displayPercent(technical.maxDrawdown) + '。' : '股價趨勢資料暫時不足。';
  const finText = financials.length ? '最新年度營收為 ' + fmtMoney(latest.revenue, quote.currency) + '，營收成長約 ' + displayPercent(rg) + '，淨利為 ' + fmtMoney(latest.netIncome, quote.currency) + '，自由現金流為 ' + fmtMoney(latest.freeCashFlow, quote.currency) + '。' : '完整年度財報資料暫時無法由免費資料源取得，因此本次分析會提高價格趨勢、估值與新聞訊號的權重。';
  return [
    { title: '1. 公司摘要', body: describeCompany(symbol, quote, hints, technical) },
    { title: '2. 投資亮點', body: highlights.length ? highlights.join('\n') : '資料暫時無法取得。' },
    { title: '3. 財務表現分析', body: finText + ' 毛利率為 ' + displayPercent(latest.grossMargin ?? quote.grossMargin) + '，淨利率為 ' + displayPercent(latest.netMargin ?? quote.profitMargin) + '。' },
    { title: '4. 產業與競爭分析', body: name + ' 所處產業為 ' + (hints.industry || '資料暫時無法取得') + '。目前比較對象包含 ' + compText + '。應優先比較毛利率、營收成長、ROE、自由現金流與估值是否匹配。' },
    { title: '5. 最新新聞影響', body: newsText + '。新聞僅代表短期資訊訊號，仍應與實際財報、管理層展望與產業數據一起判斷。' },
    { title: '6. 主要風險', body: allRisks.join('\n') },
    { title: '7. AI 綜合評分', body: '整體評分：' + score.overall + '/100，資料信心：' + score.confidence + '/100。' + score.items.map(x => x.label + ' ' + x.score + ' 分').join('、') + '。此分數會依每檔股票的財務、估值、股價趨勢、波動與新聞情緒動態計算，不代表買賣建議。' },
    { title: '8. 結論', body: name + ' 目前的關鍵觀察是：' + trendText + ' 若公司能維持成長、利潤率與現金流，同時估值未過度反映預期，研究價值較高；反之需留意估值修正、產業循環與競爭壓力。' }
  ];
}


function fmtMoney(value, currency) {
  const v = n(value);
  if (v === null) return '資料暫時無法取得';
  const abs = Math.abs(v);
  let unit = '';
  let num = v;
  if (abs >= 1e12) { num = v / 1e12; unit = '兆'; }
  else if (abs >= 1e9) { num = v / 1e9; unit = '十億'; }
  else if (abs >= 1e6) { num = v / 1e6; unit = '百萬'; }
  return (currency ? currency + ' ' : '') + round(num, 2) + unit;
}

function fmtPctNum(value) {
  const v = n(value);
  if (v === null) return null;
  return round(v * 100, 2);
}

async function analyze(input) {
  const resolved = await resolveSymbol(input);
  const symbol = resolved.symbol;
  const [summary, chart, fastQuote, tsFinancials] = await Promise.all([
    withTimeout(getQuoteSummary(symbol), 3600, {}),
    withTimeout(getChart(symbol, '1y', '1d'), 3600, { meta: {}, points: [] }),
    withTimeout(getYahooQuoteFast(symbol), 2600, null),
    withTimeout(getFinancialTimeseries(symbol), 3600, {})
  ]);
  const quote = quoteFromSummaryAndChart(symbol, summary, chart);
  mergeQuoteFast(quote, fastQuote);
  const twFallback = symbol.endsWith('.TW') || symbol.endsWith('.TWO') ? await withTimeout(getTaiwanQuoteFallback(symbol), 2400, null) : null;
  if (twFallback) {
    quote.currentPrice = quote.currentPrice ?? twFallback.currentPrice;
    quote.change = quote.change ?? twFallback.change;
    quote.changePercent = quote.changePercent ?? twFallback.changePercent;
    quote.name = quote.name || twFallback.name;
    quote.shortName = quote.shortName || twFallback.shortName;
    quote.exchange = quote.exchange || twFallback.exchange;
    quote.currency = quote.currency || twFallback.currency;
  }
  let financials = mergeFinancialRows(buildFinancials(summary || {}), buildFinancialsFromTimeseries(tsFinancials || {}));
  const profile = summary.assetProfile || {};
  quote.profile = profile;
  quote.name = quote.name || resolved.name || resolved.shortName || symbol;
  quote.shortName = quote.shortName || resolved.shortName || quote.name;
  quote.exchange = quote.exchange || resolved.exchange;
  quote.industry = profile.industry || resolved.industry || null;
  const technical = computeTechnical(chart.points, quote);
  const hints = getHints(symbol, resolved, quote);
  const [news, competitors] = await Promise.all([
    withTimeout(getNews(symbol, quote.name), 2600, []),
    withTimeout(buildCompetitors(symbol, hints), 3000, [])
  ]);
  const score = computeScore(quote, financials, news, technical);
  const advantages = buildAdvantages(symbol, quote, hints, financials, technical);
  const risks = buildRisks(symbol, quote, hints, financials, technical);
  const report = buildReport(symbol, quote, hints, financials, news, score, competitors, technical);
  const latestFinancial = financials[financials.length - 1] || {};
  return {
    ok: true,
    query: input,
    updatedAt: new Date().toISOString(),
    quote,
    technical,
    dataQuality: {
      financialYears: financials.length,
      pricePoints: chart.points.length,
      newsCount: news.length,
      scoreConfidence: score.confidence
    },
    company: {
      name: quote.name || symbol,
      fullName: quote.name || resolved.name || symbol,
      symbol,
      exchange: quote.exchange || resolved.exchange || '資料暫時無法取得',
      industry: hints.industry || '資料暫時無法取得',
      description: profile.longBusinessSummary || describeCompany(symbol, quote, hints, technical),
      products: hints.products,
      businessModel: hints.model,
      revenueSources: hints.products,
      mainMarkets: hints.markets,
      management: hints.management,
      founded: hints.founded,
      headquarters: hints.headquarters,
      aiSummary: describeCompany(symbol, quote, hints, technical)
    },
    metrics: {
      price: quote.currentPrice,
      change: quote.change,
      changePercent: quote.changePercent,
      marketCap: quote.marketCap,
      pe: quote.pe || quote.forwardPe,
      pb: quote.pb,
      eps: quote.eps ?? latestFinancial.eps,
      sector: hints.industry,
      currency: quote.currency,
      grossMargin: quote.grossMargin ?? latestFinancial.grossMargin,
      netMargin: quote.profitMargin ?? latestFinancial.netMargin,
      roe: latestFinancial.roe,
      roa: latestFinancial.roa,
      debtRatio: latestFinancial.debtRatio,
      freeCashFlow: latestFinancial.freeCashFlow,
      oneYearReturn: technical.return1y,
      volatility: technical.volatility,
      maxDrawdown: technical.maxDrawdown
    },
    financials,
    chart: chart.points,
    charts: buildChartSeries(financials, competitors, chart.points, quote),
    news,
    competitors,
    competitorSummary: buildCompetitorSummary(quote, competitors, hints),
    advantages,
    risks,
    financialAnalysis: buildFinancialAnalysis(quote, financials, technical),
    score,
    oneLineSummary: buildOneLineSummary(quote, hints, score, technical, financials),
    report,
    disclaimer: '本平台提供之內容僅作為研究與資訊整理參考，不構成任何投資建議。投資有風險，請自行判斷並諮詢專業人士。'
  };
}

function buildOneLineSummary(quote, hints, score, technical, financials) {
  const trend = technical && technical.return1y !== null ? '一年報酬 ' + displayPercent(technical.return1y) : '股價趨勢資料不足';
  const pe = quote.pe || quote.forwardPe;
  const val = pe ? '本益比約 ' + round(pe, 1) + ' 倍' : '估值資料不足';
  const latest = financials[financials.length - 1] || {};
  const margin = (latest.netMargin ?? quote.profitMargin) !== null && (latest.netMargin ?? quote.profitMargin) !== undefined ? '淨利率 ' + displayPercent(latest.netMargin ?? quote.profitMargin) : '獲利率資料不足';
  return 'AI 評分 ' + score.overall + '/100（資料信心 ' + score.confidence + '/100）：' + trend + '、' + val + '、' + margin + '，需搭配產業循環與新聞風險判斷。';
}

function buildCompetitorSummary(quote, competitors, hints) {
  if (!competitors || !competitors.length) return '同業資料暫時不足，建議補充產業同業清單後再比較估值、成長率與獲利能力。';
  const pe = quote.pe || quote.forwardPe;
  const validPe = competitors.map(c => n(c.pe)).filter(v => v !== null);
  const avgPe = validPe.length ? validPe.reduce((a,b)=>a+b,0)/validPe.length : null;
  const validGrowth = competitors.map(c => n(c.growth)).filter(v => v !== null);
  const avgGrowth = validGrowth.length ? validGrowth.reduce((a,b)=>a+b,0)/validGrowth.length : null;
  const peText = pe && avgPe ? '本公司本益比約 ' + round(pe,1) + ' 倍，同業平均約 ' + round(avgPe,1) + ' 倍；' + (pe > avgPe ? '估值相對偏高，需要更強成長支撐。' : '估值相對不高，可再檢查成長與風險。') : '本益比同業資料不足；';
  const growthText = avgGrowth !== null ? '同業平均成長率約 ' + displayPercent(avgGrowth) + '，可用來判斷公司是否跑贏同業。' : '成長率同業資料不足。';
  return peText + growthText + ' 核心比較重點是市值規模、毛利率、淨利率、ROE、成長率與主要風險是否互相匹配。';
}


function buildChartSeries(financials, competitors, pricePoints, quote) {
  return {
    price: pricePoints,
    revenue: financials.map(x => ({ date: x.year, value: x.revenue })),
    netIncome: financials.map(x => ({ date: x.year, value: x.netIncome })),
    eps: financials.map(x => ({ date: x.year, value: x.eps })),
    grossMargin: financials.map(x => ({ date: x.year, value: fmtPctNum(x.grossMargin) })),
    cashFlow: financials.map(x => ({ date: x.year, value: x.freeCashFlow || x.cashFlow })),
    pe: quote.pe ? [{ date: '目前', value: quote.pe }] : [],
    competitorRevenue: competitors.map(x => ({ label: x.symbol, value: x.revenue || x.marketCap }))
  };
}

function buildFinancialAnalysis(quote, financials, technical) {
  const latest = financials[financials.length - 1] || {};
  const prev = financials[financials.length - 2] || {};
  const revGrowth = latest.revenue && prev.revenue ? (latest.revenue - prev.revenue) / prev.revenue : quote.revenueGrowth;
  const profitText = financials.length
    ? '淨利為 ' + fmtMoney(latest.netIncome, quote.currency) + '，毛利率約 ' + displayPercent(latest.grossMargin ?? quote.grossMargin) + '，淨利率約 ' + displayPercent(latest.netMargin ?? quote.profitMargin) + '。' + ((latest.netMargin ?? quote.profitMargin) > 0.15 ? '獲利品質偏強。' : '需觀察產品組合、成本與費用率。')
    : '年度財報資料暫時無法取得，因此無法完整判斷利潤結構；目前只能依 EPS、本益比與股價趨勢做輔助觀察。';
  const growthText = financials.length
    ? '營收成長約 ' + displayPercent(revGrowth) + '，EPS 為 ' + displayNum(latest.eps ?? quote.eps) + '。' + (revGrowth > 0 ? '若淨利與 EPS 同步成長，成長品質較佳。' : '若成長持續放緩，估值可能承壓。')
    : '營收時間序列不足；' + (technical && technical.return1y !== null ? '近一年股價報酬約 ' + displayPercent(technical.return1y) + '，可反映市場對成長預期的變化，但不能取代財報。' : '股價趨勢資料也不足，建議補充財報後再判斷。');
  const safetyText = financials.length
    ? '負債比約 ' + displayPercent(latest.debtRatio) + '，自由現金流為 ' + fmtMoney(latest.freeCashFlow, quote.currency) + '。' + (latest.freeCashFlow > 0 ? '現金流為正，財務彈性較佳。' : '需觀察是否為資本支出、營運資金或獲利下滑造成。')
    : '資產負債與現金流資料不足；' + (technical && technical.maxDrawdown !== null ? '市場風險可先看最大回撤約 ' + displayPercent(technical.maxDrawdown) + ' 與年化波動約 ' + displayPercent(technical.volatility) + '。' : '暫無足夠資料評估財務安全性。');
  return [
    { title: '獲利能力', text: profitText },
    { title: '成長能力', text: growthText },
    { title: '財務安全性', text: safetyText }
  ];
}


function displayPercent(v) { const x = n(v); return x === null ? '資料暫時無法取得' : round(x * 100, 2) + '%'; }
function displayNum(v) { const x = n(v); return x === null ? '資料暫時無法取得' : String(round(x, 2)); }

const HTML = String.raw`<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#07111f">
<link rel="manifest" href="/manifest.webmanifest">
<title>AI Stock Research Dashboard</title>
<style>
:root{--bg:#07111f;--panel:#0d1b2f;--panel2:#11213a;--card:#101e33;--line:rgba(255,255,255,.1);--text:#e8f1ff;--muted:#91a4bd;--muted2:#61758f;--brand:#8b5cf6;--brand2:#38bdf8;--good:#22c55e;--bad:#ef4444;--warn:#f59e0b;--shadow:0 24px 80px rgba(0,0,0,.35);--radius:22px}
*{box-sizing:border-box}html{scroll-behavior:smooth;width:100%;max-width:100%;overflow-x:hidden}body{margin:0;width:100%;max-width:100%;overflow-x:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans TC",Roboto,Arial,sans-serif;background:radial-gradient(circle at 15% 0,#14274b 0,#07111f 34%,#040914 100%);color:var(--text);line-height:1.55}button,input{font:inherit}.shell{width:min(1180px,100%);max-width:100vw;margin:auto;padding:14px 14px 92px;overflow-x:hidden}.hero{position:sticky;top:0;z-index:20;background:linear-gradient(180deg,rgba(7,17,31,.98),rgba(7,17,31,.86));backdrop-filter:blur(16px);border-bottom:1px solid var(--line);padding:10px 0 12px}.topbar{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.eyebrow{margin:0;color:#7dd3fc;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}.topbar h1{margin:2px 0 0;font-size:18px;letter-spacing:-.02em}.time{color:var(--muted);font-size:11px;white-space:nowrap;margin-top:4px}.search{margin-top:12px;display:grid;grid-template-columns:1fr auto;gap:8px}.search input{width:100%;border:1px solid rgba(255,255,255,.12);background:#0b1729;color:var(--text);border-radius:16px;padding:14px 14px;outline:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.02)}.search input:focus{border-color:#7dd3fc;box-shadow:0 0 0 4px rgba(56,189,248,.12)}.search button,.primary{border:0;border-radius:16px;padding:12px 16px;background:linear-gradient(135deg,var(--brand),#4f46e5);color:white;font-weight:800;box-shadow:0 12px 30px rgba(79,70,229,.35)}.quick{display:flex;gap:8px;overflow:auto;padding-top:10px}.quick button,.ghost{border:1px solid var(--line);border-radius:999px;padding:8px 11px;background:rgba(255,255,255,.05);color:var(--text);white-space:nowrap}.state{margin-top:14px;padding:16px;border:1px solid var(--line);background:rgba(16,30,51,.92);border-radius:var(--radius);display:flex;gap:14px;align-items:center}.hidden{display:none!important}.spinner{width:28px;height:28px;border-radius:50%;border:3px solid rgba(255,255,255,.16);border-top-color:#7dd3fc;animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.error{border-color:rgba(239,68,68,.45);background:rgba(127,29,29,.22)}.dashboard{display:grid;grid-template-columns:1fr;gap:14px;margin-top:14px}.card{background:linear-gradient(180deg,rgba(17,33,58,.94),rgba(12,25,44,.94));border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:16px;overflow:hidden}.overview{background:radial-gradient(circle at 100% 0,rgba(139,92,246,.28),transparent 42%),linear-gradient(180deg,rgba(17,33,58,.97),rgba(12,25,44,.97))}.companyHead{display:flex;justify-content:space-between;gap:12px}.companyHead h2{font-size:26px;margin:0 0 3px;letter-spacing:-.03em}.desc{color:var(--muted);font-size:13px;margin:6px 0 0;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.priceBig{font-size:38px;font-weight:900;letter-spacing:-.04em;margin:8px 0 0}.change.good{color:var(--good)}.change.bad{color:var(--bad)}.badge{display:inline-flex;align-items:center;border:1px solid rgba(125,211,252,.25);background:rgba(125,211,252,.09);border-radius:999px;color:#bae6fd;padding:4px 8px;font-size:11px;font-weight:800}.metrics{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-top:14px}.metric{border:1px solid var(--line);background:rgba(255,255,255,.035);border-radius:16px;padding:12px}.metric span{display:block;color:var(--muted);font-size:12px}.metric strong{display:block;font-size:17px;margin-top:4px}.section{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.section h3{margin:2px 0 0;font-size:17px}.grid2{display:grid;grid-template-columns:1fr;gap:12px}.facts{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.fact{border:1px solid var(--line);border-radius:15px;padding:10px;background:rgba(255,255,255,.03)}.fact b{display:block;color:var(--muted);font-size:12px;font-weight:600}.fact span{display:block;margin-top:5px;font-weight:750}.aiNote{border:1px solid rgba(56,189,248,.2);background:rgba(56,189,248,.06);border-radius:16px;padding:12px;color:#dbeafe}.aiNote h4{margin:0 0 6px}.aiNote p{margin:0;color:#cbd5e1}.chartGrid{display:grid;grid-template-columns:1fr;gap:12px}.chartCard{border:1px solid var(--line);background:rgba(255,255,255,.025);border-radius:18px;padding:12px;min-width:0}.chartTitle{display:flex;justify-content:space-between;align-items:center;color:var(--muted);font-size:12px;margin-bottom:8px}.chartWrap{position:relative;width:100%;height:230px;min-width:0;max-width:100%;overflow:hidden;contain:paint;isolation:isolate}.chartWrap svg{display:block;width:100%;height:100%;max-width:100%;overflow:hidden}.axis{stroke:rgba(255,255,255,.11);stroke-width:1}.line{fill:none;stroke:#22c55e;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}.area{fill:url(#grad)}.bar{fill:#60a5fa;opacity:.78}.empty{display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:var(--muted2);border:1px dashed var(--line);border-radius:14px;text-align:center;padding:16px}.analysis{display:grid;grid-template-columns:1fr;gap:10px}.analysis article{border:1px solid var(--line);border-radius:16px;padding:12px;background:rgba(255,255,255,.03)}.analysis h4{margin:0 0 5px}.analysis p{margin:0;color:var(--muted)}.tableWrap{overflow:auto;max-width:100%;border:1px solid var(--line);border-radius:16px}.tableWrap table{width:100%;min-width:760px;border-collapse:collapse}.tableWrap th,.tableWrap td{padding:10px;border-bottom:1px solid var(--line);text-align:left;font-size:13px}.tableWrap th{color:#bae6fd;background:rgba(255,255,255,.04);position:sticky;top:0}.pills{display:grid;grid-template-columns:1fr;gap:10px}.pill{border:1px solid var(--line);background:rgba(255,255,255,.035);border-radius:16px;padding:12px}.pill b{display:block;margin-bottom:4px}.pill span{color:var(--muted);font-size:13px}.scoreRing{width:78px;height:78px;border-radius:50%;background:conic-gradient(#8b5cf6 calc(var(--score)*1%),rgba(255,255,255,.1) 0);display:grid;place-items:center;flex:0 0 auto}.scoreRing div{width:58px;height:58px;border-radius:50%;background:#0c192c;display:grid;place-items:center;font-weight:900}.scoreList{display:grid;gap:10px}.scoreItem{display:grid;grid-template-columns:72px 1fr 40px;gap:10px;align-items:center}.barTrack{height:9px;background:rgba(255,255,255,.1);border-radius:999px;overflow:hidden}.barFill{height:100%;background:linear-gradient(90deg,#38bdf8,#8b5cf6);border-radius:inherit}.newsTabs{display:flex;gap:8px;overflow:auto;margin-bottom:10px}.newsTabs button{border:1px solid var(--line);border-radius:999px;background:rgba(255,255,255,.04);color:var(--text);padding:8px 10px;white-space:nowrap}.newsTabs button.active{background:rgba(139,92,246,.25);border-color:rgba(139,92,246,.5)}.newsList{display:grid;gap:10px}.news{border:1px solid var(--line);border-radius:16px;padding:12px;background:rgba(255,255,255,.03)}.news h4{margin:0 0 6px}.newsMeta{display:flex;flex-wrap:wrap;gap:7px;color:var(--muted);font-size:12px;margin-bottom:7px}.tag{border-radius:999px;padding:3px 7px;font-size:11px;font-weight:800}.tag.正面{background:rgba(34,197,94,.15);color:#86efac}.tag.負面{background:rgba(239,68,68,.15);color:#fca5a5}.tag.中性{background:rgba(148,163,184,.15);color:#cbd5e1}.riskGroups{display:grid;gap:10px}.riskGroup{border:1px solid var(--line);border-radius:16px;padding:12px;background:rgba(255,255,255,.03)}.riskGroup h4{margin:0 0 8px}.riskGroup li{margin:0 0 8px;color:var(--muted)}.report article{border:1px solid var(--line);border-radius:16px;padding:12px;background:rgba(255,255,255,.03);margin-bottom:10px}.report h4{margin:0 0 8px}.report p{white-space:pre-line;margin:0;color:#d6e3f7}.bottomNav{position:fixed;left:50%;bottom:10px;transform:translateX(-50%);width:min(540px,calc(100% - 28px));display:grid;grid-template-columns:repeat(5,1fr);gap:4px;background:rgba(8,17,32,.9);backdrop-filter:blur(16px);border:1px solid var(--line);border-radius:20px;padding:7px;z-index:50;box-shadow:var(--shadow)}.bottomNav a{text-decoration:none;color:var(--muted);text-align:center;font-size:11px;padding:7px 2px;border-radius:14px}.bottomNav a.active,.bottomNav a:focus{background:rgba(139,92,246,.22);color:white}.foot{color:var(--muted);font-size:12px;text-align:center;padding:24px 10px 0}.copyMsg{color:#86efac;font-size:12px;margin-left:8px}.sr{position:absolute;left:-9999px}.install{display:none;margin-top:10px;width:100%}.hint{margin-top:10px;color:#fcd34d;background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.22);border-radius:14px;padding:10px;font-size:12px}@media(min-width:740px){.shell{padding-left:22px;padding-right:22px}.topbar h1{font-size:24px}.dashboard{grid-template-columns:1fr 1fr}.spanFull{grid-column:1/-1}.metrics{grid-template-columns:repeat(4,1fr)}.grid2{grid-template-columns:1.2fr .8fr}.facts{grid-template-columns:repeat(3,1fr)}.chartGrid{grid-template-columns:repeat(2,1fr)}.analysis{grid-template-columns:repeat(3,1fr)}.pills{grid-template-columns:repeat(2,1fr)}}@media(min-width:1050px){.chartGrid{grid-template-columns:repeat(4,1fr)}.chartWrap{height:210px}.companyHead h2{font-size:34px}.bottomNav{display:none}}
</style>
</head>
<body>
<div class="shell">
<header class="hero">
  <div class="topbar"><div><p class="eyebrow">AI Equity Intelligence</p><h1>AI Stock Research Dashboard</h1></div><div class="time">更新時間：<span id="updatedAt">--</span></div></div>
  <form id="searchForm" class="search"><label class="sr" for="q">股票搜尋</label><input id="q" autocomplete="off" placeholder="輸入 AAPL、NVDA、2330.TW、台達電、台積電" value="台達電"><button>搜尋</button></form>
  <div class="quick"><button data-q="AAPL">AAPL</button><button data-q="NVDA">NVDA</button><button data-q="TSLA">TSLA</button><button data-q="台積電">台積電</button><button data-q="台達電">台達電</button><button data-q="鴻海">鴻海</button><button data-q="聯發科">聯發科</button></div>
  <button id="installBtn" class="primary install">安裝到手機主畫面</button>
</header>
<section id="loading" class="state hidden"><div class="spinner"></div><div><b>正在整理股票研究資料</b><br><span style="color:var(--muted)">搜尋公司、抓取股價、財務、新聞、競爭對手與 AI 分析中。</span></div></section>
<section id="error" class="state error hidden"><div style="font-size:24px">!</div><div><b>找不到符合的股票</b><br><span id="errorMsg" style="color:#fecaca">請確認股票代碼或公司名稱是否正確。</span></div></section>
<main id="app" class="dashboard hidden">
  <section id="overview" class="card overview spanFull"><div class="companyHead"><div><span id="marketBadge" class="badge">--</span><h2 id="name">--</h2><div id="symbolLine" class="eyebrow">--</div><div class="priceBig" id="price">--</div><div id="change" class="change">--</div><p id="desc" class="desc">--</p></div><div id="scoreRing" class="scoreRing" style="--score:0"><div id="scoreNum">--</div></div></div><div id="metrics" class="metrics"></div><div class="hint">免費 API Key 版本使用公開資料源；缺資料時會顯示「資料暫時無法取得」，不會用假數據冒充。</div></section>
  <section id="profile" class="card spanFull"><div class="section"><div><p class="eyebrow">Company Profile</p><h3>公司基本資料與 AI 摘要</h3></div></div><div class="grid2"><div id="facts" class="facts"></div><article class="aiNote"><h4>AI 摘要分析</h4><p id="aiSummary">--</p></article></div></section>
  <section id="charts" class="card spanFull"><div class="section"><div><p class="eyebrow">Financial Charts</p><h3>財務圖表區</h3></div></div><div id="chartGrid" class="chartGrid"></div></section>
  <section id="financials" class="card spanFull"><div class="section"><div><p class="eyebrow">Financial Data</p><h3>近 3 至 5 年財務資料整理</h3></div></div><div id="analysis" class="analysis"></div><br><div class="tableWrap"><table id="financialTable"></table></div></section>
  <section id="ai" class="card"><div class="section"><div><p class="eyebrow">AI Summary</p><h3>AI 分析摘要</h3></div></div><h4>投資亮點</h4><div id="advantages" class="pills"></div><br><h4>一句話總結</h4><div id="oneLine" class="aiNote">--</div></section>
  <section class="card"><div class="section"><div><p class="eyebrow">AI Score</p><h3>AI 綜合評分</h3></div></div><div id="scoreList" class="scoreList"></div></section>
  <section id="news" class="card spanFull"><div class="section"><div><p class="eyebrow">News Intelligence</p><h3>最新新聞摘要</h3></div></div><div id="newsTabs" class="newsTabs"></div><div id="newsList" class="newsList"></div></section>
  <section id="competitors" class="card spanFull"><div class="section"><div><p class="eyebrow">Competitor Comparison</p><h3>競爭對手比較</h3></div></div><div class="tableWrap"><table id="competitorTable"></table></div><br><article class="aiNote"><h4>AI 競爭總結</h4><p id="competitorSummary">--</p></article></section>
  <section id="risks" class="card spanFull"><div class="section"><div><p class="eyebrow">Moat & Risk</p><h3>AI 優勢與風險分析</h3></div></div><div id="riskGroups" class="riskGroups"></div></section>
  <section id="report" class="card spanFull report"><div class="section"><div><p class="eyebrow">Full Research Report</p><h3>完整股票研究報告</h3></div><button id="copyBtn" class="ghost">複製報告</button></div><div id="reportList"></div></section>
</main>
<footer class="foot">本平台提供之內容僅作為研究與資訊整理參考，不構成任何投資建議。投資有風險，請自行判斷並諮詢專業人士。</footer>
</div>
<nav class="bottomNav"><a href="#overview" class="active">總覽</a><a href="#charts">圖表</a><a href="#ai">AI</a><a href="#news">新聞</a><a href="#report">報告</a></nav>
<script>
const $=id=>document.getElementById(id);let current=null;let currentNewsCat='全部';
const unavailable='資料暫時無法取得';
function fmtNum(v,d){if(v===null||v===undefined||isNaN(Number(v)))return unavailable;return Number(v).toLocaleString('zh-TW',{maximumFractionDigits:d===undefined?2:d})}
function fmtMoney(v,c){if(v===null||v===undefined||isNaN(Number(v)))return unavailable;let n=Number(v),a=Math.abs(n),u='';if(a>=1e12){n/=1e12;u='兆'}else if(a>=1e9){n/=1e9;u='十億'}else if(a>=1e6){n/=1e6;u='百萬'}return (c?c+' ':'')+fmtNum(n,2)+u}
function fmtPct(v){if(v===null||v===undefined||isNaN(Number(v)))return unavailable;return fmtNum(Number(v)*100,2)+'%'}
function fmtPctPlain(v){if(v===null||v===undefined||isNaN(Number(v)))return unavailable;return fmtNum(Number(v),2)+'%'}
function escapeHtml(s){return String(s??'').replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]))}
function clsChange(v){return Number(v)>=0?'good':'bad'}
function pathFor(points,w,h){const vals=points.map(p=>Number(p.value)).filter(v=>!isNaN(v));if(vals.length<2)return null;const min=Math.min(...vals),max=Math.max(...vals),pad=16,span=max-min||1;let d='';let valid=points.filter(p=>p.value!==null&&p.value!==undefined&&!isNaN(Number(p.value)));valid.forEach((p,i)=>{const x=pad+(w-pad*2)*(i/(valid.length-1||1));const y=h-pad-((Number(p.value)-min)/span)*(h-pad*2);d+=(i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)+' '});return d.trim()}
function lineChart(points,unit){points=(points||[]).filter(p=>p&&p.value!==null&&p.value!==undefined&&!isNaN(Number(p.value)));if(points.length<2)return '<div class="empty">'+unavailable+'</div>';const w=640,h=230,d=pathFor(points,w,h);const vals=points.map(p=>Number(p.value));const last=vals[vals.length-1];const first=vals[0];const good=last>=first;return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none"><defs><linearGradient id="grad" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="'+(good?'#22c55e':'#ef4444')+'" stop-opacity=".28"/><stop offset="1" stop-color="'+(good?'#22c55e':'#ef4444')+'" stop-opacity="0"/></linearGradient></defs><line class="axis" x1="14" y1="40" x2="626" y2="40"/><line class="axis" x1="14" y1="115" x2="626" y2="115"/><line class="axis" x1="14" y1="190" x2="626" y2="190"/><path d="'+d+' L 626 214 L 14 214 Z" class="area"/><path d="'+d+'" class="line" style="stroke:'+(good?'#22c55e':'#ef4444')+'"/><text x="18" y="26" fill="#91a4bd" font-size="18">最新 '+fmtNum(last,2)+(unit||'')+'</text></svg>'}
function barChart(points,unit){points=(points||[]).filter(p=>p&&p.value!==null&&p.value!==undefined&&!isNaN(Number(p.value)));if(!points.length)return '<div class="empty">'+unavailable+'</div>';const w=640,h=230,pad=28;const vals=points.map(p=>Number(p.value));const max=Math.max(...vals.map(Math.abs),1);const bw=(w-pad*2)/points.length*0.62;let bars='';points.forEach((p,i)=>{const val=Number(p.value),x=pad+(w-pad*2)*(i/points.length)+bw*.3,bh=Math.max(3,Math.abs(val)/max*(h-70)),y=val>=0?h-pad-bh:h-pad;bars+='<rect class="bar" x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+bh.toFixed(1)+'" rx="5"/><text x="'+(x+bw/2).toFixed(1)+'" y="218" fill="#91a4bd" font-size="15" text-anchor="middle">'+escapeHtml(p.date||p.label||'')+'</text>'});return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none"><line class="axis" x1="14" y1="202" x2="626" y2="202"/>'+bars+'</svg>'}
function render(data){current=data;$('app').classList.remove('hidden');$('updatedAt').textContent=new Date(data.updatedAt).toLocaleString('zh-TW');$('marketBadge').textContent=(data.company.exchange||'--')+'｜'+(data.company.industry||'--');$('name').textContent=data.company.name;$('symbolLine').textContent=data.company.symbol+' ｜ '+(data.quote.currency||'');$('price').textContent=fmtMoney(data.metrics.price,data.metrics.currency).replace('百萬','M');$('change').className='change '+clsChange(data.metrics.change);$('change').textContent=(Number(data.metrics.change)>=0?'+':'')+fmtNum(data.metrics.change,2)+' / '+(Number(data.metrics.changePercent)>=0?'+':'')+fmtNum(data.metrics.changePercent,2)+'%';$('desc').textContent=data.company.description||unavailable;$('scoreRing').style.setProperty('--score',data.score.overall);$('scoreNum').textContent=data.score.overall;
$('metrics').innerHTML=metric('市值',fmtMoney(data.metrics.marketCap,data.metrics.currency))+metric('本益比',fmtNum(data.metrics.pe,2))+metric('EPS',fmtNum(data.metrics.eps,2))+metric('股價淨值比',fmtNum(data.metrics.pb,2))+metric('毛利率',fmtPct(data.metrics.grossMargin))+metric('ROE',fmtPct(data.metrics.roe))+metric('負債比',fmtPct(data.metrics.debtRatio))+metric('一年報酬',fmtPct(data.metrics.oneYearReturn))+metric('波動度',fmtPct(data.metrics.volatility))+metric('自由現金流',fmtMoney(data.metrics.freeCashFlow,data.metrics.currency));
const facts=[['公司全名',data.company.fullName],['股票代碼',data.company.symbol],['所屬交易所',data.company.exchange],['所屬產業',data.company.industry],['主要產品或服務',data.company.products],['商業模式',data.company.businessModel],['主要收入來源',data.company.revenueSources],['主要市場',data.company.mainMarkets],['重要管理層',data.company.management],['公司成立時間',data.company.founded],['總部所在地',data.company.headquarters]];$('facts').innerHTML=facts.map(f=>'<div class="fact"><b>'+escapeHtml(f[0])+'</b><span>'+escapeHtml(f[1]||unavailable)+'</span></div>').join('');$('aiSummary').textContent=data.company.aiSummary||unavailable;
const charts=[['股價走勢圖',lineChart(data.charts.price,'')],['營收趨勢圖',barChart(data.charts.revenue,'')],['淨利趨勢圖',barChart(data.charts.netIncome,'')],['EPS 趨勢圖',lineChart(data.charts.eps,'')],['毛利率變化圖',lineChart(data.charts.grossMargin,'%')],['現金流變化圖',barChart(data.charts.cashFlow,'')],['本益比變化圖',lineChart(data.charts.pe,'')],['競爭對手財務比較圖',barChart(data.charts.competitorRevenue,'')]];$('chartGrid').innerHTML=charts.map(c=>'<div class="chartCard"><div class="chartTitle"><span>'+c[0]+'</span></div><div class="chartWrap">'+c[1]+'</div></div>').join('');
$('analysis').innerHTML=(data.financialAnalysis||[]).map(a=>'<article><h4>'+escapeHtml(a.title)+'</h4><p>'+escapeHtml(a.text)+'</p></article>').join('');renderFinancialTable(data);$('advantages').innerHTML=(data.advantages||[]).map(x=>'<div class="pill"><b>'+escapeHtml(x.title)+'</b><span>'+escapeHtml(x.text)+'</span></div>').join('');$('oneLine').textContent=data.oneLineSummary||unavailable;renderScore(data);renderNews(data);renderCompetitors(data);renderRisks(data);renderReport(data)}
function metric(k,v){return '<div class="metric"><span>'+escapeHtml(k)+'</span><strong>'+escapeHtml(v||unavailable)+'</strong></div>'}
function renderFinancialTable(data){const rows=data.financials||[];const headers=['年度','營收','毛利','毛利率','營業利益','淨利','EPS','現金流','資產','負債','股東權益','ROE','ROA','負債比','自由現金流'];$('financialTable').innerHTML='<thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr><td>'+r.year+'</td><td>'+fmtMoney(r.revenue,data.metrics.currency)+'</td><td>'+fmtMoney(r.grossProfit,data.metrics.currency)+'</td><td>'+fmtPct(r.grossMargin)+'</td><td>'+fmtMoney(r.operatingIncome,data.metrics.currency)+'</td><td>'+fmtMoney(r.netIncome,data.metrics.currency)+'</td><td>'+fmtNum(r.eps,2)+'</td><td>'+fmtMoney(r.cashFlow,data.metrics.currency)+'</td><td>'+fmtMoney(r.assets,data.metrics.currency)+'</td><td>'+fmtMoney(r.liabilities,data.metrics.currency)+'</td><td>'+fmtMoney(r.equity,data.metrics.currency)+'</td><td>'+fmtPct(r.roe)+'</td><td>'+fmtPct(r.roa)+'</td><td>'+fmtPct(r.debtRatio)+'</td><td>'+fmtMoney(r.freeCashFlow,data.metrics.currency)+'</td></tr>').join('')+'</tbody>'}
function renderScore(data){$('scoreList').innerHTML=data.score.items.map(x=>'<div class="scoreItem"><b>'+escapeHtml(x.label)+'</b><div><div class="barTrack"><div class="barFill" style="width:'+x.score+'%"></div></div><small style="color:var(--muted)">'+escapeHtml(x.note)+'</small></div><b>'+x.score+'</b></div>').join('')}
function renderNews(data){const cats=['全部'].concat([...new Set((data.news||[]).map(n=>n.category))]);$('newsTabs').innerHTML=cats.map(c=>'<button class="'+(c===currentNewsCat?'active':'')+'" data-cat="'+escapeHtml(c)+'">'+escapeHtml(c)+'</button>').join('');document.querySelectorAll('#newsTabs button').forEach(b=>b.onclick=()=>{currentNewsCat=b.dataset.cat;renderNews(current)});const list=(data.news||[]).filter(n=>currentNewsCat==='全部'||n.category===currentNewsCat);$('newsList').innerHTML=list.length?list.map(n=>'<article class="news"><h4>'+escapeHtml(n.title)+'</h4><div class="newsMeta"><span>'+escapeHtml(n.date||unavailable)+'</span><span>'+escapeHtml(n.source||unavailable)+'</span><span class="tag '+escapeHtml(n.sentiment)+'">'+escapeHtml(n.sentiment)+'</span><span>'+escapeHtml(n.category||'')+'</span></div><p>'+escapeHtml(n.summary||unavailable)+'</p><p><b>可能影響：</b>'+escapeHtml(n.impact||unavailable)+'</p></article>').join(''):'<div class="empty" style="height:110px">新聞資料暫時無法取得</div>'}
function renderCompetitors(data){const h=['公司名稱','股票代碼','市值','營收','毛利率','淨利率','EPS','本益比','ROE','成長率','市場定位','核心優勢','核心風險'];$('competitorTable').innerHTML='<thead><tr>'+h.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+(data.competitors||[]).map(c=>'<tr><td>'+escapeHtml(c.name||unavailable)+'</td><td>'+escapeHtml(c.symbol||'')+'</td><td>'+fmtMoney(c.marketCap,data.metrics.currency)+'</td><td>'+fmtMoney(c.revenue,data.metrics.currency)+'</td><td>'+fmtPct(c.grossMargin)+'</td><td>'+fmtPct(c.netMargin)+'</td><td>'+fmtNum(c.eps,2)+'</td><td>'+fmtNum(c.pe,2)+'</td><td>'+fmtPct(c.roe)+'</td><td>'+fmtPct(c.growth)+'</td><td>'+escapeHtml(c.position||unavailable)+'</td><td>'+escapeHtml(c.advantage||unavailable)+'</td><td>'+escapeHtml(c.risk||unavailable)+'</td></tr>').join('')+'</tbody>';$('competitorSummary').textContent=data.competitorSummary||'同業比較資料暫時不足。'}
function renderRisks(data){const groups=[['短期風險',data.risks.short],['中期風險',data.risks.mid],['長期風險',data.risks.long]];$('riskGroups').innerHTML=groups.map(g=>'<div class="riskGroup"><h4>'+g[0]+'</h4><ul>'+g[1].map(r=>'<li><b>'+escapeHtml(r.title)+'：</b>'+escapeHtml(r.impact)+'</li>').join('')+'</ul></div>').join('')}
function renderReport(data){$('reportList').innerHTML=data.report.map(r=>'<article><h4>'+escapeHtml(r.title)+'</h4><p>'+escapeHtml(r.body)+'</p></article>').join('')}
async function load(q){$('loading').classList.remove('hidden');$('error').classList.add('hidden');$('app').classList.add('hidden');try{const res=await fetch('/api/analyze?q='+encodeURIComponent(q));const data=await res.json();if(!res.ok||!data.ok)throw new Error(data.error||'查詢失敗');currentNewsCat='全部';render(data)}catch(e){$('error').classList.remove('hidden');$('errorMsg').textContent=e.message||'找不到符合的股票，請確認股票代碼或公司名稱是否正確。'}finally{$('loading').classList.add('hidden')}}
$('searchForm').addEventListener('submit',e=>{e.preventDefault();load($('q').value)});document.querySelectorAll('.quick button').forEach(b=>b.onclick=()=>{$('q').value=b.dataset.q;load(b.dataset.q)});document.querySelectorAll('.bottomNav a').forEach(a=>a.onclick=()=>{document.querySelectorAll('.bottomNav a').forEach(x=>x.classList.remove('active'));a.classList.add('active')});$('copyBtn').onclick=()=>{if(!current)return;const text=current.report.map(r=>r.title+'\n'+r.body).join('\n\n')+'\n\n'+current.disclaimer;navigator.clipboard.writeText(text);$('copyBtn').textContent='已複製';setTimeout(()=>$('copyBtn').textContent='複製報告',1200)};let deferredPrompt=null;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredPrompt=e;$('installBtn').style.display='block'});$('installBtn').onclick=async()=>{if(deferredPrompt){deferredPrompt.prompt();deferredPrompt=null;$('installBtn').style.display='none'}};if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js').catch(()=>{})}load('台達電');
</script>
</body>
</html>`;

const MANIFEST = {
  name: 'AI Stock Research Dashboard',
  short_name: 'AI Stock',
  start_url: '/',
  display: 'standalone',
  background_color: '#07111f',
  theme_color: '#07111f',
  icons: [
    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }
  ]
};

const SW = `self.addEventListener('install',e=>self.skipWaiting());self.addEventListener('activate',e=>self.clients.claim());self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.pathname.startsWith('/api/'))return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)));});`;
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#07111f"/><path d="M92 348h328" stroke="#38bdf8" stroke-width="24" stroke-linecap="round" opacity=".55"/><path d="M112 332l70-86 68 42 72-116 78 38" fill="none" stroke="#22c55e" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/><circle cx="256" cy="256" r="196" fill="none" stroke="#8b5cf6" stroke-width="18" opacity=".28"/></svg>`;

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, HTML, 'text/html; charset=utf-8');
    if (url.pathname === '/manifest.webmanifest') return send(res, 200, JSON.stringify(MANIFEST), 'application/manifest+json; charset=utf-8');
    if (url.pathname === '/sw.js') return send(res, 200, SW, 'application/javascript; charset=utf-8');
    if (url.pathname === '/icon.svg') return send(res, 200, ICON, 'image/svg+xml; charset=utf-8');
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, time: new Date().toISOString(), node: process.version });
    if (url.pathname === '/api/analyze') {
      const q = url.searchParams.get('q') || '';
      const key = 'analyze:' + q.trim().toLowerCase();
      const hit = cacheGet(key);
      if (hit) return send(res, 200, hit);
      const data = await analyze(q);
      return send(res, 200, cacheSet(key, data));
    }
    return send(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    return send(res, 500, { ok: false, error: err.message || '系統暫時無法取得資料' });
  }
}

const server = http.createServer((req, res) => { handle(req, res); });

if (require.main === module) {
  server.listen(PORT, () => console.log('AI Stock Dashboard running on :' + PORT));
}

module.exports = (req, res) => handle(req, res);
module.exports.server = server;
