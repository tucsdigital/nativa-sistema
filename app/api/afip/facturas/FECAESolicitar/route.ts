import { NextResponse } from "next/server";
import fs from "fs";
import https from "https";
import * as forge from "node-forge";
import path from "path";
import xml2js from "xml2js";

export const runtime = "nodejs";
export const maxDuration = 60;

const WSFEV1_HOST = "servicios1.afip.gov.ar";
const WSFEV1_PATH = "/wsfev1/service.asmx";

function resolveCuitFromCert(): string {
  const certPath = path.join(process.cwd(), "cert", "TucsDigital.crt");
  if (!fs.existsSync(certPath)) {
    throw new Error("No se encontró el certificado en /cert/TucsDigital.crt");
  }
  const certPem = fs.readFileSync(certPath, "utf-8");
  const cert = forge.pki.certificateFromPem(certPem);
  const values = cert.subject.attributes.map((attr: any) => String(attr.value || ""));
  for (const value of values) {
    const match = value.match(/\d{11}/);
    if (match) return match[0];
  }
  throw new Error("No se pudo extraer CUIT representada desde el certificado fiscal.");
}

const CBTE_TIPO_MAP: Record<string, number> = {
  "Factura A": 1, "Factura B": 6, "Factura C": 11,
  "Nota de Crédito A": 3, "Nota de Crédito B": 8, "Nota de Crédito C": 13,
};

const CONDICION_IVA_MAP: Record<string, number> = {
  "Responsable Inscripto": 1, Monotributo: 6, "Consumidor Final": 5, Exento: 4,
};

// POST HTTPS nativo — igual que FECompUltimoAutorizado.
// Bypasea undici/fetch de Next.js para controlar los ciphers SSL y evitar
// el error 'DH key too small' con los servidores de AFIP en Vercel.
function httpsPost(host: string, path: string, body: string, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const options: https.RequestOptions = {
      hostname: host,
      port: 443,
      path,
      method: "POST",
      headers: {
        ...headers,
        "Content-Length": Buffer.byteLength(body),
      },
      ciphers: "DEFAULT:!DH:!kDHE:!kEDH",
      secureOptions: require("crypto").constants.SSL_OP_LEGACY_SERVER_CONNECT,
      rejectUnauthorized: true,
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.setEncoding("utf-8");
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve(data));
    });

    req.on("error", (e) => reject(e));
    req.write(body);
    req.end();
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      token, sign, CbteNro, tipoComprobante, puntoVenta, conceptoGlobal,
      numeroDocumento, condicionIva, impTotal, impNeto, impIVA,
      cbteAsocPtoVta, cbteAsocNumero, cuitRepresentada
    } = body;

    if (!token || !sign) {
      return NextResponse.json({ success: false, error: "Autenticación requerida" }, { status: 401 });
    }

    // --- Resolución de parámetros ---
    if (!puntoVenta) {
      return NextResponse.json({ success: false, error: "Punto de venta requerido (puntoVenta)." }, { status: 400 });
    }

    const numeroCbte = CbteNro !== undefined ? Number(CbteNro) + 1 : 1;
    const cbteTipo = tipoComprobante ? (CBTE_TIPO_MAP[tipoComprobante] ?? 6) : 6;
    const ptoVta = Number(puntoVenta);
    if (!Number.isFinite(ptoVta) || ptoVta <= 0) {
      return NextResponse.json({ success: false, error: "Punto de venta inválido." }, { status: 400 });
    }
    const resolvedCuit = String(cuitRepresentada || "").replace(/\D/g, "").slice(0, 11) || resolveCuitFromCert();
    const concepto = conceptoGlobal
      ? (conceptoGlobal === "Productos" ? 1 : conceptoGlobal === "Servicios" ? 2 : 3)
      : 1;
    const condIvaId = condicionIva ? (CONDICION_IVA_MAP[condicionIva] ?? 5) : 5;

    let finalDocNro = numeroDocumento ? String(numeroDocumento).replace(/\D/g, "") : "0";
    let finalDocTipo = 96;
    if (finalDocNro === "0" || finalDocNro === "") {
      finalDocTipo = 99; finalDocNro = "0";
    } else if (finalDocNro.length === 11) {
      finalDocTipo = 80;
    }
    const esComprobanteClaseA = cbteTipo === 1 || cbteTipo === 3;
    if (esComprobanteClaseA && (finalDocTipo !== 80 || finalDocNro.length !== 11)) {
      return NextResponse.json(
        {
          success: false,
          error: "Para comprobantes clase A el receptor debe informarse como CUIT válido (11 dígitos).",
          code: "INVALID_RECEPTOR_FOR_FACTURA_A",
          details: { cbteTipo, docTipo: finalDocTipo, docNro: finalDocNro },
        },
        { status: 422 }
      );
    }

    const total = impTotal !== undefined ? Number(impTotal) : 121.0;
    const neto  = impNeto  !== undefined ? Number(impNeto)  : Number((total / 1.21).toFixed(2));
    const iva   = impIVA   !== undefined ? Number(impIVA)   : Number((total - neto).toFixed(2));

    const isFacturaC = cbteTipo === 11 || cbteTipo === 13;
    const ivaRedondeado = Number((Number.isFinite(iva) ? iva : 0).toFixed(2));
    const netoRedondeado = Number((Number.isFinite(neto) ? neto : 0).toFixed(2));
    const alicIvaId = ivaRedondeado > 0 ? 5 : 3;
    const cbteFch = new Date().toISOString().slice(0, 10).replace(/-/g, "");

    const ivaXml = isFacturaC ? "" : `
      <Iva>
        <AlicIva>
          <Id>${alicIvaId}</Id>
          <BaseImp>${netoRedondeado}</BaseImp>
          <Importe>${ivaRedondeado}</Importe>
        </AlicIva>
      </Iva>`;

    const asocXml = (cbteAsocPtoVta && cbteAsocNumero) ? `
      <CbtesAsoc>
        <CbteAsoc>
          <Tipo>${cbteTipo === 3 ? 1 : (cbteTipo === 8 ? 6 : cbteTipo)}</Tipo>
          <PtoVta>${cbteAsocPtoVta}</PtoVta>
          <Nro>${cbteAsocNumero}</Nro>
        </CbteAsoc>
      </CbtesAsoc>` : "";

    const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <soap:Body>
    <FECAESolicitar xmlns="http://ar.gov.afip.dif.FEV1/">
      <Auth>
        <Token>${token}</Token>
        <Sign>${sign}</Sign>
        <Cuit>${resolvedCuit}</Cuit>
      </Auth>
      <FeCAEReq>
        <FeCabReq>
          <CantReg>1</CantReg>
          <PtoVta>${ptoVta}</PtoVta>
          <CbteTipo>${cbteTipo}</CbteTipo>
        </FeCabReq>
        <FeDetReq>
          <FECAEDetRequest>
            <Concepto>${concepto}</Concepto>
            <DocTipo>${finalDocTipo}</DocTipo>
            <DocNro>${finalDocNro}</DocNro>
            <CbteDesde>${numeroCbte}</CbteDesde>
            <CbteHasta>${numeroCbte}</CbteHasta>
            <CbteFch>${cbteFch}</CbteFch>
            <ImpTotal>${total}</ImpTotal>
            <ImpTotConc>0</ImpTotConc>
            <ImpNeto>${netoRedondeado}</ImpNeto>
            <ImpOpEx>0</ImpOpEx>
            <ImpIVA>${isFacturaC ? 0 : ivaRedondeado}</ImpIVA>
            <ImpTrib>0</ImpTrib>
            <MonId>PES</MonId>
            <MonCotiz>1</MonCotiz>
            <CondicionIVAReceptorId>${condIvaId}</CondicionIVAReceptorId>
            ${ivaXml}
            ${asocXml}
          </FECAEDetRequest>
        </FeDetReq>
      </FeCAEReq>
    </FECAESolicitar>
  </soap:Body>
</soap:Envelope>`;

    const responseXML = await httpsPost(WSFEV1_HOST, WSFEV1_PATH, soapBody, {
      "Content-Type": "text/xml; charset=utf-8",
      "SOAPAction": "http://ar.gov.afip.dif.FEV1/FECAESolicitar",
    });

    const parser = new xml2js.Parser({ explicitArray: false, ignoreAttrs: true });
    const result = await parser.parseStringPromise(responseXML);
    const actionRes = result["soap:Envelope"]["soap:Body"]["FECAESolicitarResponse"]["FECAESolicitarResult"];

    if (actionRes.Errors) {
      const errores = Array.isArray(actionRes.Errors.Err) ? actionRes.Errors.Err : [actionRes.Errors.Err];
      return NextResponse.json({ success: false, error: "Error de AFIP", errors: errores }, { status: 422 });
    }

    return NextResponse.json({
      success: true,
      data: {
        FECAESolicitarResult: actionRes,  // Mantiene la misma estructura que devolvía soap
      },
      message: "FECAESolicitar OK (https nativo).",
      numeroCbte,
    });

  } catch (error: any) {
    console.error("FECAESolicitar Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
