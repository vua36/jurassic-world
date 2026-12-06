# Firebase setup

Game chạy ngay ở chế độ offline bằng `localStorage` với key `jurassic-world.park.v1`. Firebase là tùy chọn; khi đủ biến `VITE_FIREBASE_*`, HUD sẽ bật đăng nhập và đồng bộ cloud theo UID.

## Cấu hình

1. Tạo Firebase project và đăng ký một Web app.
2. Trong **Authentication → Sign-in method**, bật **Email/Password** và **Google**. Với Google, thêm domain preview/deployed vào Authorized domains.
3. Tạo Firestore database ở production mode.
4. Dán rules trong [`firestore.rules`](./firestore.rules) vào Firestore Rules. Rules chỉ cho phép người dùng đã đăng nhập đọc/ghi document `users/{uid}/saves/jurassic-world` của chính họ.
5. Sao chép [` .env.example`](./.env.example) thành `.env.local`, điền config Web app. Không commit `.env.local` hoặc credential thật.
6. Khởi động lại Vite sau khi thay đổi env: `pnpm dev`.

Cloud save dùng đường dẫn `users/{uid}/saves/jurassic-world`. Khi Firebase chưa được cấu hình hoặc có lỗi, game vẫn dùng local save và không chặn gameplay.
