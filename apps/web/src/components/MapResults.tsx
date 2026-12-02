import Link from "next/link";
import { formatNumber, formatPrice, plural } from "@/lib/format";
import { POINTS_ATTRIBUTION } from "@/lib/map-config";
import type { MapPoint, MapPoints } from "@/lib/map-points";
import { searchHref, type SearchQuery } from "@/lib/search-params";
import { priceCell } from "@/lib/search-results";
import { CompareButton } from "./CompareButton";
import { OpenIcon } from "./icons";
import { type MapMarker, SupplierMap } from "./SupplierMap";
import { Badge, Card, RegistryChip, ScoreBadge } from "./ui";

/** Longest supplier list shown for one point; the rest are reached by narrowing the search. */
export const POINT_LIST_LIMIT = 50;

/** The point whose suppliers are listed: the picked one, else the one with most suppliers. */
export function activePoint(map: MapPoints, query: SearchQuery): MapPoint | null {
  return map.points.find((p) => p.placeId === query.point) ?? map.points[0] ?? null;
}

/** Search results on the map (todo-FS-21): one marker per city, the picked city's suppliers below. */
export function MapResults({ map, query, active, selected, context }: { map: MapPoints; query: SearchQuery; active: MapPoint | null; selected: string | null; context: URLSearchParams }) {
  const markers: MapMarker[] = map.points.map((p) => ({
    placeId: p.placeId,
    lat: p.lat,
    lng: p.lng,
    name: p.name,
    count: p.suppliers.length,
    price: p.minPrice ? formatPrice(p.minPrice.price, { currency: p.minPrice.currency, unit: p.minPrice.unit }) : null,
    href: searchHref(query, { point: p.placeId, selected: null }),
  }));

  return (
    <div className="flex flex-col gap-4">
      <Card className="overflow-hidden">
        <SupplierMap markers={markers} activePlaceId={active?.placeId ?? null} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-5 py-3 text-xs text-muted">
          <span>Точка — город поставщика, без точного адреса</span>
          {map.withoutPoint > 0 && (
            <span>
              Без точки на карте: <span className="tnum">{formatNumber(map.withoutPoint)}</span>
            </span>
          )}
          <a href={POINTS_ATTRIBUTION.href} target="_blank" rel="noopener noreferrer" className="ml-auto text-faint">
            {POINTS_ATTRIBUTION.label}
          </a>
        </div>
      </Card>
      {active ? <PointSuppliers point={active} query={query} selected={selected} context={context} /> : <Card className="p-6 text-muted">У найденных поставщиков нет точек на карте.</Card>}
    </div>
  );
}

function PointSuppliers({ point, query, selected, context }: { point: MapPoint; query: SearchQuery; selected: string | null; context: URLSearchParams }) {
  const shown = point.suppliers.slice(0, POINT_LIST_LIMIT);
  const approximate = point.suppliers.filter((s) => s.approximate).length;
  const n = point.suppliers.length;
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold tracking-tight">{point.name}</h2>
        <span className="tnum text-[13px] text-muted">
          {n} {plural(n, ["поставщик", "поставщика", "поставщиков"])}
          {approximate > 0 && ` · ${approximate} из области: точка — центр региона, приблизительно`}
        </span>
      </div>
      <Card className="overflow-hidden">
        {shown.map(({ hit, approximate: approx, priceRegion }) => {
          const price = priceCell(hit);
          const cardHref = `/suppliers/${hit.key}${context.size ? `?${context}` : ""}`;
          return (
            <div key={hit.key} className={`relative grid grid-cols-1 gap-2 border-b border-line-soft px-5 py-3.5 last:border-b-0 hover:bg-hover md:grid-cols-[minmax(0,1fr)_200px_84px] md:items-center md:gap-4 ${hit.key === selected ? "bg-hover" : ""}`}>
              {/* Same as the list: wide screens pick the row for the preview, phones open the card. */}
              <Link href={searchHref(query, { selected: hit.key })} scroll={false} className="absolute inset-0 hidden lg:block" aria-label={`Показать: ${hit.name}`} />
              <Link href={cardHref} className="absolute inset-0 lg:hidden" aria-label={`Открыть: ${hit.name}`} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[15px] font-semibold">{hit.name}</span>
                  <ScoreBadge score={hit.score} reasons={hit.reasons} />
                  <RegistryChip inRegistry={hit.inRegistry} />
                </div>
                {(priceRegion || approx) && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {priceRegion && <Badge tone="plain">регион прайса, не адрес</Badge>}
                    {approx && <Badge tone="plain">приблизительно: центр региона</Badge>}
                  </div>
                )}
              </div>
              <div>
                <div className={`tnum ${price.has ? "text-sm" : "text-[13px] text-faint"}`}>{price.text}</div>
                {price.product && <div className="mt-0.5 line-clamp-1 text-xs text-ink-3">{price.product}</div>}
              </div>
              <div className="relative z-10 flex items-center gap-2 md:justify-end">
                <Link href={cardHref} aria-label={`Открыть карточку: ${hit.name}`} title="Открыть карточку поставщика" className="grid size-9 place-items-center rounded-lg border border-line-2 bg-white text-ink-3 hover:border-ink hover:text-ink">
                  <OpenIcon />
                </Link>
                <CompareButton supplierKey={hit.key} name={hit.name} compact />
              </div>
            </div>
          );
        })}
      </Card>
      {n > shown.length && (
        <p className="mt-2 text-[13px] text-muted">
          Показаны первые {POINT_LIST_LIMIT} по ранжированию из {n}. Уточните товар или фильтры, чтобы увидеть остальных.
        </p>
      )}
    </section>
  );
}
