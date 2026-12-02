import { formatNumber } from "@/lib/format";
import type { MarketReference } from "@/lib/market-prices";
import { Card, NoData, SectionTitle } from "./ui";

/** Rosstat reference prices for categories (todo-FS-11, FS-20): consumer prices are the upper
 * bound, producer prices the lower one; wholesale is usually in between. Shared by the supplier,
 * product and category pages. */
export function MarketReferences({ market }: { market: readonly MarketReference[] }) {
  if (!market.length) return null;
  const month = (d: Date) => d.toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "Europe/Moscow" });
  const figure = (f: MarketReference["consumer"][number]) =>
    f.pricePerKg !== null ? `${formatNumber(f.pricePerKg)} ₽/кг` : `${formatNumber(f.price)} ₽${f.unit ? ` за ${f.unit}` : ""}`;
  return (
    <section>
      <SectionTitle title="Ориентир рынка" note="Росстат: средние цены производителей и в магазинах; оптовая цена обычно между ними" />
      <Card className="flex flex-col divide-y divide-line-soft">
        {market.map((m) => (
          <div key={m.categoryName} className="grid gap-3 px-5 py-4 md:grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="text-[13px] font-medium">{m.categoryName}</div>
            {[
              { title: "Производители", items: m.producer },
              { title: "Магазины", items: m.consumer },
            ].map((side) => (
              <div key={side.title} className="text-[13px]">
                <div className="mb-1 text-[11px] tracking-[.06em] text-muted uppercase">{side.title}</div>
                {side.items.length ? (
                  <ul className="flex flex-col gap-1">
                    {side.items.map((f) => (
                      <li key={`${f.productName}-${f.territoryName}`}>
                        <span className="text-ink-2">{f.productName}</span> — <span className="tnum">{figure(f)}</span>
                        <span className="text-[11px] text-faint"> · {f.territoryName}, {month(f.period)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <NoData>нет данных</NoData>
                )}
              </div>
            ))}
          </div>
        ))}
      </Card>
    </section>
  );
}
