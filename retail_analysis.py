from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix, triu


DATA_PATH = Path(__file__).resolve().parent / "data" / "online_retail.zip"
NON_PRODUCT_CODES = {"AMAZONFEE", "B", "BANK CHARGES", "C2", "DOT", "M", "POST", "S"}


@dataclass
class RetailData:
    lines: pd.DataFrame
    names: dict[str, str]
    raw_count: int
    matched_cancellations: int

    @property
    def countries(self):
        return sorted(self.lines["Country"].unique())

    @property
    def date_range(self):
        dates = self.lines["InvoiceDate"]
        return dates.min().normalize(), dates.max().normalize()

    def sales_in_scope(self, start, end, country):
        dates = self.lines["InvoiceDate"]
        mask = (dates >= start) & (dates < end + pd.Timedelta(days=1))
        if country is not None:
            mask &= self.lines["Country"].eq(country)
        return self.lines.loc[mask]


def matched_sales(lines, sales):
    keys = ["CustomerID", "StockCode", "Quantity", "UnitPrice"]
    cancelled = lines.loc[
        lines["InvoiceNo"].str.fullmatch(r"C\d{6}", case=False, na=False)
        & lines["CustomerID"].notna() & lines["InvoiceDate"].notna()
        & lines["Quantity"].lt(0) & lines["UnitPrice"].gt(0),
        [*keys, "InvoiceDate", "InvoiceNo"],
    ].drop_duplicates()
    cancelled["Quantity"] = -cancelled["Quantity"]
    possible = pd.MultiIndex.from_frame(cancelled[keys])
    candidates = sales.loc[sales["CustomerID"].notna(), [*keys, "InvoiceDate"]]
    candidates = candidates.loc[pd.MultiIndex.from_frame(candidates[keys]).isin(possible)]
    events = pd.concat([candidates.assign(Cancelled=False), cancelled.assign(Cancelled=True)])
    events = events.sort_index().sort_values("InvoiceDate", kind="stable")

    # One cancellation reverses the latest matching sale that has not already been reversed.
    outstanding = defaultdict(list)
    reversed_rows = []
    for row in events.itertuples():
        key = (row.CustomerID, row.StockCode, row.Quantity, row.UnitPrice)
        if not row.Cancelled:
            outstanding[key].append(row.Index)
        elif outstanding[key]:
            reversed_rows.append(outstanding[key].pop())
    return reversed_rows


def load_data(path=DATA_PATH, *, through=None):
    text_columns = ["InvoiceNo", "StockCode", "Description", "InvoiceDate", "CustomerID", "Country"]
    lines = pd.read_csv(path, encoding="cp1252", dtype={column: "string" for column in text_columns})
    for column in text_columns:
        lines[column] = lines[column].str.strip()
    lines["StockCode"] = lines["StockCode"].str.upper()
    lines["CustomerID"] = lines["CustomerID"].str.replace(r"\.0$", "", regex=True)
    lines["InvoiceDate"] = pd.to_datetime(lines["InvoiceDate"], format="%m/%d/%Y %H:%M", errors="coerce")
    if through is not None:
        lines = lines.loc[lines["InvoiceDate"].lt(through + pd.Timedelta(days=1))].copy()
    raw_count = len(lines)
    for column in ("Quantity", "UnitPrice"):
        lines[column] = pd.to_numeric(lines[column], errors="coerce")

    valid = lines["InvoiceNo"].str.fullmatch(r"\d{6}", na=False)
    codes = lines["StockCode"].fillna("")
    valid &= codes.ne("") & ~codes.isin(NON_PRODUCT_CODES) & ~codes.str.startswith("GIFT_")
    valid &= lines["Description"].fillna("").ne("") & lines["Country"].fillna("").ne("")
    valid &= lines["InvoiceDate"].notna()
    valid &= lines["Quantity"].gt(0) & np.isfinite(lines["Quantity"])
    valid &= lines["UnitPrice"].gt(0) & np.isfinite(lines["UnitPrice"])
    sales = lines.loc[valid].drop_duplicates()
    reversals = matched_sales(lines, sales)
    lines = sales.drop(index=reversals).reset_index(drop=True)
    if lines.empty:
        raise ValueError("Tệp dữ liệu không có giao dịch hợp lệ.")

    lines["Value"] = lines["Quantity"] * lines["UnitPrice"]
    descriptions = lines.groupby(["StockCode", "Description"]).size().reset_index(name="Count")
    canonical = descriptions.sort_values(["Count", "Description"], ascending=[False, True])
    names = canonical.drop_duplicates("StockCode").set_index("StockCode")["Description"].to_dict()
    return RetailData(lines, names, raw_count, len(reversals))


@dataclass(frozen=True)
class Pair:
    first: str
    second: str
    together: int
    first_orders: int
    support: float
    confidence: float
    lift: float


class PurchaseAnalysis:
    def __init__(self, data, start, end, country=None):
        self.names = data.names
        self.start = start
        self.end = end
        self.country = country
        self.lines = data.sales_in_scope(start, end, country)
        self.invoices = self.lines.groupby("InvoiceNo")["InvoiceDate"].min()
        self.order_count = len(self.invoices)
        self.customer_count = self.lines["CustomerID"].nunique()
        self.total_value = float(self.lines["Value"].sum())

        self.products = self.lines.groupby("StockCode").agg(orders=("InvoiceNo", "nunique"), units=("Quantity", "sum"))
        self.products = self.products.sort_values(["orders", "units", "StockCode"], ascending=[False, False, True])
        self.customers = sorted(self.lines["CustomerID"].dropna().unique())

        # Each invoice contributes one observation per distinct item, regardless of units.
        basket = self.lines[["InvoiceNo", "StockCode"]].drop_duplicates()
        invoice_rows, _ = pd.factorize(basket["InvoiceNo"], sort=True)
        product_cols, self.codes = pd.factorize(basket["StockCode"], sort=True)
        incidence = csr_matrix(
            (np.ones(len(basket), dtype=np.int32), (invoice_rows, product_cols)),
            shape=(self.order_count, len(self.codes)),
        )
        self.together = (incidence.T @ incidence).tocsr()
        self.code_index = {code: index for index, code in enumerate(self.codes)}
        self.frequencies = self.together.diagonal()

    def time_counts(self):
        months = pd.period_range(self.start, self.end, freq="M")
        monthly = self.invoices.dt.to_period("M").value_counts().reindex(months, fill_value=0)
        weekly = self.invoices.dt.dayofweek.value_counts().reindex(range(7), fill_value=0)
        hourly = self.invoices.dt.hour.value_counts().reindex(range(24), fill_value=0)
        return monthly, weekly, hourly

    def product_details(self, code):
        lines = self.lines.loc[self.lines["StockCode"].eq(code)]
        weeks = pd.period_range(self.start, self.end, freq="W-SUN")
        invoice_weeks = self.invoices.reindex(lines["InvoiceNo"]).dt.to_period("W-SUN").set_axis(lines.index)
        weekly = lines.groupby(invoice_weeks).agg(
            orders=("InvoiceNo", "nunique"), units=("Quantity", "sum"), value=("Value", "sum"),
        ).reindex(weeks, fill_value=0)
        return {
            "code": code,
            "name": self.names[code],
            "orders": int(lines["InvoiceNo"].nunique()),
            "units": int(lines["Quantity"].sum()),
            "value": float(lines["Value"].sum()),
            "weeks": [
                {
                    "start": max(period.start_time, self.start).date().isoformat(),
                    "end": min(period.end_time, self.end).date().isoformat(),
                    "orders": int(row.orders), "units": int(row.units), "value": float(row.value),
                }
                for period, row in zip(weeks, weekly.itertuples(index=False))
            ],
        }

    def pair(self, first, second, count):
        frequency_a = int(self.frequencies[first])
        frequency_b = int(self.frequencies[second])
        count = int(count)
        confidence = count / frequency_a
        return Pair(
            self.codes[first], self.codes[second], count, frequency_a, count / self.order_count,
            confidence, confidence / (frequency_b / self.order_count),
        )

    def top_pairs(self, min_orders=2, limit=100):
        coo = triu(self.together, k=1, format="coo")
        qualified = coo.data >= min_orders
        first, second, counts = coo.row[qualified], coo.col[qualified], coo.data[qualified]
        order = np.lexsort((second, first, -counts))[:limit]
        return [self.pair(first[i], second[i], counts[i]) for i in order]

    def customer_history(self, customer):
        lines = self.lines.loc[self.lines["CustomerID"].eq(customer)]
        products = lines.groupby("StockCode").agg(orders=("InvoiceNo", "nunique"), latest=("InvoiceDate", "max"))
        products = products.sort_values(["orders", "latest", "StockCode"], ascending=[False, False, True])
        return lines["InvoiceNo"].nunique(), products.index.tolist()

    def recommendations(self, seeds, excluded=(), min_orders=5, limit=15):
        unavailable = np.array([
            self.code_index[code] for code in set(seeds).union(excluded) if code in self.code_index
        ], dtype=np.intp)
        best = {}
        for seed in seeds:
            if seed not in self.code_index:
                continue
            first = self.code_index[seed]
            neighbors = self.together.getrow(first)
            eligible = (neighbors.data >= min_orders) & ~np.isin(neighbors.indices, unavailable)
            columns, counts = neighbors.indices[eligible], neighbors.data[eligible]
            # For one seed, count determines confidence and lower target frequency breaks lift ties.
            # A product ranked beyond the limit for that seed already has enough better alternatives.
            order = np.lexsort((columns, self.frequencies[columns], -counts))[:limit]
            for index in order:
                candidate = self.pair(first, columns[index], counts[index])
                code = candidate.second
                previous = best.get(code)
                if previous is None or (candidate.confidence, candidate.lift, candidate.together) > (
                    previous.confidence, previous.lift, previous.together
                ):
                    best[code] = candidate

        return sorted(
            best.values(), key=lambda pair: (-pair.confidence, -pair.lift, -pair.together, pair.second),
        )[:limit]
