# Phân tích mua hàng và gợi ý sản phẩm

Ứng dụng web tiếng Việt dùng Python, Flask, pandas và SciPy. Dữ liệu đã có sẵn trong `data/online_retail.zip`. Các biểu đồ và bộ lọc chạy cục bộ.

## Chạy trên Windows

Nếu thư mục `.venv` đã sẵn sàng, chạy lệnh sau ở thư mục dự án.

```powershell
.\.venv\Scripts\python.exe app.py
```

Khi cài trên máy mới, tạo môi trường rồi cài thư viện bằng Python 3.12.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

Mở [ứng dụng ở cổng 8000](http://127.0.0.1:8000). Lần đầu khởi động cần vài giây để đọc dữ liệu. Nhấn `Ctrl+C` trong cửa sổ chạy lệnh để dừng.

## Dữ liệu

Tệp nén chứa bản CSV **E-Commerce Data** trên Kaggle, đăng lại bộ **Online Retail** của Daqing Chen từ UCI Machine Learning Repository. Bộ gốc gồm 541.909 dòng giao dịch từ 01/12/2010 đến 09/12/2011 của một nhà bán lẻ trực tuyến tại Anh. [Trang dữ liệu Kaggle](https://www.kaggle.com/datasets/carrie1/ecommerce-data) · [Nguồn gốc UCI](https://doi.org/10.24432/C5BW33) · [Giấy phép dữ liệu gốc CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Dữ liệu xử lý còn **519.684 dòng hàng**, thuộc **19.646 đơn**, **3.794 mã sản phẩm**, **4.324 khách có mã** và **38 quốc gia**. Quá trình làm sạch bỏ dòng hàng trùng, phí, dòng giá hoặc số lượng không dương và dòng thiếu thông tin cần thiết. Giao dịch thiếu mã khách vẫn được giữ cho thống kê đơn và giỏ hàng.

Các mã hóa đơn bắt đầu bằng `C` biểu thị giao dịch hủy hoặc hoàn. Hệ thống tìm dòng bán trước đó cùng mã khách, mã hàng và đơn giá, ưu tiên khớp nguyên dòng. Khi cần, số lượng hoàn được trừ dần từ các lần bán gần nhất còn đủ số lượng. Trên bộ dữ liệu này có **2.856 dòng bán đã trừ hết**, **4.090 dòng còn số lượng dương sau khi trừ hoàn** và **2.164 dòng hủy/hoàn chưa đối chiếu được** vì thiếu thông tin hoặc thiếu lượng bán khớp. Giá trị bán là tổng `số lượng còn lại × đơn giá`.

## Đơn hàng, danh mục và mua lại

- **Đơn hàng và mua lại** hiển thị giá trị mỗi đơn, tổng số lượng, số mã sản phẩm khác nhau, giờ, thứ, tháng và mùa. CSV cấp đơn giữ cả `order_date` dạng `YYYY-MM-DD` lẫn thời điểm `ordered_at` dạng ISO. Các mùa là Xuân (tháng 3–5), Hạ (6–8), Thu (9–11) và Đông (12–2).
- Dữ liệu gốc có mã và mô tả sản phẩm. Danh mục được suy ra bằng quy tắc từ khóa áp dụng cho tên chuẩn của từng mã, theo thứ tự trong `order_features.py`. Kết quả toàn bộ dữ liệu gán nhãn cho **2.860 mã** và giữ **934 mã** ở nhóm **Chưa phân loại**. Có thể tải **CSV giao dịch sạch** để rà soát nhãn từng mã. Mỗi đơn được đếm tối đa một lần cho mỗi danh mục và có thể xuất hiện ở nhiều danh mục.
- **Đơn mua lại** là các đơn từ lần thứ hai của khách có mã trong bộ lọc. **Tỷ lệ đơn mua lại** lấy số đơn đó chia tổng đơn của khách. **Mã mua lại** là mã hàng xuất hiện trong ít nhất hai hóa đơn riêng biệt của khách.

## Trực quan hóa và luật Apriori

- **Tổng quan** hiển thị biểu đồ thanh của 10 sản phẩm đầu theo cùng cách xếp hạng với bảng Top 20.
- **Thời điểm mua** có biểu đồ đường theo ngày lịch và lưới màu 7 thứ × 24 giờ. Mỗi hóa đơn được đếm một lần trong lưới.
- **Mua cùng nhau** có Apriori cho tập đến ba sản phẩm, với Support và Confidence tùy chỉnh. Một tập cần xuất hiện trong ít nhất hai đơn. Với Support **1%** và Confidence **30%**, toàn bộ dữ liệu có **264 tập ba sản phẩm phổ biến** và **1.674 luật**. Mạng lưới vẽ tối đa 20 cặp phổ biến, biểu diễn số đơn mua cùng bằng độ dày cạnh. Phần gợi ý tiếp tục dùng các cặp đồng xuất hiện đã kiểm chứng.

## Kết quả trên toàn bộ dữ liệu

| Câu hỏi | Kết quả |
| --- | --- |
| Sản phẩm xuất hiện trong nhiều đơn nhất | `85123A` — WHITE HANGING HEART T-LIGHT HOLDER, **2.253 đơn** |
| Sản phẩm có số lượng bán nhiều nhất | `22197` — POPCORN HOLDER, **56.540 đơn vị** |
| Thời điểm có nhiều đơn nhất | **11/2011** (2.739 đơn), **Thứ Năm** (4.183 đơn) và **12:00–12:59** (3.190 đơn), theo thời điểm ghi trên hóa đơn |
| Cặp xuất hiện cùng nhau nhiều nhất | `22386` — JUMBO BAG PINK POLKADOT và `85099B` — JUMBO BAG RED RETROSPOT, **815 đơn**. Support **4,15%**, Confidence từ `22386` sang `85099B` **67,24%**, Lift **6,36** |

## Theo dõi một sản phẩm

Trong **Tổng quan**, bấm tên sản phẩm ở bảng Top 20 để xem số đơn, số lượng, giá trị bán từng tuần và tối đa năm món thường mua kèm. Tất cả các số liệu dùng bộ lọc ngày và quốc gia đang áp dụng.

Để so sánh, thử chọn **12/11/2011–09/12/2011**. Ứng dụng đối chiếu với **15/10/2011–11/11/2011**, kỳ 28 ngày ngay trước đó. **Tỷ lệ đơn** bằng số hóa đơn có sản phẩm chia tổng số hóa đơn của kỳ. Bảng Top 20 có thể xếp theo mức tăng của tỷ lệ này, tính bằng điểm phần trăm. Cần đủ ngày và có đơn ở cả hai kỳ để tính chênh lệch tỷ lệ.

## Phân cụm khách hàng

Mở **Phân cụm khách hàng** trong menu. Bảng tổng hợp hiển thị số khách và ba chỉ số trung vị của từng cụm. Có thể chọn cụm, tra mã khách và tải CSV chứa kết quả cho toàn bộ bộ lọc đang áp dụng.

- **Recency** là số ngày từ lần mua cuối đến ngày kết thúc bộ lọc. Giá trị `0` nghĩa là khách mua trong ngày kết thúc.
- **Frequency** là số hóa đơn riêng biệt của khách trong phạm vi đang xem.
- **Monetary** là tổng giá trị hàng bán của khách, tính bằng GBP trên dữ liệu đã làm sạch.

Mỗi khách có mã được biểu diễn bằng một hồ sơ RFM. Ứng dụng biến đổi `log(1 + x)` và chuẩn hóa ba chỉ số trước khi chạy K-means với hạt giống cố định. Có tối đa bốn cụm để dễ đọc trên dashboard. Số cụm có thể giảm khi ít hồ sơ khác nhau. Các cụm được tính lại theo bộ lọc ngày và quốc gia, rồi đánh số theo giá trị mua trung vị giảm dần.

Kết quả trên toàn bộ dữ liệu gồm **4.324 khách có mã**, với ngày tham chiếu **09/12/2011**.

| Cụm | Số khách | Số ngày từ lần mua cuối (trung vị) | Số đơn (trung vị) | Giá trị mua (trung vị, GBP) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 688 | 7 | 10 | 3.577,52 |
| 2 | 1.214 | 50 | 4 | 1.323,12 |
| 3 | 858 | 19 | 2 | 396,92 |
| 4 | 1.564 | 185 | 1 | 296,67 |

## Cách dùng gợi ý

- **Theo giỏ hàng.** Tìm `85123A`, bấm vào sản phẩm để thêm vào giỏ rồi chọn **Xem gợi ý**. Một kết quả là `21733` — RED HANGING HEART T-LIGHT HOLDER. Bảng hiển thị **494 / 2.253 đơn**, tức **21,93%** số đơn có `85123A` cũng chứa `21733` trên toàn bộ dữ liệu.
- **Theo khách hàng.** Nhập mã `17850` rồi chọn **Xem gợi ý**. Hệ thống lấy tối đa năm sản phẩm xuất hiện trong nhiều đơn nhất của khách đó làm căn cứ, ưu tiên lần mua gần hơn khi bằng số đơn. Những sản phẩm khách đã mua trong phạm vi đang xem được loại khỏi kết quả.

Mỗi cặp được đếm một lần trên mỗi hóa đơn. **Support** lấy số đơn có cả hai món chia cho tổng số đơn. **Confidence A → B** lấy số đơn có cả hai món chia cho số đơn có A. **Lift** lấy Confidence chia cho tỷ lệ xuất hiện của B. Gợi ý xếp theo Confidence, rồi đến Lift và số đơn mua cùng. Khi nhiều món trong giỏ dẫn đến cùng một gợi ý, giao diện hiển thị căn cứ có điểm cao nhất.

## Đánh giá gợi ý theo giỏ hàng

Chạy từ thư mục dự án.

```powershell
.\.venv\Scripts\python.exe evaluate_recommendations.py
```

Chương trình tạo gợi ý từ các hóa đơn trước kỳ kiểm tra. Việc đối chiếu đơn hủy trong tập này chỉ dùng các dòng ghi nhận trước kỳ kiểm tra. Với mỗi giỏ có ít nhất hai mã hàng trong 56 ngày cuối, chương trình ẩn ngẫu nhiên một mã với hạt giống cố định, rồi dùng các mã còn lại để lấy 5 gợi ý đầu. Mốc so sánh chọn 5 mã có nhiều đơn nhất trong tập cũ sau khi bỏ các mã đã có trong giỏ. **Hit@5** là tỷ lệ giỏ có mã bị ẩn trong 5 gợi ý đầu. Phép đo này đánh giá khả năng tìm lại một món trong giỏ hàng lịch sử.

Tập xây dựng gợi ý gồm **15.041 đơn** từ **01/12/2010 đến 14/10/2011**. Tập kiểm tra gồm **4.311 giỏ** có ít nhất hai mã hàng từ **15/10/2011 đến 09/12/2011**.

| Phương pháp | Giỏ tìm lại được món đã ẩn | Hit@5 |
| --- | ---: | ---: |
| Gợi ý mua kèm | 773 / 4.311 | 17,93% |
| 5 sản phẩm phổ biến | 78 / 4.311 | 1,81% |

Gợi ý mua kèm cao hơn **16,12 điểm phần trăm** và trả về ít nhất một gợi ý cho **98,89%** số giỏ trong tập kiểm tra.
