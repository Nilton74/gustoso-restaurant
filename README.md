# Restaurante El Gustoso — Backend con PostgreSQL

Versión migrada de `localStorage` a una arquitectura real de 3 capas:
**Frontend (HTML/JS) → API REST (Express) → PostgreSQL**.

## ¿Qué cambió respecto a la versión anterior?

- Ya no se usa `localStorage`. Toda la información (menú, mesas, pedidos) vive en
  PostgreSQL.
- Toda la lógica de negocio que antes vivía en el navegador (crear pedido, anular,
  cobrar, liberar mesas, etc.) ahora vive en el servidor (`server.js`), dentro de
  transacciones SQL (`BEGIN`/`COMMIT`/`ROLLBACK`), para que dos mozos no puedan
  ocupar la misma mesa dos veces al mismo tiempo, por ejemplo.
- El frontend (`public/index.html`) solo pide datos a la API con `fetch()` y
  dibuja la interfaz. El único dato que sigue viviendo en el navegador es el
  "pedido que el mozo está armando" antes de enviarlo a cocina (tiene sentido:
  todavía no existe en la base de datos).
- Los precios de cada plato se guardan como "foto" (`pedido_items`) al momento
  de crear el pedido, así si luego cambias el precio de un plato en el menú,
  los pedidos históricos no cambian de precio retroactivamente.

## 1. Requisitos

- Node.js 18+
- PostgreSQL 13+ instalado y corriendo

## 2. Crear la base de datos

```bash
# Crea la base de datos (una sola vez)
createdb elgustoso

# Carga las tablas y los datos iniciales (menú y mesas)
psql -U postgres -d elgustoso -f schema.sql
```

Si usas pgAdmin en vez de la terminal, simplemente crea una base llamada
`elgustoso` y ejecuta el contenido de `schema.sql` en su editor de consultas.

## 3. Configurar las credenciales

```bash
cp .env.example .env
```

Edita `.env` con el usuario/contraseña de tu PostgreSQL local.

## 4. Instalar dependencias y arrancar el servidor

```bash
npm install
npm start
```

Verás en la consola:

```
El Gustoso corriendo en http://localhost:3000
```

## 5. Abrir el sistema

Abre `http://localhost:3000` en el navegador (el propio servidor Express sirve
el `index.html` y las imágenes desde la carpeta `public/`, no hace falta abrir
el archivo HTML directamente).

## Estructura del proyecto

```
restaurante-postgres/
├── schema.sql          # Tablas y datos iniciales de PostgreSQL
├── server.js            # Backend Express (toda la lógica de negocio)
├── package.json
├── .env.example
└── public/
    ├── index.html        # Frontend (llama a la API con fetch)
    └── images/           # Fotos de los platillos
```

## Endpoints de la API

| Método | Ruta                          | Qué hace                                   |
|--------|-------------------------------|---------------------------------------------|
| GET    | /api/menu                     | Lista el menú                               |
| POST   | /api/menu                     | Agrega un platillo nuevo                    |
| GET    | /api/mesas                    | Lista las mesas y su estado                 |
| GET    | /api/pedidos                  | Lista todos los pedidos                     |
| POST   | /api/pedidos                  | Crea un pedido (envía a cocina)             |
| PATCH  | /api/pedidos/:id/iniciar      | Inicia la preparación                       |
| PATCH  | /api/pedidos/:id/listo        | Marca como listo                            |
| PATCH  | /api/pedidos/:id/entregar     | Marca como servido                          |
| PATCH  | /api/pedidos/:id/cobrar       | Registra el cobro y libera la(s) mesa(s)    |
| POST   | /api/pedidos/:id/anular       | Anula el pedido y libera la(s) mesa(s)      |
| POST   | /api/pedidos/:id/editar       | Devuelve el pedido al mozo para editarlo    |
| GET    | /api/reportes?mesa=&estado=   | Reporte filtrable (incluye anulados)        |

## Nota importante

Este proyecto se generó y se revisó (sintaxis de JS y SQL) en un entorno sin
PostgreSQL instalado ni acceso a internet, así que **no se pudo probar end-to-end
contra una base de datos real**. La lógica se escribió con cuidado siguiendo
exactamente el comportamiento que tenía la versión con `localStorage` (ya
probada en navegador), pero te recomiendo probar cada flujo (crear pedido,
anular, cobrar, editar) apenas lo levantes en tu máquina, por si aparece algún
detalle de configuración local (versión de PostgreSQL, encoding, etc.) que
haya que ajustar.
