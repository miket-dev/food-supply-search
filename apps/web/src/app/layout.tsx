import type { Metadata } from "next";
import { JetBrains_Mono, Onest } from "next/font/google";
import { Suspense } from "react";
import { CompareBar } from "@/components/CompareBar";
import { NavRail } from "@/components/NavRail";
import "./globals.css";

// Fonts are downloaded at build time and served by the app: no requests to Google at runtime.
const onest = Onest({ variable: "--font-onest", subsets: ["latin", "cyrillic"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin", "cyrillic"] });

export const metadata: Metadata = {
  title: "Поиск поставщиков",
  description: "Поиск и сравнение поставщиков продуктов питания для менеджера по закупкам",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={`${onest.variable} ${jetbrains.variable} antialiased`}>
      <body className="min-h-screen md:flex">
        <Suspense fallback={<div className="h-[61px] border-b border-line bg-white md:h-screen md:w-[72px] md:border-r md:border-b-0" />}>
          <NavRail />
        </Suspense>
        <div className="min-w-0 flex-1">{children}</div>
        <Suspense>
          <CompareBar />
        </Suspense>
      </body>
    </html>
  );
}
