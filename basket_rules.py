from collections import defaultdict
from decimal import Decimal
from itertools import combinations
from math import ceil

import numpy as np
from scipy.sparse import triu


def apriori_rules(analysis, min_support, min_confidence, limit=80):
    total = analysis.order_count
    levels = {"1": 0, "2": 0, "3": 0}
    if not total:
        return {"levels": levels, "rules": [], "rule_count": 0, "edges": []}

    # Loại mẫu chỉ xuất hiện một lần, kể cả khi bộ lọc đang xem rất ít đơn.
    minimum = max(2, ceil(total * Decimal(str(min_support))))
    counts = {(index,): int(count) for index, count in enumerate(analysis.frequencies) if count >= minimum}
    levels["1"] = len(counts)
    pairs = triu(analysis.together, k=1, format="coo")
    qualified = pairs.data >= minimum
    pair_counts = {
        (int(a), int(b)): int(count)
        for a, b, count in zip(pairs.row[qualified], pairs.col[qualified], pairs.data[qualified])
    }
    counts.update(pair_counts)
    levels["2"] = len(pair_counts)

    # Apriori sinh bộ ba bằng cách nối hai cặp chung phần đầu và kiểm tra cặp còn lại.
    neighbors = defaultdict(list)
    for a, b in sorted(pair_counts):
        neighbors[a].append(b)
    columns = analysis.incidence.tocsc()
    invoices = [columns.indices[columns.indptr[i]:columns.indptr[i + 1]] for i in range(len(analysis.codes))]
    for a, candidates in neighbors.items():
        intersections = {}
        for b, c in combinations(candidates, 2):
            if (b, c) not in pair_counts:
                continue
            if b not in intersections:
                intersections[b] = np.intersect1d(invoices[a], invoices[b], assume_unique=True)
            count = len(np.intersect1d(intersections[b], invoices[c], assume_unique=True))
            if count >= minimum:
                counts[a, b, c] = count
                levels["3"] += 1

    # Mỗi tập phổ biến sinh luật A → B với A và B rời nhau, hợp lại thành tập đó.
    rules = []
    for items, count in counts.items():
        for size in range(1, len(items)):
            for antecedent in combinations(items, size):
                confidence = count / counts[antecedent]
                if confidence < min_confidence:
                    continue
                consequent = tuple(item for item in items if item not in antecedent)
                rules.append({
                    "antecedent": [analysis.codes[item] for item in antecedent],
                    "consequent": [analysis.codes[item] for item in consequent],
                    "together": count, "support": count / total, "confidence": confidence,
                    "lift": confidence / (counts[consequent] / total),
                })
    rules.sort(key=lambda rule: (-rule["together"], -rule["lift"], rule["antecedent"], rule["consequent"]))

    edges = []
    nodes = set()
    for (a, b), count in sorted(pair_counts.items(), key=lambda item: (-item[1], item[0])):
        next_nodes = nodes | {a, b}
        if len(next_nodes) > 12:
            continue
        nodes = next_nodes
        edges.append({"first": analysis.codes[a], "second": analysis.codes[b], "together": count})
        if len(edges) == 20:
            break
    return {"levels": levels, "rules": rules[:limit], "rule_count": len(rules), "edges": edges}
