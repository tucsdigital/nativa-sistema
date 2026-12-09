import { NextRequest } from "next/server";
import { buildFacturaHtml } from "@/src/lib/pdf/generate-factura-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, facturaData } = body;

    if (!id || !facturaData) {
      return new Response(
        JSON.stringify({ error: "Falta id o facturaData en el body" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const factura = { id, ...facturaData };
    
    // Generar vista HTML oficial de AFIP
    const html = buildFacturaHtml(factura);

    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
      },
    });
  } catch (error: any) {
    console.error("Error generando factura PDF:", error);
    return new Response(
      JSON.stringify({
        error: "Error generando PDF completo",
        details: error?.message,
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
