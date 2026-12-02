import re


SEASONS = ("Xuân", "Hạ", "Thu", "Đông")
CATEGORY_RULES = [
    ("Giáng sinh và lễ hội", r"CHRISTMAS|XMAS|ADVENT|REINDEER|SANTA|HALLOWEEN|EASTER|NATIVITY"),
    ("Nhà bếp và bàn ăn", r"KITCHEN|TEA\s?POT|TEA SET|TEACUP|SAUCER|MUG|BOWL|PLATE|CUTLERY|CAKE(?:STAND)?|COOK|COOKIE CUTTER|BAKING|NAPKIN|LUNCH BOX|SNACK BOX|RECIPE|PANTRY|JAM MAKING|SPICE TIN|COASTER|APRON|BISCUIT|POPCORN|CUP|SPOON|FORK|TRAY|JAR|DISH|TUMBLER|SALT|PEPPER"),
    ("Chăm sóc cá nhân", r"PLASTER|TISSUE|HAND WARMER|HOT WATER BOTTLE|SOAP|WASH BAG|BATHROOM|TOOTHBRUSH|MANICURE"),
    ("Túi và bao bì", r"BAG|SHOPPER|PURSE|WALLET|POUCH|WRAP|GIFT BOX|GIFT TIN|TISSUE PAPER|RIBBON|SUITCASE"),
    ("Làm vườn và ngoài trời", r"GARDEN|GARDENER|PLANTER|WATERING CAN|FLOWER POT|PICNIC|SEED|BIRDHOUSE|BIRD HOUSE|WHEELBARROW|OUTDOOR"),
    ("Đồ chơi và tiệc", r"TOY|GAME|PUZZLE|DOLL|JIGSAW|PARTY|BALLOON|BUNTING|CONFETTI|BUBBLE|SKIPPING ROPE|DOMINO|PLAYING CARD|CHILDREN|KIDS|HARMONICA|BUILDING BLOCK|GLIDER|COCKTAIL PARASOL"),
    ("Văn phòng phẩm và thủ công", r"NOTEBOOK|NOTEPAD|PENCIL|PEN|ERASER|STICKER|STAMP|STATIONERY|SKETCH|CARD|PAPER|MEMO|BOOKMARK|CRAFT|FELTCRAFT|TAPE|SCISSORS|CLIPBOARD|BLACK\s?BOARD"),
    ("Dệt may và phụ kiện", r"CUSHION|BLANKET|TOWEL|SCARF|GLOVE|SOCK|SLIPPER|UMBRELLA|NECKLACE|BRACELET|EARRING|BROOCH|HAIR|RING|KNIT|KNITTING|SEWING|FABRIC|PARASOL|SILK FAN"),
    ("Trang trí và đồ dùng nhà", r"T-LIGHT|TEALIGHT|CANDLE|LANTERN|LIGHT|HOLDER|HANGING|GARLAND|DECORATION|SIGN|CLOCK|FRAME|MIRROR|VASE|HOOK|HEART|ORNAMENT|STORAGE|BASKET|DOOR|DOORMAT|HANGER|HOME|DOILEY|COAT RACK|CABINET|TRINKET BOX|PEG|KNICK KNACK"),
]
CATEGORY_PATTERNS = [(name, re.compile(rf"\b(?:{pattern})(?:ES|S)?\b")) for name, pattern in CATEGORY_RULES]


def product_categories(names):
    # Ưu tiên quy tắc đầu tiên khớp tên chuẩn của mã. Tên chưa rõ giữ nhãn riêng để rà soát.
    return {
        code: next((name for name, pattern in CATEGORY_PATTERNS if pattern.search(description.upper())), "Chưa phân loại")
        for code, description in names.items()
    }


def order_features(lines):
    orders = lines.groupby("InvoiceNo").agg(
        ordered_at=("InvoiceDate", "min"), customer=("CustomerID", "first"), country=("Country", "first"),
        units=("Quantity", "sum"), distinct_products=("StockCode", "nunique"), total_value=("Value", "sum"),
    ).rename_axis("invoice").reset_index()
    dates = orders["ordered_at"].dt
    orders["order_date"] = dates.strftime("%Y-%m-%d")
    orders["hour"] = dates.hour
    orders["weekday"] = dates.dayofweek + 1
    orders["month"] = dates.strftime("%Y-%m")
    orders["season"] = dates.month.map({month: SEASONS[((month - 3) % 12) // 3] for month in range(1, 13)})
    orders["ordered_at"] = dates.strftime("%Y-%m-%dT%H:%M:%S")
    orders["customer"] = orders["customer"].fillna("")
    return orders.sort_values(["ordered_at", "invoice"], ascending=False)


def category_breakdown(lines, categories):
    category = lines["StockCode"].map(categories).rename("category")
    summary = lines.groupby(category).agg(
        orders=("InvoiceNo", "nunique"), products=("StockCode", "nunique"),
        units=("Quantity", "sum"), value=("Value", "sum"),
    ).sort_values("orders", ascending=False)
    # Giữ nhóm chưa phân loại cuối bảng để có thể so sánh thứ hạng các danh mục đã gán.
    labels = [label for label in summary.index if label != "Chưa phân loại"]
    if "Chưa phân loại" in summary.index:
        labels.append("Chưa phân loại")
    return summary.reindex(labels).reset_index().to_dict("records")


def repeat_profiles(lines):
    baskets = lines[["CustomerID", "InvoiceNo", "StockCode"]].dropna(subset=["CustomerID"]).drop_duplicates()
    orders = baskets.groupby("CustomerID")["InvoiceNo"].nunique().rename("orders")
    item_counts = baskets.groupby(["CustomerID", "StockCode"]).size()
    profiles = orders.to_frame()
    profiles["repeat_orders"] = orders - 1
    profiles["repeat_order_share"] = profiles["repeat_orders"] / orders
    profiles["repeat_products"] = item_counts.gt(1).groupby(level=0).sum()
    return profiles.rename_axis("customer").sort_values(["repeat_orders", "repeat_products"], ascending=False).reset_index()
