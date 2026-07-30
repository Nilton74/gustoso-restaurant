-- ===================================================================
-- RESTAURANTE EL GUSTOSO - Esquema de base de datos (PostgreSQL)
-- ===================================================================
-- Ejecutar con:  psql -U tu_usuario -d elgustoso -f schema.sql

DROP TABLE IF EXISTS pedido_mesas CASCADE;
DROP TABLE IF EXISTS pedido_items CASCADE;
DROP TABLE IF EXISTS pedidos CASCADE;
DROP TABLE IF EXISTS mesas CASCADE;
DROP TABLE IF EXISTS platillos CASCADE;

-- -------------------------------------------------------------
-- Menú
-- -------------------------------------------------------------
CREATE TABLE platillos (
    id           VARCHAR(20)   PRIMARY KEY,
    nombre       VARCHAR(150)  NOT NULL,
    precio       NUMERIC(10,2) NOT NULL CHECK (precio > 0 AND precio < 10000),
    descripcion  TEXT,
    categoria    VARCHAR(30)   NOT NULL CHECK (categoria IN ('ENTRADA','PLATO_FUERTE','BEBIDA','POSTRE')),
    imagen_url   TEXT,
    disponible   BOOLEAN       NOT NULL DEFAULT true
);

-- -------------------------------------------------------------
-- Mesas
-- -------------------------------------------------------------
CREATE TABLE mesas (
    numero     INT PRIMARY KEY,
    capacidad  INT NOT NULL,
    estado     VARCHAR(20) NOT NULL DEFAULT 'LIBRE' CHECK (estado IN ('LIBRE','OCUPADA'))
);

-- -------------------------------------------------------------
-- Pedidos (cabecera)
-- -------------------------------------------------------------
CREATE TABLE pedidos (
    numero_pedido        SERIAL PRIMARY KEY,
    mesa_nombre          VARCHAR(100) NOT NULL,
    tipo_servicio        VARCHAR(20)  NOT NULL CHECK (tipo_servicio IN ('SALON','DELIVERY')),
    estado               VARCHAR(30)  NOT NULL DEFAULT 'EN_COCINA'
                          CHECK (estado IN ('EN_COCINA','EN_PREPARACION','LISTO','SERVIDO','PAGADO','ANULADO')),
    hora_creacion         TIMESTAMPTZ NOT NULL DEFAULT now(),
    hora_envio_cocina     TIMESTAMPTZ,
    hora_inicio_coccion   TIMESTAMPTZ,
    tiempo_estimado_min   INT DEFAULT 0,
    hora_listo            TIMESTAMPTZ,
    hora_servido           TIMESTAMPTZ,
    hora_pago              TIMESTAMPTZ,
    metodo_pago            VARCHAR(30),
    anulado                 BOOLEAN NOT NULL DEFAULT false,
    nota_anulacion          TEXT
);

-- -------------------------------------------------------------
-- Items de cada pedido (snapshot: nombre y precio al momento
-- de crear el pedido, así el historial no cambia si el menú
-- cambia de precio después)
-- -------------------------------------------------------------
CREATE TABLE pedido_items (
    id            SERIAL PRIMARY KEY,
    pedido_id     INT NOT NULL REFERENCES pedidos(numero_pedido) ON DELETE CASCADE,
    platillo_id   VARCHAR(20) NOT NULL,
    nombre        VARCHAR(150) NOT NULL,
    precio        NUMERIC(10,2) NOT NULL,
    cantidad      INT NOT NULL CHECK (cantidad > 0)
);

-- -------------------------------------------------------------
-- Relación pedido <-> mesas (permite unión de varias mesas)
-- -------------------------------------------------------------
CREATE TABLE pedido_mesas (
    pedido_id    INT NOT NULL REFERENCES pedidos(numero_pedido) ON DELETE CASCADE,
    mesa_numero  INT NOT NULL REFERENCES mesas(numero),
    PRIMARY KEY (pedido_id, mesa_numero)
);

CREATE INDEX idx_pedido_items_pedido ON pedido_items(pedido_id);
CREATE INDEX idx_pedido_mesas_pedido ON pedido_mesas(pedido_id);
CREATE INDEX idx_pedidos_estado ON pedidos(estado);

-- -------------------------------------------------------------
-- Datos iniciales
-- -------------------------------------------------------------
INSERT INTO mesas (numero, capacidad) VALUES
    (1,2), (2,2), (3,4), (4,4), (5,4), (6,6), (7,6), (8,6);

INSERT INTO platillos (id, nombre, precio, descripcion, categoria, imagen_url) VALUES
    ('ENT01','Ceviche Clásico',22,'Pescado fresco marinado','ENTRADA','images/ceviche.png'),
    ('ENT02','Tequeños de Queso',12,'6 tequeños crujientes','ENTRADA','images/tequeños.png'),
    ('ENT03','Causa Rellena',15,'Masa de papa y pollo','ENTRADA','images/causa.png'),
    ('PLT01','Lomo Saltado',32,'Salteado con papas','PLATO_FUERTE','images/lomo.png'),
    ('PLT02','Ají de Gallina',25,'Crema de ají y pollo','PLATO_FUERTE','images/aji.png'),
    ('PLT03','Arroz con Pollo',26,'Culantro y especias','PLATO_FUERTE','images/arroz.png'),
    ('PLT04','Fettuccini Huancaína',29,'Salsa huancaína y lomo','PLATO_FUERTE','images/fettuccini.png'),
    ('BEB01','Chicha Morada',12,'Refresco tradicional','BEBIDA','images/chicha.png'),
    ('BEB02','Pisco Sour',18,'Cóctel bandera','BEBIDA','images/pisco.png'),
    ('BEB03','Limonada Imperial',7,'Menta y hierbaluisa','BEBIDA','images/limonada.png'),
    ('PST01','Suspiro a la Limeña',10,'Merengue y leche','POSTRE','images/suspiro.png'),
    ('PST02','Tres Leches Lúcuma',12,'Esponjoso de lúcuma','POSTRE','images/tresleches.png');
