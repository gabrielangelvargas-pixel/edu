CREATE TABLE usuarios (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre_usuario VARCHAR(80) NOT NULL UNIQUE,
  nombre_visible VARCHAR(120) NOT NULL,
  hash_contrasena VARCHAR(255) NOT NULL,
  rol ENUM('admin','supervisor','operator') NULL DEFAULT NULL,
  activo BOOLEAN NOT NULL DEFAULT FALSE,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_actualizacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sesiones_usuario (
  hash_token CHAR(64) PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  fecha_vencimiento DATETIME NOT NULL,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE,
  INDEX (fecha_vencimiento)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE modelos_cadena (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL UNIQUE,
  requiere_matrizado BOOLEAN NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE secuencia_lotes (
  id TINYINT UNSIGNED PRIMARY KEY,
  ultimo_numero INT UNSIGNED NOT NULL
) ENGINE=InnoDB;

INSERT INTO secuencia_lotes (id, ultimo_numero) VALUES (1, 0);

CREATE TABLE lotes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(40) NOT NULL UNIQUE,
  lote_origen_id BIGINT UNSIGNED NULL,
  numero_sublote INT UNSIGNED NULL,
  modelo_id BIGINT UNSIGNED NULL,
  requiere_matrizado BOOLEAN NULL,
  gramaje_inicial DECIMAL(12,3) NOT NULL,
  gramaje_disponible DECIMAL(12,3) NULL,
  fecha_alta DATETIME NOT NULL,
  usuario_alta_id BIGINT UNSIGNED NOT NULL,
  clave_retiro CHAR(36) NULL UNIQUE,
  UNIQUE (lote_origen_id, numero_sublote),
  FOREIGN KEY (lote_origen_id) REFERENCES lotes(id),
  FOREIGN KEY (modelo_id) REFERENCES modelos_cadena(id),
  FOREIGN KEY (usuario_alta_id) REFERENCES usuarios(id),
  CHECK (gramaje_inicial > 0),
  CHECK (gramaje_disponible >= 0),
  CHECK (
    (lote_origen_id IS NULL AND numero_sublote IS NULL AND modelo_id IS NULL
      AND requiere_matrizado IS NULL AND clave_retiro IS NULL)
    OR
    (lote_origen_id IS NOT NULL AND numero_sublote IS NOT NULL AND modelo_id IS NOT NULL
      AND requiere_matrizado IS NOT NULL AND clave_retiro IS NOT NULL AND gramaje_disponible IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE procesos_lote (
  lote_id BIGINT UNSIGNED NOT NULL,
  proceso ENUM('trefilado_laminado','maquinacion','soldadura','matrizado','corte','armado') NOT NULL,
  operario_id BIGINT UNSIGNED NOT NULL,
  fecha_entrada DATETIME NOT NULL,
  gramaje_entrada DECIMAL(12,3) NOT NULL,
  fecha_salida DATETIME NULL,
  gramaje_salida DECIMAL(12,3) NULL,
  gramaje_recortes DECIMAL(12,3) NULL,
  gramaje_merma DECIMAL(12,3) NULL,
  PRIMARY KEY (lote_id, proceso),
  FOREIGN KEY (lote_id) REFERENCES lotes(id),
  FOREIGN KEY (operario_id) REFERENCES usuarios(id),
  CHECK (gramaje_entrada > 0),
  CHECK (
    (fecha_salida IS NULL AND gramaje_salida IS NULL AND gramaje_recortes IS NULL AND gramaje_merma IS NULL)
    OR
    (fecha_salida IS NOT NULL AND fecha_salida >= fecha_entrada
      AND gramaje_salida IS NOT NULL AND gramaje_salida >= 0
      AND gramaje_recortes IS NOT NULL AND gramaje_recortes >= 0
      AND gramaje_merma IS NOT NULL AND gramaje_merma >= 0)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
