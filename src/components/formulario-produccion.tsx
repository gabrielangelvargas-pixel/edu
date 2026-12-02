"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import styles from "./produccion.module.css";

export function FormularioProduccion({ accion, lote, proceso, clave, boton, children }: {
  accion: "crear_lote" | "crear_modelo" | "retirar" | "entrada" | "salida";
  lote?: string;
  proceso?: string;
  clave?: string;
  boton: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const enviando = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState({ error: "", exito: "" });

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando.current) return;
    const formulario = evento.currentTarget;
    const campos = new FormData(formulario);
    const datos = Object.fromEntries(campos);
    const peso = (campo: string) => campos.has(campo) ? Number(campos.get(campo)) : undefined;
    enviando.current = true;
    setOcupado(true);
    setMensaje({ error: "", exito: "" });

    try {
      const respuesta = await fetch("/api/produccion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...datos, accion, lote, proceso, clave, peso: peso("peso"),
          recortes: peso("recortes"), merma: peso("merma"), matrizado: campos.has("matrizado"),
        }),
      });
      const resultado = await respuesta.json();
      if (!respuesta.ok) {
        setMensaje({ error: resultado.error ?? "No se pudo guardar el movimiento.", exito: "" });
        return;
      }
      formulario.reset();
      if (accion === "crear_lote" || accion === "retirar") {
        router.push(`/?lote=${encodeURIComponent(resultado.codigo)}`);
      } else {
        setMensaje({ error: "", exito: "Guardado." });
        router.refresh();
      }
    } catch {
      setMensaje({ error: "No se recibió la confirmación. Revisá el lote antes de volver a guardar.", exito: "" });
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={enviar} className={styles.formulario}>
      <fieldset disabled={ocupado}>
        {children}
        <button type="submit">{ocupado ? "Guardando…" : boton}</button>
      </fieldset>
      {mensaje.error && <p className={styles.error} role="alert">{mensaje.error}</p>}
      {mensaje.exito && <p role="status">{mensaje.exito}</p>}
    </form>
  );
}
