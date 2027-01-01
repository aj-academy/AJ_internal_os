"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { IntegrationLogo } from "@/components/integrations/IntegrationLogo";
import {
  cardStatusLabel,
  statusTone,
  type IntegrationCardDefinition,
} from "@/components/integrations/integrationUi";
import type { IntegrationRecord } from "@/types/integrations";

export function IntegrationCard({
  definition,
  record,
  configured,
  onAction,
}: {
  definition: IntegrationCardDefinition;
  record?: IntegrationRecord;
  configured: boolean;
  onAction: () => void;
}) {
  const status = cardStatusLabel(record, definition.implemented);
  const tone = statusTone(status);
  const actionLabel = !definition.implemented ? "Planned" : configured || record?.display_status === "connected" ? "Manage" : "Connect";

  return (
    <Card className="flex h-full min-h-[220px] flex-col rounded-2xl border-[#e8dcc8] py-0 shadow-sm">
      <CardContent className="flex h-full flex-col gap-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <IntegrationLogo id={definition.id} />
          <Badge
            variant={tone === "connected" ? "default" : tone === "warning" ? "destructive" : "secondary"}
            className={tone === "planned" ? "border-[#e8dcc8] bg-[#faf6ee] text-[#8a7a65]" : undefined}
          >
            {status}
          </Badge>
        </div>
        <div className="min-h-0 flex-1 space-y-1">
          <h2 className="text-base font-semibold text-[#3d3428]">{definition.name}</h2>
          <p className="line-clamp-2 text-sm leading-5 text-[#6b5d4d]">{definition.description}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={definition.implemented ? (configured ? "outline" : "default") : "outline"}
          disabled={!definition.implemented}
          onClick={onAction}
          aria-label={`${actionLabel} ${definition.name}`}
        >
          {actionLabel}
        </Button>
      </CardContent>
    </Card>
  );
}
