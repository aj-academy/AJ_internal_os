import { NextResponse } from "next/server";
import { requireAdminApiSession } from "@/lib/security";
import type { Profile } from "@/types/profile";
import type { User } from "@supabase/supabase-js";

function isActiveStatus(status: string | null | undefined): boolean {
  if (typeof status !== "string") return true;
  const normalized = status.trim().toLowerCase();
  return !normalized || normalized === "active";
}

/** Admin API guard plus the same active-status check used by requireRole(). */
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
