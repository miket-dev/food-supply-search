// Map tiles (todo-FS-21, M2): OpenStreetMap for the local prototype. The production provider is an
// open question (PO-DISCUSS, question 10); changing it means changing these constants only.

export const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

export const TILE_MAX_ZOOM = 18;

/** Shown under the map: where the points come from (CC BY-SA 4.0 requires the credit). */
export const POINTS_ATTRIBUTION = { label: "Координаты городов: hflabs/city, CC BY-SA 4.0", href: "https://github.com/hflabs/city" };

/** View of Russia when there is nothing to show. */
export const RUSSIA_CENTER: [number, number] = [61, 90];
export const RUSSIA_ZOOM = 3;
