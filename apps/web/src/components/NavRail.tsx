"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions";
import { useCompareItems } from "./useCompare";

function Icon({ d, active }: { d: string; active: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={active ? "#0C0C0D" : "#66666B"} strokeWidth="1.8" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const SEARCH_ICON = "M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4-4";
const PRODUCTS_ICON = "M4 8l8-4 8 4-8 4-8-4zM4 8v8l8 4 8-4V8M12 12v8";
const COMPARE_ICON = "M5 20V10M12 20V4M19 20v-7";
const LOGOUT_ICON = "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10";

const item = "relative inline-flex h-11 w-11 items-center justify-center rounded-xl hover:bg-hover";

export function NavRail() {
  const pathname = usePathname();
  const compare = useCompareItems();
  if (pathname === "/login") return null;
  const onSearch = pathname === "/" || pathname.startsWith("/suppliers");
  const onProducts = pathname.startsWith("/products") || pathname.startsWith("/categories");
  const onCompare = pathname === "/compare";
  const compareHref = compare.length ? `/compare?ids=${compare.map((c) => c.key).join(",")}` : "/compare";

  return (
    <nav
      aria-label="Разделы"
      className="sticky top-0 z-20 flex items-center gap-1.5 border-b border-line bg-white px-4 py-2 md:h-screen md:w-[72px] md:flex-none md:flex-col md:border-r md:border-b-0 md:px-0 md:py-[18px]"
    >
      <Link href="/" aria-label="Поиск поставщиков — на главную" className="mr-3 inline-flex h-9 w-9 items-center justify-center rounded-[10px] bg-ink md:mr-0 md:mb-[18px]">
        <span className="h-3 w-3 rounded-full bg-accent" />
      </Link>
      <Link href="/" aria-label="Поставщики" title="Поставщики" aria-current={onSearch ? "page" : undefined} className={`${item} ${onSearch ? "bg-chip" : ""}`}>
        <Icon d={SEARCH_ICON} active={onSearch} />
      </Link>
      <Link href="/categories" aria-label="Товары" title="Товары" aria-current={onProducts ? "page" : undefined} className={`${item} ${onProducts ? "bg-chip" : ""}`}>
        <Icon d={PRODUCTS_ICON} active={onProducts} />
      </Link>
      <Link href={compareHref} aria-label={`Сравнение: ${compare.length}`} aria-current={onCompare ? "page" : undefined} className={`${item} ${onCompare ? "bg-chip" : ""}`}>
        <Icon d={COMPARE_ICON} active={onCompare} />
        {compare.length > 0 && (
          <span className="tnum absolute -top-0.5 -right-0.5 rounded-full bg-ink px-1.5 text-[10px] leading-4 text-white">{compare.length}</span>
        )}
      </Link>
      <form action={logout} className="ml-auto md:mt-auto md:ml-0">
        <button type="submit" aria-label="Выйти" title="Выйти" className={item}>
          <Icon d={LOGOUT_ICON} active={false} />
        </button>
      </form>
    </nav>
  );
}
