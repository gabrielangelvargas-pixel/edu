# Cadenas Eduardo

Aplicación Next.js y MySQL para registrar la trazabilidad de fabricación de cadenas.

## Preparación

1. Creá una base **vacía** en MySQL 8 con codificación `utf8mb4` e importá [database/schema.sql](database/schema.sql).
2. Copiá `.env.example` a `.env.local` y configurá la conexión y las credenciales iniciales del administrador.
3. Ejecutá `npm ci` y `npm run dev`, y abrí [localhost:3000](http://localhost:3000).

Esta versión reemplaza el esquema de producción anterior. Si tenés la base de desarrollo anterior, creá otra base y apuntá la aplicación a ella. El archivo SQL no borra tablas ni migra registros previos.

En el primer inicio de sesión se crea el administrador. Los operarios pueden registrarse en `/register`. Un administrador debe asignar un rol y activarlos desde **Administración → Usuarios**. Las cuentas activas con rol se pueden seleccionar al registrar una entrada.

En Hostinger usá Node.js 24, configurá las variables de conexión y las credenciales de inicio en el entorno, y ejecutá `npm ci`, `npm run build` y `npm run start`.

## Circuito de producción

- El administrador da de alta cada modelo e indica si requiere Matrizado.
- El operario pesa el lingote, crea el lote y lo identifica con el código asignado, por ejemplo `L-001`.
- En Trefilado/Laminado se abre la etapa, se asigna el operario y se cierra con el peso del alambre, recortes y merma. El peso del alambre pasa a ser el saldo disponible.
- Cada retiro para Maquinación crea un sublote etiquetado, por ejemplo `L-001-01`, y descuenta peso del lote original, incluso si el retiro consume el saldo completo.
- La ruta es Maquinación → Soldadura → Matrizado (según modelo) → Corte → Armado. Cada etapa registra el operario asignado, las fechas y horas de entrada y salida, y los pesos de entrada, salida, recortes y merma.
- La búsqueda por código permite consultar el historial y navegar entre un lote de origen y sus sublotes.

Las fechas se guardan al registrar cada movimiento, con la hora de Buenos Aires. Los pesos admiten tres decimales de gramo. Las diferencias se muestran en el historial para que se puedan revisar.
