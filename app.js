/* ==========================================================
   ژوفل — مدیریت خرید، بهای تمام‌شده و قیمت‌گذاری سفارش
   ========================================================== */
(function () {
  'use strict';

  const { unitWord, priceFor, stemsOf, calculateTotals } = window.JufelPricing;
  const market = window.JufelMarket;
  const previewFeed = window.JUFEL_PREVIEW_FEED;
  const marketInterval = 5 * 60 * 1000;
  const appVersion = 19;
  const jufelSheet = 'https://script.google.com/macros/s/AKfycbypmdcEXmV7-K6zcQQZ-QjeNreQdXeoDbLGVN6DIH0rhBKgdNKSeNiDIv2uKJi6Lodq/exec';
  const previousJufelSheet = 'https://script.google.com/macros/s/AKfycbwIf0VFshsdYHCE4WXPoEVgQ17ToFepSSLDjbVWhKNEK8pgCbE/exec';
  const accountingRelay = 'https://accounting-relay-production.up.railway.app/accounting';

  // ---------- ذخیره‌سازی محلی ----------
  const KEY = previewFeed ? 'golbook-preview.' : 'golbook.';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(KEY + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    remove(k) { try { localStorage.removeItem(KEY + k); } catch { /* Storage is unavailable. */ } },
    set(k, v) {
      try { localStorage.setItem(KEY + k, JSON.stringify(v)); return true; }
      catch { toast('حافظه‌ی برنامه پر شده؛ چند عکس گل را حذف کن'); return false; }
    },
  };
  const settings = Object.assign({ scriptUrl: '', token: '', markup: 50, round: 10000, shopName: 'ژوفل' }, store.get('settings', {}));
  let orders = store.get('orders', []);
  let prices = store.get('prices', {});   // id -> { p, d }
  let photos = store.get('photos', {});   // id -> dataURL
  let custom = store.get('custom', []);   // گل‌های افزوده
  const ui = Object.assign({ installHint: true }, store.get('ui', {}));
  const hiddenOrders = new Set(store.get('hidden-orders', []));
  const removedDrafts = store.get('removed-drafts', {});
  const pendingPrices = new Map(store.get('pending-prices', []).map((row) => [row.id, row]));
  let messageTemplate = store.get('customer-message-template', '');
  const saveOrders = () => store.set('orders', orders);
  const isExpense = (order) => order.status === 'expense';
  const isFinalOrder = (order) => order.status === 'final' || isExpense(order);
  const pendingOrders = () => orders.filter((order) => isFinalOrder(order) && !order.synced);
  const savePrices = () => store.set('prices', prices);

  // ---------- ابزار ----------
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toEn = (s) => String(s ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const num = (s) => { const n = Number(toEn(s).replace(/[^\d]/g, '')); return Number.isFinite(n) ? n : 0; };
  const fa = (n) => Math.round(n || 0).toLocaleString('fa-IR');
  const faD = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const jDate = (d, opt) => new Date(d).toLocaleDateString('fa-IR-u-ca-persian',
    { timeZone: 'Asia/Tehran', ...(opt || { day: 'numeric', month: 'long' }) });
  const jMonthKey = (d) => new Date(d).toLocaleDateString('en-US-u-ca-persian',
    { timeZone: 'Asia/Tehran', year: 'numeric', month: 'numeric' });
  function ago(iso) {
    if (!iso) return '';
    const days = Math.round((new Date(todayISO()) - new Date(iso.slice(0, 10))) / 864e5);
    if (days <= 0) return 'امروز';
    if (days === 1) return 'دیروز';
    if (days < 30) return faD(days) + ' روز پیش';
    return jDate(iso);
  }

  // ---------- آیکن‌ها ----------
  const I = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
  const ic = {
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    minus: I('<path d="M5 12h14"/>'),
    back: I('<path d="M9 5l7 7-7 7"/>'),
    close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
    gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    search: I('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
    list: I('<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>'),
    tag: I('<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'),
    trash: I('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'),
    copy: I('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>'),
    cloud: I('<path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 12.5 3.5 3.5 0 0 0 6 19z"/><path d="M12 12v6M9 15l3-3 3 3"/>'),
    edit: I('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/>'),
    share: I('<path d="M12 3v13M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
  };
  const packArt = {
    box: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M10 26h44v28H10z"/><path d="M6 18h52v8H6z"/><path d="M32 18v36"/><path d="M32 18c-6-10-16-8-13-2 2 3 8 3 13 2zM32 18c6-10 16-8 13-2-2 3-8 3-13 2z"/></svg>',
    vase: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M24 8h16M26 8v8c0 4-8 8-8 20 0 10 6 20 14 20s14-10 14-20c0-12-8-16-8-20V8"/><path d="M20 34h24"/></svg>',
    paper: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M8 14l24 44 24-44c-8 4-16 6-24 6S16 18 8 14z"/><path d="M32 20l-6 38M32 20l6 38"/><path d="M26 44h12"/></svg>',
    basket: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M14 28c0-12 8-20 18-20s18 8 18 20"/><path d="M6 28h52l-6 26H12z"/><path d="M20 28l3 26M32 28v26M44 28l-3 26M9 40h46"/></svg>',
  };
  const PACKS = [['box', 'باکس'], ['vase', 'گلدان'], ['paper', 'کاغذ و کرافت'], ['basket', 'سبد']];
  const SUPPLIES = ['اسفنج گل (فوم)', 'ربان', 'کارت پیام', 'سلفون و تور', 'سیم و چسب', 'اسپری و رنگ', 'پیک', 'دستمزد'];
  const MAX_MARKUP = 500;
  const SWATCH = ['#E0607E', '#F4B4C4', '#F58A3A', '#F7D34B', '#8FB3E8', '#9B6BD1', '#FFFFFF', '#6E9A5C'];

  // ---------- گل‌ها ----------
  const allFlowers = () => FLOWERS.concat(custom.map((c) => ({ ...c, cat: 'mine', mine: true })));
  const byId = (id) => allFlowers().find((f) => f.id === id);
  const tintOf = (f) => {
    const col = f.mine ? f.color : f.c[0];
    if (window.isLightColor(col)) return 'color-mix(in srgb, #9CBF86 22%, var(--surface))';
    return `color-mix(in srgb, ${col} 17%, var(--surface))`;
  };
  function art(f) {
    if (!f) return '';
    if (photos[f.id]) return `<img src="${photos[f.id]}" alt="">`;
    return f.mine ? window.customSVG(f.color) : window.flowerSVG(f);
  }
  const priceOf = (id) => prices[id] || null;
  let marketFeed = previewFeed || store.get('market-feed', null);
  function discardExpiredMarketFeed() {
    if (previewFeed || !market.expired(marketFeed)) return;
    store.remove('market-feed');
    marketFeed = null;
  }
  discardExpiredMarketFeed();
  if (!market.valid(marketFeed)) marketFeed = null;
  let marketOrderPrices = market.orderPrices(marketFeed, !!previewFeed);
  const orderPriceOf = (id) => priceOf(id) || marketOrderPrices[id] || null;
  let marketRequest = null;
  let lastMarketCheck = 0;
  let marketFetchFailed = false;
  const qtyLabel = (x) => (x.per === 'bunch' ? `${faD(x.qty)} بسته ${faD(x.size)}تایی` : `${faD(x.qty)} شاخه`);
  function rememberPrice(id, p, per = 'stem', size) {
    if (!p) return;
    prices[id] = { p, d: new Date().toISOString(), per, ...(per === 'bunch' ? { size } : {}) };
    savePrices();
  }

  // ---------- پیام ----------
  let toastT;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ==========================================================
  //  صفحه‌های اصلی
  // ==========================================================
  let tab = previewFeed ? 'prices' : 'orders';
  let priceMode = 'market';
  let priceQuery = '';
  let marketQuery = '';
  const dirtyPrices = {};
  let pendingAppUpdate = false;
  let reloadingApp = false;
  let sheetRequests = 0;

  function render() {
    const app = $('#app');
    if (tab === 'orders') app.innerHTML = viewOrders();
    else if (tab === 'prices') app.innerHTML = priceMode === 'market' ? viewMarket() : viewPrices();
    else app.innerHTML = viewSettings();
    document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
    if (tab === 'prices' && priceMode === 'manual') bindPriceInputs();
    if (tab === 'prices' && priceMode === 'market') {
      $('#market-q').addEventListener('input', (e) => {
        marketQuery = e.target.value;
        $('#market-list').innerHTML = marketRows();
      });
    }
    if (tab === 'settings') bindSettings();
    if (pendingAppUpdate) setTimeout(applyAppUpdate, 0);
  }

  function bunch(o) {
    const ids = o.flowers.slice(0, 3).map((x) => x.fid);
    if (!ids.length) return '<div class="bunch"></div>';
    return `<div class="bunch">${ids.map((id) => { const f = byId(id); return `<span style="--tint:${f ? tintOf(f) : 'var(--surface-2)'};background:var(--tint)">${art(f)}</span>`; }).join('')}</div>`;
  }

  function viewOrders() {
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    const mk = jMonthKey(new Date());
    const month = orders.filter((o) => isFinalOrder(o) && jMonthKey(o.createdAt) === mk);
    const expenses = month.filter(isExpense);
    const mExpense = expenses.reduce((s, o) => s + o.cost, 0);
    const mProfit = month.reduce((s, o) => s + o.profit, 0);
    const list = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    let h = `<header class="head"><div><h1>سفارش‌ها</h1><div class="sub">${jDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</div></div>
      <button class="icon-btn" data-a="go-settings" aria-label="تنظیمات">${ic.gear}</button></header>`;

    if (isIOS && !standalone && ui.installHint) {
      h += `<div class="hint"><div>برای نصب روی آیفون: در Safari دکمه‌ی <b>Share</b> را بزن و <b>Add to Home Screen</b> را انتخاب کن.</div><button class="x" data-a="hide-hint" aria-label="بستن">×</button></div>`;
    }
    if (!settings.scriptUrl) {
      h += `<div class="hint"><div>برای دیدن سفارش‌ها و پیش‌سفارش‌ها روی این گوشی، یک‌بار به ژوفل وصل شو. <button class="link" data-a="go-settings">اتصال به گوگل شیت</button></div></div>`;
    }
    if (!list.length) {
      const f = byId('peony');
      return h + `<div class="empty"><div class="art">${art(f)}</div><h2>هنوز سفارشی ثبت نشده</h2>
        <p>اسم مشتری را بنویس، گل‌ها را انتخاب کن و قیمت نهایی را در چند ثانیه بگیر.</p>
        <button class="btn" data-a="new">${ic.plus} ثبت اولین سفارش</button></div>`;
    }
    if (month.length) {
      h += `<div class="month"><span>${faD(month.length - expenses.length)} سفارش در ${jDate(new Date(), { month: 'long' })}</span>
        <span>سود خالص <b class="num">${fa(mProfit)}</b> تومان</span>
        ${expenses.length ? `<small>هزینه ژوفل <b class="num">${fa(mExpense)}</b> تومان</small>` : ''}</div>`;
    }
    h += '<div class="list">' + list.map((o) => {
      const stems = o.flowers.reduce((s, x) => s + stemsOf(x), 0);
      return `<button class="order" data-a="open-order" data-id="${esc(o.id)}">${bunch(o)}
        <div style="min-width:0"><div class="who">${esc(o.expense?.topic || o.customer)}</div><div class="meta">${jDate(o.createdAt)}${o.expense ? '' : `، ${faD(stems)} شاخه`}</div></div>
        <div class="money"><div class="price num">${fa(isExpense(o) ? o.cost : o.price)}</div><div class="profit">${isFinalOrder(o)
          ? `<i class="dot ${o.synced ? '' : 'pending'}" title="${o.synced ? 'در گوگل شیت ذخیره شده' : 'در انتظار ارسال'}"></i><span>${isExpense(o) ? 'هزینه ژوفل' : `سود <span class="num">${fa(o.profit)}</span>`}</span>`
          : `<span>${o.cloudSynced ? 'پیش‌سفارش آنلاین' : o.status === 'draft' ? 'پیش‌نویس' : 'نیاز به نهایی‌کردن'}</span>`}</div></div>
      </button>`;
    }).join('') + '</div>';
    return h;
  }

  function priceHeader(subtitle, action = '') {
    return `<header class="head"><div><h1>قیمت روز</h1><div class="sub">${subtitle}</div></div>${action}</header>
      <div class="seg price-modes" role="group" aria-label="منبع قیمت">
        <button data-a="price-mode" data-mode="market" aria-pressed="${priceMode === 'market'}">بازار انگور</button>
        <button data-a="price-mode" data-mode="manual" aria-pressed="${priceMode === 'manual'}">قیمت‌های ثبت‌شده</button>
      </div>`;
  }

  function marketStatus() {
    if (previewFeed) return 'پیش‌نمایش با نرخ‌های منتشرشده';
    if (!marketFeed) return marketRequest ? 'در حال دریافت قیمت‌ها…' : 'دریافت قیمت‌ها در دسترس نیست';
    if (marketFetchFailed || marketFeed.status === 'unavailable') return 'دریافت تازه ناموفق بود. آخرین نرخ موجود نمایش داده می‌شود.';
    if (marketFeed.status === 'snapshot') return 'آخرین نرخ موجود تا برقراری اتصال خودکار';
    if (marketFeed.publishedDay !== market.day(new Date())) return 'تاریخ آخرین نرخ با امروز فرق دارد';
    return 'نرخ منتشرشدهٔ امروز';
  }

  function marketMeta() {
    return `<p>${esc(marketStatus())}</p>${marketFeed ? `<small>به‌روزرسانی انگور · ${esc(faD(marketFeed.published))}</small>` : ''}`;
  }

  function viewMarket() {
    return priceHeader('نرخ عمده‌فروشی بازار گل تهران') +
      `<section class="market-banner">
        <div id="market-status" aria-live="polite">${marketMeta()}</div>
        <div class="market-actions"><a class="link" href="${market.url}" target="_blank" rel="noopener noreferrer">صفحهٔ انگور</a>
        ${previewFeed ? '' : '<button class="link" data-a="refresh-market">بررسی تازه</button>'}</div>
      </section>
      <div class="search">${ic.search}<input class="input" type="search" id="market-q" value="${esc(marketQuery)}" placeholder="جستجوی نام گل" aria-label="جستجوی نام گل" autocomplete="off"></div>
      <div class="market-list" id="market-list">${marketRows()}</div>`;
  }

  function marketRows() {
    if (!marketFeed) return '';
    const query = market.normalize(marketQuery);
    const list = marketFeed.rows.filter(row => market.normalize(row.name).includes(query));
    if (!list.length) return '<div class="none-found">گلی با این نام پیدا نشد.</div>';
    return list.map(row => `<article class="market-card">
      <div class="market-name"><h2>${esc(row.name)}</h2><span>${esc(faD(row.unit))}</span></div>
      <div class="market-quotes">${row.quotes.map(quote => `<div class="market-quote">
        <span>${esc(quote.grade)}${quote.detail ? ' · ' + esc(quote.detail) : ''}</span>
        <span class="market-amount"><strong class="num">${fa(quote.amount)}</strong> تومان</span>
      </div>`).join('')}</div>
    </article>`).join('');
  }

  function updateMarketView() {
    if (tab !== 'prices' || priceMode !== 'market') return;
    $('#market-status').innerHTML = marketMeta();
    $('#market-list').innerHTML = marketRows();
  }

  function refreshMarket(force = false) {
    if (previewFeed || marketRequest || (!force && Date.now() - lastMarketCheck < marketInterval)) return;
    lastMarketCheck = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    marketRequest = fetch(window.JUFEL_MARKET_URL || 'market-prices.json', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('market-response');
        const feed = await response.json();
        if (feed?.status === 'expired' && Array.isArray(feed.rows) && feed.rows.length === 0) {
          discardExpiredMarketFeed();
          return;
        }
        if (!market.valid(feed)) throw new Error('market-format');
        if (market.expired(feed)) throw new Error('market-expired');
        marketFeed = feed;
        marketFetchFailed = false;
        store.set('market-feed', marketFeed);
      })
      .catch(() => { marketFetchFailed = true; })
      .finally(() => {
        clearTimeout(timeout);
        marketRequest = null;
        discardExpiredMarketFeed();
        marketOrderPrices = market.orderPrices(marketFeed, false);
        updateMarketView();
        if (draft && step === 1) refreshGrid();
      });
    updateMarketView();
  }

  function viewPrices() {
    const q = priceQuery.trim();
    const fl = allFlowers().filter((f) => !q || f.name.includes(q));
    const action = settings.scriptUrl ? `<button class="icon-btn" data-a="pull-prices" aria-label="دریافت قیمت‌ها از گوگل شیت">${ic.cloud}</button>` : '';
    let h = priceHeader('قیمت‌های خریدی که خودت ثبت کردی', action) +
      `<div class="search">${ic.search}<input class="input" id="pq" type="search" placeholder="جستجوی گل" value="${esc(q)}" autocomplete="off"></div>
      <div class="price-list">`;
    h += fl.map((f) => {
      const p = priceOf(f.id);
      const val = dirtyPrices[f.id] ?? (p ? p.p : '');
      const when = p ? ago(p.d) : 'بدون قیمت';
      return `<div class="price-row"><div class="art" style="--tint:${tintOf(f)}">${art(f)}</div>
        <div><div class="nm">${esc(f.name)}</div><div class="dt ${when === 'امروز' ? 'today' : ''}">${when}${p && p.per === 'bunch' ? '، هر بسته ' + faD(p.size) + 'تایی' : ''}</div></div>
        <label class="money-in sm"><span class="sr">قیمت ${esc(f.name)}</span><input class="input num" inputmode="numeric" data-price="${f.id}" value="${val ? fa(val) : ''}" placeholder="—"></label></div>`;
    }).join('');
    h += `</div><div class="sticky-save" id="savePricesWrap" ${Object.keys(dirtyPrices).length ? '' : 'hidden'}><button class="btn" data-a="save-prices">ذخیره‌ی قیمت‌های امروز</button></div>`;
    return h;
  }

  function bindPriceInputs() {
    const pq = $('#pq');
    pq.addEventListener('input', () => {
      priceQuery = pq.value;
      render();
      $('#pq').focus();
    });
    document.querySelectorAll('[data-price]').forEach((inp) => bindMoney(inp, (v) => {
      dirtyPrices[inp.dataset.price] = v;
      $('#savePricesWrap').hidden = false;
    }));
  }

  function viewSettings() {
    const pending = pendingOrders().length;
    return `<header class="head"><div><h1>تنظیمات</h1></div><button class="icon-btn" data-a="go-orders" aria-label="بازگشت">${ic.back}</button></header>
    <section class="card"><h2>قیمت‌گذاری</h2><p>درصد سود پیش‌فرض روی بهای تمام‌شده؛ برای هر سفارش جداگانه هم قابل تغییر است.</p>
      <label class="field"><span>درصد سود</span><input class="input num" id="s-markup" inputmode="numeric" value="${faD(settings.markup)}"></label>
      <div class="field"><span>گرد کردن قیمت نهایی (رو به بالا)</span><div class="seg" id="s-round">
        ${[[0, 'بدون'], [1000, '۱ هزار'], [10000, '۱۰ هزار'], [50000, '۵۰ هزار']].map(([v, l]) => `<button data-v="${v}" aria-pressed="${Number(settings.round) === v}">${l}</button>`).join('')}
      </div></div>
      <label class="field" style="margin:0"><span>نام فروشگاه</span><input class="input" id="s-shop" value="${esc(settings.shopName)}" placeholder="اختیاری"></label>
    </section>
    <section class="card"><h2>متن پیام مشتری</h2>
      <p>${isCompleteMessageTemplate(messageTemplate) ? 'قالب کامل پیام روی همین دستگاه ذخیره شده است.' : 'فایل متن کامل ژوفل را یک‌بار وارد کن.'}</p>
      <input id="s-message-template" type="file" accept=".txt,text/plain" hidden>
      <button class="btn ghost block" data-a="import-message-template">بارگذاری فایل متن</button>
    </section>
    <section class="card"><h2>گوگل شیت</h2><p>کد اتصال را از منوی «ژوفل» در شیت بردار و اینجا وارد کن. <span>نسخهٔ اپ ${faD(appVersion)}</span></p>
      <label class="field"><span>کد اتصال</span><textarea class="input" id="s-accounting-code" dir="ltr" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea></label>
      <button class="btn ghost block" data-a="pair-accounting">اتصال و انتقال سفارش‌ها</button>
      <button class="link" data-a="pair-accounting-ios">مسیر جایگزین آیفون</button>
      <button class="link" data-a="sync-workspace" ${settings.sharedOrders ? '' : 'hidden'}>به‌روزرسانی سفارش‌ها و قیمت‌ها</button>
      <div class="status" id="s-live" role="status">${liveWorkspaceReady ? 'همگام‌سازی زنده فعال است.' : ''}</div>
      <div class="status" id="s-status" role="status">${settings.scriptUrl ? 'آدرس اتصال روی این دستگاه ذخیره شده است.' : ''}</div>
      <a class="link" id="s-connection-check" target="_blank" rel="noopener noreferrer" hidden>آزمایش باز شدن وب‌اپ گوگل</a>
      <details class="accounting-advanced"><summary>اتصال دستی</summary>
      <label class="field"><span>آدرس Web App</span><input class="input" id="s-url" dir="ltr" value="${esc(settings.scriptUrl)}" placeholder="https://script.google.com/macros/s/.../exec" autocapitalize="off" autocorrect="off"></label>
      <label class="field"><span>رمز اتصال</span><input class="input" type="password" id="s-token" dir="ltr" value="${esc(settings.token)}" autocapitalize="off" autocorrect="off"></label>
      <button class="btn ghost block" data-a="test-conn">بررسی اتصال</button>
      </details>
    </section>
    <section class="card"><h2>پشتیبان</h2><p>${faD(pending)} سفارش نهایی در انتظار ارسال به گوگل شیت است.</p>
      <div class="foot-actions">
        <button class="btn ghost block" data-a="sync-all">${ic.cloud} ارسال سفارش‌های مانده</button>
        <button class="btn ghost block" data-a="sync-accounting">${ic.cloud} انتقال سفارش‌های نهایی و قیمت‌ها</button>
      </div>
      <div class="status" id="s-transfer" role="status"></div>
    </section>`;
  }

  function bindSettings() {
    const upd = () => {
      settings.markup = Math.min(MAX_MARKUP, num($('#s-markup').value)) || 0;
      settings.shopName = $('#s-shop').value.trim();
      store.set('settings', settings);
    };
    ['#s-markup', '#s-shop'].forEach((s) => $(s).addEventListener('change', upd));
    $('#s-round').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      settings.round = Number(b.dataset.v); store.set('settings', settings);
      $('#s-round').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    });
    $('#s-message-template').addEventListener('change', async (e) => {
      if (await importMessageTemplate(e.target)) render();
    });
  }

  // ---------- ورودی مبلغ با جداکننده‌ی هزارگان ----------
  function bindMoney(inp, onChange, allowZero = false) {
    inp.addEventListener('input', () => {
      const v = num(inp.value);
      const empty = !/\d/.test(toEn(inp.value));
      inp.value = v || (allowZero && !empty) ? fa(v) : '';
      onChange(allowZero && empty ? null : v);
    });
    inp.addEventListener('focus', () => setTimeout(() => {
      if (inp.selectionStart === inp.selectionEnd) inp.setSelectionRange(inp.value.length, inp.value.length);
    }, 0));
  }

  // ==========================================================
  //  ویزارد سفارش
  // ==========================================================
  const STEPS = ['مشتری', 'گل‌ها', 'بسته‌بندی', 'ملزومات', 'قیمت'];
  let draft = null, step = 0, cat = 'all', query = '';

  function newDraft() {
    return { id: uid(), customer: '', phone: '', due: '', note: '', flowers: [], packs: [], supplies: [], markup: settings.markup, createdAt: new Date().toISOString(), synced: false };
  }
  const totals = (order = draft) => calculateTotals(order, settings.round);
  const savedTotals = (order) => {
    const result = calculateTotals(order, settings.round, order.price);
    return order.legacyTotals ? { ...result, ...order.legacyTotals } : result;
  };

  function openWizard(order) {
    draft = order ? JSON.parse(JSON.stringify(order)) : newDraft();
    if (!Number.isFinite(draft.markup)) draft.markup = settings.markup;
    step = order ? 4 : 0; cat = 'all'; query = '';
    renderWizard();
    $('#wiz').classList.add('open');
    if (!order) setTimeout(() => $('#w-name')?.focus(), 380);
  }
  function closeWizard() {
    $('#wiz').classList.remove('open');
    draft = null;
    render();
  }

  function renderWizard() {
    const w = $('#wiz');
    const title = step === 0 ? (draft.customer ? esc(draft.customer) : 'سفارش تازه') : esc(draft.customer);
    const fillW = (step / (STEPS.length - 1)) * 80;
    w.innerHTML = `<div class="wiz-top"><div class="wiz-bar">
        <button class="icon-btn" data-a="wiz-back" aria-label="${step ? 'مرحله‌ی قبل' : 'بستن'}">${step ? ic.back : ic.close}</button>
        <div class="title">${title}</div>
        <button class="icon-btn" data-a="wiz-close" aria-label="بستن" ${step ? '' : 'style="visibility:hidden"'}>${ic.close}</button></div>
      <nav class="stem" aria-label="مراحل سفارش"><span class="fill" style="width:${fillW}%"></span>
        ${STEPS.map((s, i) => `<button class="bud ${i < step ? 'done' : i === step ? 'now' : ''}" data-a="goto" data-step="${i}" ${i > maxStep() ? 'disabled' : ''} aria-current="${i === step ? 'step' : 'false'}"><i></i>${s}</button>`).join('')}
      </nav></div>
      <div class="wiz-body" id="wbody"><div class="wiz-in">${[stepCustomer, stepFlowers, stepPacks, stepSupplies, stepPrice][step]()}</div></div>
      <div class="wiz-foot"><div class="wiz-foot-in" id="wfoot">${footer()}</div></div>`;
    $('#wbody').scrollTop = 0;
    bindStep();
  }
  const maxStep = () => (draft.customer.trim() ? 4 : 0);

  function footer() {
    const t = totals();
    if (step === 0) return `<button class="btn block" data-a="next" ${draft.customer.trim() ? '' : 'disabled'} id="w-next">انتخاب گل‌ها</button>`;
    if (step === 4) return `<div class="foot-actions">
      <div class="pricing-result" aria-live="polite">
        <div id="p-sale-result" ${draft.expense ? 'hidden' : ''}><small>قیمت فروش (تومان)</small><b class="num" id="p-price">${fa(t.price)}</b></div>
        <div id="p-profit-result" ${draft.expense ? 'hidden' : ''}><small>سود خالص (تومان)</small><b class="num" id="p-profit">${fa(t.profit)}</b></div>
        <small class="profit-margin" id="p-margin-result" ${draft.expense ? 'hidden' : ''}>حاشیه سود از فروش <span class="num" id="p-margin">${percent(t.margin)}</span></small>
        <div class="expense-result" id="p-expense-result" ${draft.expense ? '' : 'hidden'}><small>هزینه ژوفل (تومان)</small><b class="num" id="p-expense-total">${fa(t.expense)}</b></div>
      </div>
      <div class="order-save-actions">
        <button class="btn ghost" data-a="save-quote">ذخیره پیش‌نویس</button>
        <button class="btn" data-a="finalize-order">${draft.expense ? 'ثبت هزینه' : 'ثبت نهایی سفارش'}</button>
      </div></div>`;
    const label = { 1: 'بسته‌بندی', 2: 'ملزومات', 3: 'قیمت‌گذاری' }[step];
    const small = step === 1
      ? (t.stems ? `${faD(draft.flowers.length)} نوع گل، ${faD(t.stems)} شاخه` : 'هنوز گلی انتخاب نشده')
      : 'بهای تمام‌شده تا اینجا';
    return `<div class="sum"><small>${small}</small><b class="num">${fa(t.directCost)}</b> <small style="display:inline">تومان</small></div>
      <button class="btn ${step === 3 ? '' : 'dark'}" data-a="next">${step === 3 ? ic.tag : ''}${label}</button>`;
  }
  const refreshFoot = () => { $('#wfoot').innerHTML = footer(); };

  // --- مرحله ۱: مشتری
  function stepCustomer() {
    return `<h2 class="step-title">سفارش برای چه کسی است؟</h2>
      <p class="step-sub">اسم سفارش‌دهنده، نام پروژه در گوگل شیت هم می‌شود.</p>
      <label class="field"><span>اسم سفارش‌دهنده یا موضوع هزینه</span><input class="input big" id="w-name" value="${esc(draft.customer)}" placeholder="مثلاً سارا محمدی یا خرید گلدان" autocomplete="off" enterkeyhint="next"></label>
      <label class="field"><span>شماره تماس (اختیاری)</span><input class="input num" id="w-phone" inputmode="tel" dir="ltr" style="text-align:right" value="${esc(draft.phone)}" placeholder="۰۹۱۲..."></label>
      <label class="field"><span>زمان تحویل (اختیاری)</span><input class="input" id="w-due" value="${esc(draft.due)}" placeholder="مثلاً پنجشنبه ساعت ۶ عصر"></label>
      <label class="field"><span>یادداشت (اختیاری)</span><textarea class="input" id="w-note" placeholder="رنگ‌بندی، متن کارت، آدرس…">${esc(draft.note)}</textarea></label>`;
  }

  // --- مرحله ۲: گل‌ها
  function stepFlowers() {
    return `<h2 class="step-title">گل‌ها را انتخاب کن</h2>
      <p class="step-sub">روی هر گل بزن و تعداد را به شاخه یا بسته وارد کن؛ قیمت از آخرین قیمت ثبت‌شده پر می‌شود.</p>
      <div class="search">${ic.search}<input class="input" id="w-q" type="search" placeholder="جستجو: رز، لیلیوم، داوودی…" value="${esc(query)}" autocomplete="off"></div>
      <div class="chips" role="group" aria-label="دسته‌ها">${FLOWER_CATS.filter(([k]) => k !== 'mine' || custom.length).map(([k, l]) => `<button class="chip" data-a="cat" data-cat="${k}" aria-pressed="${cat === k}">${l}</button>`).join('')}</div>
      <div class="grid" id="w-grid">${gridHTML()}</div>`;
  }
  function gridHTML() {
    const q = query.trim();
    let list = allFlowers().filter((f) => (cat === 'all' || f.cat === cat) && (!q || f.name.includes(q)));
    // گل‌های انتخاب‌شده اول نمایش داده می‌شوند
    const chosen = new Set(draft.flowers.map((x) => x.fid));
    list = list.filter((f) => chosen.has(f.id)).concat(list.filter((f) => !chosen.has(f.id)));
    let h = list.map(tileHTML).join('');
    if (!list.length) h += `<div class="none-found">گلی با این اسم پیدا نشد. می‌توانی خودت اضافه‌اش کنی.</div>`;
    h += `<button class="fl add" data-a="add-flower"><div class="art">${ic.plus}</div><div class="name">گل دیگر</div></button>`;
    return h;
  }
  function tileHTML(f) {
    const sel = draft.flowers.find((x) => x.fid === f.id);
    const p = orderPriceOf(f.id);
    return `<button class="fl ${sel ? 'on' : ''}" data-a="pick" data-id="${f.id}">
      <div class="art" style="--tint:${tintOf(f)}">${art(f)}</div>
      ${sel ? `<span class="badge num">${faD(sel.qty)}</span>` : ''}
      <div class="name">${esc(f.name)}</div>
      <div class="pp ${p ? '' : 'none'} num">${p ? fa(p.p) + (p.per === 'bunch' ? ' / بسته' : '') + (p.market ? ' · انگور' : '') : 'بدون قیمت'}</div></button>`;
  }
  const refreshGrid = () => { const g = $('#w-grid'); if (g) g.innerHTML = gridHTML(); };

  // --- مرحله ۳: بسته‌بندی
  function stepPacks() {
    return `<h2 class="step-title">بسته‌بندی</h2>
      <p class="step-sub">نوع ظرف را انتخاب کن و قیمت خریدش را بنویس. اگر لازم نیست، از این مرحله رد شو.</p>
      <div class="packs">${PACKS.map(([k, l]) => `<button class="pack" data-a="pack" data-k="${k}" aria-pressed="${draft.packs.some((p) => p.type === k)}">${packArt[k]}${l}</button>`).join('')}</div>
      <div class="rows" id="pack-rows">${draft.packs.map(packRow).join('')}</div>
      ${draft.packs.length ? '' : '<div class="skip-note">بدون ظرف هم می‌توانی ادامه بدهی.</div>'}`;
  }
  function packRow(p, i) {
    const l = PACKS.find(([k]) => k === p.type)[1];
    return `<div class="row" data-i="${i}"><div class="rt">${l}</div>
      <button class="rm" data-a="rm-pack" data-i="${i}" aria-label="حذف ${l}">${ic.close}</button>
      <input class="input full" data-f="label" value="${esc(p.label)}" placeholder="توضیح، مثلاً باکس کلاهی مشکی">
      <div class="two"><div class="mini-step"><button data-a="pq" data-d="1" aria-label="بیشتر">+</button><input class="num" inputmode="numeric" data-f="qty" value="${faD(p.qty)}" aria-label="تعداد"><button data-a="pq" data-d="-1" aria-label="کمتر">−</button></div>
      <label class="money-in sm"><span class="sr">قیمت خرید</span><input class="input num" inputmode="numeric" data-f="unit" value="${p.unit ? fa(p.unit) : ''}" placeholder="قیمت خرید"></label></div></div>`;
  }

  // --- مرحله ۴: ملزومات
  function stepSupplies() {
    return `<h2 class="step-title">ملزومات و هزینه‌های سفارش</h2>
      <p class="step-sub">هر چیزی که برای این سفارش خرج کردی؛ مبلغ کل هر مورد را بنویس.</p>
      <div class="sup-chips">${SUPPLIES.map((s) => `<button class="chip" data-a="sup" data-name="${s}" aria-pressed="${draft.supplies.some((x) => x.name === s)}">${s}</button>`).join('')}
      <button class="chip" data-a="sup-custom">${'+ مورد دیگر'}</button></div>
      <div class="rows" id="sup-rows">${draft.supplies.map(supRow).join('')}</div>
      <label class="field snapp-field"><span>مبلغ اسنپ (تومان)</span>
        <input class="input num" id="w-snapp" inputmode="numeric" value="${draft.snapp ? fa(draft.snapp) : ''}" placeholder="در صورت پرداخت توسط ژوفل"></label>`;
  }
  function supRow(s, i) {
    return `<div class="row" data-i="${i}">
      ${s.custom ? `<input class="input" data-f="name" value="${esc(s.name)}" placeholder="نام مورد">` : `<div class="rt">${esc(s.name)}</div>`}
      <button class="rm" data-a="rm-sup" data-i="${i}" aria-label="حذف">${ic.close}</button>
      <label class="money-in sm full"><span class="sr">مبلغ</span><input class="input num" inputmode="numeric" data-f="unit" value="${s.unit ? fa(s.unit) : ''}" placeholder="مبلغ"></label></div>`;
  }

  // --- مرحله ۵: قیمت‌گذاری
  const percent = (ratio) => ratio == null ? '—' : ratio.toLocaleString('fa-IR', { style: 'percent', maximumFractionDigits: 2 });
  function stepPrice() {
    const t = totals();
    const maxMarkup = Math.max(MAX_MARKUP, draft.markup);
    const flLine = draft.flowers.map((x) => `${esc(x.name)} ${qtyLabel(x)}`).join('، ');
    return `<h2 class="step-title">قیمت‌گذاری نهایی</h2>
      <div class="receipt">
        <div class="ln"><span>گل‌ها (${faD(t.stems)} شاخه)</span><b class="num">${fa(t.fl)}</b></div>
        ${flLine ? `<div class="sub-ln">${flLine}</div>` : ''}
        <div class="ln"><span>بسته‌بندی</span><b class="num">${fa(t.pk)}</b></div>
        <div class="ln"><span>ملزومات</span><b class="num">${fa(t.sp)}</b></div>
        <label class="ln snapp-price"><span>مبلغ اسنپ (تومان)</span>
          <input class="input num" id="p-snapp" inputmode="numeric" value="${t.snapp ? fa(t.snapp) : ''}" placeholder="۰"></label>
        <div class="ln total"><span>جمع هزینه‌های مستقیم</span><b class="num" id="p-direct-cost">${fa(t.directCost)}</b></div>
      </div>
      <div id="p-sale-controls" ${draft.expense ? 'hidden' : ''}>
      <div class="markup pricing-section">
        <h3 class="mh">هزینه‌های درصدی</h3>
        ${rateField('commission', 'کارمزد سایت', draft.commissionRate, t.commission, 'از قیمت فروش')}
        ${rateField('holding', 'خواب پول', draft.holdingRate, t.holding, 'از هزینه‌های مستقیم')}
        <div class="ln total"><span>بهای تمام‌شده</span><b class="num" id="p-cost">${fa(t.cost)}</b></div>
      </div>
      <div class="markup pricing-section">
        <div class="mh"><label for="p-markup">درصد سود مجموعه</label><b class="num" id="p-mk"></b></div>
        <input class="markup-range" type="range" id="p-markup" min="0" max="${maxMarkup}" step="1" value="${draft.markup}">
        <div class="range-ends" aria-hidden="true"><span>۰٪</span><span>${faD(maxMarkup)}٪</span></div>
        <label class="field manual-price"><span>قیمت فروش دستی (تومان)</span>
          <input class="input num" id="p-manual" inputmode="numeric" value="${draft.manualPrice != null ? fa(draft.manualPrice) : ''}" placeholder="مبلغ نهایی دلخواه"></label>
      </div>
      <button class="btn ghost block order-message-button" data-a="order-message">ارسال اطلاعات</button>
      </div>
      <div class="markup pricing-section">
        <label class="expense-toggle" for="p-expense"><span>هزینه ژوفل</span>
          <input type="checkbox" role="switch" id="p-expense" ${draft.expense ? 'checked' : ''} ${isFinalOrder(draft) ? 'disabled' : ''}></label>
        <div id="p-expense-fields" ${draft.expense ? '' : 'hidden'}>
          <label class="field"><span>موضوع هزینه</span>
            <input class="input" id="p-expense-topic" maxlength="160" value="${esc(draft.expense?.topic ?? draft.customer.trim().slice(0, 160))}" placeholder="مثلاً خرید ملزومات، نمونه‌کار یا هدیه"></label>
          <label class="field"><span>مبلغ پرداختی (تومان)</span>
            <input class="input num" id="p-expense-amount" inputmode="numeric" value="${draft.expense?.amount != null ? fa(draft.expense.amount) : ''}" placeholder="${fa(t.directCost)}" aria-describedby="p-expense-hint"></label>
          <small id="p-expense-hint">اگر مبلغ را خالی بگذاری، جمع هزینه‌های مستقیم ثبت می‌شود.</small>
        </div>
      </div>`;
  }

  function rateField(key, label, rate, amount, basis) {
    return `<div class="rate-field"><label class="field"><span>${label} (٪)</span>
      <input class="input num" id="p-${key}" inputmode="decimal" value="${rate ? faD(rate).replace('.', '٫') : ''}" placeholder="۰" aria-describedby="p-${key}-hint"></label>
      <div class="rate-amount"><small id="p-${key}-hint">${basis}</small>
        <b class="num" id="p-${key}-amount">${fa(amount)}</b> تومان</div></div>`;
  }

  function refreshPricing() {
    const t = totals();
    const slider = $('#p-markup');
    const markupPercent = faD(draft.markup) + '٪';
    $('#p-mk').textContent = t.manual ? 'قیمت دستی' : markupPercent;
    slider.setAttribute('aria-valuetext', markupPercent);
    slider.style.setProperty('--range-fill', (100 * draft.markup / Number(slider.max)) + '%');
    for (const [id, value] of Object.entries({
      'p-price': t.price, 'p-profit': t.profit, 'p-cost': t.cost,
      'p-direct-cost': t.directCost, 'p-expense-total': t.expense,
      'p-commission-amount': t.commission, 'p-holding-amount': t.holding,
    })) {
      $(`#${id}`).textContent = fa(value);
    }
    $('#p-margin').textContent = percent(t.margin);
    const expense = Boolean(draft.expense);
    for (const id of ['p-sale-controls', 'p-sale-result', 'p-profit-result', 'p-margin-result']) $(`#${id}`).hidden = expense;
    $('#p-expense-fields').hidden = !expense;
    $('#p-expense-result').hidden = !expense;
    $('#p-expense-amount').placeholder = fa(t.directCost);
    const invalid = !$('#p-commission').validity.valid || !$('#p-holding').validity.valid;
    const finalize = $('[data-a="finalize-order"]');
    finalize.textContent = expense ? 'ثبت هزینه' : 'ثبت نهایی سفارش';
    finalize.disabled = expense
      ? !draft.expense.topic.trim() || !Number.isSafeInteger(t.expense) || t.expense <= 0
      : invalid;
    $('[data-a="save-quote"]').disabled = !expense && invalid;
    $('[data-a="order-message"]').disabled = invalid;
  }

  function bindRate(key, max, hint, error) {
    const input = $(`#p-${key}`);
    input.addEventListener('input', () => {
      const raw = toEn(input.value.trim()).replace('٫', '.');
      const rate = Number(raw);
      const valid = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})?$/.test(raw) && Number.isFinite(rate) && rate < max;
      input.setCustomValidity(valid ? '' : error);
      input.setAttribute('aria-invalid', !valid);
      $(`#p-${key}-hint`).textContent = valid ? hint : error;
      if (valid) draft[key + 'Rate'] = rate;
      refreshPricing();
    });
  }

  // ---------- اتصال رویدادهای هر مرحله ----------
  function bindStep() {
    if (step === 0) {
      const name = $('#w-name');
      name.addEventListener('input', () => {
        draft.customer = name.value;
        const max = maxStep();
        $('#w-next').disabled = max === 0;
        document.querySelectorAll('.stem [data-step]').forEach((button) => {
          button.disabled = Number(button.dataset.step) > max;
        });
        $('.wiz-bar .title').textContent = name.value.trim() || 'سفارش تازه';
      });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && name.value.trim()) go(1); });
      $('#w-phone').addEventListener('input', (e) => { draft.phone = e.target.value; });
      $('#w-due').addEventListener('input', (e) => { draft.due = e.target.value; });
      $('#w-note').addEventListener('input', (e) => { draft.note = e.target.value; });
    }
    if (step === 1) {
      const q = $('#w-q');
      q.addEventListener('input', () => { query = q.value; refreshGrid(); });
    }
    if (step === 2) bindRows('#pack-rows', draft.packs, true);
    if (step === 3) {
      bindRows('#sup-rows', draft.supplies, false);
      bindMoney($('#w-snapp'), (value) => { draft.snapp = value; refreshFoot(); });
    }
    if (step === 4) {
      bindMoney($('#p-snapp'), (value) => { draft.snapp = value; refreshPricing(); });
      bindRate('commission', 100, 'از قیمت فروش', 'درصد باید کمتر از ۱۰۰ باشد');
      bindRate('holding', Number.MAX_SAFE_INTEGER, 'از هزینه‌های مستقیم', 'درصد را با حداکثر دو رقم اعشار وارد کن');
      bindMoney($('#p-manual'), (value) => { draft.manualPrice = value; refreshPricing(); }, true);
      $('#p-markup').addEventListener('input', (e) => {
        draft.markup = Number(e.target.value);
        draft.manualPrice = null;
        $('#p-manual').value = '';
        refreshPricing();
      });
      $('#p-expense').addEventListener('change', (e) => {
        const amount = $('#p-expense-amount').value;
        draft.expense = e.target.checked
          ? { topic: $('#p-expense-topic').value, amount: amount ? num(amount) : null }
          : null;
        refreshPricing();
      });
      $('#p-expense-topic').addEventListener('input', (e) => {
        draft.expense.topic = e.target.value;
        refreshPricing();
      });
      bindMoney($('#p-expense-amount'), (value) => { draft.expense.amount = value; refreshPricing(); }, true);
      refreshPricing();
    }
  }
  function bindRows(sel, arr, hasQty) {
    const wrap = $(sel);
    wrap.querySelectorAll('.row').forEach((row) => {
      const item = arr[Number(row.dataset.i)];
      row.querySelectorAll('[data-f]').forEach((inp) => {
        const f = inp.dataset.f;
        if (f === 'unit') bindMoney(inp, (v) => { item.unit = v; refreshFoot(); });
        else if (f === 'qty') inp.addEventListener('input', () => { item.qty = Math.max(1, num(inp.value) || 1); refreshFoot(); });
        else inp.addEventListener('input', () => { item[f] = inp.value; });
      });
    });
  }

  function go(s) {
    if (s > maxStep()) return;
    step = Math.max(0, Math.min(4, s));
    renderWizard();
  }

  // ==========================================================
  //  باتم‌شیت‌ها
  // ==========================================================
  let viewedOrderId = '';
  function openSheet(html, onBind) {
    viewedOrderId = '';
    const sh = $('#sheet');
    sh.innerHTML = '<div class="grab"></div>' + html;
    $('#scrim').classList.add('open');
    sh.classList.add('open');
    if (onBind) onBind(sh);
  }
  function closeSheet() {
    viewedOrderId = '';
    $('#scrim').classList.remove('open');
    $('#sheet').classList.remove('open');
    if (pendingAppUpdate) setTimeout(applyAppUpdate, 0);
  }

  // --- انتخاب تعداد و قیمت گل
  function flowerSheet(fid) {
    const f = byId(fid);
    const ex = draft.flowers.find((x) => x.fid === fid);
    const p = orderPriceOf(fid);
    const per0 = ex ? ex.per || 'stem' : (p && p.per) || 'stem';
    const size0 = (ex && ex.size) || (p && p.size) || 10;
    const st = { per: per0, size: size0, qty: ex ? ex.qty : per0 === 'bunch' ? 1 : 10, unit: ex ? ex.unit : priceFor(p, per0, size0), auto: !ex };
    const quickHTML = (per) => (per === 'bunch' ? [1, 2, 5, 10] : [5, 10, 20, 50]).map((n) => `<button data-s="add" data-n="${n}" class="num">+${faD(n)}</button>`).join('');
    const html = `<div class="sh-head"><div class="art" style="--tint:${tintOf(f)}">${art(f)}</div>
      <div><h3>${esc(f.name)}</h3>
        <div class="last">${p ? `آخرین قیمت <b class="num">${fa(p.p)}</b> تومان هر ${unitWord(p.per)}${p.per === 'bunch' ? ' ' + faD(p.size) + 'تایی' : ''}، ${p.market ? 'انگور · ' + esc(p.grade) : ago(p.d)}` : 'هنوز قیمتی برای این گل ثبت نشده'}</div>
        <div class="photo"><button class="link" data-s="photo">${photos[fid] ? 'تعویض عکس' : 'گذاشتن عکس خودت'}</button>${photos[fid] ? '<button class="link danger" data-s="rm-photo">حذف عکس</button>' : ''}${f.mine ? '<button class="link danger" data-s="rm-flower">حذف این گل</button>' : ''}</div>
      </div></div>
      <div class="seg" style="margin-bottom:14px"><button data-s="per" data-v="stem" aria-pressed="${st.per === 'stem'}">شاخه‌ای</button><button data-s="per" data-v="bunch" aria-pressed="${st.per === 'bunch'}">بسته‌ای</button></div>
      <label class="field" id="s-size-wrap" ${st.per === 'bunch' ? '' : 'hidden'}><span>هر بسته چند شاخه است؟</span><input class="input num" id="s-size" inputmode="numeric" value="${faD(st.size)}"></label>
      <div class="field"><span id="s-qty-l">تعداد ${unitWord(st.per)}</span>
        <div class="stepper"><button data-s="inc" aria-label="بیشتر">${ic.plus}</button><input class="num" id="s-qty" inputmode="numeric" value="${faD(st.qty)}" aria-label="تعداد"><button data-s="dec" aria-label="کمتر">${ic.minus}</button></div></div>
      <div class="quick" id="s-quick">${quickHTML(st.per)}</div>
      <label class="field"><span id="s-unit-l">قیمت خرید هر ${unitWord(st.per)}</span><div class="money-in"><input class="input num" id="s-unit" inputmode="numeric" value="${st.unit ? fa(st.unit) : ''}" placeholder="مثلاً ۸۵٬۰۰۰"></div></label>
      <div class="line-total"><span>جمع این گل <small id="s-stems" style="color:var(--ink-3)">${st.per === 'bunch' ? '(' + faD(st.qty * st.size) + ' شاخه)' : ''}</small></span><span><b class="num" id="s-sum">${fa(st.qty * st.unit)}</b> تومان</span></div>
      <div class="sh-actions">${ex ? `<button class="btn ghost" data-s="remove" aria-label="حذف از سفارش">${ic.trash}</button>` : ''}
        <button class="btn" data-s="ok">${ex ? 'به‌روزرسانی' : 'افزودن به سفارش'}</button></div>
      <input type="file" accept="image/*" id="s-file" hidden>`;
    openSheet(html, (sh) => {
      const qty = $('#s-qty', sh), unit = $('#s-unit', sh), sum = $('#s-sum', sh);
      const stems = $('#s-stems', sh), sizeIn = $('#s-size', sh);
      const tot = () => { sum.textContent = fa(st.qty * st.unit); stems.textContent = st.per === 'bunch' ? '(' + faD(st.qty * st.size) + ' شاخه)' : ''; };
      const upd = () => { qty.value = faD(st.qty); tot(); };
      const setUnit = (v) => { st.unit = v; unit.value = v ? fa(v) : ''; tot(); };
      qty.addEventListener('input', () => { st.qty = num(qty.value); tot(); });
      qty.addEventListener('blur', () => { st.qty = Math.max(1, st.qty); upd(); });
      bindMoney(unit, (v) => { st.unit = v; st.auto = false; tot(); });
      sizeIn.addEventListener('input', () => {
        st.size = Math.max(1, num(sizeIn.value) || 1);
        if (st.auto) setUnit(priceFor(p, 'bunch', st.size)); else tot();
      });
      sh.onclick = (e) => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        const a = b.dataset.s;
        if (a === 'per') {
          const v = b.dataset.v; if (v === st.per) return;
          const u = st.auto && p ? priceFor(p, v, st.size) : v === 'bunch' ? st.unit * st.size : Math.round(st.unit / st.size);
          st.qty = v === 'bunch' ? Math.max(1, Math.round(st.qty / st.size)) : st.qty * st.size;
          st.per = v;
          sh.querySelectorAll('[data-s="per"]').forEach((x) => x.setAttribute('aria-pressed', x === b));
          $('#s-size-wrap', sh).hidden = v !== 'bunch';
          $('#s-qty-l', sh).textContent = 'تعداد ' + unitWord(v);
          $('#s-unit-l', sh).textContent = 'قیمت خرید هر ' + unitWord(v);
          $('#s-quick', sh).innerHTML = quickHTML(v);
          qty.value = faD(st.qty); setUnit(u);
        }
        else if (a === 'inc') { st.qty++; upd(); }
        else if (a === 'dec') { st.qty = Math.max(1, st.qty - 1); upd(); }
        else if (a === 'add') { st.qty += Number(b.dataset.n); upd(); }
        else if (a === 'ok') {
          st.qty = Math.max(1, st.qty);
          if (!st.unit) { unit.focus(); toast('قیمت خرید هر ' + unitWord(st.per) + ' را بنویس'); return; }
          const item = { fid, name: f.name, qty: st.qty, unit: st.unit, per: st.per, ...(st.per === 'bunch' ? { size: st.size } : {}) };
          const i = draft.flowers.findIndex((x) => x.fid === fid);
          if (i >= 0) draft.flowers[i] = item; else draft.flowers.push(item);
          if (!p?.market || st.unit !== (ex ? ex.unit : priceFor(p, st.per, st.size))) rememberPrice(fid, st.unit, st.per, st.size);
          closeSheet(); refreshGrid(); refreshFoot();
        } else if (a === 'remove') {
          draft.flowers = draft.flowers.filter((x) => x.fid !== fid);
          closeSheet(); refreshGrid(); refreshFoot();
        } else if (a === 'photo') $('#s-file', sh).click();
        else if (a === 'rm-photo') { delete photos[fid]; store.set('photos', photos); closeSheet(); refreshGrid(); }
        else if (a === 'rm-flower') {
          if (!confirm('این گل از فهرست حذف شود؟')) return;
          custom = custom.filter((c) => c.id !== fid); store.set('custom', custom);
          draft.flowers = draft.flowers.filter((x) => x.fid !== fid);
          closeSheet(); renderWizard();
        }
      };
      $('#s-file', sh).addEventListener('change', async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try {
          photos[fid] = await shrink(file, 360);
          if (store.set('photos', photos)) { toast('عکس گذاشته شد'); closeSheet(); refreshGrid(); }
          else delete photos[fid];
        } catch { toast('این عکس باز نشد؛ یک عکس دیگر انتخاب کن'); }
      });
    });
  }

  function shrink(file, size) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(img.width, img.height);
        const c = document.createElement('canvas'); c.width = c.height = size;
        c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        URL.revokeObjectURL(img.src);
        res(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }

  // --- افزودن گل تازه به فهرست
  function addFlowerSheet() {
    let color = SWATCH[0];
    const html = `<h3 style="margin:0 0 14px;font-size:21px;font-weight:850">افزودن گل به فهرست</h3>
      <label class="field"><span>اسم گل</span><input class="input" id="n-name" value="${esc(query)}" placeholder="مثلاً رز آبی" autocomplete="off"></label>
      <div class="field"><span>رنگ تصویر</span><div class="swatches">${SWATCH.map((c, i) => `<button data-c="${c}" style="background:${c}" aria-label="رنگ" aria-pressed="${i === 0}"></button>`).join('')}</div></div>
      <button class="btn block" id="n-ok">افزودن</button>`;
    openSheet(html, (sh) => {
      sh.onclick = (e) => {
        const b = e.target.closest('[data-c]'); if (!b) return;
        color = b.dataset.c;
        sh.querySelectorAll('[data-c]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      };
      $('#n-ok', sh).addEventListener('click', () => {
        const name = $('#n-name', sh).value.trim();
        if (!name) { $('#n-name', sh).focus(); return; }
        const f = { id: 'my-' + uid(), name, color };
        custom.push(f); store.set('custom', custom);
        query = ''; cat = 'mine';
        closeSheet(); renderWizard();
        setTimeout(() => flowerSheet(f.id), 350);
      });
      setTimeout(() => $('#n-name', sh).focus(), 350);
    });
  }

  // --- جزئیات سفارش ثبت‌شده
  function orderSheet(id) {
    const o = orders.find((x) => x.id === id); if (!o) return;
    const t = savedTotals(o);
    const final = isFinalOrder(o);
    const syncStatus = final ? (o.synced ? 'در گوگل شیت' : 'نهایی · در انتظار ارسال') :
      (o.cloudSynced ? 'پیش‌سفارش آنلاین' : o.status === 'draft' ? 'پیش‌نویس' : o.synced ? 'ارسال‌شده در نسخهٔ قبلی' : 'نیاز به نهایی‌کردن');
    const items = [
      ...o.flowers.map((x) => [`${x.name}، ${qtyLabel(x)}`, fa(x.qty * x.unit)]),
      ...o.packs.map((x) => [`${PACKS.find(([k]) => k === x.type)[1]}${x.label ? ' (' + x.label + ')' : ''}${x.qty > 1 ? ' ×' + faD(x.qty) : ''}`, fa(x.qty * x.unit)]),
      ...o.supplies.map((x) => [x.name, fa(x.unit)]),
    ];
    const html = `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:6px">
        <div><h3 style="margin:0;font-size:22px;font-weight:850">${esc(o.expense?.topic || o.customer)}</h3><div style="color:var(--ink-2);font-size:14px">${jDate(o.createdAt, { weekday: 'long', day: 'numeric', month: 'long' })}${o.due && !o.expense ? '، تحویل: ' + esc(o.due) : ''}</div></div>
        <span class="pill ${o.synced ? '' : 'pending'}"><i class="dot ${o.synced ? '' : 'pending'}"></i>${syncStatus}</span></div>
      ${o.phone ? `<div style="font-size:14px;margin-bottom:4px"><a class="link" href="tel:${esc(toEn(o.phone))}">${esc(o.phone)}</a></div>` : ''}
      ${o.note ? `<p style="font-size:14px;color:var(--ink-2);margin:4px 0 8px">${esc(o.note)}</p>` : ''}
      <div class="detail-items">${items.map(([a, b]) => `<div class="it"><span>${esc(a)}</span><span class="num">${b}</span></div>`).join('')}</div>
      <div class="receipt" style="box-shadow:none;background:var(--surface-2);margin-bottom:16px">
        ${t.snapp ? `<div class="ln"><span>اسنپ</span><b class="num">${fa(t.snapp)}</b></div>` : ''}
        ${o.expense ? `<div class="ln total"><span>هزینه ژوفل</span><b class="num">${fa(t.expense)}</b></div>` : `
        ${t.commissionRate ? `<div class="ln"><span>کارمزد سایت (${percent(t.commissionRate / 100)})</span><b class="num">${fa(t.commission)}</b></div>` : ''}
        ${t.holdingRate ? `<div class="ln"><span>خواب پول (${percent(t.holdingRate / 100)})</span><b class="num">${fa(t.holding)}</b></div>` : ''}
        <div class="ln"><span>بهای تمام‌شده</span><b class="num">${fa(t.cost)}</b></div>
        <div class="ln gain"><span>سود خالص (${percent(t.margin)})</span><b class="num">${fa(t.profit)}</b></div>
        <div class="ln total"><span>قیمت اعلامی</span><b class="num">${fa(o.price)}</b></div>`}</div>
      <div class="foot-actions">
        ${final && !o.synced ? `<button class="btn" data-s="sync">${ic.cloud} ارسال به گوگل شیت</button>` : ''}
        <div style="display:flex;gap:10px"><button class="btn ghost" style="flex:1" data-s="edit">${final ? 'ویرایش' : 'ویرایش و نهایی‌کردن'}</button>${o.expense ? '' : '<button class="btn ghost" style="flex:1" data-s="order-message">ارسال اطلاعات</button>'}</div>
        ${isExpense(o) ? '' : `<button class="btn ghost danger" data-s="del">${ic.trash} حذف سفارش</button>`}</div>`;
    openSheet(html, (sh) => {
      sh.onclick = async (e) => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        const a = b.dataset.s;
        if (a === 'edit') { closeSheet(); setTimeout(() => openWizard(o), 200); }
        else if (a === 'order-message') openOrderMessage(o);
        else if (a === 'sync') { b.disabled = true; await syncOrder(o, true); closeSheet(); render(); }
        else if (a === 'del') {
          await removeOrder(o);
        }
      };
    });
    viewedOrderId = id;
  }

  // ---------- متن مشتری ----------
  const MESSAGE_AMOUNT = '{مبلغ_نهایی}';

  function isCompleteMessageTemplate(template) {
    return typeof template === 'string' && template.includes(MESSAGE_AMOUNT) &&
      /^\s*\d{4}(?:[ -]?\d{4}){3}(?=\s|💳|$)/mu.test(toEn(template));
  }

  function saveMessageTemplate(text) {
    const template = text.length <= 32768 && !text.includes(MESSAGE_AMOUNT)
      ? text.replace(/^(مبلغ سفارش با احترام[ \t]*(?:🙏🏻)?[ \t]*[:：])(?=[ \t]*\r?$)/mu, `$1 ${MESSAGE_AMOUNT}`)
      : text;
    if (template.length > 32768 || !isCompleteMessageTemplate(template)) {
      toast('متن کامل باید شامل شمارهٔ کارت و خط مبلغ سفارش باشد');
      return false;
    }
    if (!store.set('customer-message-template', template)) return false;
    messageTemplate = template;
    toast('متن کامل ذخیره شد');
    return true;
  }

  async function importMessageTemplate(input) {
    const file = input.files[0];
    if (!file) return false;
    try {
      return saveMessageTemplate(file.size <= 32768 ? await file.text() : '');
    } catch {
      toast('خواندن فایل ممکن نبود');
      return false;
    } finally {
      input.value = '';
    }
  }

  function openMessageSetup(order) {
    openSheet(`<div class="message-heading"><h3>قالب پیام ${esc(settings.shopName)}</h3>
        <button class="icon-btn" data-s="close-message" aria-label="بستن پیام">${ic.close}</button></div>
      <p class="message-detail">متن تأییدشدهٔ شامل شمارهٔ کارت را یک‌بار در همین دستگاه ذخیره کن.</p>
      <label class="field"><span>متن کامل پیام</span><textarea class="input" id="m-template-text" placeholder="متن پیام را اینجا بچسبان"></textarea></label>
      <input id="m-message-template" type="file" accept=".txt,text/plain" hidden>
      <div class="message-actions">
        <button class="btn ghost" data-s="import-message">بارگذاری فایل متن</button>
        <button class="btn" data-s="save-message-template">ذخیرهٔ متن</button>
      </div>`, (sh) => {
      sh.scrollTop = 0;
      const input = $('#m-message-template', sh);
      input.addEventListener('change', async () => {
        if (await importMessageTemplate(input) && sh.classList.contains('open') && sh.contains(input)) {
          openOrderMessage(order);
        }
      });
      sh.onclick = (e) => {
        const action = e.target.closest('[data-s]')?.dataset.s;
        if (action === 'close-message') closeSheet();
        if (action === 'import-message') input.click();
        if (action === 'save-message-template' && saveMessageTemplate($('#m-template-text', sh).value)) openOrderMessage(order);
      };
    });
  }

  function openOrderMessage(order) {
    if (!isCompleteMessageTemplate(messageTemplate)) {
      openMessageSetup(order);
      return;
    }
    const text = messageTemplate.replaceAll(MESSAGE_AMOUNT, `${fa(order.price)} تومان`);
    const number = toEn(order.phone).replace(/[\s().\-\u200e\u200f]/g, '').replace(/^00/, '+');
    const hasNumber = /^\+?\d{7,15}$/.test(number);
    const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const sms = hasNumber ? `sms:${number}${appleMobile ? '&' : '?'}body=${encodeURIComponent(text)}` : '';
    const html = `<div class="message-heading"><h3>ارسال اطلاعات سفارش</h3>
        <button class="icon-btn" data-s="close-message" aria-label="بستن پیام">${ic.close}</button></div>
      <p class="message-detail">مبلغ نهایی <b class="num">${fa(order.price)}</b> تومان</p>
      ${hasNumber ? `<p class="message-detail">شمارهٔ مشتری <bdi dir="ltr">${esc(number)}</bdi></p>` : '<p class="message-detail">برای پیامک، شمارهٔ تماس مشتری را در سفارش وارد کن.</p>'}
      <textarea class="input message-preview" aria-label="متن پیام سفارش" readonly>${esc(text)}</textarea>
      <div class="message-actions">
        <button class="btn ghost" data-s="copy-message">${ic.copy} کپی متن</button>
        ${hasNumber ? `<a class="btn" href="${esc(sms)}">ارسال پیامک</a>` : '<button class="btn" disabled>ارسال پیامک</button>'}
      </div>`;
    openSheet(html, (sh) => {
      sh.scrollTop = 0;
      const preview = $('.message-preview', sh);
      requestAnimationFrame(() => { preview.scrollTop = preview.scrollHeight; });
      sh.onclick = async (e) => {
        const action = e.target.closest('[data-s]')?.dataset.s;
        if (action === 'close-message') closeSheet();
        if (action !== 'copy-message') return;
        try {
          await navigator.clipboard.writeText(text);
          toast('متن پیام کپی شد');
        } catch {
          preview.focus();
          preview.select();
          toast('متن انتخاب شد؛ گزینهٔ کپی را بزن');
        }
      };
    });
  }

  // ==========================================================
  //  گوگل شیت
  // ==========================================================
  function googleFormRequest(endpoint, payload) {
    return new Promise((resolve, reject) => {
      const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)),
        (byte) => byte.toString(16).padStart(2, '0')).join('');
      const frame = document.createElement('iframe');
      frame.name = 'jufel-accounting-' + requestId;
      frame.title = 'اتصال گوگل شیت';
      frame.hidden = true;
      const form = document.createElement('form');
      form.action = endpoint;
      form.method = 'POST';
      form.target = frame.name;
      form.hidden = true;
      for (const [name, value] of Object.entries({ jufelReply: requestId, jufelRequest: JSON.stringify(payload) })) {
        const field = document.createElement('input');
        field.type = 'hidden';
        field.name = name;
        field.value = value;
        form.append(field);
      }

      function finish(error, result) {
        clearTimeout(timeout);
        window.removeEventListener('message', receive);
        form.remove();
        frame.remove();
        if (error) reject(error); else resolve(result);
      }
      function receive(event) {
        const googleOrigin = /^https:\/\/(?:script\.google\.com|script\.googleusercontent\.com|[a-z0-9-]+-script\.googleusercontent\.com)$/.test(event.origin);
        if (!googleOrigin || event.data?.type !== 'jufel-accounting-reply' || event.data.requestId !== requestId) return;
        finish(null, event.data.result);
      }
      const timeout = setTimeout(() => finish(new Error('connect-timeout')), 30000);
      window.addEventListener('message', receive);
      document.body.append(frame, form);
      form.submit();
    });
  }

  async function api(action, payload, connection = settings) {
    if (!connection.scriptUrl) throw new Error('no-url');
    const request = { action, token: connection.token, ...payload };
    const viaRelay = googleDeploymentUrl(connection.scriptUrl) === jufelSheet;
    if (viaRelay) request.liveClient = liveWorkspaceClient;
    if (!viaRelay && connection.accountingTransport === 'google-form') {
      const endpoint = googleDeploymentUrl(connection.scriptUrl);
      if (!endpoint) throw new Error('connect-access');
      sheetRequests++;
      try {
        const data = await googleFormRequest(endpoint, request);
        if (!data?.ok) throw new Error(data?.error || 'failed');
        return data;
      } finally {
        sheetRequests--;
        if (pendingAppUpdate) setTimeout(applyAppUpdate, 0);
      }
    }
    const endpoint = viaRelay ? accountingRelay : connection.scriptUrl;
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), viaRelay ? 35000 : action === 'ping' ? 30000 : 20000);
    sheetRequests++;
    try {
      let response;
      try {
        response = await fetch(endpoint, {
          method: 'POST', redirect: viaRelay ? 'error' : 'follow', credentials: 'omit', signal: ctrl.signal,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },  // بدون preflight
          body: JSON.stringify(request),
        });
      } catch {
        if (viaRelay) throw new Error(ctrl.signal.aborted ? 'relay-timeout' : 'relay-network');
        throw new Error(ctrl.signal.aborted ? 'connect-timeout' : 'connect-network');
      }
      if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'connect-access' : 'connect-http');
      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error(ctrl.signal.aborted ? 'connect-timeout' : 'connect-response');
      }
      if (!data?.ok) throw new Error(data?.error || 'failed');
      return data;
    } finally {
      clearTimeout(to);
      sheetRequests--;
      if (pendingAppUpdate) setTimeout(applyAppUpdate, 0);
    }
  }
  function orderPayload(o) {
    const t = savedTotals(o);
    return {
      id: o.id, status: isFinalOrder(o) ? o.status : 'draft', customer: o.customer.trim(), phone: o.phone, due: o.due, note: o.note,
      date: jDate(o.createdAt, { year: 'numeric', month: '2-digit', day: '2-digit' }),
      createdAt: o.createdAt, updatedAt: o.updatedAt || o.createdAt, markup: o.markup,
      flowers: o.flowers.map((x) => ({ fid: x.fid, flowerName: x.name, qty: x.qty, unit: x.unit,
        ...(x.per === 'bunch' ? { name: `${x.name} (بسته ${faD(x.size)}تایی)`, per: x.per, size: x.size } : { id: x.fid, name: x.name }) })),
      packs: o.packs.map((x) => ({ name: PACKS.find(([k]) => k === x.type)[1] + (x.label ? ' - ' + x.label : ''),
        type: x.type, label: x.label, qty: x.qty, unit: x.unit })),
      supplies: o.supplies.map((x) => ({ name: x.name || 'مورد دیگر', qty: 1, unit: x.unit })),
      pricing: {
        manualPrice: t.manual ? t.price : null, snapp: t.snapp,
        commissionRate: t.commissionRate / 100, commission: t.commission,
        holdingRate: t.holdingRate / 100, holding: t.holding, margin: t.margin,
      },
      ...(o.expense ? { expense: { topic: o.expense.topic.trim(), amount: o.expense.amount } } : {}),
      totals: { flowers: t.fl, packs: t.pk, supplies: t.sp, cost: t.cost, profit: t.profit, price: t.price },
    };
  }
  async function syncOrder(o, loud, accounting = false) {
    if (!isFinalOrder(o)) return false;
    try {
      const action = isExpense(o) ? 'saveExpense' :
        accounting || o.manualPrice != null || o.snapp || o.commissionRate || o.holdingRate ? 'saveOrderPricing' : 'saveOrder';
      await api(action, { order: orderPayload(o) });
      o.synced = true; saveOrders();
      if (loud) toast(isExpense(o) ? 'در برگهٔ هزینه ژوفل ثبت شد' : 'در گوگل شیت ذخیره شد');
      return true;
    } catch (e) {
      o.synced = false; saveOrders();
      if (loud) toast(isExpense(o) ? 'هزینه روی گوشی ذخیره شد و پس از اتصال ارسال می‌شود' :
        e.message === 'no-url' ? 'اول آدرس گوگل شیت را در تنظیمات وارد کن' : e.message === 'bad-token' ? 'رمز اتصال اشتباه است' : e.message === 'unknown-action' ? 'سفارش روی گوشی ذخیره شد؛ برای ارسال، نسخهٔ جدید اتصال گوگل شیت لازم است' : 'اتصال به گوگل شیت برقرار نشد؛ سفارش روی گوشی ذخیره ماند');
      return false;
    }
  }
  async function syncPending(loud, redraw = true) {
    const pend = pendingOrders();
    if (!pend.length) { if (loud) toast('سفارش نهاییِ در انتظار ارسال نداری'); return; }
    let ok = 0;
    for (const o of pend) if (await syncOrder(o, false)) ok++;
    if (loud) toast(ok === pend.length ? `${faD(ok)} سفارش ارسال شد` : `${faD(ok)} از ${faD(pend.length)} سفارش ارسال شد؛ بقیه بعداً`);
    if (redraw) render();
  }

  function sharedOrderDate(order) {
    if (order.createdAt) return order.createdAt;
    const match = toEn(order.date).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (!match) return order.updatedAt || '2000-01-01T12:00:00.000Z';
    const [, year, month, day] = match.map(Number);
    const dayMs = 86400000;
    const formatter = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
    const expected = year * 10000 + month * 100 + day;
    let first = Math.floor(Date.UTC(year + 621, 0, 1) / dayMs);
    let last = Math.floor(Date.UTC(year + 623, 0, 1) / dayMs);
    while (first <= last) {
      const middle = Math.floor((first + last) / 2);
      const date = new Date(middle * dayMs + dayMs / 2);
      const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, Number(value)]));
      const value = parts.year * 10000 + parts.month * 100 + parts.day;
      if (value === expected) return date.toISOString();
      if (value < expected) first = middle + 1;
      else last = middle - 1;
    }
    return order.updatedAt || '2000-01-01T12:00:00.000Z';
  }

  function orderFromWorkspace(order) {
    const p = order.pricing || {};
    const flowers = order.flowers.map((item) => {
      const bunch = toEn(item.name).match(/\s*\(بسته\s+(\d+)\s*تایی\)$/);
      const name = item.flowerName || (bunch ? item.name.slice(0, bunch.index) : item.name);
      const fid = item.fid || item.id || allFlowers().find((flower) => flower.name === name)?.id || '';
      return { fid, name, qty: item.qty, unit: item.unit, per: item.per || (bunch ? 'bunch' : 'stem'),
        size: item.size || (bunch ? Number(bunch[1]) : undefined) };
    });
    const packs = order.packs.map((item) => {
      if (PACKS.some(([type]) => type === item.type)) return { ...item, label: item.label || '' };
      const [type, name] = PACKS.find(([, label]) => item.name === label || item.name.startsWith(label + ' - ')) || PACKS[0];
      return { type, label: item.name === name ? '' : item.name.replace(name + ' - ', ''), qty: item.qty, unit: item.unit };
    });
    const { cost, price, profit } = order.totals;
    const legacyTotals = order.legacy ? { cost, price, profit, fl: order.totals.flowers, pk: order.totals.packs, sp: order.totals.supplies,
      directCost: p.directCost ?? cost, commission: p.commission ?? 0, holding: p.holding ?? 0 } : null;
    return { id: order.id, status: order.status, customer: order.customer, phone: order.phone || '', due: order.due || '',
      note: order.note || '', createdAt: sharedOrderDate(order), updatedAt: order.updatedAt || order.createdAt,
      flowers, packs, supplies: order.supplies, markup: order.markup, snapp: p.snapp || 0,
      commissionRate: (p.commissionRate || 0) * 100, holdingRate: (p.holdingRate || 0) * 100,
      manualPrice: p.manualPrice ?? null, expense: order.expense || null,
      cost, price, profit, synced: isFinalOrder(order), cloudSynced: true, legacyTotals };
  }

  function mergeWorkspaceOrders(incoming) {
    const merged = new Map(orders.map((order) => [order.id, order]));
    let changed = false;
    for (const remote of incoming) {
      if (!remote || typeof remote.id !== 'string' || hiddenOrders.has(remote.id)) continue;
      const local = merged.get(remote.id);
      if (remote.status === 'deleted') {
        if (local && !isFinalOrder(local)) { merged.delete(local.id); changed = true; }
        continue;
      }
      if ((remote.status !== 'draft' && !isFinalOrder(remote)) || !remote.totals || !Array.isArray(remote.flowers) ||
          !Array.isArray(remote.packs) || !Array.isArray(remote.supplies)) continue;
      if (remote.status === 'draft' && (removedDrafts[remote.id] || (local && isFinalOrder(local)))) continue;
      if (local && (isFinalOrder(local) || remote.status === 'draft')) {
        if (remote.legacy && !local.legacyTotals) continue;
        if ((local.updatedAt || local.createdAt) >= (remote.updatedAt || remote.createdAt || '')) continue;
      }
      merged.set(remote.id, orderFromWorkspace(remote));
      changed = true;
    }
    if (!changed) return;
    const all = [...merged.values()];
    const viewed = orders.find((order) => order.id === viewedOrderId);
    if (!store.set('orders', all)) return;
    orders = all;
    if (tab === 'orders' && !draft) render();
    if (viewed && merged.get(viewed.id) !== viewed) {
      if (merged.has(viewed.id)) orderSheet(viewed.id);
      else closeSheet();
    }
  }

  async function readWorkspaceOrders() {
    const received = [];
    let after = '';
    do {
      const page = await api('getOrders', { after });
      if (!Array.isArray(page.orders) || (page.next && (typeof page.next !== 'string' || page.next <= after))) {
        throw new Error('connect-response');
      }
      received.push(...page.orders);
      after = page.next;
    } while (after);
    mergeWorkspaceOrders(received);
  }

  async function syncDraftOrder(order, loud = false) {
    if (isFinalOrder(order)) return;
    try {
      const result = await api('saveDraftOrder', { order: orderPayload(order) });
      order.cloudSynced = true;
      saveOrders();
      if (loud) toast(result.superseded ? 'نسخهٔ جدیدتر سفارش در ژوفل موجود است' : 'پیش‌سفارش آنلاین ذخیره شد');
    } catch {
      if (loud) toast('پیش‌سفارش روی گوشی ذخیره شد و پس از اتصال ارسال می‌شود');
    }
  }

  async function removeOrder(order) {
    const onlineDraft = settings.sharedOrders && !isFinalOrder(order);
    const info = onlineDraft ? 'این پیش‌سفارش از گوشی‌های متصل هم حذف می‌شود.' : 'این سفارش از فهرست همین گوشی حذف می‌شود.';
    if (!confirm(`سفارش «${order.customer}» حذف شود؟ ${info}`)) return;
    if (onlineDraft) {
      const updatedAt = new Date().toISOString();
      if (!store.set('removed-drafts', { ...removedDrafts, [order.id]: updatedAt })) return;
      removedDrafts[order.id] = updatedAt;
    } else if (isFinalOrder(order)) {
      if (!store.set('hidden-orders', [...hiddenOrders, order.id])) return;
      hiddenOrders.add(order.id);
    }
    orders = orders.filter((o) => o.id !== order.id);
    saveOrders();
    closeSheet();
    render();
    if (onlineDraft) await syncWorkspace(true);
    else toast('سفارش از فهرست این گوشی حذف شد');
  }

  let workspaceSync;
  let refreshWorkspaceAgain = false;
  let lastWorkspaceSync = 0;
  async function syncWorkspace(loud = false, duringPairing = false) {
    if (!settings.sharedOrders || !settings.scriptUrl || (connectingAccounting && !duringPairing)) return;
    if (workspaceSync) return workspaceSync;
    lastWorkspaceSync = Date.now();
    workspaceSync = (async () => {
      try {
        for (const [id, updatedAt] of Object.entries(removedDrafts)) {
          await api('deleteDraftOrder', { id, updatedAt });
          delete removedDrafts[id];
          store.set('removed-drafts', removedDrafts);
        }
        await syncPending(false, false);
        for (const order of orders.filter((o) => !isFinalOrder(o) && !o.cloudSynced)) await syncDraftOrder(order);
        await syncSavedPrices();
        await readWorkspaceOrders();
        await pullPrices(false);
        if (loud) toast('سفارش‌ها و پیش‌سفارش‌ها به‌روز شدند');
        return true;
      } catch {
        if (loud) toast('ژوفل به داده‌های آنلاین دسترسی پیدا نکرد');
        return false;
      }
    })();
    try { return await workspaceSync; }
    finally {
      workspaceSync = null;
      if (refreshWorkspaceAgain) {
        refreshWorkspaceAgain = false;
        if (!document.hidden) syncWorkspace();
      }
    }
  }

  async function resumeWorkspace() {
    if (!settings.scriptUrl || connectingAccounting) return;
    if (!settings.sharedOrders && googleDeploymentUrl(settings.scriptUrl) === jufelSheet) {
      try {
        const status = await api('ping', {});
        if (status.sharedOrders) {
          settings.sharedOrders = true;
          store.set('settings', settings);
        }
      } catch { /* Leave locally saved data available. */ }
    }
    if (settings.sharedOrders) {
      openWorkspaceLive();
      return syncWorkspace();
    }
    await syncPending(false);
    await syncSavedPrices().catch(() => {});
    await pullPrices(false);
  }

  const liveWorkspaceClient = uid();
  let liveWorkspaceReady = false;
  let liveWorkspaceController = null;
  let liveWorkspaceRetry = null;
  let liveWorkspaceDelay = 1000;

  function canOpenWorkspaceLive() {
    return settings.sharedOrders && settings.token && !document.hidden && navigator.onLine &&
      googleDeploymentUrl(settings.scriptUrl) === jufelSheet && typeof ReadableStream !== 'undefined';
  }

  function setWorkspaceLiveReady(ready) {
    liveWorkspaceReady = ready;
    const status = $('#s-live');
    if (status) status.textContent = ready ? 'همگام‌سازی زنده فعال است.' : '';
  }

  function stopWorkspaceLive() {
    clearTimeout(liveWorkspaceRetry);
    liveWorkspaceRetry = null;
    const running = liveWorkspaceController;
    liveWorkspaceController = null;
    running?.abort();
    liveWorkspaceDelay = 1000;
    setWorkspaceLiveReady(false);
  }

  function handleWorkspaceEvent(frame) {
    const lines = frame.split('\n');
    const event = lines.find((line) => line.startsWith('event: '))?.slice(7);
    if (event === 'ready') {
      setWorkspaceLiveReady(true);
      liveWorkspaceDelay = 1000;
      if (workspaceSync) refreshWorkspaceAgain = true;
      else syncWorkspace();
    } else if (event === 'order') {
      const payload = lines.find((line) => line.startsWith('data: '))?.slice(6);
      if (payload) mergeWorkspaceOrders([JSON.parse(payload)]);
    } else if (event === 'prices') {
      pullPrices(false);
    }
  }

  async function readWorkspaceLive(controller) {
    let deadline;
    const watch = () => {
      clearTimeout(deadline);
      deadline = setTimeout(() => controller.abort(), 40000);
    };
    watch();
    try {
      const reply = await fetch(accountingRelay + '/events', {
        method: 'POST', credentials: 'omit', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ token: settings.token, liveClient: liveWorkspaceClient }),
      });
      if (!reply.ok || !reply.body || !reply.headers.get('Content-Type')?.startsWith('text/event-stream')) return;
      const reader = reply.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done || controller.signal.aborted) return;
          watch();
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.indexOf('\n\n');
          while (boundary >= 0) {
            handleWorkspaceEvent(buffer.slice(0, boundary));
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf('\n\n');
          }
          if (buffer.length > 512 * 1024) return;
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    } finally { clearTimeout(deadline); }
  }

  function openWorkspaceLive() {
    if (!canOpenWorkspaceLive() || liveWorkspaceController || liveWorkspaceRetry) return;
    const controller = new AbortController();
    liveWorkspaceController = controller;
    readWorkspaceLive(controller).catch(() => {}).finally(() => {
      if (liveWorkspaceController !== controller) return;
      liveWorkspaceController = null;
      setWorkspaceLiveReady(false);
      if (!canOpenWorkspaceLive()) return;
      liveWorkspaceRetry = setTimeout(() => {
        liveWorkspaceRetry = null;
        openWorkspaceLive();
      }, liveWorkspaceDelay);
      liveWorkspaceDelay = Math.min(15000, liveWorkspaceDelay * 2);
    });
  }

  async function syncAccounting(button, status = $('#s-transfer'), verified = false) {
    if (accountingBusy) return;
    accountingBusy = true;
    const batch = orders.filter(isFinalOrder);
    const catalog = allFlowers();
    const savedPrices = catalog.flatMap((flower) => {
      const saved = prices[flower.id];
      if (!saved?.p) return [];
      return [{ id: flower.id, name: flower.name, price: priceFor(saved, 'stem', saved.size), date: saved.d }];
    });
    button.disabled = true;
    try {
      status.textContent = 'در حال بررسی اتصال…';
      if (!verified) await api('ping', {});
      let sent = 0;
      for (const [index, order] of batch.entries()) {
        status.textContent = `در حال ارسال سفارش ${faD(index + 1)} از ${faD(batch.length)}…`;
        if (await syncOrder(order, false, true)) sent++;
      }
      if (savedPrices.length) {
        try {
          await api('savePrices', { prices: savedPrices });
        } catch {
          status.textContent = `${faD(sent)} از ${faD(batch.length)} سفارش ارسال شد. ارسال قیمت‌ها ناموفق بود.`;
          return;
        }
      }
      status.textContent = `${faD(sent)} از ${faD(batch.length)} سفارش و ${faD(savedPrices.length)} قیمت ارسال شد.`;
    } catch (error) {
      status.textContent = error.message === 'no-url' ? 'اول آدرس Web App را در تنظیمات وارد کن.' : 'اتصال برقرار نشد. آدرس Web App و رمز را بررسی کن.';
    } finally {
      accountingBusy = false;
      button.disabled = false;
    }
  }
  let accountingBusy = false;
  let connectingAccounting = false;

  function googleDeploymentUrl(value) {
    try {
      const url = new URL(value.trim());
      if (url.origin !== 'https://script.google.com' || url.username || url.password) return '';
      const match = url.pathname.match(/^\/(?:macros|a\/macros\/[^/]+|a\/[^/]+\/macros)\/s\/([\w-]+)\/exec\/?$/);
      const endpoint = match ? `https://script.google.com/macros/s/${match[1]}/exec` : '';
      return endpoint === previousJufelSheet ? jufelSheet : endpoint;
    } catch {
      return '';
    }
  }

  async function connectAccounting(button, pairing, useGoogleForm = false) {
    if (connectingAccounting) return;
    const status = $('#s-status');
    const check = $('#s-connection-check');
    check.hidden = true;
    let connection = { scriptUrl: $('#s-url').value.trim(), token: $('#s-token').value.trim() };
    connection.scriptUrl = googleDeploymentUrl(connection.scriptUrl) || connection.scriptUrl;
    if (pairing) {
      try {
        const code = JSON.parse($('#s-accounting-code').value.trim());
        const scriptUrl = googleDeploymentUrl(code.url);
        const token = typeof code.token === 'string' ? code.token.trim() : '';
        if (!scriptUrl || !token) throw new Error('invalid-code');
        connection = { scriptUrl, token };
      } catch {
        status.textContent = 'کد کامل را از منوی ژوفل در گوگل شیت کپی کن.';
        return;
      }
    }
    const previousTransport = settings.scriptUrl === connection.scriptUrl && settings.accountingTransport;
    if (googleDeploymentUrl(connection.scriptUrl) === jufelSheet) {
      connection.accountingTransport = 'relay';
    } else {
      connection.accountingTransport = useGoogleForm || previousTransport === 'google-form' ? 'google-form' : 'fetch';
    }
    connectingAccounting = true;
    const buttons = document.querySelectorAll('[data-a="pair-accounting"], [data-a="pair-accounting-ios"], [data-a="test-conn"]');
    buttons.forEach((action) => { action.disabled = true; });
    status.textContent = connection.accountingTransport === 'relay'
      ? 'در حال بررسی اتصال از مسیر سازگار با آیفون…' : 'در حال بررسی اتصال…';
    try {
      let result;
      try {
        result = await api('ping', {}, connection);
      } catch (error) {
        if (!pairing || connection.accountingTransport !== 'fetch' || !/^connect-/.test(error.message)) throw error;
        connection.accountingTransport = 'google-form';
        status.textContent = 'در حال امتحان مسیر سازگار با آیفون…';
        result = await api('ping', {}, connection);
      }
      if (pairing && !result.accounting) throw new Error('unsupported-sheet');
      const previousDestination = googleDeploymentUrl(settings.accountingDestination || '') || settings.accountingDestination;
      const needsTransfer = result.accounting && previousDestination !== connection.scriptUrl;
      const updatedSettings = {
        ...settings, ...connection,
        accountingDestination: result.accounting ? connection.scriptUrl : '',
        sharedOrders: result.sharedOrders === true,
      };
      if (!store.set('settings', updatedSettings)) {
        status.textContent = 'ذخیرهٔ اتصال روی این دستگاه انجام نشد.';
        return;
      }
      stopWorkspaceLive();
      Object.assign(settings, updatedSettings);
      $('#s-accounting-code').value = '';
      $('#s-url').value = connection.scriptUrl;
      $('#s-token').value = connection.token;
      status.textContent = 'اتصال برقرار است.';
      if (needsTransfer) {
        orders.filter(isFinalOrder).forEach((order) => { order.synced = false; });
        saveOrders();
        await syncAccounting(button, status, true);
      } else {
        await syncPending(false, false);
      }
      if (settings.sharedOrders) {
        const received = await syncWorkspace(false, true);
        if (!received) status.textContent = 'اتصال برقرار شد. دریافت سفارش‌های آنلاین کامل نشد.';
        const syncButton = $('[data-a="sync-workspace"]');
        if (syncButton) syncButton.hidden = false;
        openWorkspaceLive();
      } else {
        await pullPrices(false);
      }
    } catch (error) {
      const messages = {
        'bad-token': 'رمز اتصال پذیرفته نشد. از منوی ژوفل در شیت دوباره کد بگیر.',
        'no-url': 'آدرس Web App را وارد کن.',
        'connect-network': 'کد خوانده شد، اما اپ از این دستگاه نتوانست به وب‌اپ گوگل برسد.',
        'connect-timeout': 'گرفتن پاسخ از وب‌اپ گوگل به‌موقع کامل نشد.',
        'connect-access': 'گوگل دسترسی اپ به این استقرار را رد کرد.',
        'connect-http': 'وب‌اپ گوگل با خطای سرور پاسخ داد.',
        'connect-response': 'گوگل صفحه‌ای به‌جای پاسخ اتصال برگرداند.',
        'relay-network': 'آیفون نتوانست به مسیر واسط اتصال ژوفل برسد.',
        'relay-timeout': 'مسیر واسط اتصال ژوفل به‌موقع به آیفون پاسخ نداد.',
        'unsupported-sheet': 'گوگل پاسخ داد، اما این آدرس از اتصال حسابداری ژوفل پشتیبانی نمی‌کند.',
      };
      if (connection.accountingTransport === 'relay') {
        messages['connect-network'] = 'مسیر واسط ژوفل در دسترس است، اما ارتباط آن با گوگل برقرار نشد.';
        messages['connect-timeout'] = 'مسیر واسط ژوفل در دسترس است، اما گوگل به آن به‌موقع پاسخ نداد.';
      }
      status.textContent = messages[error.message] || 'سرور اتصال را تأیید نکرد.';
      const endpoint = googleDeploymentUrl(connection.scriptUrl);
      if (endpoint && /^connect-/.test(error.message)) {
        check.href = endpoint;
        check.hidden = false;
      }
    } finally {
      connectingAccounting = false;
      buttons.forEach((action) => { action.disabled = false; });
    }
  }
  async function pullPrices(loud) {
    try {
      const j = await api('getPrices', {});
      let n = 0;
      let customAdded = false;
      (j.prices || []).forEach((row) => {
        let f = allFlowers().find((x) => x.id === row.id || x.name === row.name);
        if (!f && /^my-[a-z0-9]+$/i.test(row.id) && typeof row.name === 'string') {
          f = { id: row.id, name: row.name, color: SWATCH[0] };
          custom.push(f);
          customAdded = true;
        }
        if (!f || !row.price) return;
        const cur = prices[f.id];
        if (!cur || (row.date && row.date > cur.d)) { prices[f.id] = { p: Number(row.price), d: row.date || new Date().toISOString() }; n++; }
      });
      if (customAdded) store.set('custom', custom);
      savePrices();
      if (loud) toast(n ? `${faD(n)} قیمت به‌روز شد` : 'قیمت‌ها به‌روز هستند');
      if (n && tab === 'prices' && !Object.keys(dirtyPrices).length) render();
    } catch (e) { if (loud) toast('دریافت قیمت‌ها از گوگل شیت انجام نشد'); }
  }

  async function syncSavedPrices() {
    if (!pendingPrices.size || !settings.scriptUrl) return;
    const sent = [...pendingPrices.values()];
    await api('savePrices', { prices: sent });
    for (const row of sent) if (pendingPrices.get(row.id) === row) pendingPrices.delete(row.id);
    store.set('pending-prices', [...pendingPrices.values()]);
  }

  // ==========================================================
  //  رویدادها
  // ==========================================================
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    switch (a) {
      case 'new': openWizard(); break;
      case 'tab':
        tab = b.dataset.tab; render(); window.scrollTo(0, 0);
        if (tab === 'prices') refreshMarket();
        break;
      case 'price-mode': priceMode = b.dataset.mode; render(); break;
      case 'refresh-market': refreshMarket(true); break;
      case 'go-settings': tab = 'settings'; render(); window.scrollTo(0, 0); break;
      case 'go-orders': tab = 'orders'; render(); break;
      case 'hide-hint': ui.installHint = false; store.set('ui', ui); render(); break;
      case 'open-order': orderSheet(b.dataset.id); break;
      case 'wiz-close':
        if (draft && (draft.flowers.length || draft.customer) && !orders.some((o) => o.id === draft.id) && !confirm('سفارش ذخیره نشده؛ بسته شود؟')) return;
        closeWizard(); break;
      case 'wiz-back': if (step === 0) { $('[data-a="wiz-close"]').click(); } else go(step - 1); break;
      case 'goto': go(Number(b.dataset.step)); break;
      case 'next': go(step + 1); break;
      case 'cat': cat = b.dataset.cat; document.querySelectorAll('[data-a="cat"]').forEach((x) => x.setAttribute('aria-pressed', x === b)); refreshGrid(); break;
      case 'pick': flowerSheet(b.dataset.id); break;
      case 'add-flower': addFlowerSheet(); break;
      case 'pack': {
        const k = b.dataset.k, i = draft.packs.findIndex((p) => p.type === k);
        if (i >= 0) draft.packs.splice(i, 1); else draft.packs.push({ type: k, label: '', qty: 1, unit: 0 });
        renderWizard();
        if (i < 0) setTimeout(() => { const rows = document.querySelectorAll('#pack-rows .row'); rows[rows.length - 1]?.querySelector('[data-f="unit"]').focus(); }, 60);
        break;
      }
      case 'rm-pack': draft.packs.splice(Number(b.dataset.i), 1); renderWizard(); break;
      case 'pq': {
        const row = b.closest('.row'), item = draft.packs[Number(row.dataset.i)];
        item.qty = Math.max(1, item.qty + Number(b.dataset.d));
        row.querySelector('[data-f="qty"]').value = faD(item.qty); refreshFoot(); break;
      }
      case 'sup': {
        const n = b.dataset.name, i = draft.supplies.findIndex((s) => s.name === n && !s.custom);
        if (i >= 0) draft.supplies.splice(i, 1); else draft.supplies.push({ name: n, unit: 0 });
        renderWizard();
        if (i < 0) setTimeout(() => { const rows = document.querySelectorAll('#sup-rows .row'); rows[rows.length - 1]?.querySelector('[data-f="unit"]').focus(); }, 60);
        break;
      }
      case 'sup-custom':
        draft.supplies.push({ name: '', unit: 0, custom: true }); renderWizard();
        setTimeout(() => { const rows = document.querySelectorAll('#sup-rows .row'); rows[rows.length - 1]?.querySelector('[data-f="name"]').focus(); }, 60);
        break;
      case 'rm-sup': draft.supplies.splice(Number(b.dataset.i), 1); renderWizard(); break;
      case 'order-message': openOrderMessage({ ...draft, price: totals().price }); break;
      case 'import-message-template': $('#s-message-template').click(); break;
      case 'save-quote':
      case 'finalize-order': {
        const final = b.dataset.a === 'finalize-order';
        if (final && !draft.expense && !draft.flowers.length) { go(1); toast('حداقل یک گل انتخاب کن'); return; }
        const t = totals();
        const expense = draft.expense ? { topic: draft.expense.topic.trim(), amount: final ? t.expense : draft.expense.amount } : null;
        const existing = orders.find((order) => order.id === draft.id);
        const copyAsDraft = !final && existing && (isFinalOrder(existing) || existing.synced);
        const now = new Date().toISOString();
        const saved = {
          ...draft, id: copyAsDraft ? uid() : draft.id, createdAt: copyAsDraft ? now : draft.createdAt,
          customer: draft.customer.trim(), supplies: draft.supplies.filter((s) => s.unit || s.name),
          expense, cost: t.cost, price: t.price, profit: t.profit,
          status: final ? (expense ? 'expense' : 'final') : 'draft',
          synced: false, cloudSynced: false, updatedAt: now, legacyTotals: null,
        };
        const previous = orders;
        orders = existing && !copyAsDraft
          ? orders.map((order) => order.id === saved.id ? saved : order)
          : [...orders, saved];
        if (!saveOrders()) { orders = previous; return; }
        closeWizard();
        if (final && settings.scriptUrl) {
          await syncOrder(saved, true);
          render();
        } else if (!final && settings.sharedOrders) {
          await syncDraftOrder(saved, true);
          await syncWorkspace();
          if (tab === 'orders') render();
        } else {
          toast(final ? (expense ? 'هزینه روی گوشی ذخیره شد' : 'سفارش نهایی روی گوشی ذخیره شد') : 'پیش‌نویس روی گوشی ذخیره شد');
        }
        break;
      }
      case 'save-prices': {
        const list = Object.entries(dirtyPrices).filter(([, v]) => v);
        list.forEach(([id, v]) => rememberPrice(id, v, (prices[id] && prices[id].per) || 'stem', prices[id] && prices[id].size));
        Object.keys(dirtyPrices).forEach((k) => delete dirtyPrices[k]);
        render();
        toast(`${faD(list.length)} قیمت ذخیره شد`);
        for (const [id] of list) pendingPrices.set(id, { id, name: byId(id)?.name || id, price: priceFor(prices[id], 'stem', prices[id].size), date: prices[id].d });
        store.set('pending-prices', [...pendingPrices.values()]);
        syncSavedPrices().catch(() => toast('قیمت‌ها روی گوشی ذخیره شد و پس از اتصال ارسال می‌شود'));
        break;
      }
      case 'pull-prices': pullPrices(true); break;
      case 'test-conn': await connectAccounting(b, false); break;
      case 'pair-accounting': await connectAccounting(b, true); break;
      case 'pair-accounting-ios': await connectAccounting(b, true, true); break;
      case 'sync-all': syncPending(true); break;
      case 'sync-accounting': await syncAccounting(b); break;
      case 'sync-workspace': await syncWorkspace(true); break;
    }
  });
  $('#scrim').addEventListener('click', closeSheet);

  // کشیدن باتم‌شیت به پایین برای بستن
  (function dragToClose() {
    const sh = $('#sheet'); let y0 = null, dy = 0;
    sh.addEventListener('touchstart', (e) => { if (sh.scrollTop > 0 || e.target.closest('input,textarea')) return; y0 = e.touches[0].clientY; dy = 0; sh.style.transition = 'none'; }, { passive: true });
    sh.addEventListener('touchmove', (e) => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
    sh.addEventListener('touchend', () => { if (y0 == null) return; sh.style.transition = ''; sh.style.transform = ''; if (dy > 110) closeSheet(); y0 = null; });
  })();

  // ---------- به‌روزرسانی برنامه در زمان مناسب ----------
  function editingConnection() {
    if (tab !== 'settings') return false;
    return Boolean($('#s-accounting-code').value.trim()) ||
      $('#s-url').value.trim() !== settings.scriptUrl || $('#s-token').value.trim() !== settings.token;
  }

  function applyAppUpdate() {
    if (!pendingAppUpdate || reloadingApp || document.hidden || draft || $('#sheet').classList.contains('open') ||
      editingConnection() || connectingAccounting || accountingBusy || workspaceSync || sheetRequests || Object.keys(dirtyPrices).length) return;
    reloadingApp = true;
    location.reload();
  }

  function startAppUpdates() {
    const workers = navigator.serviceWorker;
    let hadController = Boolean(workers.controller);
    let lastCheck = 0;
    const markReady = () => {
      pendingAppUpdate = true;
      applyAppUpdate();
    };
    workers.addEventListener('controllerchange', () => {
      if (hadController) markReady();
      hadController = Boolean(workers.controller);
    });
    workers.addEventListener('message', (e) => {
      if (e.source === workers.controller && e.data?.type === 'JUFEL_UPDATE_READY') markReady();
    });
    workers.register('sw.js', { updateViaCache: 'none' }).then((registration) => {
      async function check() {
        if (document.hidden) return;
        applyAppUpdate();
        if (reloadingApp || !navigator.onLine || Date.now() - lastCheck < 15000) return;
        lastCheck = Date.now();
        try { await registration.update(); } catch { /* Leave the offline copy available. */ }
        if (!registration.installing && !registration.waiting) {
          workers.controller?.postMessage({ type: 'JUFEL_CHECK_UPDATE' });
        }
      }
      document.addEventListener('visibilitychange', check);
      window.addEventListener('pageshow', check);
      window.addEventListener('online', check);
      setInterval(check, 120000);
      check();
    }).catch(() => {});
  }

  // ---------- شروع ----------
  render();
  if (settings.scriptUrl) resumeWorkspace();
  if (!previewFeed) {
    refreshMarket();
    setInterval(() => { if (!document.hidden) refreshMarket(); }, marketInterval);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshMarket(); });
    window.addEventListener('online', () => refreshMarket(true));
  }
  window.addEventListener('online', resumeWorkspace);
  window.addEventListener('offline', stopWorkspaceLive);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopWorkspaceLive();
    else resumeWorkspace();
  });
  window.addEventListener('pagehide', stopWorkspaceLive);
  window.addEventListener('pageshow', openWorkspaceLive);
  setInterval(() => {
    if (document.hidden || !navigator.onLine || !settings.sharedOrders) return;
    const interval = canOpenWorkspaceLive() && !liveWorkspaceReady ? 10000 : 60000;
    if (Date.now() - lastWorkspaceSync >= interval) syncWorkspace();
  }, 10000);
  if (!previewFeed && 'serviceWorker' in navigator && location.protocol !== 'file:') startAppUpdates();
})();
