import type { Category } from '@/api/contracts';

type Choice = Pick<Category, 'id' | 'name' | 'city' | 'slug'>;

export function categoryCities(categories: readonly Pick<Category, 'city'>[]): string[] {
  return [...new Set(categories.flatMap(c => c.city ? [c.city] : []))].sort((a, b) => a.localeCompare(b, 'vi'));
}

export function bindCityCategories(
  city: HTMLSelectElement, category: HTMLSelectElement, choices: Choice[],
  initialCity: string, initialCategory: string, mode: 'search' | 'admin-search' | 'form',
): void {
  const form = mode === 'form';
  const empty = mode === 'admin-search' ? 'ALL' : '';
  const names = categoryCities(choices);
  city.replaceChildren(new Option(form ? 'Chọn thành phố' : 'Tất cả thành phố', empty),
    ...names.map(name => new Option(name, name)));
  city.value = names.includes(initialCity) ? initialCity : empty;
  city.disabled = form && names.length === 0;
  city.dispatchEvent(new Event('tl:sync'));
  const update = (selected: string) => {
    const options = choices.filter(c => c.city === city.value || (!form && city.value === empty));
    category.replaceChildren(new Option(form ? 'Chọn danh mục' : 'Tất cả danh mục', empty),
      ...options.map(c => new Option(c.name, c.id)));
    category.value = options.find(c => c.id === selected || c.slug === selected)?.id ?? empty;
    category.disabled = form && !options.length;
    category.dispatchEvent(new Event('tl:sync'));
  };
  update(initialCategory);
  city.addEventListener('change', () => update(category.value), true);
  city.addEventListener('tl:sync', () => update(category.value));
}
