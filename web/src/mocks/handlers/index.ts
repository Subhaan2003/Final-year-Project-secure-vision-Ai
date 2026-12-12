import { authHandlers } from "./auth";
import { cameraHandlers } from "./cameras";
import { devHandlers } from "./dev";
import { homeownerHandlers } from "./homeowners";
import { liveHandlers } from "./live";
import { meHandlers } from "./me";
import { passwordHandlers } from "./password";
import { previewHandlers } from "./preview";
import { propertyHandlers } from "./properties";
import { settingsHandlers } from "./settings";
import { systemHandlers } from "./system";

/** All mock API handlers. Each story adds its handler group here. */
export const handlers = [
  ...systemHandlers,
  ...authHandlers,
  ...passwordHandlers,
  ...meHandlers,
  ...homeownerHandlers,
  ...settingsHandlers,
  ...propertyHandlers,
  ...cameraHandlers,
  ...liveHandlers,
  ...previewHandlers,
  ...devHandlers,
];
