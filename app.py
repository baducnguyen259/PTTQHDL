from dataclasses import asdict
from datetime import date
from functools import lru_cache

from flask import Flask, jsonify, render_template, request
import pandas as pd

from retail_analysis import PurchaseAnalysis, load_data


app = Flask(__name__)
app.json.ensure_ascii = False


@lru_cache(maxsize=1)
def retail_data():
    return load_data()


@lru_cache(maxsize=3)
def scoped_analysis(start, end, country):
    return PurchaseAnalysis(retail_data(), start, end, country)


@lru_cache(maxsize=8)
def previous_period(start, end, country):
    data = retail_data()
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
    monthly, weekday, hourly = result.time_counts()
    return jsonify(
        bounds={"start": earliest.date().isoformat(), "end": latest.date().isoformat()},
        scope={"start": result.start.date().isoformat(), "end": result.end.date().isoformat(), "country": result.country},
        previous=previous,
        countries=data.countries,
        raw_count=data.raw_count,
        matched_cancellations=data.matched_cancellations,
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
    return jsonify(
        **result.product_details(code),
        scope_orders=result.order_count,
        previous={**previous, "product_orders": int(previous_orders.get(code, 0))} if previous is not None else None,
        related=[{**asdict(rule), "name": result.names[rule.second]} for rule in related],
    )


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


if __name__ == "__main__":
    dataset = retail_data()
    scoped_analysis(*dataset.date_range, None)
    app.run(host="127.0.0.1", port=8000)
