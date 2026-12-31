"use client";

import { memo } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CRM_OPTIONS,
  CURRENT_CRM_ID,
  getConfiguredCrmLoginUrl,
  resolveCrmSwitch,
} from "@/lib/crmSwitcher";

export const CrmSwitcher = memo(function CrmSwitcher() {
  const current = CRM_OPTIONS.find((option) => option.id === CURRENT_CRM_ID) ?? CRM_OPTIONS[0];

  const handleSelect = (targetId: (typeof CRM_OPTIONS)[number]["id"]) => {
    const result = resolveCrmSwitch(targetId);
    if (result.type !== "redirect") return;
    window.location.assign(result.url);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Switch CRM, current ${current.label}`}
        className="touch-target inline-flex h-9 min-h-9 max-w-[9.5rem] items-center gap-1 rounded-xl border border-[#e8dcc8] bg-white px-2 text-left text-xs font-semibold text-[#3d3428] outline-none transition hover:bg-[#faf3e3] focus-visible:border-[#c9a227] focus-visible:ring-2 focus-visible:ring-[#c9a227]/30 sm:h-10 sm:max-w-none sm:gap-1.5 sm:px-2.5 sm:text-[0.8125rem]"
      >
        <span className="hidden text-[11px] font-medium text-[#6b5d4d] xl:inline">Switch CRM</span>
        <span className="truncate">{current.shortLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#a68b2e]" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[min(18rem,calc(100vw-1.5rem))] min-w-[min(18rem,calc(100vw-1.5rem))] rounded-xl border border-[#e8dcc8] bg-[#fffdf8] p-1 shadow-md"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6b5d4d]">
            Switch CRM
          </DropdownMenuLabel>
          {CRM_OPTIONS.map((option) => {
            const isCurrent = option.id === CURRENT_CRM_ID;
            const configured = Boolean(getConfiguredCrmLoginUrl(option.id));
            const unavailable = !isCurrent && !configured;

            return (
              <DropdownMenuItem
                key={option.id}
                disabled={unavailable}
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => handleSelect(option.id)}
                className="items-start justify-between gap-3 rounded-lg px-2 py-2 text-sm text-[#3d3428] focus:bg-[#faf3e3] focus:text-[#3d3428]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-5">{option.label}</span>
                  {isCurrent ? (
                    <span className="block text-[11px] font-normal text-[#6b5d4d]">Current CRM</span>
                  ) : unavailable ? (
                    <span className="block text-[11px] font-normal text-[#6b5d4d]">
                      Login URL not configured
                    </span>
                  ) : (
                    <span className="block text-[11px] font-normal text-[#6b5d4d]">
                      Opens that CRM login page
                    </span>
                  )}
                </span>
                {isCurrent ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#a68b2e]" /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
