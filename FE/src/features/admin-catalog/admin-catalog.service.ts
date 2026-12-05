import { getDataSource } from '@/api/adapters/data-source';
import type {
  ActiveStatus,
  BackofficeDashboardStats,
  Category,
  Destination,
  TravelService,
  UpsertCategoryRequest,
  UpsertDestinationRequest,
  UpsertServiceRequest,
} from '@/api/contracts';

export const adminCatalogService = {
  listCities: () => getDataSource().listCities(),
  createCity: (name: string) => getDataSource().createCity(name),
  getDashboard: (): Promise<BackofficeDashboardStats> => getDataSource().getBackofficeDashboard(),
  upsertCategory: (id: string | null, req: UpsertCategoryRequest): Promise<Category> =>
    getDataSource().upsertCategory(id, req),
  upsertDestination: (id: string | null, req: UpsertDestinationRequest): Promise<Destination> =>
    getDataSource().upsertDestination(id, req),
  toggleDestinationStatus: (id: string, status: ActiveStatus, expectedVersion?: number): Promise<Destination> =>
    getDataSource().toggleDestinationStatus(id, status, expectedVersion),
  upsertService: (id: string | null, req: UpsertServiceRequest): Promise<TravelService> =>
    getDataSource().upsertService(id, req),
  toggleServiceStatus: (id: string, status: ActiveStatus, expectedVersion?: number): Promise<TravelService> =>
    getDataSource().toggleServiceStatus(id, status, expectedVersion),
};
