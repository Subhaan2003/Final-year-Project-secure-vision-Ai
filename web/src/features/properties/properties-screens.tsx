"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { LoadingState } from "@/components/ui/spinner";
import { propertiesApi } from "@/lib/api/endpoints/properties";
import { ApiError } from "@/lib/api/errors";
import { errorMessage } from "@/lib/format";
import { PropertyForm } from "./property-form";

export const primaryLink =
  "inline-flex items-center rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700";
export const secondaryLink =
  "inline-flex items-center rounded-md border border-line bg-surface px-4 py-2 text-sm font-medium hover:bg-canvas";

export const propertiesQuery = { queryKey: ["properties"], queryFn: propertiesApi.list };

/** UP-04: the Homeowner's properties. */
export function PropertiesList() {
  const properties = useQuery(propertiesQuery);
  return (
    <>
      <PageHeader
        title="Properties"
        description="The homes you monitor. Add each camera to the property where it is installed."
        actions={
          <Link href="/homeowner/properties/new" className={primaryLink}>
            Add property
          </Link>
        }
      />
      {properties.isPending && <LoadingState />}
      {properties.isError && <Alert tone="error">{errorMessage(properties.error)}</Alert>}
      {properties.data?.length === 0 && (
        <Card className="text-center">
          <p className="font-medium">No properties yet</p>
          <p className="mt-1 text-sm text-muted">Register your home to start adding cameras.</p>
        </Card>
      )}
      {properties.data && properties.data.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {properties.data.map((p) => (
            <li key={p.id}>
              <Link
                href={`/homeowner/properties/${p.id}`}
                className="block rounded-lg border border-line bg-surface p-5 shadow-xs hover:border-brand-500"
              >
                <p className="font-semibold">{p.name}</p>
                <p className="mt-1 text-sm text-muted">{p.address}</p>
                <p className="text-sm text-muted">{p.city}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function NewProperty() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <>
      <PageHeader title="Add property" description="Register a home you want to monitor." />
      <Card className="max-w-xl">
        <PropertyForm
          submitLabel="Add property"
          onSubmit={async (values) => {
            const created = await propertiesApi.create(values);
            await queryClient.invalidateQueries({ queryKey: ["properties"] });
            router.push(`/homeowner/properties/${created.id}?created=1`);
          }}
          secondaryAction={
            <Link href="/homeowner/properties" className={secondaryLink}>
              Cancel
            </Link>
          }
        />
      </Card>
    </>
  );
}

/** UP-04: view and edit one property. */
export function PropertyDetail() {
  const { id } = useParams<{ id: string }>();
  const created = useSearchParams().get("created") === "1";
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(created ? "Property added." : null);
  const property = useQuery({ queryKey: ["properties", id], queryFn: () => propertiesApi.get(id) });

  if (property.isPending) return <LoadingState />;
  if (property.isError) {
    const missing = property.error instanceof ApiError && property.error.status === 404;
    return (
      <Alert tone="error" title={missing ? "Property not found" : "Could not load this property"}>
        <Link href="/homeowner/properties" className="font-medium underline">
          Back to properties
        </Link>
      </Alert>
    );
  }
  const p = property.data;

  return (
    <>
      <Link href="/homeowner/properties" className="text-sm font-medium text-brand-600 hover:underline">
        ← Properties
      </Link>
      <div className="mt-2">
        <PageHeader
          title={p.name}
          description={`${p.address}, ${p.city}`}
          actions={
            !editing && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit property
              </Button>
            )
          }
        />
      </div>
      {notice && (
        <Alert tone="success" className="mb-6">
          {notice}
        </Alert>
      )}
      {editing && (
        <Card className="mb-6 max-w-xl">
          <PropertyForm
            defaultValues={{ name: p.name, address: p.address, city: p.city }}
            submitLabel="Save changes"
            onSubmit={async (values) => {
              const updated = await propertiesApi.update(id, values);
              queryClient.setQueryData(["properties", id], updated);
              await queryClient.invalidateQueries({ queryKey: ["properties"], exact: true });
              setEditing(false);
              setNotice("Changes saved.");
            }}
            secondaryAction={
              <Button variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            }
          />
        </Card>
      )}
    </>
  );
}
