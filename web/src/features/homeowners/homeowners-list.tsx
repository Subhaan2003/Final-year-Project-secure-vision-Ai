"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { Pagination } from "@/components/ui/pagination";
import { LoadingState } from "@/components/ui/spinner";
import { homeownersApi } from "@/lib/api/endpoints/homeowners";
import type { AccountStatus } from "@/lib/api/types";
import { errorMessage, formatDate } from "@/lib/format";
import { HomeownerStatusBadges } from "./status-badge";

const buttonLink =
  "inline-flex items-center rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700";

/** UP-02: list of Homeowner accounts with search and status filter. */
export function HomeownersList() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<AccountStatus | "">("");
  const [page, setPage] = useState(1);
  const deferredSearch = useDeferredValue(search.trim());

  const query = useQuery({
    queryKey: ["homeowners", { search: deferredSearch, status, page }],
    queryFn: () =>
      homeownersApi.list({
        search: deferredSearch || undefined,
        status: status || undefined,
        page,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Homeowners"
        description="Create and manage Homeowner accounts. New Homeowners get an email to set their password."
        actions={
          <Link href="/admin/homeowners/new" className={buttonLink}>
            Add Homeowner
          </Link>
        }
      />
      <Card className="p-0">
        <div className="flex flex-wrap gap-4 border-b border-line p-4">
          <TextField
            label="Search"
            type="search"
            placeholder="Name, email or phone"
            className="min-w-60 flex-1"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as AccountStatus | "");
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="deactivated">Deactivated</option>
          </SelectField>
        </div>

        {query.isPending && <LoadingState />}
        {query.isError && (
          <Alert tone="error" className="m-4">
            {errorMessage(query.error)}
          </Alert>
        )}
        {query.data && query.data.items.length === 0 && (
          <p className="p-8 text-center text-sm text-muted">
            {deferredSearch || status ? "No Homeowners match your filters." : "No Homeowners yet."}
          </p>
        )}
        {query.data && query.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-canvas text-xs tracking-wide text-muted uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Name</th>
                  <th scope="col" className="px-4 py-3 font-medium">Email</th>
                  <th scope="col" className="px-4 py-3 font-medium">Phone</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {query.data.items.map((h) => (
                  <tr key={h.id} className="hover:bg-canvas">
                    <td className="px-4 py-3 font-medium">
                      <Link href={`/admin/homeowners/${h.id}`} className="text-brand-600 hover:underline">
                        {h.full_name}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{h.email}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{h.phone}</td>
                    <td className="px-4 py-3">
                      <HomeownerStatusBadges homeowner={h} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">{formatDate(h.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {query.data && (
        <Pagination
          page={query.data.page}
          pageSize={query.data.page_size}
          total={query.data.total}
          onPage={setPage}
        />
      )}
    </>
  );
}
