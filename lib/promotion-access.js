import { getAdminAuth } from "@/lib/firebase-admin";

export async function requirePromotionSession(request) {
  const bearer = request.headers.get("authorization") || "";
  if (!bearer.startsWith("Bearer ")) throw Object.assign(new Error("Iniciá sesión para guardar"), { status: 401 });
  let user;
  try { user = await getAdminAuth().verifyIdToken(bearer.slice(7), true); }
  catch { throw Object.assign(new Error("Sesión inválida o vencida"), { status: 401 }); }
  return user;
}
