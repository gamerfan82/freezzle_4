import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { SessionProvider } from "@/components/SessionProvider";
import "./globals.css";

/**
 * فونت وزیرمتن به‌صورت لوکال سرو می‌شود (نسخهٔ variable، وزن ۱۰۰ تا ۹۰۰).
 * همان خانوادهٔ قبلی است؛ فقط منبع آن از CDN گوگل به فایل داخل پروژه تغییر کرد
 * تا بیلد به شبکه وابسته نباشد. فایل subset فقط نویسه‌های لازم را دارد و
 * پوشش کامل حروف فارسی/عربی و ارقام آن بررسی شده است.
 */
const vazirmatn = localFont({
  src: "./fonts/Vazirmatn-Variable.subset.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-vazirmatn",
  preload: true,
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "فری‌زل | خرید و فروش خودرو در مناطق آزاد",
  description: "بازار تخصصی خودروهای ژاپنی، آلمانی و کره‌ای در مناطق آزاد ایران - freezzle",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl">
      <body className={`${vazirmatn.variable} font-sans antialiased`}>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}