/**
 * دفتر گل — اتصال به گوگل شیت
 * ------------------------------------------------------------
 * ۱. در گوگل شیت: Extensions ← Apps Script و این کد را جایگزین کن.
 * ۲. یک بار تابع setup را Run کن تا برگه‌ها ساخته شوند.
 * ۳. Deploy ← New deployment ← Web app
 *      Execute as: Me   |   Who has access: Anyone
 * ۴. در شیت، از منوی «ژوفل» کد اتصال را بگیر و در تنظیمات اپ وارد کن.
 */

const ORDERS = 'سفارش‌ها';
const PRICES = 'قیمت روز';
const EXPENSES = 'هزینه ژوفل';
const APP_ORDERS = 'داده‌های اپ ژوفل';
const APP_ORDER_HEAD = ['شناسه', 'وضعیت', 'آخرین تغییر', ...Array.from({ length: 8 }, (_, i) => 'جزئیات ' + (i + 1))];
const ORDER_PAGE_SIZE = 20;

const ORDER_HEAD = ['شناسه', 'تاریخ', 'سفارش‌دهنده', 'تلفن', 'زمان تحویل', 'هزینه گل', 'بسته‌بندی', 'ملزومات',
  'بهای تمام‌شده', 'درصد سود', 'سود', 'قیمت اعلامی', 'برگه پروژه', 'یادداشت', 'آخرین به‌روزرسانی'];
const PRICING_COLUMNS = [
  { key: 'snapp', title: 'مبلغ اسنپ', format: '#,##0' },
  { key: 'directCost', title: 'جمع هزینه‌های مستقیم', format: '#,##0' },
  { key: 'commissionRate', title: 'درصد کارمزد سایت', format: '0.00%' },
  { key: 'commission', title: 'مبلغ کارمزد سایت', format: '#,##0' },
  { key: 'holdingRate', title: 'درصد خواب پول', format: '0.00%' },
  { key: 'holding', title: 'مبلغ خواب پول', format: '#,##0' },
  { key: 'manualPrice', title: 'قیمت فروش دستی', format: '#,##0' },
  { key: 'margin', title: 'حاشیه سود خالص', format: '0.00%' },
];
const PRICE_HEAD = ['شناسه', 'گل', 'قیمت خرید هر شاخه (تومان)', 'تاریخ به‌روزرسانی'];
const EXPENSE_HEAD = ['تاریخ', 'ماه شمسی', 'موضوع هزینه', 'مبلغ (تومان)', 'یادداشت', 'شناسه'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('ژوفل')
    .addItem('کد اتصال اپ', 'showJufelPairing')
    .addToUi();
}

function showJufelPairing() {
  const ui = SpreadsheetApp.getUi();
  const boundJufelProject = '1XcFMSXrjtQOxp6OEOHDCnb0C4HXXws6H6cKVNbexpm0MVXzREYjM6LNo';
  const url = ScriptApp.getScriptId() === boundJufelProject
    ? 'https://script.google.com/macros/s/AKfycbypmdcEXmV7-K6zcQQZ-QjeNreQdXeoDbLGVN6DIH0rhBKgdNKSeNiDIv2uKJi6Lodq/exec'
    : ScriptApp.getService().getUrl();
  if (!url || !url.endsWith('/exec')) {
    ui.alert('Web App ژوفل هنوز منتشر نشده است.');
    return;
  }
  const properties = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let token;
  try {
    properties.setProperty('JUFEL_SPREADSHEET_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
    token = properties.getProperty('JUFEL_WEB_APP_TOKEN');
    if (!token) {
      token = Utilities.getUuid() + Utilities.getUuid();
      properties.setProperty('JUFEL_WEB_APP_TOKEN', token);
    }
  } finally {
    lock.releaseLock();
  }
  const view = HtmlService.createTemplate(`<!doctype html><meta charset="utf-8">
    <body dir="rtl" style="font:15px Arial,sans-serif;padding:16px">
      <p>کد کامل را در تنظیمات اپ ژوفل روی آیفون وارد کن. این کد دسترسی به حسابداری ژوفل می‌دهد.</p>
      <textarea id="code" dir="ltr" readonly style="box-sizing:border-box;width:100%;height:100px;padding:8px"><?= code ?></textarea>
      <button onclick="const input=document.getElementById('code');input.select();document.execCommand('copy');">کپی کد اتصال</button>
    </body>`);
  view.code = JSON.stringify({ url, token });
  ui.showModalDialog(view.evaluate().setWidth(430).setHeight(245), 'کد اتصال اپ ژوفل');
}

function jufelWorkbook_() {
  const id = PropertiesService.getScriptProperties().getProperty('JUFEL_SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

// ---------------------------------------------------------------
function doGet() {
  return json({ ok: true, msg: 'دفتر گل وصل است', sharedOrders: true, expenses: true });
}

function doPost(e) {
  const requestId = e.parameter?.jufelReply;
  const isForm = /^[0-9a-f]{32}$/.test(requestId || '');
  const reply = (result) => isForm ? formReply_(requestId, result) : json(result);
  let body;
  try { body = JSON.parse(isForm ? e.parameter.jufelRequest : e.postData.contents); }
  catch { return reply({ ok: false, error: 'bad-json' }); }
  const token = PropertiesService.getScriptProperties().getProperty('JUFEL_WEB_APP_TOKEN');
  if (!token || body?.token !== token) return reply({ ok: false, error: 'bad-token' });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    switch (body.action) {
      case 'ping': return reply({ ok: true, accounting: true, sharedOrders: true, expenses: true });
      case 'saveOrder':
      case 'saveOrderPricing':
        if (body.order?.status !== 'final') return reply({ ok: false, error: 'order-not-final' });
        return reply(saveSharedOrder_(body.order));
      case 'saveExpense':
        if (body.order?.status !== 'expense') return reply({ ok: false, error: 'invalid-expense' });
        return reply(saveSharedOrder_(body.order));
      case 'saveDraftOrder':
        if (body.order?.status !== 'draft') return reply({ ok: false, error: 'invalid-order' });
        return reply(saveSharedOrder_(body.order));
      case 'deleteDraftOrder': return reply(deleteSharedDraft_(body.id, body.updatedAt));
      case 'getOrders': return reply(getSharedOrders_(body.after));
      case 'getPrices': return reply({ ok: true, prices: getPrices() });
      case 'savePrices': upsertPrices(body.prices || []); return reply({ ok: true });
      default: return reply({ ok: false, error: 'unknown-action' });
    }
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function formReply_(requestId, result) {
  // The response can only be delivered to the published Jufel origin.
  const message = JSON.stringify({ type: 'jufel-accounting-reply', requestId, result })
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return HtmlService.createHtmlOutput(
    '<!doctype html><meta charset="utf-8"><script>window.top.postMessage(' +
      message + ', "https://mamarezaghafourii-crypto.github.io")</script>'
  ).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------
//  راه‌اندازی اولیه: ساخت برگه‌ها و فهرست گل‌ها
// ---------------------------------------------------------------
function setup() {
  const workbook = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('JUFEL_SPREADSHEET_ID', workbook.getId());
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    pricingColumns_(ordersSheet_());
    expenseSheet_();
    const sh = pricesSheet_();
    if (sh.getLastRow() < 2) {
      const rows = FLOWER_LIST.map(([id, name]) => [id, name, '', '']);
      sh.getRange(2, 1, rows.length, 4).setValues(rows);
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  workbook.toast('برگه‌ها آماده‌اند');
}

function ordersSheet_() {
  const ss = jufelWorkbook_();
  let sh = ss.getSheetByName(ORDERS);
  if (!sh) {
    sh = ss.insertSheet(ORDERS, 0);
    sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, ORDER_HEAD.length).setValues([ORDER_HEAD])
      .setFontWeight('bold').setBackground('#2B1A2F').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    sh.hideColumns(1);
    sh.getRange('F:L').setNumberFormat('#,##0');
    sh.setColumnWidth(3, 160); sh.setColumnWidth(13, 170); sh.setColumnWidth(14, 220);
  }
  return sh;
}

function pricingColumns_(sh) {
  const lastColumn = Math.max(sh.getLastColumn(), ORDER_HEAD.length);
  const headers = sh.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
  const missing = PRICING_COLUMNS.filter(({ title }) => !headers.includes(title));
  if (missing.length) {
    const extra = lastColumn + missing.length - sh.getMaxColumns();
    if (extra > 0) sh.insertColumnsAfter(sh.getMaxColumns(), extra);
    sh.getRange(1, lastColumn + 1, 1, missing.length)
      .setValues([missing.map(({ title }) => title)])
      .setFontWeight('bold').setBackground('#2B1A2F').setFontColor('#FFFFFF');
    missing.forEach(({ title, format }, index) => {
      const column = lastColumn + 1 + index;
      headers.push(title);
      sh.getRange(2, column, sh.getMaxRows() - 1, 1).setNumberFormat(format);
      sh.setColumnWidth(column, 150);
    });
  }
  return PRICING_COLUMNS.map(({ key, title }) => ({ key, column: headers.indexOf(title) + 1 }));
}

function pricesSheet_() {
  const ss = jufelWorkbook_();
  let sh = ss.getSheetByName(PRICES);
  if (!sh) {
    sh = ss.insertSheet(PRICES, 1);
    sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, PRICE_HEAD.length).setValues([PRICE_HEAD])
      .setFontWeight('bold').setBackground('#2E6A45').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    sh.hideColumns(1);
    sh.getRange('C:C').setNumberFormat('#,##0');
    sh.getRange('D:D').setNumberFormat('yyyy/mm/dd hh:mm');
    sh.setColumnWidth(2, 200); sh.setColumnWidth(3, 190); sh.setColumnWidth(4, 160);
  }
  return sh;
}

function expenseSheet_() {
  const ss = jufelWorkbook_();
  let sheet = ss.getSheetByName(EXPENSES);
  if (!sheet) {
    sheet = ss.insertSheet(EXPENSES);
    sheet.setRightToLeft(true);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, EXPENSE_HEAD.length).setValues([EXPENSE_HEAD])
      .setFontWeight('bold').setBackground('#2B1A2F').setFontColor('#FFFFFF');
    sheet.getRange('A:B').setNumberFormat('@');
    sheet.getRange('D:D').setNumberFormat('#,##0');
    sheet.getRange('F:F').setNumberFormat('@');
    sheet.getRange('H1').setValue('جمع هزینه‌های فیلترشده (تومان)').setFontWeight('bold');
    sheet.getRange('I1').setFormula('=SUBTOTAL(109,D2:D)').setNumberFormat('#,##0').setFontWeight('bold');
    sheet.setColumnWidths(1, 2, 120);
    sheet.setColumnWidth(3, 240);
    sheet.setColumnWidth(4, 140);
    sheet.setColumnWidth(5, 270);
    sheet.setColumnWidth(8, 225);
    sheet.getRange(1, 1, sheet.getMaxRows(), EXPENSE_HEAD.length).createFilter();
    sheet.hideColumns(6);
  }
  if (sheet.getRange(1, 1, 1, EXPENSE_HEAD.length).getValues()[0].join('|') !== EXPENSE_HEAD.join('|')) {
    throw new Error('Invalid Jufel expenses sheet');
  }
  return sheet;
}

function accountingRow_(sheet, id, column = 1) {
  const count = (sheet?.getLastRow() || 0) - 1;
  if (count < 1) return 0;
  const index = sheet.getRange(2, column, count, 1).getValues().findIndex(([value]) => String(value) === id);
  return index < 0 ? 0 : index + 2;
}

function saveExpense_(order) {
  const sheet = expenseSheet_();
  const row = accountingRow_(sheet, order.id, 6) || sheet.getLastRow() + 1;
  sheet.getRange(row, 1, 1, EXPENSE_HEAD.length).setValues([[
    order.date, order.date.slice(0, 7), sheetText_(order.expense.topic), order.expense.amount,
    sheetText_(order.note), order.id,
  ]]);
  return { ok: true, sheet: EXPENSES };
}

function appOrdersSheet_(create) {
  const ss = jufelWorkbook_();
  let sheet = ss.getSheetByName(APP_ORDERS);
  if (!sheet && create) {
    sheet = ss.insertSheet(APP_ORDERS);
    sheet.getRange(1, 1, 1, APP_ORDER_HEAD.length).setValues([APP_ORDER_HEAD]);
    sheet.hideSheet();
  }
  if (sheet && sheet.getRange(1, 1, 1, 3).getValues()[0].join('|') !== APP_ORDER_HEAD.slice(0, 3).join('|')) {
    throw new Error('Invalid shared orders sheet');
  }
  return sheet;
}

function orderId_(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(id);
}

function orderTime_(value) {
  const d = new Date(value || NaN);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}

function appOrderRows_(sheet) {
  return sheet && sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, APP_ORDER_HEAD.length).getValues() : [];
}

function writeAppOrder_(sheet, index, id, status, updatedAt, data = '') {
  const parts = Array.from({ length: APP_ORDER_HEAD.length - 3 }, (_, i) => {
    const piece = data.slice(i * 40000, (i + 1) * 40000);
    // Prefix each piece so Sheets treats it as text even if it starts with "=" or a digit.
    return piece ? 'j:' + piece : '';
  });
  const row = index < 0 ? sheet.getLastRow() + 1 : index + 2;
  sheet.getRange(row, 1, 1, APP_ORDER_HEAD.length).setValues([[id, status, updatedAt, ...parts]]);
  SpreadsheetApp.flush();
  return { ok: true };
}

function orderData_(row) {
  try { return JSON.parse(row.slice(3).map((part) => String(part).slice(2)).join('')); }
  catch { return null; }
}

function closedOrder_(status) {
  return status === 'final' || status === 'expense';
}

function saveSharedOrder_(order) {
  if (!orderId_(order.id) || !order.totals || !Array.isArray(order.flowers) ||
      !Array.isArray(order.packs) || !Array.isArray(order.supplies) || typeof order.customer !== 'string') {
    return { ok: false, error: 'invalid-order' };
  }
  if (order.status === 'expense') {
    const topic = typeof order.expense?.topic === 'string' ? order.expense.topic.trim() : '';
    const amount = order.expense?.amount;
    const date = String(order.date || '').replace(/[۰-۹]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
    if (!topic || topic.length > 160 || !Number.isSafeInteger(amount) || amount <= 0 ||
        !/^\d{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(date)) {
      return { ok: false, error: 'invalid-expense' };
    }
    order = { ...order, date, expense: { topic, amount },
      totals: { ...order.totals, cost: amount, price: 0, profit: -amount } };
  } else if (order.status === 'final' && order.expense) {
    return { ok: false, error: 'invalid-order' };
  }
  const updatedAt = orderTime_(order.updatedAt) || new Date().toISOString();
  const data = JSON.stringify({ ...order, updatedAt });
  if (data.length > (APP_ORDER_HEAD.length - 3) * 40000) {
    return { ok: false, error: 'order-too-large' };
  }
  const sheet = appOrdersSheet_(true);
  const rows = appOrderRows_(sheet);
  const index = rows.findIndex((r) => String(r[0]) === order.id);
  const saved = rows[index];
  const savedStatus = saved?.[1];
  if (order.status === 'draft' && (closedOrder_(savedStatus) || savedStatus === 'deleted')) return { ok: true, superseded: true };
  if (closedOrder_(order.status) && order.status !== savedStatus) {
    if (closedOrder_(savedStatus)) return { ok: false, error: 'order-type-conflict' };
    const previousAccounting = order.status === 'expense'
      ? accountingRow_(jufelWorkbook_().getSheetByName(ORDERS), order.id)
      : accountingRow_(jufelWorkbook_().getSheetByName(EXPENSES), order.id, 6);
    if (previousAccounting) return { ok: false, error: 'order-type-conflict' };
  }
  if (saved?.[1] === order.status && orderTime_(saved[2]) > updatedAt) return { ok: true, superseded: true };
  let accounting;
  if (order.status === 'final') accounting = saveOrder(order);
  if (order.status === 'expense') accounting = saveExpense_(order);
  const backup = writeAppOrder_(sheet, index, order.id, order.status, updatedAt, data);
  return accounting || backup;
}

function deleteSharedDraft_(id, date) {
  if (!orderId_(id)) return { ok: false, error: 'invalid-order' };
  const sheet = appOrdersSheet_(true);
  const rows = appOrderRows_(sheet);
  const index = rows.findIndex((row) => String(row[0]) === id);
  if (closedOrder_(rows[index]?.[1])) return { ok: true, superseded: true };
  const updatedAt = orderTime_(date) || new Date().toISOString();
  return writeAppOrder_(sheet, index, id, 'deleted', updatedAt);
}

function getSharedOrders_(after) {
  const ss = jufelWorkbook_();
  const appRows = new Map(appOrderRows_(appOrdersSheet_(false)).filter((row) => row[0]).map((row) => [String(row[0]), row]));
  const summary = ss.getSheetByName(ORDERS)?.getDataRange().getValues() || [];
  const headers = summary.shift() || [];
  const accounting = new Map(summary.filter((row) => row[0]).map((row) => [String(row[0]), row]));
  const ids = [...new Set([...accounting.keys(), ...appRows.keys()])].filter((id) => !after || id > after).sort();
  const page = ids.slice(0, ORDER_PAGE_SIZE);
  const orders = page.map((id) => {
    const row = appRows.get(id);
    if (closedOrder_(row?.[1])) return orderData_(row) || legacySharedOrder_(ss, id, accounting.get(id), headers);
    const oldOrder = accounting.get(id);
    if (oldOrder) return legacySharedOrder_(ss, id, oldOrder, headers);
    if (row?.[1] === 'deleted') return { id, status: 'deleted', updatedAt: orderTime_(row[2]) };
    return row && orderData_(row);
  }).filter(Boolean);
  return { ok: true, orders, next: ids.length > page.length ? page[page.length - 1] : '' };
}

function legacySharedOrder_(ss, id, row, headers) {
  if (!row) return null;
  const details = ss.getSheetByName(String(row[12] || ''))?.getDataRange().getValues() || [];
  const items = (group) => details.slice(7).filter((entry) => entry[0] === group)
    .map((entry) => ({ name: String(entry[1] || ''), qty: Number(entry[2]) || 1, unit: Number(entry[3]) || 0 }));
  const pricing = Object.fromEntries(PRICING_COLUMNS.map(({ key, title }) => [key, row[headers.indexOf(title)]]));
  if (pricing.manualPrice === '') pricing.manualPrice = null;
  return {
    id, status: 'final', customer: String(row[2] || ''), phone: String(row[3] || ''),
    due: String(row[4] || ''), note: String(row[13] || ''),
    date: row[1] instanceof Date ? '' : String(row[1] || ''),
    createdAt: row[1] instanceof Date ? orderTime_(row[1]) : '',
    updatedAt: orderTime_(row[14]), legacy: true, markup: Number(row[9]) * 100 || 0,
    totals: { flowers: Number(row[5]), packs: Number(row[6]), supplies: Number(row[7]),
      cost: Number(row[8]), profit: Number(row[10]), price: Number(row[11]) },
    flowers: items('گل'), packs: items('بسته‌بندی'), supplies: items('ملزومات'), pricing,
  };
}

// ---------------------------------------------------------------
//  ذخیره‌ی سفارش: یک ردیف در «سفارش‌ها» + یک برگه‌ی جدا به اسم مشتری
// ---------------------------------------------------------------
function saveOrder(o) {
  const ss = jufelWorkbook_();
  const sum = ordersSheet_();
  const columns = pricingColumns_(sum);
  const t = o.totals;
  const details = o.pricing || {};
  const commission = details.commission ?? 0;
  const holding = details.holding ?? 0;
  const pricing = {
    snapp: details.snapp ?? 0,
    directCost: t.cost - commission - holding,
    commissionRate: details.commissionRate ?? 0,
    commission,
    holdingRate: details.holdingRate ?? 0,
    holding,
    manualPrice: details.manualPrice ?? '',
    margin: details.margin ?? (t.price > 0 ? t.profit / t.price : ''),
  };
  const ids = sum.getLastRow() > 1 ? sum.getRange(2, 1, sum.getLastRow() - 1, 1).getValues().map((r) => String(r[0])) : [];
  const idx = ids.indexOf(o.id);
  const rowNum = idx >= 0 ? idx + 2 : sum.getLastRow() + 1;

  // برگه‌ی پروژه
  let sheetName = idx >= 0 ? String(sum.getRange(rowNum, 13).getDisplayValue()) : '';
  let sh = sheetName ? ss.getSheetByName(sheetName) : null;
  if (!sh) {
    sheetName = uniqueName_(ss, clean_(o.customer + ' ' + String(o.date).replace(/\//g, '-')));
    sh = ss.insertSheet(sheetName);
  }
  writeProject_(sh, o, pricing);

  const link = '=HYPERLINK("#gid=' + sh.getSheetId() + '","' + sheetName.replace(/"/g, '') + '")';
  const row = [o.id, o.date, sheetText_(o.customer), o.phone ? "'" + o.phone : '', sheetText_(o.due), t.flowers, t.packs, t.supplies,
    t.cost, pricing.manualPrice === '' ? o.markup / 100 : '', t.profit, t.price, link, sheetText_(o.note), new Date()];
  sum.getRange(rowNum, 1, 1, row.length).setValues([row]);
  columns.forEach(({ key, column }) => sum.getRange(rowNum, column).setValue(pricing[key]));
  sum.getRange(rowNum, 10).setNumberFormat('0%');
  sum.getRange(rowNum, 15).setNumberFormat('yyyy/mm/dd hh:mm');

  // قیمت خرید گل‌های این سفارش، قیمت روز هم می‌شود
  upsertPrices((o.flowers || []).filter((f) => f.id).map((f) => ({ id: f.id, name: f.name, price: f.unit, date: o.createdAt })));
  SpreadsheetApp.flush();
  return { ok: true, sheet: sheetName };
}

function writeProject_(sh, o, pricing) {
  sh.clear();
  sh.setRightToLeft(true);
  const t = o.totals;
  sh.getRange('A1').setValue(sheetText_(o.customer)).setFontSize(18).setFontWeight('bold');
  const info = [['تاریخ', o.date], ['تلفن', o.phone ? "'" + o.phone : ''],
    ['زمان تحویل', sheetText_(o.due)], ['یادداشت', sheetText_(o.note)]];
  sh.getRange(2, 1, info.length, 2).setValues(info);
  sh.getRange(2, 1, info.length, 1).setFontColor('#6F5B72');

  const start = 7;
  const head = [['بخش', 'آیتم', 'تعداد', 'قیمت خرید واحد', 'جمع']];
  sh.getRange(start, 1, 1, 5).setValues(head).setFontWeight('bold').setBackground('#F7DDE8');
  const rows = [];
  (o.flowers || []).forEach((x) => rows.push(['گل', sheetText_(x.name), x.qty, x.unit, x.qty * x.unit]));
  (o.packs || []).forEach((x) => rows.push(['بسته‌بندی', sheetText_(x.name), x.qty, x.unit, x.qty * x.unit]));
  (o.supplies || []).forEach((x) => rows.push(['ملزومات', sheetText_(x.name), x.qty, x.unit, x.qty * x.unit]));
  if (rows.length) sh.getRange(start + 1, 1, rows.length, 5).setValues(rows);

  const r = start + rows.length + 2;
  const tot = [
    ['', 'جمع گل‌ها', '', '', t.flowers],
    ['', 'جمع بسته‌بندی', '', '', t.packs],
    ['', 'جمع ملزومات', '', '', t.supplies],
    ['', 'مبلغ اسنپ', '', '', pricing.snapp],
    ['', 'جمع هزینه‌های مستقیم', '', '', pricing.directCost],
    ['', 'کارمزد سایت', pricing.commissionRate, '', pricing.commission],
    ['', 'خواب پول', pricing.holdingRate, '', pricing.holding],
    ['', 'بهای تمام‌شده', '', '', t.cost],
    ['', 'سود خالص', pricing.margin, '', t.profit],
    ['', pricing.manualPrice === '' ? 'قیمت اعلامی به مشتری' : 'قیمت فروش دستی به مشتری', '', '', t.price],
  ];
  sh.getRange(r, 1, tot.length, 5).setValues(tot);
  const priceRow = r + tot.length - 1;
  sh.getRange(priceRow - 2, 2, 1, 4).setFontWeight('bold');
  sh.getRange(priceRow - 1, 2, 1, 4).setFontColor('#2E6A45').setFontWeight('bold');
  sh.getRange(priceRow, 1, 1, 5).setFontWeight('bold').setFontSize(13).setBackground('#DCC29A');
  sh.getRange(start + 1, 3, priceRow - start, 3).setNumberFormat('#,##0');
  sh.getRange(r + 5, 3, 2, 1).setNumberFormat('0.00%');
  sh.getRange(priceRow - 1, 3).setNumberFormat('0.00%');
  sh.setColumnWidth(1, 90); sh.setColumnWidth(2, 220); sh.setColumnWidth(3, 70); sh.setColumnWidth(4, 130); sh.setColumnWidth(5, 130);
}

function sheetText_(value) {
  const text = String(value ?? '');
  return /^\s*=/.test(text) ? "'" + text : text;
}

function clean_(s) {
  return String(s).replace(/[\[\]\*\?\/\\:']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'سفارش';
}
function uniqueName_(ss, base) {
  let name = base, i = 2;
  while (ss.getSheetByName(name)) name = base + ' (' + i++ + ')';
  return name;
}

// ---------------------------------------------------------------
//  قیمت روز
// ---------------------------------------------------------------
function getPrices() {
  const sh = pricesSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues()
    .filter((r) => r[2] !== '' && Number(r[2]) > 0)
    .map((r) => ({
      id: String(r[0]), name: String(r[1]), price: Number(r[2]),
      date: r[3] instanceof Date ? r[3].toISOString() : '',
    }));
}

function upsertPrices(list) {
  if (!list.length) return;
  const sh = pricesSheet_();
  const n = Math.max(0, sh.getLastRow() - 1);
  const data = n ? sh.getRange(2, 1, n, 4).getValues() : [];
  list.forEach((p) => {
    const d = p.date ? new Date(p.date) : new Date();
    const i = data.findIndex((r) => String(r[0]) === p.id || String(r[1]) === p.name);
    if (i >= 0) {
      const old = data[i][3] instanceof Date ? data[i][3] : null;
      if (!old || d >= old) data[i] = [p.id, p.name, Number(p.price), d];
    } else data.push([p.id, p.name, Number(p.price), d]);
  });
  if (data.length) sh.getRange(2, 1, data.length, 4).setValues(data);
}

// وقتی خودت در برگه‌ی «قیمت روز» قیمتی را عوض کنی، تاریخش خودکار امروز می‌شود
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== PRICES || e.range.getRow() < 2 || e.range.getColumn() !== 3) return;
  sh.getRange(e.range.getRow(), 4, e.range.getNumRows(), 1).setValue(new Date());
}

// فهرست گل‌ها (هم‌نام با برنامه)
const FLOWER_LIST = [
  ["rose-holland", "رز هلندی"],
  ["rose-iran", "رز ایرانی"],
  ["rose-white", "رز سفید"],
  ["rose-spray", "رز مینیاتوری (اسپری)"],
  ["peony", "پیونی (گل صدتومانی)"],
  ["lilium", "لیلیوم (لیلی)"],
  ["lilium-orange", "لیلیوم آسیایی"],
  ["tulip", "لاله"],
  ["gerbera", "ژربرا"],
  ["chrys-big", "داوودی درشت"],
  ["chrys-spray", "داوودی مینیاتوری"],
  ["chrys-santini", "داوودی سانتینی (پامپونی)"],
  ["iris", "زنبق"],
  ["orchid-phal", "ارکیده فالانوپسیس"],
  ["orchid-cymb", "ارکیده سیمبیدیوم"],
  ["orchid-dend", "ارکیده دندروبیوم (سنگاپوری)"],
  ["carnation", "میخک (قرنفل)"],
  ["alstroemeria", "آلسترومریا"],
  ["lisianthus", "لیسیانتوس"],
  ["hydrangea", "هورتانسیا (ادریسی)"],
  ["anthurium", "آنتوریوم"],
  ["tuberose", "مریم"],
  ["gladiolus", "گلایل"],
  ["narcissus", "نرگس"],
  ["sunflower", "آفتابگردان"],
  ["calla", "کالا (شیپوری)"],
  ["ranunculus", "رانانکولوس (آلاله)"],
  ["anemone", "آنمون (شقایق هلندی)"],
  ["stock", "ماتیولا (شب‌بو)"],
  ["delphinium", "دلفینیوم"],
  ["strelitzia", "استرلیتزیا (پرنده بهشتی)"],
  ["protea", "پروتئا"],
  ["aster", "مینا (آستر)"],
  ["marguerite", "مارگریت (بابونه)"],
  ["freesia", "فریزیا"],
  ["hyacinth", "سنبل"],
  ["cornflower", "گل گندم"],
  ["lavender", "لوندر (اسطوخودوس)"],
  ["gypsophila", "ژیپسوفیلا (عروس)"],
  ["statice", "استاتیس (لیمونیوم)"],
  ["caspia", "کاسپیا"],
  ["waxflower", "واکس‌فلاور"],
  ["mimosa", "میموزا"],
  ["eucalyptus", "اکالیپتوس"],
  ["ruscus", "رسکوس"],
  ["fern", "سرخس"],
  ["aralia", "برگ آرالیا"],
  ["pittosporum", "پیتوسپوروم"],
  ["cotton", "شاخه پنبه"],
  ["pampas", "پامپاس"],
  ["lagurus", "لاگوروس (دم‌خرگوشی)"]
];
