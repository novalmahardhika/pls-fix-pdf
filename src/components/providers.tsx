"use client";

import { useEffect, type ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { STORAGE_ERROR_EVENT } from "@/lib/storage/guarded-storage";
import { useActivityStore } from "@/lib/stores/activity-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";

/** Rehydrates persisted metadata after mount and surfaces storage errors. */
function LocalDataBootstrapper() {
  useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
    void useActivityStore.persist.rehydrate();

    const onStorageError = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      toast.warning(detail?.message ?? "Could not save local settings.");
    };
    window.addEventListener(STORAGE_ERROR_EVENT, onStorageError);
    return () => window.removeEventListener(STORAGE_ERROR_EVENT, onStorageError);
  }, []);

  return null;
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <TooltipProvider delay={350}>
        <LocalDataBootstrapper />
        {children}
        <Toaster position="bottom-center" closeButton richColors={false} />
      </TooltipProvider>
    </ThemeProvider>
  );
}
