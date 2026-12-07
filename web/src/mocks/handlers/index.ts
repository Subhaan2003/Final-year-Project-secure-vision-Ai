import { authHandlers } from "./auth";
import { meHandlers } from "./me";
import { systemHandlers } from "./system";

/** All mock API handlers. Each story adds its handler group here. */
export const handlers = [...systemHandlers, ...authHandlers, ...meHandlers];
