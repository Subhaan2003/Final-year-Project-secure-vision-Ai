import { propertiesApi } from "@/lib/api/endpoints/properties";

export const propertiesQuery = { queryKey: ["properties"], queryFn: propertiesApi.list };
