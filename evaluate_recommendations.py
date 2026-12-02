from itertools import islice
from random import Random

import pandas as pd

from retail_analysis import PurchaseAnalysis, load_data


HOLDOUT_DAYS = 56
TOP_K = 5


def main():
    data = load_data()
    start, end = data.date_range
    test_start = end - pd.Timedelta(days=HOLDOUT_DAYS - 1)
    training_end = test_start - pd.Timedelta(days=1)
    # Cancellations dated in the test period cannot remove training sales.
    training_data = load_data(through=training_end)
    training = PurchaseAnalysis(training_data, start, training_end)
    popular = training.products.index.tolist()

    test_sales = data.sales_in_scope(test_start, end, None)
    baskets = test_sales.groupby("InvoiceNo")["StockCode"].unique()
    rng = Random(42)
    test_count = rule_hits = popular_hits = with_recommendations = 0
    for items in baskets:
        if len(items) < 2:
            continue
        hidden_product = rng.choice(sorted(items))
        seeds = set(items) - {hidden_product}
        recommendations = training.recommendations(sorted(seeds), limit=TOP_K)
        popular_choices = islice((code for code in popular if code not in seeds), TOP_K)
        test_count += 1
        with_recommendations += bool(recommendations)
        rule_hits += any(rule.second == hidden_product for rule in recommendations)
        popular_hits += hidden_product in popular_choices

    if not test_count:
        raise ValueError("Kỳ kiểm tra không có đơn chứa ít nhất hai mã sản phẩm.")
    print(f"Tập xây dựng gợi ý: {start:%d/%m/%Y} - {training_end:%d/%m/%Y} ({training.order_count:,} đơn)")
    print(f"Tập kiểm tra: {test_start:%d/%m/%Y} - {end:%d/%m/%Y} ({test_count:,} giỏ từ hai mã hàng)")
    print(f"Mua kèm Hit@{TOP_K}: {rule_hits:,}/{test_count:,} ({rule_hits / test_count:.2%})")
    print(f"Phổ biến Hit@{TOP_K}: {popular_hits:,}/{test_count:,} ({popular_hits / test_count:.2%})")
    print(f"Chênh lệch: {100 * (rule_hits - popular_hits) / test_count:+.2f} điểm phần trăm")
    print(f"Có ít nhất một gợi ý mua kèm: {with_recommendations:,}/{test_count:,} ({with_recommendations / test_count:.2%})")


if __name__ == "__main__":
    main()
