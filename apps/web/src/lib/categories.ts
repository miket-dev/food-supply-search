// Product categories the search offers, each mapped to the category names marketplaces use
// (offers.category: productcenter and napolke so far). Temporary list (todo-FS-6, D4): marketplace categories are to be consolidated
// into one directory later. When a marketplace brings new category names, add them here.

export type Category = {
  id: string;
  label: string;
  /** Exact values of offers.category, per marketplace. */
  offerCategories: readonly string[];
};

export const CATEGORIES: readonly Category[] = [
  { id: "dairy", label: "Молочные продукты", offerCategories: ["Молочные продукты", "Молочные продукты, яйца"] },
  { id: "meat", label: "Мясо и колбасы", offerCategories: ["Мясо", "Гастрономия"] },
  { id: "fish", label: "Рыба и морепродукты", offerCategories: ["Рыба, морепродукты", "Рыба и морепродукты"] },
  { id: "eggs", label: "Яйцо", offerCategories: ["Яйцо", "Молочные продукты, яйца"] },
  { id: "produce", label: "Овощи, фрукты, ягоды, грибы", offerCategories: ["Овощи", "Фрукты", "Ягоды", "Грибы"] },
  { id: "grocery", label: "Бакалея и крупы", offerCategories: ["Бакалея", "Крупы", "Бакалея, специи, приправы"] },
  { id: "bakery", label: "Хлеб и мучные изделия", offerCategories: ["Хлебобулочные изделия", "Мучные изделия", "Хлеб, хлебобулочные изделия"] },
  { id: "confectionery", label: "Кондитерские изделия", offerCategories: ["Кондитерские изделия"] },
  { id: "icecream", label: "Мороженое", offerCategories: ["Мороженое"] },
  { id: "drinks", label: "Напитки", offerCategories: ["Напитки", "Соки, воды, напитки"] },
  { id: "tea", label: "Чай, кофе, какао", offerCategories: ["Чай, кофе, какао"] },
  { id: "canned", label: "Консервы", offerCategories: ["Консервы", "Консервированные продукты"] },
  { id: "sauces", label: "Соусы и приправы", offerCategories: ["Соусы", "Майонез, кетчуп, соусы, горчица"] },
  { id: "ingredients", label: "Пищевые ингредиенты", offerCategories: ["Пищевые ингредиенты"] },
  { id: "ready", label: "Готовая еда, кулинария, заморозка", offerCategories: ["Кулинария", "Еда быстрого приготовления", "Готовые блюда", "Заморозка и полуфабрикаты"] },
  { id: "snacks", label: "Снеки и орехи", offerCategories: ["Снековая продукция", "Орехи", "Чипсы, снеки, закуски, семечки"] },
  { id: "special", label: "Детское, диетическое, здоровое питание", offerCategories: ["Детское питание", "Диетическое питание", "Спортивное питание", "Здоровое питание"] },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

export function categoryById(id: string | null | undefined): Category | null {
  return (id && BY_ID.get(id)) || null;
}
