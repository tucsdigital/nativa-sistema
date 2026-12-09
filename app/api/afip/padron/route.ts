import { NextResponse } from "next/server";
import fs from "fs";
import * as forge from "node-forge";
import path from "path";
import xml2js from "xml2js";

const PADRON_A13_URL = "https://aws.afip.gov.ar/sr-padron/webservices/personaServiceA13";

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

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { idPersona, token, sign, cuitRepresentada } = body;

    // 1. SI NO ENVIAN CUIT (idPersona), HACEMOS EL DUMMY PARA TESTEAR SERVIDORES
    if (!idPersona) {
      const soapDummy = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:a13="http://a13.soap.ws.server.puc.sr/">
        <soapenv:Header/>
        <soapenv:Body><a13:dummy/></soapenv:Body>
      </soapenv:Envelope>`;

      const response = await fetch(PADRON_A13_URL, {
        method: "POST",
        headers: { "Content-Type": "text/xml" },
        body: soapDummy,
      });

      const responseXML = await response.text();
      const parser = new xml2js.Parser({ explicitArray: false });
      const result = await parser.parseStringPromise(responseXML);

      const envelope = result["soap:Envelope"] || result["S:Envelope"] || result["env:Envelope"];
      const resBody = envelope["soap:Body"] || envelope["S:Body"] || envelope["env:Body"];
      const returnData = resBody["ns2:dummyResponse"]["return"];

      return NextResponse.json({
        success: true,
        afipStatus: returnData,
        message: "¡Dummy exitoso! Los servidores del Padrón A13 están en línea.",
        type: "dummy"
      });
    }

    // 2. SI ENVIAN idPersona, HACEMOS getPersona

    // Token y sign vienen directamente del cliente (obtenidos desde /api/afip/auth)
    if (!token || !sign) {
      return NextResponse.json({
        success: false,
        error: "Autorización Requerida",
        details: "No se recibieron token y sign. Asegurate de llamar a /api/afip/auth primero."
      }, { status: 401 });
    }

    const resolvedCuitRepresentada = String(cuitRepresentada || "").replace(/\D/g, "").slice(0, 11) || resolveCuitFromCert();

    // Armamos el XML basándonos en el manual que subiste, reemplazando con las variables reales
    const soapGetPersona = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:a13="http://a13.soap.ws.server.puc.sr/">
   <soapenv:Header/>
   <soapenv:Body>
      <a13:getPersona>
         <token>${token}</token>
         <sign>${sign}</sign>
         <cuitRepresentada>${resolvedCuitRepresentada}</cuitRepresentada>
         <idPersona>${idPersona}</idPersona>
      </a13:getPersona>
   </soapenv:Body>
</soapenv:Envelope>`;

    // Petición POST al servicio
    const response = await fetch(PADRON_A13_URL, {
      method: "POST",
      headers: { "Content-Type": "text/xml" },
      body: soapGetPersona,
    });

    const responseXML = await response.text();
    const parser = new xml2js.Parser({ explicitArray: false });
    const result = await parser.parseStringPromise(responseXML);

    const envelope = result["soap:Envelope"] || result["S:Envelope"] || result["env:Envelope"];
    const resBody = envelope["soap:Body"] || envelope["S:Body"] || envelope["env:Body"];
    
    // Si AFIP tiró un error a nivel SOAP
    if (resBody["soapenv:Fault"] || resBody["S:Fault"] || resBody["soap:Fault"]) {
        const fault = resBody["soapenv:Fault"] || resBody["S:Fault"] || resBody["soap:Fault"];
        throw new Error(fault.faultstring || "Error desconocido de AFIP");
    }

    const getPersonaResponse = resBody["ns2:getPersonaResponse"] || resBody["a13:getPersonaResponse"];
    
    if (!getPersonaResponse || !getPersonaResponse["personaReturn"]) {
        throw new Error("Estructura XML de AFIP devuelta inesperada: " + JSON.stringify(result));
    }

    const returnData = getPersonaResponse["personaReturn"];

    return NextResponse.json({
      success: true,
      data: returnData,
      message: `¡Padrón A13 Respondió con éxito para el CUIT ${idPersona}!`,
      type: "getPersona"
    });

  } catch (error: any) {
    console.error("PADRON A13 Error:", error);
    return NextResponse.json({ success: false, error: "Error consultando al Padrón A13", details: String(error) }, { status: 500 });
  }
}
