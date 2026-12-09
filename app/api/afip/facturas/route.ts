import { NextResponse } from "next/server";
import * as soap from "soap";

const WSFEV1_WSDL = "https://wswhomo.afip.gov.ar/wsfev1/service.asmx?WSDL";

// POST /api/afip/facturas → FEDummy (test de conectividad, sin token)
export async function POST(request: Request) {
  try {
    const client = await soap.createClientAsync(WSFEV1_WSDL);
    const [dummyResult] = await client.FEDummyAsync({});

    return NextResponse.json({
      success: true,
      afipStatus: dummyResult.FEDummyResult,
      message: "¡Ping WSFE exitoso! Los servidores de facturación están en línea.",
      type: "dummy"
    });

  } catch (error: any) {
    console.error("WSFE Dummy Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
