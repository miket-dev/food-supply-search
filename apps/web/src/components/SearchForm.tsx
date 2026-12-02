"use client";

import Form from "next/form";
import { useRef } from "react";
import type { CategoryGroup } from "@/lib/categories";
import { REGION_PRESETS, REGIONS } from "@/lib/regions";
import type { SearchQuery } from "@/lib/search-params";

const select = "h-9 rounded-full border border-line-2 bg-white px-3 text-[13px]";

/**
 * GET form: the search lives in the URL. Selects and checkboxes apply at once. `action` is the page
 * it searches on ("/" suppliers, "/products", a category page); a category page fixes the category
 * in its path, so it hides the category select (`showCategory`).
 */
export function SearchForm({
  query,
  categories,
  action = "/",
  showCategory = true,
}: {
  query: SearchQuery;
  categories: readonly CategoryGroup[];
  action?: string;
  showCategory?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const submit = () => form.current?.requestSubmit();
  const regionValue = query.regions.join(",");
  const knownRegion = regionValue === "" || REGION_PRESETS.some((p) => p.codes.join(",") === regionValue) || query.regions.length === 1;

  return (
    <Form ref={form} action={action} className="flex flex-col gap-3.5" role="search">
      {/* A new search stays on the map when the map is open (todo-FS-21) and keeps the product order (FS-22). */}
      {query.view === "map" && <input type="hidden" name="view" value="map" />}
      {query.sort !== "suppliers" && <input type="hidden" name="sort" value={query.sort} />}
      <label className="relative block">
        <span className="sr-only">Товар</span>
        <svg className="absolute top-1/2 left-[22px] -translate-y-1/2" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0C0C0D" strokeWidth="1.8" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="M20 20l-4-4" />
        </svg>
        <input
          name="q"
          defaultValue={query.q}
          maxLength={100}
          placeholder="Товар: моцарелла, гречка, кешью…"
          className="h-[60px] w-full rounded-[18px] border border-line-2 bg-white pr-[120px] pl-[60px] text-[17px] font-medium shadow-[0_12px_32px_-18px_rgba(0,0,0,.18)] md:h-[68px] md:text-[19px]"
        />
        <button type="submit" className="absolute top-1/2 right-2.5 h-11 -translate-y-1/2 rounded-xl bg-ink px-5 text-[15px] font-semibold text-white md:h-12">
          Искать
        </button>
      </label>

      <div className="flex flex-wrap items-center gap-2">
        {showCategory && (
        <label>
          <span className="sr-only">Категория</span>
          <select name="cat" defaultValue={query.category ?? ""} onChange={submit} className={select}>
            <option value="">Все категории</option>
            {categories.map((g) => (
              <optgroup key={g.slug} label={g.name}>
                <option value={g.slug}>{g.name} — все</option>
                {g.children.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        )}
        <label>
          <span className="sr-only">Регион</span>
          <select name="region" defaultValue={regionValue} onChange={submit} className={select}>
            <option value="">Вся Россия</option>
            {!knownRegion && <option value={regionValue}>Выбранные регионы ({query.regions.length})</option>}
            {REGION_PRESETS.map((p) => (
              <option key={p.id} value={p.codes.join(",")}>
                {p.label}
              </option>
            ))}
            <optgroup label="Регионы">
              {[...REGIONS]
                .sort((a, b) => a.name.localeCompare(b.name, "ru"))
                .map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.name}
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
        <label>
          <span className="sr-only">Тип поставщика</span>
          <select name="type" defaultValue={query.supplierType ?? ""} onChange={submit} className={select} title="Тип известен только у поставщиков из реестра МСП">
            <option value="">Любой тип</option>
            <option value="wholesale">Оптовики</option>
            <option value="producer">Производители</option>
          </select>
        </label>
        <label>
          <span className="sr-only">Юрлицо или ИП</span>
          <select name="entity" defaultValue={query.entity ?? ""} onChange={submit} className={select} title="Известно только у поставщиков из реестра МСП">
            <option value="">Юрлица и ИП</option>
            <option value="ul">Только юрлица</option>
            <option value="ip">Только ИП и КФХ</option>
          </select>
        </label>
        {/* Unchecked boxes send nothing: the hidden field says "off", a checked box overrides it. */}
        <input type="hidden" name="priced" value="0" />
        <Check name="priced" checked={query.pricedOnly} onChange={submit} label="Только с ценой" />
        <Check name="active" checked={query.activeOnly} onChange={submit} label="Активные по отчётности" title="Только юрлица с доходами больше нуля; у ИП отчётности нет" />
        <Check name="freedelivery" checked={query.freeDelivery} onChange={submit} label="Доставка бесплатно" title="Условия поставки есть только у части площадок (napolke)" />
        <label className="flex items-center gap-2 text-[13px]" title="Условия поставки есть только у части площадок (napolke)">
          Мин. заказ до
          <input
            name="minorder"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            defaultValue={query.maxMinOrder ?? ""}
            onBlur={(e) => {
              if (e.currentTarget.value !== String(query.maxMinOrder ?? "")) submit();
            }}
            className="tnum h-9 w-24 rounded-full border border-line-2 bg-white px-3 text-[13px]"
          />
          ₽
        </label>
      </div>
    </Form>
  );
}

function Check({ name, checked, onChange, label, title }: { name: string; checked: boolean; onChange: () => void; label: string; title?: string }) {
  return (
    <label className="ml-1 flex items-center gap-2 text-[13px]" title={title}>
      <input type="checkbox" name={name} value="1" defaultChecked={checked} onChange={onChange} className="h-[18px] w-[18px] accent-ink" />
      {label}
    </label>
  );
}
