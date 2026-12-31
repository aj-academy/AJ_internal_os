export type GatewayBrand = "aj";

export type MockLead = {
  id: string;
  brand: GatewayBrand;
  lead_name: string;
  phone: string;
  email: string;
  source: string;
  status: string;
  assigned_to: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
};

export type MockFollowup = {
  id: string;
  lead_id: string;
  follow_up_date: string;
  follow_up_type: string;
  status: string;
  notes: string;
  created_at: string;
};

export type MockTask = {
  id: string;
  title: string;
  description: string;
  assigned_to: string | null;
  lead_id: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  created_at: string;
  updated_at: string;
};

export type MockActivity = {
  id: string;
  lead_id: string;
  channel: "email" | "whatsapp" | "call" | "note";
  direction: "in" | "out" | "internal";
  notes: string;
  created_at: string;
};

export type GatewayLog = {
  id: string;
  correlation_id: string;
  action: string;
  status: "processed" | "duplicate" | "failed" | "skipped" | "disabled";
  safe_error: string | null;
  credential_id: string | null;
  created_at: string;
};

export type GatewayResult = {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
};
