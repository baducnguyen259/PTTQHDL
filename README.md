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

Dữ liệu xử lý còn **519.814 dòng hàng**, thuộc **19.651 đơn**, **3.794 mã sản phẩm**, **4.324 khách có mã** và **38 quốc gia**. Quá trình làm sạch bỏ dòng trùng, phí, dòng giá hoặc số lượng không dương và dòng thiếu thông tin cần thiết. Giao dịch thiếu mã khách vẫn được giữ cho thống kê đơn và giỏ hàng.

Các mã hóa đơn bắt đầu bằng `C` biểu thị giao dịch hủy. Hệ thống đối chiếu 2.726 dòng bán với các dòng hủy đến sau có cùng mã khách, mã sản phẩm, đơn giá và số lượng đối ứng. Nếu có nhiều dòng phù hợp, hệ thống chọn dòng gần nhất chưa được đối chiếu. Các lần hoàn một phần hoặc thiếu mã khách có thể chưa được đối chiếu, nên giá trị hàng bán trên giao diện là tổng `số lượng × đơn giá` của các dòng còn lại.

## Kết quả trên toàn bộ dữ liệu

| Câu hỏi | Kết quả |
| --- | --- |
| Sản phẩm xuất hiện trong nhiều đơn nhất | `85123A` — WHITE HANGING HEART T-LIGHT HOLDER, **2.253 đơn** |
| Sản phẩm có số lượng bán nhiều nhất | `22197` — POPCORN HOLDER, **56.676 đơn vị** |
| Thời điểm có nhiều đơn nhất | **11/2011** (2.740 đơn), **Thứ Năm** (4.185 đơn) và **12:00–12:59** (3.190 đơn), theo thời điểm ghi trên hóa đơn |
| Cặp xuất hiện cùng nhau nhiều nhất | `22386` — JUMBO BAG PINK POLKADOT và `85099B` — JUMBO BAG RED RETROSPOT, **817 đơn**. Support **4,16%**, Confidence từ `22386` sang `85099B` **67,41%**, Lift **6,37** |

## Theo dõi một sản phẩm

Trong **Tổng quan**, bấm tên sản phẩm ở bảng Top 20 để xem số đơn, số lượng, giá trị bán từng tuần và tối đa năm món thường mua kèm. Tất cả các số liệu dùng bộ lọc ngày và quốc gia đang áp dụng.

Để so sánh, thử chọn **12/11/2011–09/12/2011**. Ứng dụng đối chiếu với **15/10/2011–11/11/2011**, kỳ 28 ngày ngay trước đó. **Tỷ lệ đơn** bằng số hóa đơn có sản phẩm chia tổng số hóa đơn của kỳ. Bảng Top 20 có thể xếp theo mức tăng của tỷ lệ này, tính bằng điểm phần trăm. Cần đủ ngày và có đơn ở cả hai kỳ để tính chênh lệch tỷ lệ.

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

Tập xây dựng gợi ý gồm **15.043 đơn** từ **01/12/2010 đến 14/10/2011**. Tập kiểm tra gồm **4.311 giỏ** có ít nhất hai mã hàng từ **15/10/2011 đến 09/12/2011**.

| Phương pháp | Giỏ tìm lại được món đã ẩn | Hit@5 |
| --- | ---: | ---: |
| Gợi ý mua kèm | 774 / 4.311 | 17,95% |
| 5 sản phẩm phổ biến | 78 / 4.311 | 1,81% |

Gợi ý mua kèm cao hơn **16,14 điểm phần trăm** và trả về ít nhất một gợi ý cho **98,89%** số giỏ trong tập kiểm tra.
