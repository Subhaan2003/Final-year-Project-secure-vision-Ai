"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Card, PageHeader, tableClass, tbodyClass, tdClass, thClass, theadClass } from "@/components/ui/card";
import { primaryLink, textLink } from "@/components/ui/link-styles";
import { Plus } from "lucide-react";
import { SelectField, TextField } from "@/components/ui/field";
import { Pagination } from "@/components/ui/pagination";
import { RelativeTime } from "@/components/ui/relative-time";
import { SkeletonRows } from "@/components/ui/spinner";
import { homeownersApi } from "@/lib/api/endpoints/homeowners";
import type { AccountStatus } from "@/lib/api/types";
import { errorMessage } from "@/lib/format";
import { HomeownerStatusBadges } from "./status-badge";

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
          <Link href="/admin/homeowners/new" className={primaryLink}>
            <Plus className="size-4" aria-hidden="true" />
            Add Homeowner
          </Link>
        }
      />
      <Card flush>
        <div className="flex flex-wrap gap-4 border-b border-border p-4">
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

        {query.isPending && <SkeletonRows />}
        {query.isError && (
          <Alert tone="error" className="m-4">
            {errorMessage(query.error)}
          </Alert>
        )}
        {query.data && query.data.items.length === 0 && (
          <p className="p-8 text-center text-sm text-text-muted">
            {deferredSearch || status ? (
              "No Homeowners match your filters."
            ) : (
              <>
                <span className="block font-medium text-text">No Homeowners yet</span>
                <span className="mt-1 block">New Homeowners get an email to set their password.</span>
                <Link href="/admin/homeowners/new" className={`${primaryLink} mt-4`}>
                  <Plus className="size-[18px]" aria-hidden="true" />
                  Add your first Homeowner
                </Link>
              </>
            )}
          </p>
        )}
        {query.data && query.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  <th scope="col" className={thClass}>Account</th>
                  <th scope="col" className={thClass}>Phone</th>
                  <th scope="col" className={thClass}>Status</th>
                  <th scope="col" className={thClass}>Created</th>
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className={tbodyClass}>
                {query.data.items.map((h) => (
                  <tr key={h.id} className="hover:bg-surface-raised">
                    <td className={tdClass}>
                      <Link href={`/admin/homeowners/${h.id}`} className="font-medium text-text hover:text-accent hover:underline">
                        {h.full_name}
                      </Link>
                      <p className="text-xs text-text-muted">{h.email}</p>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-text-muted`}>{h.phone}</td>
                    <td className={tdClass}>
                      <HomeownerStatusBadges homeowner={h} />
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-text-muted`}><RelativeTime iso={h.created_at} /></td>
                    <td className={`${tdClass} text-right`}>
                      <Link
                        href={`/admin/homeowners/${h.id}`}
                        className={textLink}
                        aria-label={`Manage ${h.full_name}`}
                      >
                        Manage
                      </Link>
                    </td>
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
