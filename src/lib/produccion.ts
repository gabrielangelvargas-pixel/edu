import "server-only";

import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { getPool } from "@/lib/db";
import { procesos, recorrido, type Proceso } from "@/lib/flujo";
import { toMilligrams } from "@/lib/weights";
import { getWorkshopTimestamp } from "@/lib/workshop-date";

const identificador = z.string().regex(/^[1-9][0-9]{0,19}$/);
const gramaje = z.number().min(0).max(999999999.999)
  .refine((valor) => toMilligrams(valor) / 1000 === valor);
const pesoPositivo = gramaje.refine((valor) => valor > 0);
const procesoValido = z.enum(Object.keys(procesos) as Proceso[]);

export const movimiento = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("crear_lote"), peso: pesoPositivo }),
  z.object({ accion: z.literal("crear_modelo"), nombre: z.string().trim().min(1).max(120), matrizado: z.boolean() }),
  z.object({ accion: z.literal("retirar"), lote: identificador, modelo: identificador, peso: pesoPositivo, clave: z.uuid() }),
  z.object({ accion: z.literal("entrada"), lote: identificador, proceso: procesoValido, operario: identificador, peso: pesoPositivo.optional() }),
  z.object({ accion: z.literal("salida"), lote: identificador, proceso: procesoValido, peso: gramaje, recortes: gramaje, merma: gramaje }),
]);

type Movimiento = z.infer<typeof movimiento>;

type Lote = RowDataPacket & {
  id: string;
  codigo: string;
  codigo_origen: string | null;
  lote_origen_id: string | null;
  requiere_matrizado: 0 | 1 | null;
  gramaje_inicial: string;
  gramaje_disponible: string | null;
  fecha_alta: string;
  nombre_responsable: string;
  modelo: string | null;
};

type Etapa = RowDataPacket & {
  proceso: Proceso;
  fecha_entrada: string;
  fecha_salida: string | null;
  gramaje_entrada: string;
  gramaje_salida: string | null;
  gramaje_recortes: string | null;
  gramaje_merma: string | null;
  operario: string;
};

type Operario = RowDataPacket & { id: string; nombre: string };
type Modelo = RowDataPacket & { id: string; nombre: string; requiere_matrizado: 0 | 1 };

const seleccionarLotes = `
  SELECT CAST(l.id AS CHAR) AS id, l.codigo, CAST(l.lote_origen_id AS CHAR) AS lote_origen_id,
    origen.codigo AS codigo_origen, l.requiere_matrizado, l.gramaje_inicial, l.gramaje_disponible,
    DATE_FORMAT(l.fecha_alta, '%Y-%m-%d %H:%i:%s') AS fecha_alta, u.nombre_visible AS nombre_responsable,
    m.nombre AS modelo
  FROM lotes l
  LEFT JOIN lotes origen ON origen.id = l.lote_origen_id
  JOIN usuarios u ON u.id = l.usuario_alta_id
  LEFT JOIN modelos_cadena m ON m.id = l.modelo_id
`;

export async function consultarProduccion(busqueda: string, codigo: string) {
  const pool = getPool();
  // MariaDB puede asignar intercalaciones distintas a un parámetro y al literal vacío.
  const filtro = busqueda
    ? "LOCATE(CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci, l.codigo) > 0"
    : "l.lote_origen_id IS NULL";
  const [[lotes], [operarios], [modelos], lote] = await Promise.all([
    pool.execute<Lote[]>(`${seleccionarLotes}
      WHERE ${filtro}
      ORDER BY l.id DESC LIMIT 100`, busqueda ? [busqueda] : []),
    pool.query<Operario[]>(`
      SELECT CAST(id AS CHAR) AS id, nombre_visible AS nombre FROM usuarios
      WHERE activo = TRUE AND rol IS NOT NULL ORDER BY nombre_visible
    `),
    pool.query<Modelo[]>(`
      SELECT CAST(id AS CHAR) AS id, nombre, requiere_matrizado FROM modelos_cadena ORDER BY nombre
    `),
    codigo
      ? pool.execute<Lote[]>(`${seleccionarLotes}
          WHERE l.codigo = CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci`, [codigo])
          .then(([filas]) => filas[0])
      : undefined,
  ]);
  if (!lote) return { lotes, operarios, modelos, detalle: null };

  const [[etapas], [sublotes]] = await Promise.all([
    pool.execute<Etapa[]>(`
      SELECT p.proceso, DATE_FORMAT(p.fecha_entrada, '%Y-%m-%d %H:%i:%s') AS fecha_entrada,
        DATE_FORMAT(p.fecha_salida, '%Y-%m-%d %H:%i:%s') AS fecha_salida, p.gramaje_entrada,
        p.gramaje_salida, p.gramaje_recortes, p.gramaje_merma, u.nombre_visible AS operario
      FROM procesos_lote p JOIN usuarios u ON u.id = p.operario_id WHERE p.lote_id = ?
    `, [lote.id]),
    pool.execute<Lote[]>(`${seleccionarLotes} WHERE l.lote_origen_id = ? ORDER BY l.numero_sublote`, [lote.id]),
  ]);
  return { lotes, operarios, modelos, detalle: { lote, etapas, sublotes } };
}

export class ErrorProduccion extends Error {
  constructor(mensaje: string, public estado = 409) {
    super(mensaje);
  }
}

async function enTransaccion<T>(guardar: (conexion: PoolConnection) => Promise<T>) {
  const conexion = await getPool().getConnection();
  try {
    await conexion.beginTransaction();
    const resultado = await guardar(conexion);
    await conexion.commit();
    return resultado;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

export async function guardarMovimiento(datos: Movimiento, usuario: string, puedeCrearModelo: boolean) {
  if (datos.accion === "crear_modelo") {
    if (!puedeCrearModelo) throw new ErrorProduccion("Solo un administrador puede crear modelos.", 403);
    try {
      await getPool().execute("INSERT INTO modelos_cadena (nombre, requiere_matrizado) VALUES (?, ?)", [datos.nombre, datos.matrizado]);
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_ENTRY") throw new ErrorProduccion("Ya existe un modelo con ese nombre.");
      throw error;
    }
    return {};
  }

  return enTransaccion(async (conexion) => {
    if (datos.accion === "crear_lote") {
      const [filas] = await conexion.query<(RowDataPacket & { ultimo_numero: number })[]>(
        "SELECT ultimo_numero FROM secuencia_lotes WHERE id = 1 FOR UPDATE",
      );
      const numero = filas[0].ultimo_numero + 1;
      const codigo = `L-${String(numero).padStart(3, "0")}`;
      await conexion.execute("UPDATE secuencia_lotes SET ultimo_numero = ? WHERE id = 1", [numero]);
      await conexion.execute(`
        INSERT INTO lotes (codigo, gramaje_inicial, fecha_alta, usuario_alta_id) VALUES (?, ?, ?, ?)
      `, [codigo, datos.peso, getWorkshopTimestamp(), usuario]);
      return { codigo };
    }

    // Las operaciones sobre un mismo lote se serializan aquí.
    const [[lote]] = await conexion.execute<Lote[]>("SELECT * FROM lotes WHERE id = ? FOR UPDATE", [datos.lote]);
    if (!lote) throw new ErrorProduccion("No se encontró el lote.", 404);
    if (datos.accion === "retirar") {
      if (lote.lote_origen_id !== null || lote.gramaje_disponible === null) {
        throw new ErrorProduccion("El retiro requiere un lote de alambre con Trefilado/Laminado cerrado.");
      }
      const [[previo]] = await conexion.execute<RowDataPacket[]>(`
        SELECT codigo, CAST(lote_origen_id AS CHAR) AS origen, CAST(modelo_id AS CHAR) AS modelo,
          CAST(usuario_alta_id AS CHAR) AS usuario, gramaje_inicial
        FROM lotes WHERE clave_retiro = ?
      `, [datos.clave]);
      if (previo) {
        if (previo.origen === datos.lote && previo.modelo === datos.modelo
          && previo.usuario === usuario && Number(previo.gramaje_inicial) === datos.peso) {
          return { codigo: String(previo.codigo) };
        }
        throw new ErrorProduccion("El retiro ya se registró con otros datos. Recargá el lote.");
      }

      const saldo = toMilligrams(Number(lote.gramaje_disponible)) - toMilligrams(datos.peso);
      if (saldo < 0) throw new ErrorProduccion("El peso retirado supera el saldo disponible.");
      const [[modelo]] = await conexion.execute<Modelo[]>("SELECT requiere_matrizado FROM modelos_cadena WHERE id = ?", [datos.modelo]);
      if (!modelo) throw new ErrorProduccion("Seleccioná un modelo existente.", 400);

      const [[secuencia]] = await conexion.execute<(RowDataPacket & { numero: number })[]>(`
        SELECT COALESCE(MAX(numero_sublote), 0) + 1 AS numero FROM lotes WHERE lote_origen_id = ?
      `, [datos.lote]);
      const codigo = `${lote.codigo}-${String(secuencia.numero).padStart(2, "0")}`;
      await conexion.execute(`
        INSERT INTO lotes (codigo, lote_origen_id, numero_sublote, modelo_id, requiere_matrizado,
          gramaje_inicial, fecha_alta, usuario_alta_id, clave_retiro)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [codigo, datos.lote, secuencia.numero, datos.modelo, modelo.requiere_matrizado,
        datos.peso, getWorkshopTimestamp(), usuario, datos.clave]);
      await conexion.execute("UPDATE lotes SET gramaje_disponible = ? WHERE id = ?", [saldo / 1000, datos.lote]);
      return { codigo };
    }

    const [etapas] = await conexion.execute<Etapa[]>("SELECT * FROM procesos_lote WHERE lote_id = ?", [datos.lote]);
    const ruta = recorrido(lote.lote_origen_id !== null, Boolean(lote.requiere_matrizado));
    const siguiente = ruta.find((proceso) => !etapas.some((etapa) => etapa.proceso === proceso && etapa.fecha_salida !== null));
    if (siguiente !== datos.proceso) throw new ErrorProduccion("El proceso indicado no es la etapa pendiente del lote.");
    const etapaActual = etapas.find((etapa) => etapa.proceso === siguiente);
    if (datos.accion === "entrada") {
      if (etapaActual) throw new ErrorProduccion("La entrada de esta etapa ya está registrada.");
      const anterior = etapas.find((etapa) => etapa.proceso === ruta[ruta.indexOf(siguiente) - 1]);
      if (anterior && Number(anterior.gramaje_salida) === 0) {
        throw new ErrorProduccion("La etapa anterior cerró sin material para continuar.");
      }
      const [[operario]] = await conexion.execute<RowDataPacket[]>(
        "SELECT id FROM usuarios WHERE id = ? AND activo = TRUE AND rol IS NOT NULL", [datos.operario],
      );
      if (!operario) throw new ErrorProduccion("Seleccioná un operario activo.", 400);
      const peso = siguiente === "trefilado_laminado" ? lote.gramaje_inicial : datos.peso;
      if (peso === undefined) throw new ErrorProduccion("Ingresá el peso medido de entrada.", 400);
      await conexion.execute(`
        INSERT INTO procesos_lote (lote_id, proceso, operario_id, fecha_entrada, gramaje_entrada) VALUES (?, ?, ?, ?, ?)
      `, [datos.lote, siguiente, datos.operario, getWorkshopTimestamp(), peso]);
    } else {
      if (!etapaActual) throw new ErrorProduccion("Registrá primero la entrada del proceso.");
      await conexion.execute(`
        UPDATE procesos_lote SET fecha_salida = ?, gramaje_salida = ?, gramaje_recortes = ?, gramaje_merma = ?
        WHERE lote_id = ? AND proceso = ?
      `, [getWorkshopTimestamp(), datos.peso, datos.recortes, datos.merma, datos.lote, siguiente]);
      if (siguiente === "trefilado_laminado") {
        await conexion.execute("UPDATE lotes SET gramaje_disponible = ? WHERE id = ?", [datos.peso, datos.lote]);
      }
    }
    return { codigo: lote.codigo };
  });
}
