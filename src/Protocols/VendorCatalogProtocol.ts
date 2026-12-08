import type { CategoryToVendors } from "@/Protocols/ProviderProtocol.ts";

export type VendorCatalogRuntime = {
  catalog: CategoryToVendors;
  close: () => Promise<void>;
};
