"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/client/api";
import type { Me } from "@/lib/client/types";

export function useMe() {
  return useQuery<Me>({
    queryKey: ["me"],
    queryFn: () => apiGet("/auth/me"),
    staleTime: 60_000,
  });
}

export function useDebounced<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
