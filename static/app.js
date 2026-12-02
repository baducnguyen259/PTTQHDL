'use strict';

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('vi-VN');
const integer = (value) => number.format(value);
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 2 });
const decimal = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const currency = (value) => `£${decimal.format(value)}`;
const weekdays = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const hours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}h`);
const views = {
  'tong-quan': ['Tổng quan mua hàng', 'Theo dõi số đơn, xu hướng theo tháng và các sản phẩm được mua nhiều nhất.'],
  'don-hang': ['Đơn hàng và mua lại', 'Xem đặc trưng đơn, danh mục sản phẩm và hành vi mua lại theo bộ lọc.'],
  'san-pham': ['Chi tiết sản phẩm', 'Xem xu hướng theo tuần và các sản phẩm thường mua kèm.'],
  'thoi-diem': ['Thời điểm mua hàng', 'So sánh số đơn theo giờ và theo ngày trong tuần.'],
  'mua-cung': ['Sản phẩm thường mua cùng nhau', 'Tìm những cặp xuất hiện trong cùng một hóa đơn.'],
  'goi-y': ['Gợi ý sản phẩm', 'Tìm sản phẩm mua kèm theo giỏ hàng hoặc theo lịch sử của một khách hàng.'],
  'phan-cum': ['Phân cụm khách hàng', 'Khám phá các nhóm khách có hành vi mua hàng tương tự theo RFM.'],
};
const state = {
  data: null, products: new Map(), basket: [], view: null,
  productCode: null, detail: null, detailRequest: null, recommendationRequest: null,
  clusterData: null, clusterRequest: null,
};

function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function dateLabel(value) {
  return value.split('-').reverse().join('/');
}

function periodLabel({ start, end }) {
  return `${dateLabel(start)} – ${dateLabel(end)}`;
}

function shareLabel(orders, total) {
  return total ? percent.format(orders / total) : '–';
}

function inputDate(id) {
  const parts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec($(id).value.trim());
  if (!parts) return null;
  const iso = `${parts[3]}-${parts[2]}-${parts[1]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(`${iso}T`) ? iso : null;
}

function message(id, value, isError = false) {
  $(id).textContent = value;
  $(id).classList.toggle('is-error', isError);
}

function showPage() {
  const requested = window.location.hash.slice(1);
  if (requested === 'main' && state.view) return;
  const guide = requested === 'cach-tinh';
  const detailRoute = /^san-pham\/(.+)$/.exec(requested);
  const code = detailRoute ? new URLSearchParams(`code=${detailRoute[1]}`).get('code') : null;
  let view = Object.hasOwn(views, requested) && requested !== 'san-pham' ? requested : 'tong-quan';
  if (code) view = 'san-pham';
  if (guide) view = 'mua-cung';
  const changed = view !== state.view || code !== state.productCode;
  state.view = view;
  state.productCode = code;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === view || (code && link.dataset.nav === 'tong-quan')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const section of document.querySelectorAll('[data-page]')) section.hidden = section.dataset.page !== view;
  [$('page-title').textContent, $('page-description').textContent] = views[view];
  if (guide) {
    $('cach-tinh').focus({ preventScroll: true });
    $('cach-tinh').scrollIntoView();
  } else if (changed || view === 'mua-cung') {
    window.scrollTo(0, 0);
  }
  if (changed) {
    loadProductDetail();
    loadCustomerClusters();
    refreshInsights();
  }
}

async function getJSON(path, params, signal) {
  const response = await fetch(`${path}?${params}`, { signal });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('Không đọc được dữ liệu. Kiểm tra ứng dụng Python đang chạy.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Yêu cầu chưa được xử lý.');
  return result;
}

function scopeParameters(scope) {
  return new URLSearchParams({ start: scope.start, end: scope.end, country: scope.country || '' });
}

async function loadScope(parameters = new URLSearchParams()) {
  const firstLoad = state.data === null;
  $('apply').disabled = $('reset').disabled = $('recommend-button').disabled = true;
  state.recommendationRequest?.abort();
  message('status', firstLoad ? 'Đang đọc dữ liệu giao dịch…' : 'Đang áp dụng bộ lọc…');
  try {
    // API tính số liệu theo bộ lọc. Lưu kết quả để cập nhật biểu đồ và bảng cùng lúc.
    const data = await getJSON('/api/analysis', parameters);
    state.data = data;
    state.products = new Map(data.products.map((product) => [product.code, product]));
    state.basket = state.basket.filter((code) => state.products.has(code));
    if (!data.customers.includes($('customer-input').value.trim())) $('customer-input').value = '';
    if (firstLoad) {
      $('country').append(...data.countries.map((country) => new Option(country, country)));
      $('dataset-size').textContent = `${integer(data.raw_count)} dòng giao dịch`;
      $('dataset-period').textContent = `${dateLabel(data.bounds.start)} – ${dateLabel(data.bounds.end)}`;
    }
    $('start').value = dateLabel(data.scope.start);
    $('end').value = dateLabel(data.scope.end);
    $('country').value = data.scope.country || '';
    const scope = `${periodLabel(data.scope)} · ${data.scope.country || 'Tất cả quốc gia'}`;
    const count = data.metrics.lines ? `${integer(data.metrics.lines)} dòng bán hàng` : 'Không có đơn hàng trong bộ lọc';
    message('status', `${scope} · ${count}`);
    renderAnalysis();
    if (firstLoad && window.location.hash === '#cach-tinh') $('cach-tinh').scrollIntoView();
  } catch (error) {
    message('status', error.message, true);
    if (!state.data && state.view === 'phan-cum') message('cluster-status', error.message, true);
  } finally {
    $('apply').disabled = $('reset').disabled = $('recommend-button').disabled = false;
  }
}

function row(cells) {
  const tr = element('tr');
  tr.append(...cells);
  return tr;
}

function numeric(value) {
  return element('td', value, 'num');
}

function pairedOrders(rule) {
  return numeric(`${integer(rule.together)} / ${integer(rule.first_orders)} đơn`);
}

function productCell(code) {
  const product = state.products.get(code);
  const cell = element('td', product.name);
  cell.append(element('span', code, 'table-code stacked'));
  return cell;
}

function productLink(code, name) {
  const link = element('a', name, 'product-link');
  link.href = `#san-pham/${encodeURIComponent(code)}`;
  return link;
}

function table(id, rows, span, empty) {
  if (!rows.length) {
    const cell = element('td', empty, 'empty');
    cell.colSpan = span;
    rows = [row([cell])];
  }
  $(id).replaceChildren(...rows);
}

function renderProducts() {
  if (!state.data) return;
  const { metrics, previous } = state.data;
  const comparable = Boolean(metrics.orders && previous?.orders);
  const selector = $('product-metric');
  $('product-growth').disabled = !comparable;
  if (!comparable && selector.value === 'growth') selector.value = 'orders';
  // Mỗi kỳ dùng tổng số hóa đơn của kỳ đó. Hiệu hai tỷ lệ nhân 100 ra điểm phần trăm.
  const growth = (product) => product.orders / metrics.orders - product.previous_orders / previous.orders;
  const note = previous
    ? `Kỳ trước ${periodLabel(previous)}. Tỷ lệ đơn = số đơn có sản phẩm / tổng số đơn.`
    : 'Chọn khoảng ngày ngắn hơn để có đủ dữ liệu cho một kỳ trước cùng độ dài.';
  message('product-comparison', note);
  let products = state.data.products;
  if (selector.value === 'units') {
    products = [...products].sort((a, b) => b.units - a.units || b.orders - a.orders || a.code.localeCompare(b.code));
  } else if (selector.value === 'growth') {
    products = [...products].sort((a, b) => growth(b) - growth(a) || b.orders - a.orders || a.code.localeCompare(b.code));
  }
  const rows = products.slice(0, 20).map((product, index) => {
    const cell = element('td');
    cell.append(productLink(product.code, product.name));
    return row([
      element('td', index + 1), cell, element('td', product.code, 'table-code'),
      numeric(integer(product.orders)), numeric(integer(product.units)),
      numeric(shareLabel(product.orders, metrics.orders)), numeric(comparable ? signed.format(growth(product) * 100) : '–'),
    ]);
  });
  table('product-rows', rows, 7, 'Không có sản phẩm trong phạm vi này.');
  if (selector.value === 'growth') renderProductRanking(products, (product) => growth(product) * 100, (amount) => `${signed.format(amount)} đpt`);
  else renderProductRanking(products, (product) => product[selector.value], integer);
}

async function loadProductDetail() {
  state.detailRequest?.abort();
  state.detailRequest = null;
  state.detail = null;
  const code = state.productCode;
  if (!code) return;
  $('page-title').textContent = state.products.get(code)?.name || views['san-pham'][0];
  $('page-description').textContent = `Mã hàng ${code} · ${views['san-pham'][1]}`;
  $('detail-content').hidden = true;
  message('detail-status', 'Đang tải chi tiết sản phẩm…');
  if (!state.data) return;

  const controller = new AbortController();
  state.detailRequest = controller;
  try {
    const detail = await getJSON(`/api/products/${encodeURIComponent(code)}`, scopeParameters(state.data.scope), controller.signal);
    if (state.detailRequest !== controller) return;
    state.detail = detail;
    renderProductDetail();
  } catch (error) {
    if (state.detailRequest === controller) message('detail-status', error.message, true);
  }
}

function renderProductDetail() {
  const detail = state.detail;
  $('page-title').textContent = detail.name;
  $('page-description').textContent = `Mã hàng ${detail.code} · ${detail.category} (suy ra từ mô tả)`;
  message('detail-status', detail.orders ? '' : 'Sản phẩm chưa xuất hiện trong các đơn của bộ lọc này.');
  $('detail-orders').textContent = integer(detail.orders);
  $('detail-units').textContent = integer(detail.units);
  $('detail-value').textContent = currency(detail.value);
  renderProductComparison(detail);
  table('detail-week-rows', detail.weeks.map((week) => row([
    element('td', periodLabel(week)),
    numeric(integer(week.orders)), numeric(integer(week.units)), numeric(currency(week.value)),
  ])), 4, 'Không có số liệu theo tuần.');
  table('detail-related-rows', detail.related.map((rule) => {
    const cell = element('td');
    cell.append(productLink(rule.second, rule.name), element('span', rule.second, 'table-code stacked'));
    return row([cell, pairedOrders(rule), numeric(percent.format(rule.confidence)), numeric(decimal.format(rule.lift))]);
  }), 4, 'Không có sản phẩm mua kèm đạt ngưỡng trong bộ lọc này.');
  $('detail-content').hidden = false;
  renderDetailChart();
}

function renderProductComparison({ orders, scope_orders: total, previous }) {
  const rows = [[`Kỳ này · ${periodLabel(state.data.scope)}`, orders, total]];
  let note = 'Chưa đủ dữ liệu cho kỳ trước cùng độ dài.';
  if (previous) {
    rows.push([`Kỳ trước · ${periodLabel(previous)}`, previous.product_orders, previous.orders]);
    const orderChange = signed.format(orders - previous.product_orders);
    note = `Thay đổi số đơn có sản phẩm ${orderChange}.`;
    if (total && previous.orders) {
      const shareChange = 100 * (orders / total - previous.product_orders / previous.orders);
      note += ` Thay đổi tỷ lệ ${signed.format(shareChange)} điểm phần trăm.`;
    } else {
      note += ' Cần có đơn ở cả hai kỳ để so sánh tỷ lệ.';
    }
  }
  message('detail-comparison-note', note);
  table('detail-comparison-rows', rows.map(([label, orders, total]) => row([
    element('td', label), numeric(integer(orders)), numeric(integer(total)), numeric(shareLabel(orders, total)),
  ])), 4, 'Không có dữ liệu để so sánh.');
}

async function loadCustomerClusters() {
  state.clusterRequest?.abort();
  state.clusterRequest = null;
  if (state.view !== 'phan-cum') return;

  state.clusterData = null;
  $('cluster-content').hidden = true;
  message('cluster-status', 'Đang tính phân cụm khách hàng…');
  if (!state.data) return;

  // Chỉ tính cụm khi mở mục này. Hủy yêu cầu cũ để kết quả luôn khớp bộ lọc đang áp dụng.
  const controller = new AbortController();
  state.clusterRequest = controller;
  const query = scopeParameters(state.data.scope);
  try {
    const data = await getJSON('/api/customer-clusters', query, controller.signal);
    if (state.clusterRequest !== controller) return;
    state.clusterData = data;
    if (!data.customers.length) {
      message('cluster-status', 'Không có khách hàng có mã trong bộ lọc này.');
      return;
    }
    $('cluster-download').href = `/api/customer-clusters.csv?${query}`;
    renderCustomerClusters();
    $('cluster-content').hidden = false;
  } catch (error) {
    if (state.clusterRequest === controller) message('cluster-status', error.message, true);
  }
}

function renderCustomerClusters() {
  const { reference_date: reference, clusters, customers } = state.clusterData;
  const total = customers.length;
  message('cluster-status', `${integer(total)} khách có mã · ${integer(clusters.length)} cụm · Mốc tính ${dateLabel(reference)}`);
  const label = (id) => `Cụm ${id}`;
  table('cluster-rows', clusters.map((group) => row([
    element('td', label(group.cluster)), numeric(integer(group.customers)), numeric(number.format(group.recency)),
    numeric(number.format(group.frequency)), numeric(currency(group.monetary)),
  ])), 5, 'Không có cụm trong bộ lọc.');
  $('cluster-bars').replaceChildren(...clusters.map((group) => {
    const share = group.customers / total;
    const item = element('li', '', 'week-row');
    const track = element('span', '', 'track');
    const bar = element('span');
    bar.style.width = `${share * 100}%`;
    track.setAttribute('aria-hidden', 'true');
    track.append(bar);
    item.append(element('span', label(group.cluster)), track, element('span', percent.format(share), 'week-value'));
    return item;
  }));
  $('cluster-filter').replaceChildren(new Option('Tất cả cụm', ''), ...clusters.map((group) => new Option(label(group.cluster), group.cluster)));
  renderClusterCustomers();
}

function renderClusterCustomers() {
  if (!state.clusterData) return;
  const cluster = Number($('cluster-filter').value);
  const query = $('cluster-customer-search').value.trim();
  const matches = state.clusterData.customers.filter((profile) => (
    (!cluster || profile.cluster === cluster) && profile.customer.startsWith(query)
  ));
  const visible = matches.slice(0, 25);
  message('cluster-customer-status', `Hiển thị ${integer(visible.length)} / ${integer(matches.length)} khách phù hợp.`);
  table('cluster-customer-rows', visible.map((profile) => row([
    element('td', profile.customer, 'table-code'), element('td', `Cụm ${profile.cluster}`),
    element('td', dateLabel(profile.last_purchase)), numeric(integer(profile.recency)),
    numeric(integer(profile.frequency)), numeric(currency(profile.monetary)),
  ])), 6, 'Không tìm thấy mã khách phù hợp.');
}

function renderDetailChart() {
  if (!state.detail) return;
  const select = $('detail-metric');
  // Dùng cùng các tuần, chỉ đổi cột số liệu và đơn vị khi người dùng chọn chỉ số khác.
  const key = select.value;
  $('detail-chart-title').textContent = `${select.selectedOptions[0].textContent} theo tuần`;
  const weeks = state.detail.weeks;
  const unit = key === 'units' ? ' sản phẩm' : ' đơn';
  charts.detail.set(weeks.map((week) => dateLabel(week.start)), weeks.map((week) => week[key]),
    key === 'value' ? currency : (value) => `${integer(value)}${unit}`);
}

function renderPairs() {
  if (!state.data) return;
  const minimum = $('pair-minimum').valueAsNumber;
  if (!Number.isInteger(minimum) || minimum < 1) {
    message('pair-count', 'Nhập số đơn tối thiểu là số nguyên dương.', true);
    table('pair-rows', [], 6, 'Chọn ngưỡng hợp lệ để xem kết quả.');
    return;
  }
  const pairs = state.data.pairs.filter((pair) => pair.together >= minimum);
  message('pair-count', `Hiển thị ${integer(pairs.length)} cặp theo số đơn mua cùng.`);
  const rows = pairs.map((pair) => row([
    productCell(pair.first), productCell(pair.second), numeric(integer(pair.together)),
    numeric(percent.format(pair.support)), numeric(percent.format(pair.confidence)), numeric(decimal.format(pair.lift)),
  ]));
  table('pair-rows', rows, 6, 'Không có cặp sản phẩm đạt ngưỡng trong bộ lọc.');
}

function peakText(values, labels) {
  const peak = Math.max(...values);
  if (peak === 0) return 'Không có đơn hàng trong phạm vi này.';
  const tied = labels.filter((_, index) => values[index] === peak);
  return `${tied.join(', ')} có nhiều đơn nhất · ${integer(peak)} đơn`;
}

function renderAnalysis() {
  const { metrics, times } = state.data;
  for (const key of ['orders', 'products', 'customers']) $(key).textContent = integer(metrics[key]);
  $('value').textContent = currency(metrics.value);
  $('month-summary').textContent = peakText(times.monthly, times.months.map((month) => `Tháng ${month}`));
  $('daily-summary').textContent = peakText(times.daily, times.dates.map(dateLabel));
  $('weekday-summary').textContent = $('day-summary').textContent = peakText(times.weekday, weekdays);
  $('hour-summary').textContent = peakText(times.hourly, hours.map((_, hour) => `${hour}:00–${hour}:59`));
  // Thanh ngang dùng ngày nhiều đơn nhất làm mốc 100% chiều dài.
  const peak = Math.max(...times.weekday);
  $('week-bars').replaceChildren(...weekdays.map((weekday, index) => {
    const value = times.weekday[index];
    const wrapper = element('div', '', 'week-row');
    const track = element('div', '', 'track');
    const bar = element('span', '', value === peak && peak ? 'peak-bar' : '');
    bar.style.width = `${peak ? 100 * value / peak : 0}%`;
    track.setAttribute('aria-hidden', 'true');
    track.append(bar);
    wrapper.append(element('span', weekday), track, element('span', integer(value), 'week-value'));
    return wrapper;
  }));
  // Mỗi biểu đồ nhận hai mảng cùng thứ tự là nhãn trục X và giá trị tương ứng.
  charts.month.set(times.months, times.monthly);
  charts.daily.set(times.dates.map(dateLabel), times.daily);
  charts.day.set(weekdays, times.weekday);
  charts.hour.set(hours, times.hourly);
  renderHeatmap(times.heatmap);
  renderProducts();
  if (state.productCode) loadProductDetail();
  if (state.view === 'phan-cum') loadCustomerClusters();
  renderPairs();
  renderBasket();
  renderSearch();
  renderCustomerOptions();
  clearRecommendations();
  refreshInsights();
}

function renderSearch() {
  const search = $('product-search').value.trim().toLowerCase();
  const container = $('search-results');
  container.hidden = !search || !state.data;
  if (container.hidden) return;
  const words = search.split(/\s+/);
  const matches = state.data.products.filter(({ code, name }) => {
    if (state.basket.includes(code)) return false;
    const searchable = `${code} ${name}`.toLowerCase();
    return words.every((word) => searchable.includes(word));
  }).slice(0, 8);
  const buttons = matches.map(({ code, name }) => {
    const button = element('button', `${code} · ${name}`);
    button.type = 'button';
    button.addEventListener('click', () => {
      if (!state.basket.includes(code)) state.basket.push(code);
      $('product-search').value = '';
      renderSearch();
      renderBasket();
      clearRecommendations();
      $('product-search').focus();
    });
    return button;
  });
  container.replaceChildren(...(buttons.length ? buttons : [element('p', 'Không tìm thấy sản phẩm phù hợp.')]));
}

function renderBasket() {
  $('basket').replaceChildren(...state.basket.map((code) => {
    const product = state.products.get(code);
    const button = element('button', `${code} · ${product.name}`, 'basket-item');
    button.type = 'button';
    button.setAttribute('aria-label', `Bỏ ${product.name} khỏi giỏ`);
    const close = element('span', '×');
    close.setAttribute('aria-hidden', 'true');
    button.append(close);
    button.addEventListener('click', () => {
      state.basket = state.basket.filter((item) => item !== code);
      renderBasket();
      renderSearch();
      clearRecommendations();
      $('product-search').focus();
    });
    return button;
  }));
}

function renderCustomerOptions() {
  const query = $('customer-input').value.trim();
  const choices = state.data?.customers.filter((code) => code.startsWith(query)).slice(0, 14) || [];
  $('customer-list').replaceChildren(...choices.map((code) => new Option(code, code)));
}

function customerMode() {
  return document.querySelector('input[name="mode"]:checked').value === 'customer';
}

function clearRecommendations() {
  state.recommendationRequest?.abort();
  state.recommendationRequest = null;
  $('recommend-button').disabled = $('apply').disabled;
  $('history').textContent = '';
  message('recommend-note', 'Xếp hạng theo Confidence trong phạm vi đang xem.');
  const instruction = customerMode() ? 'Nhập mã khách hàng rồi xem gợi ý.' : 'Thêm sản phẩm vào giỏ rồi xem gợi ý.';
  table('recommend-rows', [], 5, instruction);
}

async function recommend(event) {
  event.preventDefault();
  if (!state.data || $('apply').disabled) return;
  clearRecommendations();
  const query = scopeParameters(state.data.scope);
  query.set('minimum', $('recommend-minimum').value);
  if (customerMode()) {
    const customer = $('customer-input').value.trim();
    if (!customer) return;
    query.set('customer', customer);
  } else {
    if (!state.basket.length) return;
    for (const code of state.basket) query.append('seed', code);
  }
  const controller = new AbortController();
  state.recommendationRequest = controller;
  $('recommend-button').disabled = true;
  message('recommend-note', 'Đang tính gợi ý…');
  try {
    const result = await getJSON('/api/recommendations', query, controller.signal);
    if (state.recommendationRequest !== controller) return;
    if (result.history) {
      const { orders, products, seeds } = result.history;
      $('history').textContent = `${integer(orders)} đơn · ${integer(products)} sản phẩm đã mua · Mã dùng để gợi ý ${seeds.join(', ')}`;
    }
    message('recommend-note', 'Confidence = số đơn có cả hai món / số đơn có món làm căn cứ trong bộ lọc đang xem.');
    const rows = result.rules.map((rule) => row([
      productCell(rule.second), productCell(rule.first), pairedOrders(rule),
      numeric(percent.format(rule.confidence)), numeric(decimal.format(rule.lift)),
    ]));
    table('recommend-rows', rows, 5, 'Không có gợi ý đạt ngưỡng. Hãy thử giảm số đơn mua cùng tối thiểu.');
  } catch (error) {
    if (state.recommendationRequest === controller) message('recommend-note', error.message, true);
  } finally {
    if (state.recommendationRequest === controller) $('recommend-button').disabled = $('apply').disabled;
  }
}

class Chart {
  constructor(id, kind) {
    this.root = $(id);
    this.canvas = this.root.querySelector('canvas');
    this.tip = this.root.querySelector('output');
    this.kind = kind;
    this.labels = [];
    this.values = [];
    // Vẽ lại khi khung đổi kích thước hoặc khi biểu đồ vừa được mở từ một mục khác.
    new ResizeObserver(() => this.draw()).observe(this.root);
    this.canvas.addEventListener('pointermove', (event) => this.hover(event));
    this.canvas.addEventListener('pointerleave', () => { this.tip.hidden = true; });
  }

  set(labels, values, formatValue = (value) => `${integer(value)} đơn`) {
    this.labels = labels;
    this.values = values;
    this.formatValue = formatValue;
    this.tip.hidden = true;
    this.draw();
  }

  draw() {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    if (!width || !height || !this.values.length) return;
    const values = this.values;
    // Tăng mật độ điểm ảnh của canvas để nét vẽ sắc trên màn hình có DPI cao.
    const scale = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * scale);
    this.canvas.height = Math.round(height * scale);
    const context = this.canvas.getContext('2d');
    context.scale(scale, scale);
    context.font = '12px "Segoe UI", sans-serif';
    // Chọn bước lưới dễ đọc và làm tròn giới hạn trục Y lên để chứa điểm cao nhất.
    const peak = Math.max(...values);
    const rough = Math.max(1, peak / 4);
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = Math.ceil(magnitude * [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= rough));
    const maximum = Math.max(step, Math.ceil(peak / step) * step);
    const left = Math.max(36, Math.ceil(context.measureText(integer(maximum)).width) + 13);
    const right = width - 12;
    const top = 14;
    const bottom = height - 30;
    const plotWidth = right - left;
    const slot = plotWidth / values.length;
    const x = (index) => this.kind === 'line' && values.length > 1
      ? left + 8 + index * (plotWidth - 16) / (values.length - 1) : left + slot * (index + 0.5);
    // Trục Y của canvas tăng xuống dưới. Giá trị càng cao thì điểm càng gần mép trên.
    const y = (value) => bottom - value * (bottom - top) / maximum;
    this.points = values.map((value, index) => ({ x: x(index), y: y(value) }));

    context.textBaseline = 'middle';
    context.textAlign = 'right';
    for (let tick = 0; tick <= maximum; tick += step) {
      context.strokeStyle = '#e2ebe6';
      context.beginPath();
      context.moveTo(left, y(tick));
      context.lineTo(right, y(tick));
      context.stroke();
      context.fillStyle = '#536a64';
      context.fillText(integer(tick), left - 8, y(tick));
    }

    // Đường thể hiện xu hướng theo tháng và tuần. Cột dùng cho các khung giờ và thứ.
    if (this.kind === 'line') this.drawLine(context, bottom, top);
    else {
      const barWidth = Math.min(56, slot * 0.62);
      this.points.forEach((point, index) => {
        if (!values[index]) return;
        context.fillStyle = values[index] === peak ? '#16735a' : '#88c2ad';
        context.beginPath();
        context.roundRect(point.x - barWidth / 2, point.y, barWidth, bottom - point.y, [4, 4, 0, 0]);
        context.fill();
      });
    }

    // Giảm số nhãn hiển thị khi khung hẹp. Các điểm dữ liệu vẫn được vẽ đầy đủ.
    const labelWidth = this.kind === 'line' ? 72 : (this.kind === 'day' ? 54 : 30);
    const interval = this.kind === 'day' ? 1 : Math.max(1, Math.ceil(values.length * labelWidth / plotWidth));
    context.fillStyle = '#536a64';
    context.textAlign = 'center';
    for (let index = 0; index < values.length; index += interval) {
      const label = this.kind === 'day' && slot < labelWidth ? (index === 6 ? 'CN' : `T${index + 2}`) : this.labels[index];
      const half = context.measureText(label).width / 2;
      context.fillText(label, Math.max(half + 1, Math.min(width - half - 1, x(index))), bottom + 16);
    }
  }

  drawLine(context, bottom, top) {
    const first = this.points[0];
    const last = this.points.at(-1);
    const gradient = context.createLinearGradient(0, top, 0, bottom);
    gradient.addColorStop(0, '#a5d7c2cc');
    gradient.addColorStop(1, '#e8f5ee44');
    context.beginPath();
    context.moveTo(first.x, bottom);
    for (const point of this.points) context.lineTo(point.x, point.y);
    context.lineTo(last.x, bottom);
    context.closePath();
    context.fillStyle = gradient;
    context.fill();
    context.beginPath();
    context.moveTo(first.x, first.y);
    for (const point of this.points.slice(1)) context.lineTo(point.x, point.y);
    context.strokeStyle = '#16735a';
    context.lineWidth = 2.4;
    context.lineJoin = 'round';
    context.stroke();
    for (const point of this.points) {
      context.beginPath();
      context.arc(point.x, point.y, 3.2, 0, 2 * Math.PI);
      context.fillStyle = '#16735a';
      context.fill();
    }
  }

  hover(event) {
    if (!this.points?.length) return;
    // Tìm điểm gần con trỏ theo trục X để hiện nhãn và số liệu của đúng mốc.
    let nearest = 0;
    for (let index = 1; index < this.points.length; index++) {
      if (Math.abs(this.points[index].x - event.offsetX) < Math.abs(this.points[nearest].x - event.offsetX)) nearest = index;
    }
    const point = this.points[nearest];
    this.tip.textContent = `${this.labels[nearest]} · ${this.formatValue(this.values[nearest])}`;
    this.tip.hidden = false;
    this.tip.style.left = `${Math.max(0, Math.min(point.x + 7, this.root.clientWidth - this.tip.offsetWidth))}px`;
    this.tip.style.top = `${Math.max(0, point.y - 33)}px`;
  }
}

const charts = {
  month: new Chart('month-chart', 'line'),
  daily: new Chart('daily-chart', 'line'),
  detail: new Chart('detail-chart', 'line'),
  hour: new Chart('hour-chart', 'hour'),
  day: new Chart('day-chart', 'day'),
};

window.addEventListener('hashchange', showPage);
$('scope-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if ($('apply').disabled) return;
  const start = inputDate('start');
  const end = inputDate('end');
  if (!start || !end) {
    message('status', 'Nhập ngày hợp lệ theo định dạng dd/mm/yyyy, ví dụ 01/12/2010.', true);
    $(start ? 'end' : 'start').focus();
    return;
  }
  loadScope(scopeParameters({ start, end, country: $('country').value }));
});
$('reset').addEventListener('click', () => loadScope());
$('product-metric').addEventListener('change', renderProducts);
$('detail-metric').addEventListener('change', renderDetailChart);
$('cluster-filter').addEventListener('change', renderClusterCustomers);
$('cluster-customer-search').addEventListener('input', renderClusterCustomers);
$('pair-minimum').addEventListener('input', renderPairs);
$('product-search').addEventListener('input', renderSearch);
$('product-search').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !$('search-results').hidden) {
    event.preventDefault();
    $('search-results').querySelector('button')?.click();
  }
});
$('customer-input').addEventListener('input', () => {
  renderCustomerOptions();
  clearRecommendations();
});
for (const mode of document.querySelectorAll('input[name="mode"]')) {
  mode.addEventListener('change', () => {
    $('basket-panel').hidden = customerMode();
    $('customer-panel').hidden = !customerMode();
    clearRecommendations();
  });
}
$('recommend-minimum').addEventListener('input', clearRecommendations);
$('recommend-form').addEventListener('submit', recommend);

initInsights();
showPage();
loadScope();
