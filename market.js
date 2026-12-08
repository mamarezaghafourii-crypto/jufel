(function () {
  'use strict';

  const url = 'https://anguor.com/flower-day-price/';
  const normalize = (text) => String(text).normalize('NFKC')
    .replace(/[\u200c\u200d\s]/g, '').replace(/ي|ى/g, 'ی').replace(/ك/g, 'ک');
  const catalogue = {
    'رز هلندی': 'rose-holland', 'رز ایرانی': 'rose-iran', 'رز مینیاتور': 'rose-spray',
    'آلسترومریا': 'alstroemeria', 'آنتریوم': 'anthurium', 'آنتوریوم': 'anthurium',
    'گلایول': 'gladiolus', 'گلایل': 'gladiolus', 'مریم دزفول': 'tuberose', 'آفتابگردان': 'sunflower',
    'داوودی خوشه ای': 'chrys-spray', 'ژیپسوفیلا': 'gypsophila', 'ژربرا': 'gerbera',
    'نرگس': 'narcissus', 'آنمون': 'anemone', 'شیپوری هلندی': 'calla', 'شب بو': 'stock',
    'زنبق هلندی': 'iris', 'لیلیوم': 'lilium', 'فریزیا': 'freesia', 'لیسانتوس': 'lisianthus',
    'لیسیانتوس': 'lisianthus', 'میخک شاخه ای': 'carnation', 'هورتانسیا': 'hydrangea',
    'گل آستر': 'aster', 'گل استرلیتزیا': 'strelitzia', 'پیونی': 'peony', 'لاله': 'tulip',
  };
  const ids = new Map(Object.entries(catalogue).map(([name, id]) => [normalize(name), id]));

  function day(date) {
    const parts = new Intl.DateTimeFormat('en-CA-u-ca-persian', {
      year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran',
    }).formatToParts(date);
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('/');
  }

  function expired(feed, now = new Date()) {
    const cutoff = day(new Date(now.getTime() - 9 * 24 * 60 * 60 * 1000));
    return feed?.status === 'expired' || (feed?.publishedDay && feed.publishedDay < cutoff);
  }

  function orderPrices(feed, allowSample = false) {
    if (!feed || (!allowSample && (feed.status !== 'ok' || feed.publishedDay !== day(new Date())))) return {};
    const candidates = new Map();
    for (const row of feed.rows) {
      const id = ids.get(normalize(row.name));
      if (!id) continue;
      const rows = candidates.get(id) || [];
      rows.push(row);
      candidates.set(id, rows);
    }

    const result = {};
    for (const [id, rows] of candidates) {
      if (rows.length !== 1) continue;
      const [row] = rows;
      const unit = normalize(row.unit).replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))
        .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
      const match = unit.match(/^(?:هر)?(?:دسته)?([1-9]\d{0,3})(?:شاخه|تایی|عددی)$/);
      const size = match ? Number(match[1]) : 1;
      if (!match && !/^(?:هر)?شاخه$/.test(unit)) continue;
      const quote = row.quotes.find(q => !q.detail);
      if (!quote) continue;
      result[id] = { p: quote.amount, per: size === 1 ? 'stem' : 'bunch', size, market: true, grade: quote.grade };
    }
    return result;
  }

  function valid(feed) {
    return feed && ['ok', 'snapshot', 'unavailable'].includes(feed.status) &&
      typeof feed.published === 'string' && /^\d{4}\/\d{2}\/\d{2}$/.test(feed.publishedDay) &&
      Array.isArray(feed.rows) && feed.rows.length > 0 && feed.rows.every(row =>
        row && typeof row.name === 'string' && typeof row.unit === 'string' &&
        Array.isArray(row.quotes) && row.quotes.length > 0 && row.quotes.every(quote =>
          quote && typeof quote.grade === 'string' && typeof quote.detail === 'string' &&
          Number.isSafeInteger(quote.amount) && quote.amount > 0));
  }

  window.JufelMarket = { url, normalize, day, expired, orderPrices, valid };
})();
