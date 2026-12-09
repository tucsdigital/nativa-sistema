import { NextRequest } from "next/server";
import { db } from "@/lib/firebase";
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import {
  mapVentaToRemito,
  mapPresupuestoToRemito,
} from "@/src/lib/pdf/mappers";
import { generateRemitoPDFBuffer } from "@/src/lib/pdf/generate-remito-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function enrichItemsWithDetalle(data: any) {
  const items: any[] = Array.isArray(data?.productos)
    ? data.productos
    : Array.isArray(data?.items)
      ? data.items
      : [];
  const ids = Array.from(
    new Set(items.map((it) => it?.id).filter(Boolean))
  );
  if (!ids.length) return data;

  // Firestore 'in' admite chunks (conservador: 10)
  const productTextById = new Map<string, { detalle?: string; nota?: string }>();
  const chunkSize = 10;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const qRef = query(
      collection(db, "productos"),
      where(documentId(), "in", chunk)
    );
    const snap = await getDocs(qRef);
    snap.docs.forEach((d) => {
      const producto = d.data() as any;
      const detalle = typeof producto?.detalle === "string" && producto.detalle.trim()
        ? producto.detalle.trim()
        : undefined;
      const nota = typeof producto?.nota === "string" && producto.nota.trim()
        ? producto.nota.trim()
        : undefined;
      if (detalle || nota) productTextById.set(d.id, { detalle, nota });
    });
  }

  if (!productTextById.size) return data;

  const patch = (arr: any[]) =>
    arr.map((it) => {
      if (!it || typeof it !== "object") return it;
      const productText = it.id ? productTextById.get(it.id) : undefined;
      if (!it.nombre || !productText) return it;
      return {
        ...it,
        ...(!it.detalle && productText.detalle ? { detalle: productText.detalle } : {}),
        ...(!it.nota && productText.nota ? { nota: productText.nota } : {}),
      };
    });

  return {
    ...data,
    productos: Array.isArray(data?.productos) ? patch(data.productos) : data.productos,
    items: Array.isArray(data?.items) ? patch(data.items) : data.items,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { type, id, empleado } = body as {
      type: "venta" | "presupuesto";
      id: string;
      empleado?: boolean;
    };

    if (!type || !id) {
      return new Response(
        JSON.stringify({ error: "type e id son requeridos" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    const collectionName = type === "venta" ? "ventas" : "presupuestos";
    const docRef = doc(db, collectionName, id);
    const snap = await getDoc(docRef);

    if (!snap.exists()) {
      return new Response(
        JSON.stringify({ error: "Documento no encontrado" }),
        {
          status: 404,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    const raw = { id: snap.id, ...snap.data() };
    const data = await enrichItemsWithDetalle(raw);
    const remito =
      type === "venta"
        ? mapVentaToRemito(data)
        : mapPresupuestoToRemito(data);

    // Generar PDF
    const buffer = await generateRemitoPDFBuffer(remito, empleado || false);

    const suffix = empleado ? "-empleado" : "";
    // Eliminar prefijo "REMITO-" o "remito-" si existe
    const numeroSinPrefijo = remito.numero.replace(/^(REMITO-|remito-)/i, "");
    const filename = `${numeroSinPrefijo}${suffix}.pdf`;

    return new Response(buffer as any, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (error: any) {
    console.error("Error generando remito PDF:", error);
    return new Response(
      JSON.stringify({
        error: "Error generando PDF",
        details: error?.message,
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}
