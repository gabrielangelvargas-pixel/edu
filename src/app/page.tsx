import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AppNavigation } from "@/components/app-navigation";
import { FormularioProduccion } from "@/components/formulario-produccion";
import styles from "@/components/produccion.module.css";
import { getCurrentUser } from "@/lib/auth";
import { procesos, recorrido } from "@/lib/flujo";
import { consultarProduccion } from "@/lib/produccion";
import { formatGrams, toMilligrams } from "@/lib/weights";
import { getWorkshopDateLabel } from "@/lib/workshop-date";

export const instant = false;

type Datos = Awaited<ReturnType<typeof consultarProduccion>>;

function parametro(valor: string | string[] | undefined) {
  return typeof valor === "string" ? valor.trim().toUpperCase().slice(0, 40) : "";
}

function Peso({ valor }: { valor: string | number }) {
  return <>{formatGrams(Number(valor))} g</>;
}

function CampoPeso({ nombre = "peso", etiqueta, minimo = 0.001, maximo = 999999999.999, valor }: {
  nombre?: string; etiqueta: string; minimo?: number; maximo?: number; valor?: number;
}) {
  return (
    <label>{etiqueta} (g)
      <input name={nombre} type="number" inputMode="decimal" step="0.001" min={minimo} max={maximo} defaultValue={valor} required />
    </label>
  );
}

function TablaLotes({ lotes, retiros = false }: { lotes: Datos["lotes"]; retiros?: boolean }) {
  if (lotes.length === 0) return <p className={styles.suave}>{retiros ? "Todavía no se retiró alambre de este lote." : "No se encontraron lotes."}</p>;
  return (
    <div className={styles.tabla}>
      <table aria-label={retiros ? "Sublotes retirados" : "Lotes encontrados"}>
        <thead>
          <tr>
            <th scope="col">Código</th><th scope="col">Modelo</th>
            <th scope="col">{retiros ? "Peso retirado" : "Peso inicial"}</th>
            <th scope="col">{retiros ? "Retiró" : "Alambre disponible"}</th>
            <th scope="col">{retiros ? "Fecha de retiro" : "Fecha de alta"}</th>
          </tr>
        </thead>
        <tbody>
          {lotes.map((lote) => (
            <tr key={lote.id}>
              <th scope="row"><Link href={`/?lote=${lote.codigo}`}>{lote.codigo}</Link></th>
              <td>{lote.modelo ?? "—"}</td>
              <td><Peso valor={lote.gramaje_inicial} /></td>
              <td>{retiros ? lote.nombre_responsable : lote.gramaje_disponible === null ? "—" : <Peso valor={lote.gramaje_disponible} />}</td>
              <td>{lote.fecha_alta}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DetalleLote({ detalle, operarios, modelos, operarioActual }: {
  detalle: NonNullable<Datos["detalle"]>; operarios: Datos["operarios"]; modelos: Datos["modelos"]; operarioActual: string;
}) {
  const { lote, etapas, sublotes } = detalle;
  const esSublote = lote.lote_origen_id !== null;
  const saldo = lote.gramaje_disponible === null ? null : Number(lote.gramaje_disponible);
  const ruta = recorrido(esSublote, Boolean(lote.requiere_matrizado));
  const siguiente = ruta.find((proceso) => !etapas.some((etapa) => etapa.proceso === proceso && etapa.fecha_salida !== null));
  const procesoAbierto = etapas.some((etapa) => etapa.fecha_salida === null);
  const sinMaterial = esSublote && etapas.some((etapa) => etapa.gramaje_salida !== null && Number(etapa.gramaje_salida) === 0);
  const estado = procesoAbierto ? "En proceso"
    : !esSublote && saldo === 0 ? "Agotado"
    : !esSublote && saldo !== null ? "Alambre disponible"
    : siguiente && sinMaterial ? "Sin material para continuar"
    : siguiente ? "Pendiente" : "Terminado";

  return (
    <>
      <section className={styles.panel} aria-labelledby="detalle-lote">
        <div className={styles.encabezado}>
          <h2 id="detalle-lote">{esSublote ? "Sublote" : "Lote"} {lote.codigo}</h2>
          <span className={styles.estado}>{estado}</span>
        </div>
        <dl className={styles.datos}>
          <div><dt>{esSublote ? "Peso retirado" : "Peso del lingote"}</dt><dd><Peso valor={lote.gramaje_inicial} /></dd></div>
          <div><dt>{esSublote ? "Fecha de retiro" : "Fecha de alta"}</dt><dd>{lote.fecha_alta}</dd></div>
          {esSublote && <>
            <div><dt>Lote de origen</dt><dd><Link href={`/?lote=${lote.codigo_origen}`}>{lote.codigo_origen}</Link></dd></div>
            <div><dt>Retiró</dt><dd>{lote.nombre_responsable}</dd></div>
            <div><dt>Modelo de cadena</dt><dd>{lote.modelo}</dd></div>
          </>}
          {saldo !== null && <div><dt>Alambre disponible</dt><dd><Peso valor={saldo} /></dd></div>}
        </dl>
      </section>
      <section className={styles.panel} aria-labelledby="procesos-lote">
        <h2 id="procesos-lote">Procesos</h2>
        <ol className={styles.etapas}>
          {(esSublote ? recorrido(true, true) : ruta).map((proceso) => {
            const etapa = etapas.find((registro) => registro.proceso === proceso);
            const anterior = etapas.find((registro) => registro.proceso === ruta[ruta.indexOf(proceso) - 1]);
            const pesoReferencia = Number(anterior?.gramaje_salida ?? lote.gramaje_inicial);
            const diferenciaEntrada = etapa ? toMilligrams(Number(etapa.gramaje_entrada)) - toMilligrams(pesoReferencia) : 0;
            const aplica = ruta.includes(proceso);
            const cerrada = etapa?.fecha_salida != null;
            const diferenciaSalida = cerrada ? (
              toMilligrams(Number(etapa.gramaje_entrada)) - toMilligrams(Number(etapa.gramaje_salida))
              - toMilligrams(Number(etapa.gramaje_recortes)) - toMilligrams(Number(etapa.gramaje_merma))
            ) : 0;
            return (
              <li key={proceso}>
                <div className={styles.fila}>
                  <h3>{procesos[proceso]}</h3>
                  <span className={styles.estado}>{!aplica ? "No aplica" : cerrada ? "Cerrado" : etapa ? "En proceso" : "Pendiente"}</span>
                </div>
                {etapa && <dl className={styles.datos}>
                  <div><dt>Entrada</dt><dd>{etapa.fecha_entrada}</dd></div>
                  <div><dt>Peso de entrada</dt><dd><Peso valor={etapa.gramaje_entrada} /></dd></div>
                  <div><dt>Operario</dt><dd>{etapa.operario}</dd></div>
                  {diferenciaEntrada !== 0 && <div><dt>Diferencia al ingresar</dt><dd><Peso valor={diferenciaEntrada / 1000} /></dd></div>}
                  {cerrada && <>
                    <div><dt>Salida</dt><dd>{etapa.fecha_salida}</dd></div>
                    <div><dt>Peso de salida</dt><dd><Peso valor={Number(etapa.gramaje_salida)} /></dd></div>
                    <div><dt>Recortes</dt><dd><Peso valor={Number(etapa.gramaje_recortes)} /></dd></div>
                    <div><dt>Merma</dt><dd><Peso valor={Number(etapa.gramaje_merma)} /></dd></div>
                    <div><dt>Diferencia sin conciliar</dt><dd><Peso valor={diferenciaSalida / 1000} /></dd></div>
                  </>}
                </dl>}
                {proceso === siguiente && !etapa && !sinMaterial && (
                  <FormularioProduccion key="entrada" accion="entrada" lote={lote.id} proceso={proceso} boton="Registrar entrada">
                    <label>Operario
                      <select name="operario" defaultValue={operarioActual} required>
                        <option value="">Seleccioná un operario</option>
                        {operarios.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
                      </select>
                    </label>
                    {esSublote && <CampoPeso etiqueta="Peso de entrada" valor={pesoReferencia} />}
                  </FormularioProduccion>
                )}
                {proceso === siguiente && etapa && (
                  <FormularioProduccion key="salida" accion="salida" lote={lote.id} proceso={proceso} boton="Registrar salida">
                    <CampoPeso etiqueta="Peso de salida" minimo={0} />
                    <CampoPeso nombre="recortes" etiqueta="Recortes" minimo={0} valor={0} />
                    <CampoPeso nombre="merma" etiqueta="Merma" minimo={0} valor={0} />
                  </FormularioProduccion>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      {!esSublote && saldo !== null && (
        <section className={styles.panel} aria-labelledby="sublotes-lote">
          <h2 id="sublotes-lote">Retiros para Maquinación</h2>
          {saldo > 0 && (modelos.length === 0
            ? <p className={styles.suave}>Un administrador debe cargar un modelo para crear sublotes.</p>
            : <FormularioProduccion accion="retirar" lote={lote.id} clave={randomUUID()} boton="Crear sublote">
                <CampoPeso etiqueta="Peso retirado" maximo={saldo} />
                <label>Modelo de cadena
                  <select name="modelo" defaultValue="" required>
                    <option value="">Seleccioná un modelo</option>
                    {modelos.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
                  </select>
                </label>
              </FormularioProduccion>)}
          <TablaLotes lotes={sublotes} retiros />
        </section>
      )}
    </>
  );
}

export default async function Home({ searchParams }: PageProps<"/">) {
  await connection();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const parametros = await searchParams;
  const busqueda = parametro(parametros.buscar);
  const codigo = parametro(parametros.lote);
  const datos = await consultarProduccion(busqueda, codigo).catch((error: unknown) => {
    console.error("Error al consultar producción:", error);
    return null;
  });
  return (
    <>
      <AppNavigation user={user} current="lots" dateLabel={getWorkshopDateLabel()} databaseConnected={datos !== null} />
      <main className={styles.contenido}>
        {!datos ? <p role="alert">No se pudo consultar producción. Verificá la conexión y la instalación del esquema.</p>
          : codigo ? <>
            <Link href="/">Volver a lotes</Link>
            {datos.detalle
              ? <DetalleLote key={datos.detalle.lote.id} detalle={datos.detalle} operarios={datos.operarios} modelos={datos.modelos} operarioActual={user.id} />
              : <p className={styles.panel}>No se encontró el lote {codigo}.</p>}
          </> : <>
            <section className={styles.panel}>
              <h2>Nuevo lote de lingote</h2>
              <FormularioProduccion accion="crear_lote" boton="Crear lote">
                <CampoPeso etiqueta="Peso del lingote" />
              </FormularioProduccion>
            </section>
            <section className={styles.panel}>
              <h2>{busqueda ? "Resultados de búsqueda" : "Lotes de origen recientes"}</h2>
              <form action="/" className={styles.busqueda}>
                <label>Código de lote o sublote
                  <input name="buscar" defaultValue={busqueda} placeholder="L-001-02" maxLength={40} />
                </label>
                <button type="submit">Buscar</button>
                {busqueda && <Link href="/">Limpiar</Link>}
              </form>
              <TablaLotes lotes={datos.lotes} />
              {datos.lotes.length === 100 && <p className={styles.suave}>Se muestran hasta 100 registros. Refiná la búsqueda por código.</p>}
            </section>
            {user.role === "admin" && <section className={styles.panel}>
              <h2>Modelos de cadena</h2>
              <FormularioProduccion accion="crear_modelo" boton="Crear modelo">
                <label>Nombre del modelo<input name="nombre" maxLength={120} required /></label>
                <label className={styles.casilla}><input name="matrizado" type="checkbox" /> Requiere Matrizado</label>
              </FormularioProduccion>
              {datos.modelos.length > 0 && <div className={styles.tabla}><table aria-label="Modelos de cadena">
                <thead><tr><th scope="col">Modelo</th><th scope="col">Requiere Matrizado</th></tr></thead>
                <tbody>{datos.modelos.map(({ id, nombre, requiere_matrizado }) =>
                  <tr key={id}><td>{nombre}</td><td>{requiere_matrizado ? "Sí" : "No"}</td></tr>)}</tbody>
              </table></div>}
            </section>}
          </>}
      </main>
    </>
  );
}
