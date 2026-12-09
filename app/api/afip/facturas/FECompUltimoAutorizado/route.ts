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

// Hace un POST HTTPS usando el módulo nativo de Node (no fetch/axios/undici).
// Esto nos permite controlar los ciphers SSL y evitar el error de 'DH key too small'
// que tienen los servidores de AFIP con Node 18+.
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
      // Forzamos ciphers sin DH para compatibilidad con AFIP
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
    const { token, sign, CbteTipo, PtoVta, cuitRepresentada } = body;

    if (!token || !sign) {
      return NextResponse.json({ success: false, error: "Autenticación requerida" }, { status: 401 });
    }

    if (!PtoVta) {
      return NextResponse.json({ success: false, error: "Punto de venta requerido (PtoVta)." }, { status: 400 });
    }

    if (!CbteTipo) {
      return NextResponse.json({ success: false, error: "Tipo de comprobante requerido (CbteTipo)." }, { status: 400 });
    }

    const resolvedPtoVta = Number(PtoVta);
    if (!Number.isFinite(resolvedPtoVta) || resolvedPtoVta <= 0) {
      return NextResponse.json({ success: false, error: "Punto de venta inválido." }, { status: 400 });
    }
    const resolvedCuit = String(cuitRepresentada || "").replace(/\D/g, "").slice(0, 11) || resolveCuitFromCert();

    const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <soap:Body>
    <FECompUltimoAutorizado xmlns="http://ar.gov.afip.dif.FEV1/">
      <Auth>
        <Token>${token}</Token>
        <Sign>${sign}</Sign>
        <Cuit>${resolvedCuit}</Cuit>
      </Auth>
      <PtoVta>${resolvedPtoVta}</PtoVta>
      <CbteTipo>${Number(CbteTipo)}</CbteTipo>
    </FECompUltimoAutorizado>
  </soap:Body>
</soap:Envelope>`;

    const responseXML = await httpsPost(WSFEV1_HOST, WSFEV1_PATH, soapBody, {
      "Content-Type": "text/xml; charset=utf-8",
      "SOAPAction": "http://ar.gov.afip.dif.FEV1/FECompUltimoAutorizado",
    });

    const parser = new xml2js.Parser({ explicitArray: false, ignoreAttrs: true });
    const result = await parser.parseStringPromise(responseXML);
    const actionRes = result["soap:Envelope"]["soap:Body"]["FECompUltimoAutorizadoResponse"]["FECompUltimoAutorizadoResult"];

    if (actionRes.Errors) {
      const errores = Array.isArray(actionRes.Errors.Err) ? actionRes.Errors.Err : [actionRes.Errors.Err];
      return NextResponse.json({ success: false, error: "Error de AFIP", errors: errores }, { status: 422 });
    }

    return NextResponse.json({
      success: true,
      data: {
        PtoVta: actionRes.PtoVta,
        CbteTipo: actionRes.CbteTipo,
        CbteNro: actionRes.CbteNro,
      },
      message: "FECompUltimoAutorizado OK (https nativo).",
      type: "FECompUltimoAutorizado",
    });

  } catch (error: any) {
    console.error("FECompUltimoAutorizado Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
