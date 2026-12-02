'use strict';

const insightState = { orders: null, orderRequest: null, ruleRequest: null, edges: [] };

function refreshInsights() {
  insightState.orderRequest?.abort();
  insightState.ruleRequest?.abort();
  insightState.orderRequest = insightState.ruleRequest = null;
  if (!state.data) return;
  if (state.view === 'don-hang') loadOrderInsights();
  if (state.view === 'mua-cung') loadApriori();
}

async function loadOrderInsights() {
  const controller = new AbortController();
  insightState.orderRequest = controller;
  const query = scopeParameters(state.data.scope);
  $('order-content').hidden = true;
  message('order-status', 'Đang tổng hợp đơn hàng…');
  try {
    const data = await getJSON('/api/orders', query, controller.signal);
    if (insightState.orderRequest !== controller) return;
    insightState.orders = data;
    $('order-download').href = `/api/orders.csv?${query}`;
    $('transaction-download').href = `/api/clean-transactions.csv?${query}`;
    $('repeat-download').href = `/api/repeat-customers.csv?${query}`;
    message('order-status', `${integer(data.count)} đơn · ${integer(data.repeat.length)} khách có mã`);
    table('order-rows', data.orders.map((order) => row([
      element('td', order.invoice), element('td', order.customer || '–'), element('td', order.order_date),
      element('td', hours[order.hour]), element('td', weekdays[order.weekday - 1]), element('td', order.month),
      element('td', order.season), numeric(integer(order.units)), numeric(integer(order.distinct_products)), numeric(currency(order.total_value)),
    ])), 10, 'Không có đơn trong bộ lọc.');
    table('category-rows', data.categories.map((group) => row([
      element('td', group.category), numeric(integer(group.orders)), numeric(integer(group.products)),
      numeric(integer(group.units)), numeric(currency(group.value)),
    ])), 5, 'Không có danh mục có đơn trong bộ lọc.');
    table('season-rows', data.seasons.map((season) => row([
      element('td', season.season), numeric(integer(season.orders)), numeric(currency(season.value)),
    ])), 3, 'Không có đơn trong bộ lọc.');
    renderRepeatCustomers();
    $('order-content').hidden = false;
  } catch (error) {
    if (insightState.orderRequest === controller) message('order-status', error.message, true);
  }
}

function renderRepeatCustomers() {
  if (!insightState.orders) return;
  const search = $('repeat-search').value.trim();
  const found = insightState.orders.repeat.filter(({ customer }) => customer.startsWith(search));
  const visible = found.slice(0, 25);
  message('repeat-status', `Hiển thị ${integer(visible.length)} / ${integer(found.length)} khách phù hợp.`);
  table('repeat-rows', visible.map((profile) => row([
    element('td', profile.customer), numeric(integer(profile.orders)), numeric(integer(profile.repeat_orders)),
    numeric(percent.format(profile.repeat_order_share)), numeric(integer(profile.repeat_products)),
  ])), 5, 'Không có mã khách phù hợp.');
}

function renderProductRanking(products, value, format) {
  const top = products.slice(0, 10);
  const maximum = Math.max(0, ...top.map((product) => Math.abs(value(product))));
  $('product-ranking').hidden = !top.length;
  $('product-ranking').replaceChildren(...top.map((product) => {
    const amount = value(product);
    const item = element('li', '', 'week-row');
    const track = element('span', '', 'track');
    const bar = element('span', '', amount < 0 ? 'loss-bar' : 'peak-bar');
    bar.style.width = `${maximum ? 100 * Math.abs(amount) / maximum : 0}%`;
    track.setAttribute('aria-hidden', 'true');
    track.append(bar);
    item.append(productLink(product.code, product.name), track, element('span', format(amount), 'week-value'));
    return item;
  }));
}

function renderHeatmap(values) {
  const maximum = Math.max(...values.flat(), 1);
  const head = element('thead');
  const headings = ['Thứ', ...hours].map((text) => {
    const cell = element('th', text);
    cell.scope = 'col';
    return cell;
  });
  head.append(row(headings));
  const body = element('tbody');
  body.append(...values.map((day, index) => {
    const title = element('th', weekdays[index]);
    title.scope = 'row';
    return row([title, ...day.map((count, hour) => {
      const cell = element('td', integer(count));
      const intensity = count / maximum;
      cell.style.background = `rgba(18, 99, 78, ${intensity})`;
      cell.style.color = intensity >= 0.82 ? 'white' : '#000';
      cell.title = `${weekdays[index]} ${hours[hour]} · ${integer(count)} đơn`;
      return cell;
    })]);
  }));
  $('hour-heatmap').replaceChildren(head, body);
}

function ruleSide(codes) {
  const cell = element('td');
  for (const code of codes) {
    const name = state.products.get(code)?.name || code;
    const link = productLink(code, code);
    link.title = name;
    link.setAttribute('aria-label', `${code} · ${name}`);
    if (cell.hasChildNodes()) cell.append(' + ');
    cell.append(link);
  }
  return cell;
}

async function loadApriori() {
  if (!state.data) return;
  insightState.ruleRequest?.abort();
  const controller = new AbortController();
  insightState.ruleRequest = controller;
  const query = scopeParameters(state.data.scope);
  query.set('support', $('apriori-support').value);
  query.set('confidence', $('apriori-confidence').value);
  message('apriori-status', 'Đang tìm tập phổ biến và sinh luật…');
  table('apriori-rows', [], 6, 'Đang tính luật…');
  renderBasketNetwork([]);
  $('network-empty').hidden = true;
  try {
    const data = await getJSON('/api/basket-rules', query, controller.signal);
    if (insightState.ruleRequest !== controller) return;
    const counts = Object.values(data.levels).map((count) => integer(count)).join(' / ');
    message('apriori-status', `Tập 1 / 2 / 3 món: ${counts} · Hiển thị ${integer(data.rules.length)} / ${integer(data.rule_count)} luật.`);
    table('apriori-rows', data.rules.map((rule) => row([
      ruleSide(rule.antecedent), ruleSide(rule.consequent), numeric(integer(rule.together)),
      numeric(percent.format(rule.support)), numeric(percent.format(rule.confidence)), numeric(decimal.format(rule.lift)),
    ])), 6, 'Không có luật đạt ngưỡng.');
    renderBasketNetwork(data.edges);
  } catch (error) {
    if (insightState.ruleRequest !== controller) return;
    message('apriori-status', error.message, true);
    table('apriori-rows', [], 6, 'Chưa có kết quả Apriori.');
  }
}

function renderBasketNetwork(edges) {
  insightState.edges = edges;
  $('basket-network').hidden = $('network-list').hidden = !edges.length;
  $('network-empty').hidden = Boolean(edges.length);
  $('network-pairs').replaceChildren(...edges.map((edge) => {
    const item = element('li');
    item.append(
      productLink(edge.first, state.products.get(edge.first)?.name || edge.first), ' ↔ ',
      productLink(edge.second, state.products.get(edge.second)?.name || edge.second), ` · ${integer(edge.together)} đơn`,
    );
    return item;
  }));
  drawBasketNetwork();
}

function drawBasketNetwork() {
  const root = $('basket-network');
  const { clientWidth: width, clientHeight: height } = root;
  const edges = insightState.edges;
  if (!width || !height || !edges.length) return;

  const canvas = root.querySelector('canvas');
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  context.scale(scale, scale);
  const nodes = [...new Set(edges.flatMap(({ first, second }) => [first, second]))];
  // Vị trí vòng tròn giữ mỗi mã riêng biệt. Bề dày cạnh lấy theo số đơn mua cùng.
  const positions = new Map(nodes.map((code, index) => {
    const angle = 2 * Math.PI * index / nodes.length - Math.PI / 2;
    return [code, { x: width / 2 + (width / 2 - 38) * Math.cos(angle), y: height / 2 + (height / 2 - 26) * Math.sin(angle) }];
  }));
  const peak = Math.max(...edges.map((edge) => edge.together));
  context.strokeStyle = '#7bb6a2';
  for (const edge of edges) {
    const from = positions.get(edge.first);
    const to = positions.get(edge.second);
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.lineWidth = 1 + 5 * edge.together / peak;
    context.stroke();
  }
  context.font = '600 12px "Segoe UI", sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  for (const [code, point] of positions) {
    const half = context.measureText(code).width / 2 + 6;
    context.fillStyle = '#e2f2ea';
    context.fillRect(point.x - half, point.y - 10, half * 2, 20);
    context.fillStyle = '#17483a';
    context.fillText(code, point.x, point.y);
  }
}

function initInsights() {
  $('repeat-search').addEventListener('input', renderRepeatCustomers);
  $('apriori-form').addEventListener('submit', (event) => { event.preventDefault(); loadApriori(); });
  new ResizeObserver(drawBasketNetwork).observe($('basket-network'));
}
