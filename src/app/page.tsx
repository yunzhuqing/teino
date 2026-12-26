import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { homeFor, SESSION_COOKIE, verifySessionToken } from "@/lib/session";

export default async function RootPage() {
  const session = await verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  redirect(session ? homeFor(session) : "/login");
}
