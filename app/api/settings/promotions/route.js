import { NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { requirePromotionSession } from "@/lib/promotion-access";
import { normalizePromotion, validatePromotion, isPromotionProduct } from "@/lib/promotions";

export const dynamic = "force-dynamic";

// Public, allowlisted presentation data only. No write access through this endpoint.
export async function GET() {
  try {
    const snapshot = await getDoc(doc(db, "settings", "cyberMonday"));
    return NextResponse.json({ campaign: normalizePromotion(snapshot.data()), serverNow: Date.now() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("No se pudo leer la promoción", error);
    return NextResponse.json({ error: "No se pudo cargar la promoción" }, { status: 503 });
  }
}

export async function PUT(request) {
  let user;
  try {
    user = await requirePromotionSession(request);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 500 });
  }
  let body;
  try {
    const text = await request.text();
    if (text.length > 16000) return NextResponse.json({ error: "La configuración es demasiado grande" }, { status: 413 });
    body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
  } catch {
    return NextResponse.json({ error: "Configuración inválida" }, { status: 400 });
  }
  try {
    const campaign = normalizePromotion(body);
    const error = validatePromotion(campaign);
    if (error) return NextResponse.json({ error }, { status: 400 });
    if (campaign.enabled && campaign.selectionMode === "manual" && campaign.productIds.length) {
      const snapshots = await getAdminDb().getAll(...campaign.productIds.map((id) => getAdminDb().collection("productos").doc(id)));
      if (snapshots.some((p) => !p.exists || !isPromotionProduct(campaign, p.data()))) {
        return NextResponse.json({ error: "Los productos deben estar activos y corresponder al tipo de promoción seleccionado." }, { status: 400 });
      }
    }
    await getAdminDb().collection("settings").doc("cyberMonday").set({ ...campaign, updatedAt: new Date().toISOString(), updatedBy: user.uid });
    return NextResponse.json({ campaign });
  } catch (error) {
    console.error("No se pudo guardar la promoción", error);
    return NextResponse.json({ error: "No se pudo guardar. Revisá la configuración y volvé a intentar." }, { status: 500 });
  }
}
