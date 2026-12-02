"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RUSSIA_CENTER, RUSSIA_ZOOM, TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from "@/lib/map-config";

/** One marker: a city with its supplier count; prepared on the server. */
export type MapMarker = {
  placeId: number;
  lat: number;
  lng: number;
  name: string;
  count: number;
  /** "от 35 ₽", or null when nobody there has a price. */
  price: string | null;
  /** Where a click on the marker goes (the point's supplier list). */
  href: string;
};

/**
 * Leaflet map with one marker per point. Leaflet touches `window`, so it is imported in the
 * browser only. Marker labels are built with textContent: names come from data, never as HTML.
 */
export function SupplierMap({ markers, activePlaceId }: { markers: MapMarker[]; activePlaceId: number | null }) {
  const router = useRouter();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);
  const [ready, setReady] = useState(false);
  // The first set of markers fits the view; later ones (another point picked) keep the user's zoom.
  const fittedFor = useRef<string | null>(null);

  // Create the map once, in the browser.
  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !container.current || map.current) return;
      leaflet.current = L;
      map.current = L.map(container.current, { center: RUSSIA_CENTER, zoom: RUSSIA_ZOOM, worldCopyJump: true });
      L.tileLayer(TILE_URL, {
        maxZoom: TILE_MAX_ZOOM,
        attribution: TILE_ATTRIBUTION,
        // Only the origin goes to the tile server, not the search in the page URL.
        referrerPolicy: "strict-origin-when-cross-origin",
      }).addTo(map.current);
      layer.current = L.layerGroup().addTo(map.current);
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layer.current = null;
      fittedFor.current = null;
    };
  }, []);

  // Redraw the markers whenever the results or the picked point change.
  useEffect(() => {
    const L = leaflet.current;
    if (!ready || !L || !map.current || !layer.current) return;
    layer.current.clearLayers();
    for (const m of markers) {
      const active = m.placeId === activePlaceId;
      const marker = L.marker([m.lat, m.lng], {
        icon: L.divIcon({ html: markerElement(m, active), className: "", iconSize: undefined, iconAnchor: [0, 0] }),
        title: `${m.name}: ${m.count}`,
        keyboard: true,
        zIndexOffset: active ? 100_000 : m.count,
      });
      marker.on("click", () => router.push(m.href, { scroll: false }));
      marker.addTo(layer.current);
    }
    const signature = markers.map((m) => m.placeId).join(",");
    if (fittedFor.current !== signature) {
      fittedFor.current = signature;
      if (markers.length) {
        map.current.fitBounds(L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number])), { padding: [40, 40], maxZoom: 9 });
      } else {
        map.current.setView(RUSSIA_CENTER, RUSSIA_ZOOM);
      }
    }
  }, [ready, markers, activePlaceId, router]);

  return <div ref={container} className="h-[420px] w-full md:h-[560px]" role="region" aria-label="Карта поставщиков" />;
}

function markerElement(m: MapMarker, active: boolean): HTMLElement {
  const box = document.createElement("div");
  box.className = `inline-flex -translate-x-1/2 -translate-y-full cursor-pointer flex-col items-start whitespace-nowrap rounded-lg border px-2 py-1 text-xs leading-tight shadow-sm ${
    active ? "border-ink bg-ink text-white" : "border-line-2 bg-white text-ink hover:border-ink"
  }`;
  const title = document.createElement("span");
  title.className = "font-semibold";
  title.textContent = `${m.name} · ${m.count}`;
  box.append(title);
  if (m.price) {
    const price = document.createElement("span");
    price.className = active ? "text-white/80" : "text-muted";
    price.textContent = m.price;
    box.append(price);
  }
  return box;
}
