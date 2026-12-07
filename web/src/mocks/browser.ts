import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";

/** Browser mock API, started only when NEXT_PUBLIC_API_MODE=mock. */
export const worker = setupWorker(...handlers);
