-- FS-25: a narrow, precomputed copy of offers for the search and product lists. Reading the whole
-- offers table (descriptions make a row ~1 KB) and joining every company for each search was the
-- slow part on the small hosting database. Both views are refreshed after imports by `scraper.search refresh`
-- (called at the end of `categories apply` and `places geocode`); pg_restore fills it itself.
--
-- The supplier key and region label must stay the same as OFFER_SUPPLIER_KEY and
-- OFFER_REGION_LABEL in apps/web/src/lib/offer-sql.ts (the supplier card still reads offers).
-- Kept narrow on purpose (~60 MB instead of 172 MB): no descriptions, the product as an integer id
-- instead of its URL, and the full-text vectors in their own view (offer_search_text).
CREATE MATERIALIZED VIEW "offer_search" AS
SELECT o.id,
       o.source,
       -- The product (todo-FS-22: a marketplace page) by its canonical id, the page's smallest offer id.
       min(o.id) OVER (PARTITION BY o.source_url) AS product_id,
       o.title,
       o.category_id,
       o.price_from,
       o.price_unit,
       o.currency,
       o.last_seen_at,
       o.edited_at,
       o.marketplace_supplier_id,
       o.supplier_url,
       o.city,
       COALESCE(ms.region, CASE WHEN o.city IN ('Москва', 'Санкт-Петербург', 'Севастополь') THEN o.city ELSE o.region END) AS region_label,
       COALESCE(o.company_id, ms.company_id) AS company_id,
       COALESCE(o.supplier_inn, ms.inn) AS inn,
       COALESCE(ms.display_name, o.supplier_name, o.supplier_legal_name, ms.legal_name) AS marketplace_name,
       CASE
         WHEN COALESCE(o.company_id, ms.company_id) IS NOT NULL THEN 'c' || COALESCE(o.company_id, ms.company_id)
         WHEN COALESCE(o.supplier_inn, ms.inn) IS NOT NULL THEN 'i' || COALESCE(o.supplier_inn, ms.inn)
         WHEN ms.id IS NOT NULL THEN 'm' || mk.key_id
         WHEN o.supplier_url IS NOT NULL THEN 'o' || ok.key_id
         ELSE 'o' || o.id
       END AS skey,
       -- Supplier filters of the product list, per offer (napolke conditions of its own region).
       pc.supplier_type::text AS supplier_type,
       pc.entity_type::text AS entity_type,
       pc.is_active,
       ms.min_order_cost,
       ms.delivery_cost,
       -- Map point (todo-FS-21): the registry company's city; else the marketplace supplier's price
       -- region; else the offer's city.
       CASE WHEN pc.id IS NOT NULL THEN pc.place_id WHEN ms.id IS NOT NULL THEN ms.place_id ELSE o.place_id END AS point_place,
       (CASE WHEN pc.id IS NOT NULL THEN pc.geo_precision WHEN ms.id IS NOT NULL THEN ms.geo_precision ELSE o.geo_precision END)::text AS point_precision,
       (pc.id IS NULL AND ms.id IS NOT NULL) AS point_price_region
FROM offers o
LEFT JOIN marketplace_suppliers ms ON ms.id = o.marketplace_supplier_id
LEFT JOIN (SELECT source, external_id, min(id) AS key_id
           FROM marketplace_suppliers
           WHERE company_id IS NULL AND inn IS NULL
           GROUP BY source, external_id) mk ON mk.source = ms.source AND mk.external_id = ms.external_id
LEFT JOIN (SELECT source, supplier_url, min(id) AS key_id
           FROM offers
           WHERE company_id IS NULL AND supplier_inn IS NULL AND marketplace_supplier_id IS NULL AND supplier_url IS NOT NULL
           GROUP BY source, supplier_url) ok ON ok.source = o.source AND ok.supplier_url = o.supplier_url
LEFT JOIN companies pc ON pc.id = COALESCE(o.company_id, ms.company_id);

-- Unique index: needed by REFRESH MATERIALIZED VIEW CONCURRENTLY.
CREATE UNIQUE INDEX "offer_search_id_key" ON "offer_search"("id");
CREATE INDEX "offer_search_skey_idx" ON "offer_search"("skey");
CREATE INDEX "offer_search_category_id_idx" ON "offer_search"("category_id");
CREATE INDEX "offer_search_product_id_idx" ON "offer_search"("product_id");

-- Full-text vectors of offer titles and marketplace category paths, matched through the GIN index.
CREATE MATERIALIZED VIEW "offer_search_text" AS
SELECT o.id, to_tsvector('russian', o.title || ' ' || COALESCE(o.category_path, '')) AS tsv
FROM offers o;

CREATE UNIQUE INDEX "offer_search_text_id_key" ON "offer_search_text"("id");
CREATE INDEX "offer_search_text_tsv_idx" ON "offer_search_text" USING GIN ("tsv");
