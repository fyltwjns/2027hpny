# fyltwjns.dev — Happy New Year, tôm! (Ultra 5× Tulip + 10× Artistic GPU Fireworks + SFX + BGM)

Trang web chúc mừng năm mới dùng chung cho bất kỳ ai mở ra, gồm:
- **Màn hình intro dựng hoàn toàn bằng hạt pixel / diamond-art** (*Happy New Year, tôm!*, 2 câu chúc, nụ tulip mini 3 cánh — khung code và nút điều khiển hoa ẩn hoàn toàn khi ở intro).
- **Pháo hoa trình diễn nghệ thuật 10× trên GPU (`js/fireworks.js`):** Nâng cấp lên **GPU-Analytic Ring Buffer 220.000 hạt** (~5.000–11.000 hạt mỗi quả ở mức `UHD`, gấp 10 lần bản v2), **0% tải CPU vật lý mỗi khung hình**, vát cạnh diamond-art đồng bộ với bó hoa, Ping-Pong FBO vệt đuôi sáng mượt và **15 tạo hình nghệ thuật** (*Trái tim 3 lớp, Cánh bướm vân cánh, Sao Thổ 5 vành đai Cassini, Bông hoa Tulip, Hoa anh đào Sakura, Ngôi sao 5 cánh đa tầng, Thiên hà xoắn ốc, Hoàng kim rủ Kamuro, Cúc đại đóa đổi màu Ghost Shell, Pháo phân nhánh Crossette, Cây cọ Palm, Vô cực, Mặt cười má hồng, Chữ 2027, Tam tầng nhị kép*).
- **Bó hoa tulip 3D chi tiết gấp 5 lần nữa (`js/bouquet.js`):** Dùng định dạng đỉnh nén **36 byte/hạt** (giảm 2,44× RAM/VRAM) và dựng **bất đồng bộ theo từng khung hình** để intro mở lên tức thì. Bổ sung **gân cánh 3 tầng**, **mép cánh gợn sóng 3 tầng**, **6–10 giọt sương** có hai chấm sáng, **chóp nhụy 3 thùy**, **sợi giấy kraft đan chéo**, **lớp giấy lụa kem lót trong** và **vân dệt ruy-băng**.
  - `UHD` *(mặc định)*: **2.297.536 pixel** (~78,9 MB VRAM)
  - `MAX`: **3.696.513 pixel** (~127,0 MB VRAM)
  - `HD`: **1.367.344 pixel** (~47,0 MB VRAM)
  - `LITE` *(máy yếu)*: **454.786 pixel** (~15,7 MB VRAM)
  *(Tự động hạ bậc nếu GPU báo thiếu bộ nhớ.)*
- **Âm thanh pháo hoa thật tổng hợp thời gian thực (`js/audio.js`)**: Web Audio API hoàn toàn offline, stereo trái/phải, sub-bass trầm rền, reverb bầu trời đêm 2,6 giây, tiếng huýt sáo, liễu rủ, phân nhánh và nổ tí tách — tự động giảm nhẹ âm lượng khi phát nhạc nền.
- **Trình phát nhạc nền sẵn sàng cho *"Happy New Year — ABBA"* (`js/music.js`):** Vì bài hát có bản quyền thương mại, gói ZIP không đính kèm sẵn file MP3. Bạn chỉ cần chép file `happy-new-year.mp3` vào thư mục `audio/` (hoặc bấm nút **♫** góc trên trái để chọn trực tiếp file MP3 từ máy tính).

## Cách chạy

1. Giải nén **`tulip-bouquet-fyltwjns-2027-v16.zip`**.
2. *(Tùy chọn nhạc nền)* Đặt file `happy-new-year.mp3` của bạn vào thư mục **`audio/`**.
3. Nhấp đúp mở **`index.html`** bằng Chrome, Edge, Safari hoặc Firefox.
4. Chạm/nhấp vào màn hình hoặc bấm phím bất kỳ để mở khóa âm thanh pháo hoa & nhạc nền.
