import { api } from "./index";
import type { Property, PropertyRequest } from "./types";

const path = (id: string) => `/properties/${encodeURIComponent(id)}`;

/** UP-04: the signed-in Homeowner's properties. There is no delete (as on the web). */
export const propertiesApi = {
  list: () => api.get<{ items: Property[] }>("/properties").then((r) => r.items),
  get: (id: string) => api.get<Property>(path(id)),
  create: (body: PropertyRequest) => api.post<Property>("/properties", body),
  update: (id: string, body: Partial<PropertyRequest>) => api.patch<Property>(path(id), body),
};
