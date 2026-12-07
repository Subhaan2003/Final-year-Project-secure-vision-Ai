import { http, HttpResponse } from "msw";
import { apiUrl } from "@/lib/config";
import type { Property } from "@/lib/api/types";
import { fieldErrors } from "@/lib/validation/fields";
import { propertySchema } from "@/lib/validation/property";
import { clock } from "../clock";
import { getDb, newId, saveDb, toProperty, type MockProperty, type MockUser } from "../db";
import { authenticate, notFound, readJson, validationError } from "../http";

/** A Homeowner only ever sees their own properties; others are "not found". */
export function findOwnProperty(owner: MockUser, id: unknown): MockProperty | undefined {
  return getDb().properties.find((p) => p.id === id && p.owner_id === owner.id);
}

export const propertyHandlers = [
  http.get(apiUrl("/properties"), ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const items = getDb()
      .properties.filter((p) => p.owner_id === owner.id)
      .sort((a, b) => a.created_at - b.created_at || a.name.localeCompare(b.name))
      .map(toProperty);
    return HttpResponse.json<{ items: Property[] }>({ items });
  }),

  http.post(apiUrl("/properties"), async ({ request }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const parsed = propertySchema.safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    const now = clock.now();
    const property: MockProperty = {
      id: newId("prp"),
      owner_id: owner.id,
      ...parsed.data,
      created_at: now,
      updated_at: now,
    };
    getDb().properties.push(property);
    saveDb();
    return HttpResponse.json<Property>(toProperty(property), { status: 201 });
  }),

  http.get(apiUrl("/properties/:id"), ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const property = findOwnProperty(owner, params.id);
    return property ? HttpResponse.json<Property>(toProperty(property)) : notFound();
  }),

  http.patch(apiUrl("/properties/:id"), async ({ request, params }) => {
    const owner = authenticate(request, "Homeowner");
    if (owner instanceof Response) return owner;
    const property = findOwnProperty(owner, params.id);
    if (!property) return notFound();
    const parsed = propertySchema.partial().safeParse(await readJson(request));
    if (!parsed.success) return validationError(fieldErrors(parsed.error));
    Object.assign(property, parsed.data, { updated_at: clock.now() });
    saveDb();
    return HttpResponse.json<Property>(toProperty(property));
  }),
];
