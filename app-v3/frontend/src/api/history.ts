/* Historia, costs and prompt records: reading only. */
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ApiError, api, call } from "./client";
import type { components, paths } from "./schema";

type Schemas = components["schemas"];
export type Render = Schemas["RenderOut"];
export type RenderDetails = Schemas["RenderDetails"];
export type RenderPicture = Schemas["PictureOut"];
export type Trace = Schemas["TraceOut"];
export type CostReport = Schemas["CostReport"];
export type CostLine = Schemas["CostLine"];

type Query<Path extends keyof paths> = paths[Path] extends { get: { parameters: { query?: infer Q } } }
  ? NonNullable<Q>
  : never;
export type HistoryFilter = Omit<Query<"/api/history">, "cursor">;
export type CostFilter = Query<"/api/costs">;

/** Pages of renders, newest first; `fetchNextPage` adds older ones. */
export function useHistory(filter: HistoryFilter) {
  return useInfiniteQuery({
    queryKey: ["history", "list", filter],
    queryFn: ({ pageParam }) =>
      call(api.GET("/api/history", { params: { query: { ...filter, cursor: pageParam } } })),
    initialPageParam: "",
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export function useHistoryFilters() {
  return useQuery({
    queryKey: ["history", "filters"],
    queryFn: () => call(api.GET("/api/history/filters")),
    staleTime: 60_000,
  });
}

const notMissing = (count: number, error: Error) =>
  !(error instanceof ApiError && error.status < 500 && error.status > 0) && count < 3;

export function useRender(id: string | null) {
  return useQuery({
    queryKey: ["history", "render", id],
    queryFn: () => call(api.GET("/api/history/{step_id}", { params: { path: { step_id: id as string } } })),
    enabled: !!id,
    retry: notMissing,
  });
}

/** What exactly the model was sent. Pass "" when `has_trace` says there is no record. */
export function useTrace(generationId: string) {
  return useQuery({
    queryKey: ["trace", generationId],
    queryFn: () =>
      call(api.GET("/api/traces/{generation_id}", { params: { path: { generation_id: generationId } } })),
    enabled: !!generationId,
    staleTime: Number.POSITIVE_INFINITY,
    retry: notMissing,
  });
}

export function useCosts(filter: CostFilter) {
  return useQuery({
    queryKey: ["history", "costs", filter],
    queryFn: () => call(api.GET("/api/costs", { params: { query: filter } })),
    placeholderData: keepPreviousData,
  });
}
