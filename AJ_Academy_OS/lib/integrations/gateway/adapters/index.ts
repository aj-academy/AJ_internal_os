import { getGatewayConfig } from "../config";
import { createLiveAdapter } from "./liveAdapter";
import { createMockAdapter } from "./mockAdapter";
import type { LiveCrmDb } from "./liveDb";
import type { CrmAdapter } from "./types";

let liveDbOverride: LiveCrmDb | null = null;

export function setLiveDbOverrideForTests(db: LiveCrmDb | null) {
  liveDbOverride = db;
}

export function getCrmAdapter(): CrmAdapter {
  const config = getGatewayConfig();
  if (config.mode === "live") {
    return liveDbOverride ? createLiveAdapter(liveDbOverride) : createLiveAdapter();
  }
  return createMockAdapter();
}
