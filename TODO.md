# JURASSIC WORLD: DINOSAUR PARK — TODO

## Vertical slice chơi được
- [ ] Thay thế vòng lặp thu thập starter bằng trải nghiệm mô phỏng công viên 3D: quy hoạch khu đất, đặt công trình, chuồng, hàng rào điện và tương tác trực tiếp.
- [ ] Công viên có địa hình, rừng nhiệt đới, hồ/sông, thác nước, ánh sáng, bóng đổ, chu kỳ ngày–đêm và thời tiết thay đổi; giữ hiệu năng trình duyệt bằng instancing/LOD/culling hợp lý.
- [ ] Có nhiều loài khủng long với tỷ lệ tương quan, nhu cầu và hành vi riêng: T-Rex, Velociraptor, Triceratops, Brachiosaurus, Spinosaurus, Ankylosaurus và Stegosaurus.
- [ ] Có hệ thống DNA, ấp trứng, chăm sóc và mở khóa loài; dữ liệu công viên được biểu diễn bằng trạng thái có thể lưu/khôi phục.
- [ ] Có khách tham quan AI đi lại, dùng dịch vụ, chụp ảnh, phản ứng nguy hiểm; có sự kiện trốn thoát, mất điện, thời tiết cực đoan và hỏng hàng rào.
- [ ] Có kinh tế, danh tiếng, nghiên cứu, mục tiêu mở khóa và quyết định xử lý sự cố trong HUD quản lý.
- [ ] Có chuyển góc nhìn thứ ba/góc nhìn gần thứ nhất, di chuyển, tương tác, camera an ninh và bản đồ công viên.

## Đăng nhập và lưu tiến trình
- [ ] Tích hợp Firebase Web SDK theo kiểu tùy chọn: Email/Password và Google provider khi `VITE_FIREBASE_*` đầy đủ.
- [ ] Lưu tiến trình theo `users/{uid}/saves/jurassic-world` bằng Firestore; không lưu API secret, service account hay credential nhạy cảm trong client.
- [ ] Đồng bộ thủ công và debounce sau thay đổi; offline fallback dùng localStorage, hiển thị trạng thái thật trong UI.
- [ ] Thêm `.env.example` và hướng dẫn Firebase Console: Web App config, Authentication providers và Firestore rules.

## Chất lượng và bàn giao
- [ ] Giữ ngôn ngữ game tiếng Việt và loại bỏ branding Sky Cores khỏi title/loading/metadata.
- [ ] Chạy typecheck, build, unit tests và smoke; xử lý diagnostics thực tế.
- [ ] Chuẩn bị favicon/metadata game trước checkpoint hoàn chỉnh.
- [ ] Tạo repository GitHub `jurassic-world` hoặc tên tương đương khả dụng và push `main`.
