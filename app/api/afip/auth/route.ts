import { getAdminDb } from "@/lib/firebase-admin";
import fs from "fs";
import { NextResponse } from "next/server";
import * as forge from "node-forge";
import path from "path";
import xml2js from "xml2js";

// =========================================================
//   PRODUCCIÓN — WSAA
//   URL oficial: https://wsaa.afip.gov.ar/ws/services/LoginCms
// =========================================================
const WSAUTH_URL_PROD = "https://wsaa.afip.gov.ar/ws/services/LoginCms";

// Colección en Firestore donde se guardan los tokens AFIP
const AFIP_TOKENS_COLLECTION = "afip_tokens";

function createTRA(service: string): string {
  const date = new Date();
  const generationTime = new Date(date.getTime() - 10 * 60 * 1000).toISOString();
  const expirationTime = new Date(date.getTime() + 12 * 60 * 60 * 1000).toISOString();
  const uniqueId = Math.floor(date.getTime() / 1000).toString();

  return `<?xml version="1.0" encoding="UTF-8"?>
<loginTicketRequest version="1.0">
  <header>
    <uniqueId>${uniqueId}</uniqueId>
    <generationTime>${generationTime}</generationTime>
    <expirationTime>${expirationTime}</expirationTime>
  </header>
  <service>${service}</service>
</loginTicketRequest>`;
}

/**
 * Firma el TRA usando node-forge (PKCS#7 / CMS SignedData, formato DER en base64).
 * Equivalente a: openssl smime -sign -in TRA.xml -outform DER -signer cert.crt -inkey key.pem -nodetach
 * Funciona en Vercel sin necesidad de OpenSSL instalado en el sistema.
 */
function signTRA(traXml: string, certPem: string, keyPem: string): string {
  const cert = forge.pki.certificateFromPem(certPem);
  const key  = forge.pki.privateKeyFromPem(keyPem);

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(traXml, "utf8");
  p7.addCertificate(cert);
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType,   value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime,   value: new Date().toISOString() },
    ],
  });

  p7.sign();

  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.encode64(der);
}

/**
 * Busca en Firestore (colección afip_tokens) si hay un token válido para el servicio.
 * Devuelve { token, sign } si está vigente, o null si expiró o no existe.
 */
async function getCachedToken(service: string): Promise<{ token: string; sign: string; expiresAt: string } | null> {
  try {
    console.log("get cached token1");
    const db = getAdminDb();
    const docRef = db.collection(AFIP_TOKENS_COLLECTION).doc(service);
    const snap = await docRef.get();

    if (!snap.exists) return null;
    console.log("get cached token2")

    const data = snap.data()!;
    const expiration = new Date(data.expiration);
    expiration.setMinutes(expiration.getMinutes() - 10); // margen de 10 min

    if (new Date() < expiration) {
      return { token: data.token, sign: data.sign, expiresAt: data.expiration };
    }
    console.log("get cached token3")
    return null; // token expirado
  } catch (e) {
    console.warn("[AFIP Auth] No se pudo leer el caché de Firestore:", e);
    return null;
  }
}

/**
 * Guarda (o actualiza) el token en Firestore para el servicio dado.
 */
async function saveCachedToken(service: string, token: string, sign: string, expiration: string): Promise<void> {
  try {
    const db = getAdminDb();
    await db.collection(AFIP_TOKENS_COLLECTION).doc(service).set({
      token,
      sign,
      service,
      expiration,
      updatedAt: new Date().toISOString(),
    });
  } catch (e) {
    console.warn("[AFIP Auth] No se pudo guardar el token en Firestore:", e);
  }
}

export async function POST(request: Request) {
  try {
    let requestedService = "ws_sr_padron_a13";
    try {
      const body = await request.json();
      if (body?.service) {
        requestedService = body.service;
      }
    } catch (e) {
      // Sin JSON: usamos el servicio por defecto
    }

    console.log("en auth")
    // ── 1. Intentar obtener token desde caché en Firestore ───────────────────
    const cached = await getCachedToken(requestedService);
    if (cached) {
      return NextResponse.json({
        success: true,
        cached: true,
        env: "produccion",
        data: {
          token: cached.token,
          sign: cached.sign,
          service: requestedService,
          expiresAt: cached.expiresAt,
          message: `[PROD] Token recuperado de Firestore para [${requestedService}]. Válido hasta ${cached.expiresAt}`,
        },
      });
    }

    // ── 2. Resolver certificado y clave privada SOLO desde archivos /cert ────
    const certDir = path.join(process.cwd(), "cert");
    const certPath = path.join(certDir, "TucsDigital.crt");
    const keyCandidates = [
      path.join(certDir, "TucsPrivateKey"),
      path.join(certDir, "MiClavePrivada.key"),
    ];
    const keyPath = keyCandidates.find((candidate) => fs.existsSync(candidate));

    if (!fs.existsSync(certPath) || !keyPath) {
      return NextResponse.json({
        success: false,
        env: "produccion",
        error: "Falta Certificado o Clave Privada de PRODUCCIÓN",
        details: "Colocá los archivos en /cert/TucsDigital.crt y /cert/TucsPrivateKey (o /cert/MiClavePrivada.key).",
      }, { status: 400 });
    }

    const certPem = fs.readFileSync(certPath, "utf-8");
    const keyPem = fs.readFileSync(keyPath, "utf-8");

    // ── 3. Firmar el TRA con node-forge (sin openssl) ────────────────────────
    const traXml    = createTRA(requestedService);
    const cmsBase64 = signTRA(traXml, certPem, keyPem);

    // ── 4. Llamar al WSAA de AFIP ────────────────────────────────────────────
    const soapRequest = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:login="https://wsaa.afip.gov.ar/ws/services/LoginCms">
  <soapenv:Header/>
  <soapenv:Body>
    <login:loginCms>
      <login:in0>${cmsBase64}</login:in0>
    </login:loginCms>
  </soapenv:Body>
</soapenv:Envelope>`;

    const response = await fetch(WSAUTH_URL_PROD, {
      method: "POST",
      headers: {
        "Content-Type": "text/xml",
        "SOAPAction": "https://wsaa.afip.gov.ar/ws/services/LoginCms",
      },
      body: soapRequest,
    });

    const responseXML = await response.text();
    const parser = new xml2js.Parser({ explicitArray: false });
    const result  = await parser.parseStringPromise(responseXML);

    if (result["soapenv:Envelope"]["soapenv:Body"]["soapenv:Fault"]) {
      const faultStr = result["soapenv:Envelope"]["soapenv:Body"]["soapenv:Fault"]["faultstring"];
      throw new Error(`[PROD] AFIP rechazó la petición WSAA para "${requestedService}": ${faultStr}`);
    }

    const loginCmsReturnText = result["soapenv:Envelope"]["soapenv:Body"]["loginCmsResponse"]["loginCmsReturn"];
    const parsedReturn = await parser.parseStringPromise(loginCmsReturnText);

    const token          = parsedReturn.loginTicketResponse.credentials.token;
    const sign           = parsedReturn.loginTicketResponse.credentials.sign;
    const expirationTime = parsedReturn.loginTicketResponse.header.expirationTime;

    // ── 5. Guardar el nuevo token en Firestore ───────────────────────────────
    await saveCachedToken(requestedService, token, sign, expirationTime);

    return NextResponse.json({
      success: true,
      cached: false,
      env: "produccion",
      data: {
        token,
        sign,
        service: requestedService,
        expiresAt: expirationTime,
        message: `[PROD] Autenticación WSAA para [${requestedService}] exitosa. Token guardado en Firestore. Validez: 12 hs.`,
      },
    });

  } catch (error: any) {
    console.error(`[PROD] Error WSAA Autorización:`, error);
    return NextResponse.json({
      success: false,
      env: "produccion",
      error: "Error en la autenticación WSAA de PRODUCCIÓN",
      details: String(error),
    }, { status: 500 });
  }
}
