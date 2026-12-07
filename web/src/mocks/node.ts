import { setupServer } from "msw/node";
import { handlers } from "./handlers";

/** Node mock API used by Vitest, with the same handlers as the browser. */
export const server = setupServer(...handlers);
