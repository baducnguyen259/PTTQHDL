import numpy as np
from scipy.cluster.vq import kmeans, vq


RFM_COLUMNS = ["recency", "frequency", "monetary"]
TARGET_CLUSTERS = 4


def cluster_customers(lines, reference_date):
    # Mỗi khách có mã được biểu diễn bằng một hồ sơ. Frequency đếm hóa đơn riêng biệt.
    profiles = lines.groupby("CustomerID").agg(
        last_purchase=("InvoiceDate", "max"),
        frequency=("InvoiceNo", "nunique"),
        monetary=("Value", "sum"),
    ).rename_axis("customer").reset_index()
    last_purchase = profiles["last_purchase"].dt.normalize()
    profiles["recency"] = (reference_date - last_purchase).dt.days
    profiles["last_purchase"] = last_purchase.dt.strftime("%Y-%m-%d")
    if profiles.empty:
        return [], profiles.assign(cluster=0)

    # Log(1 + x) giảm ảnh hưởng của giá trị cực lớn. Chuẩn hóa để ba chỉ số có cùng thang đo.
    values = np.log1p(profiles[RFM_COLUMNS].to_numpy(dtype=float))
    scale = values.std(axis=0)
    scale[np.ptp(values, axis=0) == 0] = 1
    features = (values - values.mean(axis=0)) / scale
    cluster_count = min(TARGET_CLUSTERS, len(np.unique(features, axis=0)))
    labels = np.zeros(len(profiles), dtype=int)
    if cluster_count > 1:
        # Dùng hạt giống cố định để cùng bộ lọc cho kết quả lặp lại được.
        centers, _ = kmeans(features, cluster_count, iter=24, seed=42)
        labels, _ = vq(features, centers)

    # Sắp số thứ tự cụm theo chi tiêu trung vị giảm dần, rồi đến tần suất và độ gần lần mua cuối.
    groups = profiles.groupby(labels).agg(
        customers=("customer", "size"),
        recency=("recency", "median"),
        frequency=("frequency", "median"),
        monetary=("monetary", "median"),
    ).sort_values(["monetary", "frequency", "recency"], ascending=[False, False, True])
    cluster_ids = {label: rank for rank, label in enumerate(groups.index, start=1)}
    profiles["cluster"] = [cluster_ids[label] for label in labels]
    groups.insert(0, "cluster", list(cluster_ids.values()))
    return groups.to_dict("records"), profiles.sort_values(
        ["cluster", "monetary", "customer"], ascending=[True, False, True],
    )
