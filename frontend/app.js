import { createChart } from './chart.js';

const byId = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const quantityFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 6 });
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('ru-RU', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const price = (value) => value == null ? '—' : number.format(value);
const percent = (value) => value == null ? '—' : signed.format(value) + ' %';
const rubles = (value) => value == null ? '—' : price(value) + ' ₽';
const signedRubles = (value) => value == null ? '—' : signed.format(value) + ' ₽';
const tone = (value) => value > 0 ? 'positive' : value < 0 ? 'negative' : '';
const units = new Map([['ton', 'т'], ['gram', 'г'], ['kg', 'кг']]);
const unitName = (unit) => units.get(unit) ?? unit ?? '';
const currentRequests = new Map();

function showStatus(id, message, retry) {
  const element = byId(id);
  element.hidden = !message;
  element.classList.toggle('error', Boolean(retry));
  element.textContent = message;
  if (retry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'neutral';
    button.textContent = 'Повторить';
    button.addEventListener('click', retry);
    element.append(button);
  }
}

async function load(id, url, render, retry) {
  currentRequests.get(id)?.abort();
  const controller = new AbortController();
  currentRequests.set(id, controller);
  showStatus(id, 'Загрузка…');
  try {
    const response = await fetch(url, { signal: controller.signal });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = response.status === 502 ? result?.detail : '';
      throw new Error(detail || `Ошибка API (HTTP ${response.status}).`);
    }
    if (!Array.isArray(result)) throw new Error('API вернул ответ в неожиданном формате.');
    if (controller.signal.aborted) return;
    showStatus(id, '');
    render(result);
  } catch (error) {
    if (!controller.signal.aborted) showStatus(id, error.message, retry);
  } finally {
    if (currentRequests.get(id) === controller) currentRequests.delete(id);
  }
}

function query(path, params) {
  const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== ''));
  return search.size ? path + '?' + search : path;
}

function appendRow(fragment, cells) {
  const row = document.createElement('tr');
  for (const [value, className = '', note] of cells) {
    const cell = row.insertCell();
    cell.textContent = value;
    cell.className = className;
    if (note) {
      const detail = document.createElement('span');
      detail.className = 'cell-note';
      detail.textContent = note;
      cell.append(detail);
    }
  }
  fragment.append(row);
  return row;
}

function deviationCell(amount, rate) {
  return [signedRubles(amount), 'numeric ' + tone(amount ?? rate), rate == null ? '' : percent(rate)];
}

function chargesCell(transport, insurance) {
  return ['Доставка ' + rubles(transport), 'numeric', 'Страхование ' + rubles(insurance)];
}

function addRowAction(row, label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'neutral row-action';
  button.textContent = label;
  button.addEventListener('click', action);
  row.insertCell().append(button);
}

function fillOptions(select, placeholder, items) {
  const previous = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...items.map(([name, value]) => new Option(name, value)));
  if (items.some(([, value]) => String(value) === previous)) select.value = previous;
  select.disabled = items.length === 0;
}

const updateMonthlyChart = createChart(byId('monthly-chart'), { formatValue: percent, includeZero: true });
let period = { start_month: '', end_month: '' };
function loadMonthly() {
  const status = 'monthly-status';
  byId('monthly-content').hidden = true;
  return load(status, query('/api/dashboard/monthly-overpayments', period), (rows) => {
    if (!rows.length) return showStatus(status, 'За выбранный период данных нет.');
    const points = [];
    const fragment = document.createDocumentFragment();
    let spent = 0;
    let count = 0;
    for (const row of rows) {
      const time = Date.parse(row.purchase_month);
      const value = row.weighted_total_deviation_pct;
      spent += row.total_spent_rub;
      count += row.purchase_count;
      points.push({ time, value, label: shortMonth.format(time), description: monthFormat.format(time) + ' · ' + percent(value) });
      const tr = appendRow(fragment, [[monthFormat.format(time)], [number.format(row.purchase_count), 'numeric'],
        [rubles(row.total_spent_rub), 'numeric'],
        deviationCell(row.sum_price_deviation_rub, row.weighted_price_deviation_pct),
        deviationCell(row.sum_total_deviation_rub, value)]);
      const month = row.purchase_month.slice(0, 7);
      addRowAction(tr, 'Поставщики', () => openExplore(month, month));
    }
    byId('monthly-spend').textContent = compact.format(spent) + ' ₽';
    byId('monthly-spend').title = rubles(spent);
    byId('monthly-count').textContent = number.format(count);
    const latest = rows.at(-1);
    byId('monthly-latest').textContent = percent(latest.weighted_total_deviation_pct);
    byId('monthly-latest').className = tone(latest.weighted_total_deviation_pct);
    byId('monthly-latest').title = monthFormat.format(Date.parse(latest.purchase_month));
    byId('monthly-rows').replaceChildren(fragment);
    byId('monthly-content').hidden = false;
    const hasChart = points.some((point) => Number.isFinite(point.value));
    byId('monthly-chart').parentElement.hidden = !hasChart;
    updateMonthlyChart(hasChart ? points : []);
  }, loadMonthly);
}

const periodForm = byId('period-form');
const startMonth = byId('start-month');
const endMonth = byId('end-month');
function validatePeriod() {
  const invalid = startMonth.value && endMonth.value && startMonth.value > endMonth.value;
  endMonth.setCustomValidity(invalid ? 'Конечный месяц должен быть не раньше начального.' : '');
}
periodForm.addEventListener('input', validatePeriod);
periodForm.addEventListener('submit', (event) => {
  event.preventDefault();
  period = {
    start_month: startMonth.value ? startMonth.value + '-01' : '',
    end_month: endMonth.value ? endMonth.value + '-01' : '',
  };
  loadMonthly();
});
periodForm.addEventListener('reset', () => {
  endMonth.setCustomValidity('');
  period = { start_month: '', end_month: '' };
  loadMonthly();
});

const supplierSelect = byId('purchase-supplier');
const purchaseCommodity = byId('purchase-commodity');
const exploreSupplier = byId('explore-supplier');
const exploreCommodity = byId('explore-commodity');
const quotesSelect = byId('quote-commodity');
const optionSources = new Map();

function filterSource(name, state) {
  optionSources.set(name, state);
  const unavailable = [...optionSources].filter(([, value]) => value === 'error').map(([label]) => label);
  showStatus('purchase-options-status', unavailable.length ? 'Не удалось загрузить фильтры: ' + unavailable.join(', ') + '.' : '',
    unavailable.length ? () => {
      if (optionSources.get('товары') === 'error') loadCommodities();
      if (optionSources.get('поставщики') === 'error') loadSuppliers();
    } : undefined);
}

function loadSuppliers() {
  const status = 'suppliers-status';
  const list = byId('supplier-list');
  list.hidden = true;
  filterSource('поставщики', 'loading');
  return load(status, '/api/dashboard/supplier-overpayments', (rows) => {
    filterSource('поставщики', 'ready');
    const names = [...new Set(rows.map((row) => row.supplier_name))].sort((a, b) => a.localeCompare(b, 'ru'));
    fillOptions(supplierSelect, 'Все поставщики', names.map((name) => [name, name]));
    fillOptions(exploreSupplier, 'Все поставщики', names.map((name) => [name, name]));
    if (!rows.length) return showStatus(status, 'Данных по поставщикам пока нет.');
    rows.sort((a, b) => (b.weighted_total_deviation_pct ?? -Infinity) - (a.weighted_total_deviation_pct ?? -Infinity)
      || a.supplier_name.localeCompare(b.supplier_name, 'ru'));
    const scale = Math.max(1, ...rows.map((row) => Math.abs(row.weighted_total_deviation_pct ?? 0)));
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const item = document.createElement('li');
      item.innerHTML = '<div class="supplier-heading"><button type="button" class="supplier-months"></button><strong></strong></div>' +
        '<div class="supplier-bar" aria-hidden="true"><span></span></div>' +
        '<div class="supplier-meta"><span></span><span></span></div>';
      const name = item.querySelector('button');
      const deviation = item.querySelector('strong');
      const [bar, count, priceDeviation] = item.querySelectorAll('span');
      const total = row.weighted_total_deviation_pct;
      name.textContent = row.supplier_name;
      name.setAttribute('aria-label', row.supplier_name + ', разбивка по месяцам');
      name.addEventListener('click', () => {
        openExplore(period.start_month.slice(0, 7), period.end_month.slice(0, 7), row.supplier_name);
      });
      deviation.textContent = percent(total);
      deviation.className = tone(total);
      bar.className = tone(total);
      bar.style.width = Math.abs(total ?? 0) / scale * 100 + '%';
      count.textContent = 'Закупок: ' + number.format(row.purchase_count);
      priceDeviation.textContent = 'Цена: ' + percent(row.weighted_price_deviation_pct);
      fragment.append(item);
    }
    list.replaceChildren(fragment);
    list.hidden = false;
  }, loadSuppliers).then(() => {
    if (!currentRequests.has(status) && optionSources.get('поставщики') === 'loading') {
      filterSource('поставщики', 'error');
    }
  });
}

const previous = byId('previous-page');
const next = byId('next-page');
const pageSize = byId('page-size');
const purchaseForm = byId('purchase-form');
let page = 0;
let purchaseFilters = {};

function lastDay(month) {
  if (!month) return '';
  const date = new Date(month + '-01');
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date.toISOString().slice(0, 10);
}

function dateRange(form, startName, endName) {
  const start = form.elements.namedItem(startName);
  const end = form.elements.namedItem(endName);
  function validate() {
    end.setCustomValidity(start.value && end.value && start.value > end.value
      ? 'Конец периода должен быть не раньше начала.' : '');
    return form.reportValidity();
  }
  form.addEventListener('input', () => end.setCustomValidity(''));
  form.addEventListener('reset', () => end.setCustomValidity(''));
  return { start, end, validate };
}

const exploreForm = byId('explore-form');
const exploreDates = dateRange(exploreForm, 'start_month', 'end_month');
const purchaseDates = dateRange(purchaseForm, 'date_from', 'date_to');
const exploreCanvas = byId('explore-chart');
const exploreMetric = byId('explore-metric');
const updateExploreChart = createChart(exploreCanvas, {
  formatValue: (value) => exploreMetric.value.endsWith('_rub') ? compact.format(value) + ' ₽' : percent(value),
  includeZero: true,
});
let exploreSeries = [];

function openSection(id) {
  location.hash = id;
  byId(id + '-title').focus({ preventScroll: true });
  byId(id).scrollIntoView();
}

function openExplore(from, to, supplier = '') {
  exploreDates.start.value = from;
  exploreDates.end.value = to;
  exploreSupplier.value = supplier;
  exploreCommodity.value = '';
  exploreDates.end.setCustomValidity('');
  exploreForm.requestSubmit();
  openSection('explore');
}

byId('drill-period').addEventListener('click', () => openExplore(period.start_month.slice(0, 7), period.end_month.slice(0, 7)));

function renderExplore(rows, commodity, supplier) {
  if (!rows.length) return showStatus('explore-status', 'В этом периоде по выбранным фильтрам закупок нет.');
  rows.sort((a, b) => b.purchase_month.localeCompare(a.purchase_month)
    || (b.sum_total_deviation_rub ?? -Infinity) - (a.sum_total_deviation_rub ?? -Infinity)
    || a.supplier_name.localeCompare(b.supplier_name, 'ru'));
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const month = row.purchase_month.slice(0, 7);
    const tr = appendRow(fragment, [[monthFormat.format(Date.parse(row.purchase_month))], [row.supplier_name],
      [number.format(row.purchase_count), 'numeric', number.format(row.market_purchase_count) + ' с оценкой'],
      [rubles(row.total_spent_rub), 'numeric'], [rubles(row.market_spent_rub), 'numeric'],
      chargesCell(row.transport_spent_rub, row.insurance_spent_rub),
      deviationCell(row.sum_price_deviation_rub, row.weighted_price_deviation_pct),
      deviationCell(row.sum_total_deviation_rub, row.weighted_total_deviation_pct)]);
    addRowAction(tr, 'Закупки', () => {
      purchaseCommodity.value = commodity;
      supplierSelect.value = row.supplier_name;
      byId('purchase-min').value = '';
      purchaseDates.start.value = row.purchase_month;
      purchaseDates.end.value = lastDay(month);
      purchaseDates.end.setCustomValidity('');
      purchaseForm.requestSubmit();
      openSection('purchases');
    });
  }
  byId('explore-rows').replaceChildren(fragment);
  exploreSeries = supplier ? [...rows].reverse() : [];
  byId('explore-trend').hidden = !exploreSeries.length;
  byId('explore-results').hidden = false;
  renderExploreTrend();
}

function renderExploreTrend() {
  const field = exploreMetric.value;
  const formatValue = field.endsWith('_rub') ? signedRubles : percent;
  const chart = exploreCanvas.parentElement;
  chart.hidden = !exploreSeries.some((row) => Number.isFinite(row[field]));
  updateExploreChart(chart.hidden ? [] : exploreSeries.map((row) => {
    const time = Date.parse(row.purchase_month);
    const value = row[field];
    return { time, value, label: shortMonth.format(time),
      description: monthFormat.format(time) + ' · ' + formatValue(value) };
  }));
}

exploreMetric.addEventListener('change', renderExploreTrend);

let exploreFilters = {};
function loadExplore() {
  byId('explore-results').hidden = true;
  const { start_month, end_month, ...filters } = exploreFilters;
  const url = query('/api/dashboard/supplier-overpayments', {
    ...filters, group_by_month: true,
    start_month: start_month ? start_month + '-01' : '',
    end_month: end_month ? end_month + '-01' : '',
  });
  return load('explore-status', url,
    (rows) => renderExplore(rows, filters.commodity_name ?? '', filters.supplier_name), loadExplore);
}

exploreForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!exploreDates.validate()) return;
  exploreFilters = Object.fromEntries(new FormData(exploreForm));
  loadExplore();
});

function loadPurchases() {
  const status = 'purchases-status';
  const results = byId('purchase-results');
  const indicator = byId('page-indicator');
  const size = Number(pageSize.value);
  const offset = page * size;
  next.disabled = true;
  previous.disabled = page === 0;
  results.hidden = true;
  indicator.textContent = 'Страница ' + (page + 1);
  const url = query('/api/purchases', { ...purchaseFilters, limit: size + 1, offset });
  return load(status, url, (rows) => {
    if (!rows.length) return showStatus(status, 'Закупки с такими фильтрами не найдены.');
    const visible = rows.slice(0, size);
    const fragment = document.createDocumentFragment();
    for (const row of visible) {
      const unit = unitName(row.commodity_unit);
      const perUnit = unit ? ' / ' + unit : '';
      const supplierPrice = row.unit_price == null ? '—' : price(row.unit_price) + ' ' + row.purchase_currency + perUnit;
      const convertedPrice = row.purchase_currency !== 'RUB' && row.purchase_unit_price_rub != null
        ? rubles(row.purchase_unit_price_rub) + perUnit : '';
      const marketPrice = row.market_unit_price_rub == null ? '—' : rubles(row.market_unit_price_rub) + perUnit;
      appendRow(fragment, [[dateFormat.format(Date.parse(row.purchase_date)), '', '№ ' + number.format(row.purchase_id)],
        [row.commodity_name, '', row.quantity == null ? '—' : [quantityFormat.format(row.quantity), unit].filter(Boolean).join(' ')],
        [row.supplier_name],
        [supplierPrice, 'numeric', convertedPrice],
        [marketPrice, 'numeric', row.market_cost_rub == null ? '' : 'Партия ' + rubles(row.market_cost_rub)],
        chargesCell(row.transport_cost_rub, row.insurance_cost_rub),
        [rubles(row.total_cost_rub), 'numeric', row.goods_cost_rub == null ? '' : 'Сырьё ' + rubles(row.goods_cost_rub)],
        deviationCell(row.price_deviation_rub, row.price_deviation_pct),
        deviationCell(row.total_deviation_rub, row.total_deviation_pct)]);
    }
    byId('purchase-rows').replaceChildren(fragment);
    indicator.textContent += ` · записи ${number.format(offset + 1)}–${number.format(offset + visible.length)}`;
    next.disabled = rows.length <= size;
    results.hidden = false;
  }, loadPurchases);
}

purchaseForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!purchaseDates.validate()) return;
  purchaseFilters = Object.fromEntries(new FormData(purchaseForm));
  page = 0;
  loadPurchases();
});
purchaseForm.addEventListener('reset', () => {
  purchaseFilters = {};
  page = 0;
  loadPurchases();
});
pageSize.addEventListener('change', () => { page = 0; loadPurchases(); });
previous.addEventListener('click', () => { page--; loadPurchases(); });
next.addEventListener('click', () => { page++; loadPurchases(); });

const updateQuoteChart = createChart(byId('quote-chart'), { formatValue: price });
let commodities = [];
let quotePeriod = {};
const quoteForm = byId('quote-period-form');
const quoteDates = dateRange(quoteForm, 'date_from', 'date_to');

function renderQuotes(commodity, rows) {
  if (!rows.length) return showStatus('quotes-status', 'В выбранном периоде котировок нет.');
  rows.sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  const first = Date.parse(rows[0].trade_date);
  const last = Date.parse(rows.at(-1).trade_date);
  const dateLabels = last - first > 180 * 86400000 ? shortMonth : shortDate;
  const denomination = commodity.currency + ' / ' + unitName(commodity.unit);
  byId('quote-range').textContent = dateFormat.format(first) + ' — ' + dateFormat.format(last)
    + ' · Котировок: ' + number.format(rows.length);
  const points = rows.map((row) => {
    const time = Date.parse(row.trade_date);
    return { time, value: row.price, label: dateLabels.format(time),
      description: dateFormat.format(time) + ' · ' + price(row.price) + ' ' + denomination };
  });
  const latest = points.at(-1);
  byId('quote-last').textContent = price(latest.value) + ' ' + denomination;
  byId('quote-meta').textContent = commodity.ticker + ' · ' + dateFormat.format(latest.time);
  byId('quote-price-heading').textContent = 'Цена, ' + denomination;
  const fragment = document.createDocumentFragment();
  for (const point of points) {
    appendRow(fragment, [[dateFormat.format(point.time)], [price(point.value), 'numeric']]);
  }
  byId('quote-rows').replaceChildren(fragment);
  byId('quotes-content').hidden = false;
  updateQuoteChart(points);
}

function selectedCommodity() {
  return commodities.find((item) => String(item.id) === quotesSelect.value);
}

function loadQuotes() {
  const status = 'quotes-status';
  byId('quotes-content').hidden = true;
  const commodity = selectedCommodity();
  byId('quote-period').hidden = !commodity;
  if (!commodity) return showStatus(status, 'Нет товаров для просмотра котировок.');
  const { date_from = '', date_to = '' } = quotePeriod;
  // The API returns its legacy 30-row preview when both date bounds are omitted.
  const url = query('/api/commodities/' + commodity.id + '/quotes', {
    date_from: date_from || (date_to ? '' : '0001-01-01'), date_to,
  });
  return load(status, url, (rows) => renderQuotes(commodity, rows), loadQuotes);
}

quoteForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!quoteDates.validate()) return;
  quotePeriod = Object.fromEntries(new FormData(quoteForm));
  loadQuotes();
});
quoteForm.addEventListener('reset', () => {
  quotePeriod = {};
  loadQuotes();
});

function loadCommodities() {
  const status = 'quotes-status';
  filterSource('товары', 'loading');
  return load(status, '/api/commodities', (rows) => {
    filterSource('товары', 'ready');
    commodities = rows;
    fillOptions(purchaseCommodity, 'Все товары', rows.map((row) => [row.name, row.name]));
    fillOptions(exploreCommodity, 'Все товары', rows.map((row) => [row.name, row.name]));
    fillOptions(quotesSelect, rows.length ? 'Выберите товар' : 'Нет товаров', rows.map((row) => [row.name, row.id]));
    quotesSelect.options[0].disabled = true;
    if (rows.length && !quotesSelect.value) quotesSelect.value = String(rows[0].id);
    loadQuotes();
  }, loadCommodities).then(() => {
    if (!currentRequests.has(status) && optionSources.get('товары') === 'loading') {
      quotesSelect.options[0].textContent = 'Товары недоступны';
      filterSource('товары', 'error');
    }
  });
}
quotesSelect.addEventListener('change', loadQuotes);

function syncNavigation() {
  const active = location.hash || '#overview';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', syncNavigation);
syncNavigation();
loadMonthly();
loadSuppliers();
loadExplore();
loadPurchases();
loadCommodities();
