/* Finished pictures from the server: the session gallery and the photos Seria can start from. */
import { useQuery } from "@tanstack/react-query";
import { api, call } from "@/api/client";
import type { components } from "@/api/schema";

export type Picture = components["schemas"]["FinishedPicture"];

/** The key starts with "batches", so ordering or finishing a batch refreshes it. */
export function usePictures(filter: { kind?: string[]; mine?: boolean; limit?: number }, enabled = true) {
  return useQuery({
    queryKey: ["batches", "pictures", filter],
    queryFn: () => call(api.GET("/api/pictures", { params: { query: filter } })),
    refetchInterval: 15_000,
    enabled,
  });
}
