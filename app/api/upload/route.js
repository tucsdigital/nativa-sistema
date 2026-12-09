import { NextResponse } from 'next/server';
import { checkR2Connection, getR2ConfigStatus, uploadFileToR2 } from '@/lib/r2-storage';

export async function GET(request) {
  const isDev = process.env.NODE_ENV !== 'production';
  const { searchParams } = new URL(request.url);
  const includeConnectionTest = searchParams.get('test') === '1';
  const config = getR2ConfigStatus();

  if (!config.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Configuracion R2 incompleta',
        config,
      },
      { status: 500 }
    );
  }

  if (!includeConnectionTest) {
    return NextResponse.json({
      ok: true,
      message: 'Configuracion R2 presente',
      config,
      tip: "Agrega '?test=1' para probar conexion real al bucket",
    });
  }

  try {
    const connection = await checkR2Connection();
    return NextResponse.json({
      ok: true,
      message: 'Conexion R2 OK',
      config,
      connection,
    });
  } catch (error) {
    const detail = isDev
      ? {
          message: error?.message || null,
          name: error?.name || null,
          code: error?.code || error?.Code || null,
        }
      : undefined;

    return NextResponse.json(
      {
        ok: false,
        error: 'Fallo al conectar con R2',
        config,
        ...(detail ? { detail } : {}),
      },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const formData = await request.formData();
    const file = formData.get('file');
    
    if (!file) {
      return NextResponse.json(
        { error: 'No se proporcionó ningún archivo' },
        { status: 400 }
      );
    }

    // Validar tipo de archivo
    if (!file.type.startsWith('image/')) {
      return NextResponse.json(
        { error: 'Solo se permiten archivos de imagen' },
        { status: 400 }
      );
    }

    // Validar tamaño (máximo 10MB)
    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'El archivo es demasiado grande. Máximo 10MB' },
        { status: 400 }
      );
    }

    // Generar nombre único para el archivo
    const timestamp = Date.now();
    const randomString = Math.random().toString(36).substring(2, 15);
    const safeName = String(file.name || 'imagen').replace(/[^\w.\-]+/g, '_');
    const fileName = `productos/${timestamp}-${randomString}-${safeName}`;

    // Subir a Cloudflare R2
    const uploaded = await uploadFileToR2({
      key: fileName,
      file,
      contentType: file.type,
      cacheControl: 'public, max-age=31536000, immutable',
    });

    return NextResponse.json({
      url: uploaded.url,
      fileName: fileName,
      size: file.size,
      type: file.type
    });

  } catch (error) {
    console.error('Error al subir archivo:', error);
    const isDev = process.env.NODE_ENV !== 'production';
    const detail = isDev
      ? {
          message: error?.message || null,
          name: error?.name || null,
          code: error?.code || error?.Code || null,
        }
      : undefined;

    return NextResponse.json(
      { error: 'Error interno del servidor', ...(detail ? { detail } : {}) },
      { status: 500 }
    );
  }
}
