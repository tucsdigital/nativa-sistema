import { NextResponse } from "next/server";
import { requirePromotionSession } from "@/lib/promotion-access";
import { uploadFileToR2 } from "@/lib/r2-storage";
import { inspectPromotionLogo, MAX_LOGO_BYTES } from "@/lib/promotion-logo";

export const runtime = "nodejs";

export async function POST(request) {
  try {
    await requirePromotionSession(request);
    if (Number(request.headers.get("content-length")) > MAX_LOGO_BYTES + 65536) return NextResponse.json({ error: "El logo debe pesar como máximo 2 MB." }, { status: 413 });
    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function" || !["image/png", "image/webp"].includes(file.type)) {
      return NextResponse.json({ error: "Elegí un logo PNG o WebP. No se admiten SVG subidos." }, { status: 400 });
    }
    if (file.size > MAX_LOGO_BYTES) return NextResponse.json({ error: "El logo debe pesar como máximo 2 MB." }, { status: 413 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const { width, height, extension } = inspectPromotionLogo(bytes, file.type);
    const key = `promociones/logos/${crypto.randomUUID()}.${extension}`;
    const uploaded = await uploadFileToR2({ key, file, contentType: file.type, cacheControl: "public, max-age=31536000, immutable" });
    return NextResponse.json({ url: uploaded.url, width, height });
  } catch (error) {
    if (!error.status) console.error("No se pudo subir el logo de promoción", error);
    return NextResponse.json({ error: error.status ? error.message : "No se pudo subir el logo. Revisá el almacenamiento R2 del sistema." }, { status: error.status || 500 });
  }
}
