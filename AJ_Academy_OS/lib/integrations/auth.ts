import { NextResponse } from "next/server";
import { requireAdminApiSession } from "@/lib/security";
import type { Profile } from "@/types/profile";
import type { User } from "@supabase/supabase-js";

function isActiveStatus(status: string | null | undefined): boolean {
  if (typeof status !== "string") return true;
  const normalized = status.trim().toLowerCase();
  return !normalized || normalized === "active";
}

/** Active admin / super-admin only. Same rule as GURU Knowledge Base APIs. */
export async function requireActiveAdminApi(): Promise<
  | { response: NextResponse; user: null; profile: null }
  | { response: null; user: User; profile: Profile }
> {
  const session = await requireAdminApiSession();
  if (session.response || !session.user || !session.profile) {
    return {
      response: session.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      user: null,
      profile: null,
    };
  }

  if (!isActiveStatus(session.profile.status)) {
    return {
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
      user: null,
      profile: null,
    };
  }

  return { response: null, user: session.user, profile: session.profile };
}

/** Super Admin only. Used for credential configuration, tests, and disconnect. */
export async function requireActiveSuperAdminApi(): Promise<
  | { response: NextResponse; user: null; profile: null }
  | { response: null; user: User; profile: Profile }
> {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user || !session.profile) return session;
  if ((session.profile.role || "").trim().toLowerCase() !== "super_admin") {
    return {
      response: NextResponse.json({ error: "Super Admin access is required to configure credentials." }, { status: 403 }),
      user: null,
      profile: null,
    };
  }
  return session;
}
