"use client";

import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export function IntegrationDrawer({
  open,
  dirty,
  title,
  description,
  onOpenChange,
  children,
}: {
  open: boolean;
  dirty: boolean;
  title: string;
  description: string;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && dirty && !window.confirm("You have unsaved changes. Discard them?")) return;
        onOpenChange(next);
      }}
    >
      <SheetContent
        side="right"
        className="w-full max-w-none gap-0 overflow-y-auto border-[#e8dcc8] bg-white p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="border-b border-[#e8dcc8] px-4 py-4 pr-12">
          <SheetTitle className="text-[#3d3428]">{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
