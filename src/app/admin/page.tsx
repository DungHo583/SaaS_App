import { redirect } from "next/navigation";

/** Đường dẫn ngắn <subdomain>/admin → trang quản trị (chưa đăng nhập thì tự chuyển sang /admin/login). */
export default function AdminIndexPage() {
    redirect("/admin/dashboard");
}
