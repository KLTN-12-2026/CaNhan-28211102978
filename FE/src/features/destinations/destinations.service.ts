import { getDataSource } from '@/api/adapters/data-source';
import type {
  PaginatedResponse,
  DestinationDetailResponse,
  DestinationFilterParams,
  PaginatedCategories,
  PaginatedDestinations,
} from '@/api/contracts';

async function allOptions<T>(load: (page: number) => Promise<PaginatedResponse<T>>): Promise<T[]> {
  const first = await load(1);
  const items = [...first.items];
  for (let page = 2; page <= first.totalPages; page++) {
    const next = await load(page);
    if (next.page !== page) break;
    items.push(...next.items);
  }
  return items;
}

export const destinationsService = {
  categoryOptions: () => allOptions(page => getDataSource().listCategories({ page, pageSize: 100 })),
  destinationOptions: () => allOptions(page => getDataSource().listDestinations({ page, pageSize: 100 })),
  listCategories: (params?: { city?: string; query?: string; includeHidden?: boolean; page?: number; pageSize?: number }): Promise<PaginatedCategories> =>
    getDataSource().listCategories(params),
  listDestinations: (params?: DestinationFilterParams): Promise<PaginatedDestinations> =>
    getDataSource().listDestinations(params),
  getDetail: (id: string, options?: { includeHiddenForAdmin?: boolean }): Promise<DestinationDetailResponse> =>
    getDataSource().getDestinationDetail(id, options),
};
