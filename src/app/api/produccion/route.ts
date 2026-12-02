import { getCurrentUser } from "@/lib/auth";
import { ErrorProduccion, guardarMovimiento, movimiento } from "@/lib/produccion";

export async function POST(request: Request) {
  try {
    const usuario = await getCurrentUser();
    if (!usuario) return Response.json({ error: "No autorizado." }, { status: 401 });
    const datos = movimiento.safeParse(await request.json().catch(() => null));
    if (!datos.success) return Response.json({ error: "Revisá los datos. Los pesos admiten hasta tres decimales." }, { status: 400 });
    const resultado = await guardarMovimiento(datos.data, usuario.id, usuario.role === "admin");
    return Response.json(resultado);
  } catch (error) {
    if (error instanceof ErrorProduccion) return Response.json({ error: error.message }, { status: error.estado });
    console.error("Error al guardar producción:", error);
    return Response.json({ error: "No se pudo guardar el movimiento. Intentá nuevamente." }, { status: 500 });
  }
}
