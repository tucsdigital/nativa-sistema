import { formatCurrency, escapeHtml, safeText } from "./formatters";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

// Mapeos de AFIP
const CBTE_TIPO_MAP: Record<string, number> = {
  "Factura A": 1,
  "Nota de Débito A": 2,
  "Nota de Crédito A": 3,
  "Factura B": 6,
  "Nota de Débito B": 7,
  "Nota de Crédito B": 8,
  "Factura C": 11,
  "Nota de Débito C": 12,
  "Nota de Crédito C": 13,
};

const DOC_TIPO_MAP: Record<string, number> = {
  CUIT: 80,
  CUIL: 86,
  DNI: 96,
  Pasaporte: 94,
};

export function buildFacturaHtml(factura: any): string {
  const {
    numeroComprobante,
    puntoVenta,
    tipoComprobante,
    fechaEmision,
    cae,
    vencimientoCae,
    condicionVenta = "Contado",
    cliente = {},
    montos = {},
    items = [],
  } = factura;

  // Letra del comprobante
  let letra = "B";
  let codComp = "06";

  if (tipoComprobante?.includes(" A")) {
    letra = "A";
    codComp = tipoComprobante.includes("Crédito") ? "03" : "01";
  } else if (tipoComprobante?.includes(" C")) {
    letra = "C";
    codComp = tipoComprobante.includes("Crédito") ? "13" : "11";
  } else if (tipoComprobante?.includes(" B")) {
    letra = "B";
    codComp = tipoComprobante.includes("Crédito") ? "08" : "06";
  }

  // Identificador de documento del receptor
  const docTipoCodigo = DOC_TIPO_MAP[cliente.tipoDocumento] || 99;
  const docNro = cliente.numeroDocumento ? Number(cliente.numeroDocumento.replace(/\D/g, "")) : 0;
  
  // AFIP QR Data
  const qrDataObj = {
    ver: 1,
    fecha: fechaEmision ? fechaEmision.split("T")[0] : new Date().toISOString().split("T")[0],
    cuit: 30718373480, // Emisor (Nativa: DECOETERNA S.R.L. CUIT del boilerplate) - Aunque en su backend de WSAA es 23441589549, uso el boilerplate de la factura que era 30-71837348-0
    ptoVta: Number(puntoVenta),
    tipoCmp: CBTE_TIPO_MAP[tipoComprobante] || parseInt(codComp, 10),
    nroCmp: Number(numeroComprobante),
    importe: Number(montos.total || 0),
    moneda: "PES",
    ctz: 1,
    tipoDocRec: docTipoCodigo,
    nroDocRec: docNro,
    tipoCodAut: "E",
    codAut: Number(cae)
  };

  const qrDataBase64 = Buffer.from(JSON.stringify(qrDataObj)).toString("base64");
  const qrUrlAfip = `https://www.afip.gob.ar/fe/qr/?p=${qrDataBase64}`;
  const qrSrcUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(qrUrlAfip)}`;

  // Logo base64
  let logoBase64 = "";
  try {
    const logoCandidates = ["/nativa_logo_impresion.jpeg", "/nativa_logo.png"];
    for (const candidate of logoCandidates) {
      const logoFileName = candidate.replace(/^\//, "");
      const logoPath = join(process.cwd(), "public", logoFileName);
      if (!existsSync(logoPath)) continue;
      const logoBuffer = readFileSync(logoPath);
      const mime = logoPath.endsWith(".png") ? "image/png" : "image/jpeg";
      logoBase64 = `data:${mime};base64,${logoBuffer.toString("base64")}`;
      break;
    }
  } catch (error) {}

  // Fecha legible
  let fechaFormat = "";
  if (fechaEmision) {
    const rawFecha = String(fechaEmision).trim();
    const isoMatch = rawFecha.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      fechaFormat = `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    } else {
      const d = new Date(rawFecha);
      fechaFormat = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
    }
  }

  let vtoCaeFormat = "";
  if (vencimientoCae && vencimientoCae.length === 8) {
    vtoCaeFormat = `${vencimientoCae.slice(6, 8)}/${vencimientoCae.slice(4, 6)}/${vencimientoCae.slice(0, 4)}`;
  }

  // Formato tipo de comprobante nombre real
  const nombreComprobante = tipoComprobante ? tipoComprobante.toUpperCase() : `FACTURA ${letra}`;

  const formatCuit = (cuitStr: string) => {
    const str = String(cuitStr).replace(/\D/g, "");
    if (str.length === 11) {
      return `${str.slice(0, 2)}-${str.slice(2, 10)}-${str.slice(10, 11)}`;
    }
    return str || "-";
  };

  const cuitEmisor = "30-71837348-0"; 
  
  const reqIva = letra === "A";

  // HTML items
  const itemsHtml = items.map((item: any) => {
    const grossPrice = Number(item.precio) || 0;
    const grossSubtotal = Number(item.subtotal) || 0;
    const desc = escapeHtml(item.nombre || "");
    const netPrice = reqIva ? grossPrice / 1.21 : grossPrice;
    const netSubtotal = reqIva ? grossSubtotal / 1.21 : grossSubtotal;

    return `
    <tr>
      <td style="text-align: center; border-right: 1px solid #000; padding: 4px; font-size: 9px;">${escapeHtml(item.codigo || "")}</td>
      <td style="text-align: left; border-right: 1px solid #000; padding: 4px; font-size: 9px;">${desc}</td>
      <td style="text-align: right; border-right: 1px solid #000; padding: 4px; font-size: 9px;">${item.cantidad.toLocaleString("es-AR", {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
      <td style="text-align: center; border-right: 1px solid #000; padding: 4px; font-size: 9px;">${escapeHtml(item.unidad || "otras unidades")}</td>
      <td style="text-align: right; border-right: 1px solid #000; padding: 4px; font-size: 9px;">${netPrice.toLocaleString("es-AR", {minimumFractionDigits: 2})}</td>
      <td style="text-align: right; border-right: 1px solid #000; padding: 4px; font-size: 9px;">0,00</td>
      <td style="text-align: right; border-right: 1px solid #000; padding: 4px; font-size: 9px;">${netSubtotal.toLocaleString("es-AR", {minimumFractionDigits: 2})}</td>
      <td style="text-align: center; border-right: 1px solid #000; padding: 4px; font-size: 9px;">${reqIva ? "21%" : "0%"}</td>
      <td style="text-align: right; padding: 4px; font-size: 9px;">${grossSubtotal.toLocaleString("es-AR", {minimumFractionDigits: 2})}</td>
    </tr>
  `;
  }).join("");

  const numFilasExtra = Math.max(0, 15 - items.length);
  const espaciadorHtml = Array.from({length: numFilasExtra}).map(() => `
    <tr>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="border-right: 1px solid #000; padding: 4px;">&nbsp;</td>
      <td style="padding: 4px;">&nbsp;</td>
    </tr>
  `).join("");

  return `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${nombreComprobante} - ${numeroComprobante}</title>
  <style>
    @page { margin: 0; size: A4; }
    @media print {
      body { margin: 0; padding: 0; }
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11px;
      color: #000;
      background: #fff;
      width: 210mm;
      min-height: 297mm;
      padding: 10mm;
      display: flex;
      flex-direction: column;
    }
    .header-table { width: 100%; border: 1px solid #000; border-bottom: none; border-collapse: collapse; position: relative; }
    .header-table td { padding: 10px; vertical-align: top; width: 50%; }
    
    .cabecera-letra {
      position: absolute;
      top: 0;
      left: 50%;
      transform: translateX(-50%);
      text-align: center;
      background: #fff;
    }
    .letra-box {
      border: 1px solid #000;
      border-top: none;
      width: 44px;
      height: 44px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      background: #fff;
    }
    .letra-big { font-size: 28px; font-weight: bold; line-height: 1; }
    .letra-cod { font-size: 8px; font-weight: bold; border-top: 1px solid #000; width: 100%; text-align: center; padding-top: 2px;}

    .emisor-info { line-height: 1.5; }
    .emisor-title { font-size: 18px; font-weight: bold; margin-bottom: 8px; }
    
    .comprobante-info { line-height: 1.5; text-align: left; padding-left: 20px;}
    .comprobante-title { font-size: 22px; font-weight: bold; margin-bottom: 8px; }

    .line-hr { border-top: 1px solid #000; width: 100%; margin: 10px 0; }
    
    .client-box { border: 1px solid #000; padding: 10px; border-radius: 0px; margin-bottom: 15px; }
    .client-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; line-height: 1.4; }
    
    .items-table { width: 100%; border-collapse: collapse; border: 1px solid #000; border-radius: 0px; }
    .items-table th { background: #dedede; border: 1px solid #000; padding: 4px; font-size: 9px; }
    .items-table td { font-size: 9px; }
    
    .totales-box-container { border: 1px solid #000; display: flex; justify-content: space-between; padding: 10px; margin-top: 5px; min-height: 120px;}
    .otros-tributos { font-size: 10px; font-weight: bold; width: 40%; text-align: center;}
    .totales-box { width: 40%; text-align: right; font-size: 11px; line-height: 1.4; }
    .total-line { display: flex; justify-content: flex-end; padding: 1px 0; }
    .total-line span { width: 120px; text-align: right; }
    .total-line .label { font-weight: bold; width: 150px;}
    .total-final { font-size: 13px; font-weight: bold; padding-top: 2px;}

    .footer { margin-top: auto; border: 1px solid #000; padding: 10px; display: flex; justify-content: space-between; align-items: center; }
    .footer-left { display: flex; align-items: center; gap: 15px; }
    .footer-afip { text-align: center; }
    .footer-afip img { width: 120px; }
    .footer-afip p { font-size: 10px; font-weight: bold; font-style: italic; }
    .footer-right { text-align: right; font-weight: bold; font-size: 12px; line-height: 1.5; }
    .qr-img { width: 90px; height: 90px; border: 1px solid #ccc; padding: 2px; }
  </style>
</head>
<body>

  <!-- CABECERA -->
  <table class="header-table">
    <tr>
      <td style="border-right: 1px solid #000;">
        <div class="emisor-info">
          ${logoBase64 ? `<img src="${logoBase64}" width="180" style="margin-bottom: 10px;" />` : `<div class="emisor-title">DECOETERNA S.R.L.</div>`}
          <div><strong>Razón Social:</strong> DECOETERNA S.R.L.</div>
          <div><strong>Domicilio Comercial:</strong> VILLA LYNCH, BUENOS AIRES</div>
          <div><strong>Condición frente al IVA:</strong> IVA Responsable Inscripto</div>
        </div>
      </td>
      <td>
        <div class="comprobante-info">
          <div class="comprobante-title">${nombreComprobante}</div>
          <div><strong>Punto de Venta:</strong> ${String(puntoVenta).padStart(4, "0")} &nbsp;&nbsp;&nbsp; <strong>Comp. Nro:</strong> ${String(numeroComprobante).padStart(8, "0")}</div>
          <div><strong>Fecha de Emisión:</strong> ${fechaFormat}</div>
          <div class="line-hr"></div>
          <div><strong>CUIT:</strong> ${cuitEmisor}</div>
          <div><strong>Ingresos Brutos:</strong> ${cuitEmisor}</div>
          <div><strong>Fecha de Inicio de Actividades:</strong> 01/01/2024</div>
        </div>
      </td>
    </tr>
  </table>

  <div class="cabecera-letra">
    <div class="letra-box">
      <div class="letra-big">${letra}</div>
      <div class="letra-cod">COD. ${codComp}</div>
    </div>
  </div>

  <div style="border-top: 1px solid #000; width: 100%; border-left: 1px solid #000; border-right: 1px solid #000; background: #eee; padding: 4px 10px; font-size: 10px;">
    <strong>Período Facturado Desde:</strong> ${fechaFormat} <strong>Hasta:</strong> ${fechaFormat} &nbsp;&nbsp;&nbsp; <strong>Fecha Vto. para el pago:</strong> ${fechaFormat}
  </div>

  <!-- DATOS DEL CLIENTE -->
  <div class="client-box">
    <div class="client-grid">
      <div><strong>CUIT/DNI:</strong> ${formatCuit(cliente.numeroDocumento) || "-"}</div>
      <div><strong>Apellido y Nombre / Razón Social:</strong> ${escapeHtml(cliente.razonSocial) || "Consumidor Final"}</div>
      <div><strong>Condición frente al IVA:</strong> ${escapeHtml(cliente.condicionIva) || "Consumidor Final"}</div>
      <div><strong>Domicilio:</strong> ${escapeHtml(cliente.domicilio) || "-"}</div>
      <div><strong>Condición de venta:</strong> ${escapeHtml(condicionVenta)}</div>
    </div>
  </div>

  <!-- ITEMS -->
  <table class="items-table">
    <thead>
      <tr>
        <th style="width: 8%;">Código</th>
        <th style="width: 38%; text-align: left;">Producto / Servicio</th>
        <th style="width: 8%; text-align: right;">Cantidad</th>
        <th style="width: 8%; text-align: center;">U. medida</th>
        <th style="width: 10%; text-align: right;">Precio Unit.</th>
        <th style="width: 6%; text-align: right;">% Bonif</th>
        <th style="width: 10%; text-align: right;">Subtotal</th>
        <th style="width: 6%; text-align: center;">Alicuota<br>IVA</th>
        <th style="width: 12%; text-align: right;">Subtotal c/IVA</th>
      </tr>
    </thead>
    <tbody style="min-height: 200px;">
      ${itemsHtml}
      ${espaciadorHtml}
    </tbody>
  </table>

  <!-- TOTALES -->
  <div class="totales-box-container">
    <div class="otros-tributos">
       <span>Importe Otros Tributos: $</span> <span style="margin-left: 20px;">0,00</span>
    </div>
    <div class="totales-box">
      ${letra !== "C" ? `
        <div class="total-line"><span class="label">Importe Neto Gravado: $</span> <span>${(montos.neto || 0).toLocaleString("es-AR", {minimumFractionDigits: 2})}</span></div>
        <div class="total-line"><span class="label">IVA 27%: $</span> <span>0,00</span></div>
        <div class="total-line"><span class="label">IVA 21%: $</span> <span>${(montos.iva || 0).toLocaleString("es-AR", {minimumFractionDigits: 2})}</span></div>
        <div class="total-line"><span class="label">IVA 10.5%: $</span> <span>0,00</span></div>
        <div class="total-line"><span class="label">IVA 5%: $</span> <span>0,00</span></div>
        <div class="total-line"><span class="label">IVA 2.5%: $</span> <span>0,00</span></div>
        <div class="total-line"><span class="label">IVA 0%: $</span> <span>0,00</span></div>
      ` : `
        <div class="total-line"><span class="label">Subtotal: $</span> <span>${(montos.total || 0).toLocaleString("es-AR", {minimumFractionDigits: 2})}</span></div>
      `}
      <div class="total-line"><span class="label">Importe Otros Tributos: $</span> <span>0,00</span></div>
      <div class="total-line total-final">
        <span class="label">Importe Total: $</span> <span>${(montos.total || 0).toLocaleString("es-AR", {minimumFractionDigits: 2})}</span>
      </div>
    </div>
  </div>

  <!-- FOOTER AFIP -->
  <div class="footer">
    <div class="footer-left">
      <img src="${qrSrcUrl}" class="qr-img" alt="QR AFIP" />
      <div class="footer-afip">
        <div style="font-size: 20px; font-weight: bold; letter-spacing: 2px;">ARCA</div>
        <div style="font-size: 5px; font-weight: bold; margin-top: -3px; margin-bottom: 5px; color: #555;">AGENCIA DE RECAUDACION<br>Y CONTROL ADUANERO</div>
        <p>Comprobante Autorizado</p>
        <p style="font-size: 7px; font-weight: normal; margin-top: 4px; font-style: italic;">Esta Agencia no se responsabiliza por los datos ingresados en el detalle de la operación</p>
      </div>
    </div>
    <div class="footer-right">
      <div>CAE N°: <span style="font-weight: normal;">${cae}</span></div>
      <div>Fecha de Vto. de CAE: <span style="font-weight: normal;">${vtoCaeFormat}</span></div>
    </div>
  </div>

</body>
</html>
`;
}
