import { api } from "@/lib/api";
import type { Property, PropertyRequest } from "@/lib/api/types";

/** UP-04: the signed-in Homeowner's properties. */
export const propertiesApi = {
  list: () => api.get<{ items: Property[] }>("/properties").then((r) => r.items),
  get: (id: string) => api.get<Property>(`/properties/${encodeURIComponent(id)}`),
  create: (body: PropertyRequest) => api.post<Property>("/properties", body),
  update: (id: string, body: Partial<PropertyRequest>) =>
    api.patch<Property>(`/properties/${encodeURIComponent(id)}`, body),
};
