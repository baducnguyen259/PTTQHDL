from dataclasses import asdict
from datetime import date
from functools import lru_cache

from flask import Flask, Response, jsonify, render_template, request
import pandas as pd

from basket_rules import apriori_rules
from customer_clustering import cluster_customers
from order_features import SEASONS, category_breakdown, order_features, product_categories, repeat_profiles
from retail_analysis import PurchaseAnalysis, load_data


app = Flask(__name__)
app.json.ensure_ascii = False


@lru_cache(maxsize=1)
def retail_data():
    # Tái sử dụng dữ liệu đã làm sạch khi người dùng mở trang hoặc đổi bộ lọc.
    return load_data()


@lru_cache(maxsize=3)
def scoped_analysis(start, end, country):
    return PurchaseAnalysis(retail_data(), start, end, country)


@lru_cache(maxsize=4)
def scoped_clusters(start, end, country):
    sales = retail_data().sales_in_scope(start, end, country)
    return cluster_customers(sales, end)


@lru_cache(maxsize=1)
def categories():
    return product_categories(retail_data().names)


@lru_cache(maxsize=3)
def scoped_order_data(start, end, country):
    sales = retail_data().sales_in_scope(start, end, country)
    return order_features(sales), category_breakdown(sales, categories()), repeat_profiles(sales)


@lru_cache(maxsize=8)
def scoped_basket_rules(scope, support, confidence):
    return apriori_rules(scoped_analysis(*scope), support, confidence)


@lru_cache(maxsize=8)
def previous_period(start, end, country):
    data = retail_data()
    # Lấy kỳ liền trước cùng số ngày và cùng bộ lọc quốc gia. Cần đủ dữ liệu cho cả kỳ.
    previous_end = start - pd.Timedelta(days=1)
    previous_start = previous_end - (end - start)
    if previous_start < data.date_range[0]:
        return None, None

    sales = data.sales_in_scope(previous_start, previous_end, country)
    period = {
        "start": previous_start.date().isoformat(),
        "end": previous_end.date().isoformat(),
        "orders": int(sales["InvoiceNo"].nunique()),
    }
    return period, sales.groupby("StockCode")["InvoiceNo"].nunique()


def read_scope():
    data = retail_data()
    earliest, latest = data.date_range
    try:
        start = pd.Timestamp(date.fromisoformat(request.args["start"])) if request.args.get("start") else earliest
        end = pd.Timestamp(date.fromisoformat(request.args["end"])) if request.args.get("end") else latest
    except (ValueError, OverflowError) as error:
        raise ValueError("Ngày cần có định dạng YYYY-MM-DD.") from error
    if not earliest <= start <= end <= latest:
        raise ValueError(f"Chọn khoảng ngày hợp lệ từ {earliest:%d/%m/%Y} đến {latest:%d/%m/%Y}.")
    country = request.args.get("country") or None
    if country and country not in data.countries:
        raise ValueError("Quốc gia không có trong dữ liệu.")
    return start, end, country


@app.errorhandler(ValueError)
def invalid_input(error):
    return jsonify(error=str(error)), 400


@app.template_filter("vi_number")
def vi_number(value, places=0):
    return f"{value:,.{places}f}".translate(str.maketrans(",.", ".,"))


@app.route("/")
def index():
    result = scoped_analysis(*retail_data().date_range, None)
    first, second = (result.code_index.get(code) for code in ("22386", "85099B"))
    example = None
    if first is not None and second is not None:
        pair = result.pair(first, second, result.together[first, second])
        example = {
            "pair": pair,
            "name_a": result.names[pair.first],
            "name_b": result.names[pair.second],
            "orders_a": result.frequencies[first],
            "orders_b": result.frequencies[second],
            "total": result.order_count,
        }
    return render_template("index.html", example=example)


@app.get("/api/analysis")
def analysis():
    data = retail_data()
    earliest, latest = data.date_range
    scope = read_scope()
    result = scoped_analysis(*scope)
    previous, previous_orders = previous_period(*scope)
    # Trả nhãn tháng và số đơn dưới dạng mảng JSON để JavaScript đưa vào biểu đồ.
    monthly, weekday, hourly = result.time_counts()
    daily = result.daily_counts()
    return jsonify(
        bounds={"start": earliest.date().isoformat(), "end": latest.date().isoformat()},
        scope={"start": result.start.date().isoformat(), "end": result.end.date().isoformat(), "country": result.country},
        previous=previous,
        countries=data.countries,
        raw_count=data.raw_count,
        matched_cancellations=data.matched_cancellations,
        partial_return_lines=data.partial_return_lines,
        unmatched_returns=data.unmatched_returns,
        metrics={
            "orders": result.order_count, "products": len(result.products), "customers": int(result.customer_count),
            "value": result.total_value, "lines": len(result.lines),
        },
        products=[{
            "code": row.Index, "name": result.names[row.Index], "orders": int(row.orders), "units": int(row.units),
            "previous_orders": None if previous_orders is None else int(previous_orders.get(row.Index, 0)),
        } for row in result.products.itertuples()],
        customers=result.customers,
        times={
            "months": [period.strftime("%m/%Y") for period in monthly.index],
            "monthly": monthly.tolist(), "weekday": weekday.tolist(), "hourly": hourly.tolist(),
            "dates": daily.index.strftime("%Y-%m-%d").tolist(), "daily": daily.tolist(),
            "heatmap": result.hour_heatmap().tolist(),
        },
        pairs=[asdict(pair) for pair in result.top_pairs(min_orders=1)],
    )


@app.get("/api/products/<code>")
def product_detail(code):
    if code not in retail_data().names:
        return jsonify(error="Mã sản phẩm không có trong dữ liệu."), 404

    scope = read_scope()
    result = scoped_analysis(*scope)
    previous, previous_orders = previous_period(*scope)
    related = result.recommendations([code], limit=5)
    # Tổng số đơn của từng kỳ là mẫu số để tính tỷ lệ đơn có sản phẩm này.
    return jsonify(
        **result.product_details(code),
        category=categories()[code],
        scope_orders=result.order_count,
        previous={**previous, "product_orders": int(previous_orders.get(code, 0))} if previous is not None else None,
        related=[{**asdict(rule), "name": result.names[rule.second]} for rule in related],
    )


@app.get("/api/orders")
def order_analysis():
    orders, breakdown, repeat = scoped_order_data(*read_scope())
    by_season = orders.groupby("season").agg(orders=("invoice", "size"), value=("total_value", "sum"))
    seasons = by_season.reindex(SEASONS, fill_value=0).rename_axis("season").reset_index()
    return jsonify(
        count=len(orders), orders=orders.head(25).to_dict("records"),
        categories=breakdown, seasons=seasons.to_dict("records"),
        repeat=repeat.to_dict("records"),
    )


def csv_response(frame, filename):
    def chunks():
        yield "\ufeff"
        for start in range(0, max(len(frame), 1), 10000):
            yield frame.iloc[start:start + 10000].to_csv(
                index=False, header=start == 0, date_format="%Y-%m-%dT%H:%M:%S", float_format="%.4f",
            )
    return Response(chunks(), content_type="text/csv; charset=utf-8", headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
    })


@app.get("/api/orders.csv")
def orders_csv():
    orders, _, _ = scoped_order_data(*read_scope())
    return csv_response(orders, "orders.csv")


@app.get("/api/repeat-customers.csv")
def repeat_customers_csv():
    _, _, repeat = scoped_order_data(*read_scope())
    return csv_response(repeat, "repeat-customers.csv")


@app.get("/api/clean-transactions.csv")
def clean_transactions_csv():
    sales = retail_data().sales_in_scope(*read_scope())
    lines = sales.assign(
        Description=sales["StockCode"].map(retail_data().names),
        Category=sales["StockCode"].map(categories()),
        OrderDate=sales["InvoiceDate"].dt.strftime("%Y-%m-%d"),
    )
    return csv_response(lines, "clean-transactions.csv")


@app.get("/api/basket-rules")
def basket_rules():
    try:
        support = float(request.args.get("support", "1"))
        confidence = float(request.args.get("confidence", "30"))
        if not (0.5 <= support <= 100 and 0 <= confidence <= 100):
            raise ValueError
    except ValueError as error:
        raise ValueError("Support phải từ 0,5% đến 100%. Confidence phải từ 0% đến 100%.") from error
    return jsonify(scoped_basket_rules(read_scope(), support / 100, confidence / 100))


@app.get("/api/recommendations")
def recommendations():
    result = scoped_analysis(*read_scope())
    try:
        minimum = int(request.args.get("minimum", "5"))
        if minimum < 1:
            raise ValueError
    except ValueError as error:
        raise ValueError("Số đơn mua cùng tối thiểu phải là số nguyên dương.") from error

    customer = request.args.get("customer", "").strip()
    seeds = list(dict.fromkeys(request.args.getlist("seed")))
    history = None
    excluded = []
    if customer:
        if customer not in result.customers:
            raise ValueError("Mã khách hàng không có đơn trong phạm vi đang xem.")
        orders, excluded = result.customer_history(customer)
        seeds = excluded[:5]
        history = {"orders": orders, "products": len(excluded), "seeds": seeds}
    elif any(seed not in result.code_index for seed in seeds):
        raise ValueError("Một sản phẩm trong giỏ không có trong phạm vi đang xem.")

    rules = result.recommendations(seeds, excluded=excluded, min_orders=minimum)
    return jsonify(history=history, rules=[asdict(rule) for rule in rules])


@app.get("/api/customer-clusters")
def customer_clusters():
    start, end, country = read_scope()
    clusters, profiles = scoped_clusters(start, end, country)
    return jsonify(
        reference_date=end.date().isoformat(),
        clusters=clusters,
        customers=profiles.to_dict("records"),
    )


@app.get("/api/customer-clusters.csv")
def customer_clusters_csv():
    _, profiles = scoped_clusters(*read_scope())
    columns = ["customer", "cluster", "last_purchase", "recency", "frequency", "monetary_gbp"]
    csv = profiles.rename(columns={"monetary": "monetary_gbp"}).to_csv(
        index=False, columns=columns, float_format="%.2f",
    )
    return Response(
        csv.encode("utf-8-sig"),
        content_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="customer-clusters.csv"'},
    )


if __name__ == "__main__":
    dataset = retail_data()
    scoped_analysis(*dataset.date_range, None)
    app.run(host="127.0.0.1", port=8000)
