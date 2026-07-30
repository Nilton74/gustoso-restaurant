// ===================================================================
// RESTAURANTE EL GUSTOSO - Backend (Express + PostgreSQL)
// ===================================================================
require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const pool = new Pool({
    connectionString: process.env.DATABASE_URL || undefined,
    host: process.env.PGHOST || 'localhost',
    port: process.env.PGPORT || 5432,
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || 'postgres',
    database: process.env.PGDATABASE || 'elgustoso',
});

// -------------------------------------------------------------
// Helpers
// -------------------------------------------------------------

// Arma un pedido "completo" (cabecera + items + mesas) a partir de su ID
async function obtenerPedidoCompleto(client, numeroPedido) {
    const { rows: pedRows } = await client.query(
        'SELECT * FROM pedidos WHERE numero_pedido = $1', [numeroPedido]
    );
    if (pedRows.length === 0) return null;
    const pedido = pedRows[0];

    const { rows: items } = await client.query(
        'SELECT platillo_id, nombre, precio, cantidad FROM pedido_items WHERE pedido_id = $1',
        [numeroPedido]
    );
    const { rows: mesas } = await client.query(
        `SELECT m.numero, m.capacidad FROM pedido_mesas pm
         JOIN mesas m ON m.numero = pm.mesa_numero
         WHERE pm.pedido_id = $1 ORDER BY m.numero`,
        [numeroPedido]
    );

    return mapearPedido(pedido, items, mesas);
}

// Convierte filas de la BD al formato que espera el frontend
function mapearPedido(p, items, mesas) {
    const subtotal = items.reduce((s, it) => s + Number(it.precio) * it.cantidad, 0);
    const igv = subtotal * 0.18;
    return {
        numeroPedido: p.numero_pedido,
        mesaNombre: p.mesa_nombre,
        tipoServicio: p.tipo_servicio,
        estado: p.estado,
        horaCreacion: p.hora_creacion,
        horaEnvioCocina: p.hora_envio_cocina,
        horaInicioCoccion: p.hora_inicio_coccion,
        tiempoEstimadoMin: p.tiempo_estimado_min,
        horaListo: p.hora_listo,
        horaServido: p.hora_servido,
        horaPago: p.hora_pago,
        metodoPago: p.metodo_pago,
        anulado: p.anulado,
        notaAnulacion: p.nota_anulacion,
        items: items.map(it => ({
            platilloId: it.platillo_id, nombre: it.nombre,
            precio: Number(it.precio), cantidad: it.cantidad
        })),
        mesasArray: mesas.map(m => ({ numero: m.numero, capacidad: m.capacidad })),
        subtotal, igv, total: subtotal + igv
    };
}

async function todosPedidosCompletos(client) {
    const { rows: pedidos } = await client.query('SELECT * FROM pedidos ORDER BY numero_pedido');
    const resultado = [];
    for (const p of pedidos) {
        const { rows: items } = await client.query(
            'SELECT platillo_id, nombre, precio, cantidad FROM pedido_items WHERE pedido_id = $1',
            [p.numero_pedido]
        );
        const { rows: mesas } = await client.query(
            `SELECT m.numero, m.capacidad FROM pedido_mesas pm
             JOIN mesas m ON m.numero = pm.mesa_numero
             WHERE pm.pedido_id = $1 ORDER BY m.numero`,
            [p.numero_pedido]
        );
        resultado.push(mapearPedido(p, items, mesas));
    }
    return resultado;
}

// -------------------------------------------------------------
// MENÚ
// -------------------------------------------------------------

app.get('/api/menu', async (req, res) => {
    try {
        const { rows } = await pool.query('SELECT * FROM platillos ORDER BY categoria, nombre');
        res.json(rows.map(r => ({
            id: r.id, nombre: r.nombre, precio: Number(r.precio), descripcion: r.descripcion,
            categoria: r.categoria, imagenUrl: r.imagen_url, disponible: r.disponible
        })));
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Error al obtener el menú.' });
    }
});

app.post('/api/menu', async (req, res) => {
    const { id, nombre, precio, descripcion, categoria, imagenUrl } = req.body;
    try {
        if (!nombre || !nombre.trim()) throw new Error('El nombre es obligatorio.');
        const precioNum = parseFloat(precio);
        if (isNaN(precioNum) || precioNum <= 0 || precioNum >= 10000) {
            throw new Error('Precio inválido (debe ser >0 y <10000).');
        }
        const idFinal = (id && id.trim()) || ('NUE' + Date.now());
        const { rows } = await pool.query(
            `INSERT INTO platillos (id, nombre, precio, descripcion, categoria, imagen_url)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
            [idFinal, nombre.trim(), precioNum, descripcion || 'Delicia especial', categoria,
             imagenUrl || 'https://placehold.co/80x80?text=🍽️']
        );
        res.status(201).json(rows[0]);
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

// -------------------------------------------------------------
// MESAS
// -------------------------------------------------------------

app.get('/api/mesas', async (req, res) => {
    try {
        const { rows } = await pool.query('SELECT * FROM mesas ORDER BY numero');
        res.json(rows);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Error al obtener las mesas.' });
    }
});

// -------------------------------------------------------------
// PEDIDOS
// -------------------------------------------------------------

app.get('/api/pedidos', async (req, res) => {
    const client = await pool.connect();
    try {
        const pedidos = await todosPedidosCompletos(client);
        res.json(pedidos);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Error al obtener los pedidos.' });
    } finally {
        client.release();
    }
});

// Crear pedido (enviar a cocina)
app.post('/api/pedidos', async (req, res) => {
    const { items, mesas, isDelivery } = req.body;
    // items: [{ platilloId, cantidad }]
    // mesas: [numero, numero, ...] (null/[] si es delivery)

    if (!items || items.length === 0) {
        return res.status(400).json({ error: 'No hay platillos en el pedido.' });
    }
    if (!isDelivery && (!mesas || mesas.length === 0)) {
        return res.status(400).json({ error: 'Selecciona al menos una mesa libre o activa Delivery.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        let mesaNombre = 'Delivery';
        if (!isDelivery) {
            // Verificar que las mesas sigan libres (evita condiciones de carrera)
            const { rows: mesasDb } = await client.query(
                'SELECT numero, estado FROM mesas WHERE numero = ANY($1) FOR UPDATE',
                [mesas]
            );
            const ocupada = mesasDb.find(m => m.estado !== 'LIBRE');
            if (ocupada || mesasDb.length !== mesas.length) {
                throw new Error('Una de las mesas seleccionadas ya no está libre.');
            }
            mesaNombre = `Mesas ${mesas.slice().sort((a, b) => a - b).join('+')}`;
        }

        // Obtener snapshot de precios reales del menú (nunca confiar en el precio que mande el cliente)
        const platilloIds = items.map(it => it.platilloId);
        const { rows: platillosDb } = await client.query(
            'SELECT id, nombre, precio FROM platillos WHERE id = ANY($1)',
            [platilloIds]
        );
        if (platillosDb.length !== new Set(platilloIds).size) {
            throw new Error('Uno o más platillos ya no existen en el menú.');
        }

        const { rows: pedRows } = await client.query(
            `INSERT INTO pedidos (mesa_nombre, tipo_servicio, estado, hora_envio_cocina)
             VALUES ($1, $2, 'EN_COCINA', now()) RETURNING numero_pedido`,
            [mesaNombre, isDelivery ? 'DELIVERY' : 'SALON']
        );
        const numeroPedido = pedRows[0].numero_pedido;

        for (const it of items) {
            const plat = platillosDb.find(p => p.id === it.platilloId);
            await client.query(
                `INSERT INTO pedido_items (pedido_id, platillo_id, nombre, precio, cantidad)
                 VALUES ($1,$2,$3,$4,$5)`,
                [numeroPedido, plat.id, plat.nombre, plat.precio, it.cantidad]
            );
        }

        if (!isDelivery) {
            for (const numMesa of mesas) {
                await client.query(
                    'INSERT INTO pedido_mesas (pedido_id, mesa_numero) VALUES ($1,$2)',
                    [numeroPedido, numMesa]
                );
            }
            await client.query(
                "UPDATE mesas SET estado = 'OCUPADA' WHERE numero = ANY($1)", [mesas]
            );
        }

        await client.query('COMMIT');
        const pedidoCompleto = await obtenerPedidoCompleto(client, numeroPedido);
        res.status(201).json(pedidoCompleto);
    } catch (e) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: e.message });
    } finally {
        client.release();
    }
});

// Iniciar preparación
app.patch('/api/pedidos/:id/iniciar', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    let minutos = parseInt(req.body.minutos, 10);
    if (!minutos || isNaN(minutos) || minutos < 1) minutos = 5;
    try {
        const { rows } = await pool.query(
            `UPDATE pedidos SET estado = 'EN_PREPARACION', hora_inicio_coccion = now(), tiempo_estimado_min = $2
             WHERE numero_pedido = $1 AND estado = 'EN_COCINA' AND anulado = false RETURNING numero_pedido`,
            [id, minutos]
        );
        if (rows.length === 0) return res.status(409).json({ error: 'El pedido no está disponible para iniciar preparación.' });
        res.json({ ok: true });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Error al iniciar preparación.' });
    }
});

// Marcar listo
app.patch('/api/pedidos/:id/listo', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
        const { rows } = await pool.query(
            `UPDATE pedidos SET estado = 'LISTO', hora_listo = now()
             WHERE numero_pedido = $1 AND estado IN ('EN_COCINA','EN_PREPARACION') AND anulado = false
             RETURNING numero_pedido`,
            [id]
        );
        if (rows.length === 0) return res.status(409).json({ error: 'El pedido no está disponible para marcar como listo.' });
        res.json({ ok: true });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Error al marcar como listo.' });
    }
});

// Entregar a mesa
app.patch('/api/pedidos/:id/entregar', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
        const { rows } = await pool.query(
            `UPDATE pedidos SET estado = 'SERVIDO', hora_servido = now()
             WHERE numero_pedido = $1 AND estado = 'LISTO' AND anulado = false RETURNING numero_pedido`,
            [id]
        );
        if (rows.length === 0) return res.status(409).json({ error: 'El pedido no está disponible para entregar.' });
        res.json({ ok: true });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Error al entregar el pedido.' });
    }
});

// Cobrar
app.patch('/api/pedidos/:id/cobrar', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { metodoPago } = req.body;
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows } = await client.query(
            `UPDATE pedidos SET estado = 'PAGADO', metodo_pago = $2, hora_pago = now()
             WHERE numero_pedido = $1 AND estado = 'SERVIDO' AND anulado = false RETURNING numero_pedido`,
            [id, metodoPago || 'Efectivo']
        );
        if (rows.length === 0) throw new Error('El pedido no está disponible para cobrar.');

        // Liberar las mesas asociadas a este pedido
        const { rows: mesasPed } = await client.query(
            'SELECT mesa_numero FROM pedido_mesas WHERE pedido_id = $1', [id]
        );
        if (mesasPed.length > 0) {
            await client.query(
                "UPDATE mesas SET estado = 'LIBRE' WHERE numero = ANY($1)",
                [mesasPed.map(m => m.mesa_numero)]
            );
        }

        await client.query('COMMIT');
        const pedidoCompleto = await obtenerPedidoCompleto(client, id);
        res.json(pedidoCompleto);
    } catch (e) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: e.message });
    } finally {
        client.release();
    }
});

// Anular
app.post('/api/pedidos/:id/anular', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { motivo } = req.body;
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: pedRows } = await client.query(
            'SELECT estado, anulado FROM pedidos WHERE numero_pedido = $1 FOR UPDATE', [id]
        );
        if (pedRows.length === 0) throw new Error('Pedido no encontrado.');
        if (pedRows[0].estado === 'PAGADO') throw new Error('No se puede anular un pedido ya pagado.');
        if (pedRows[0].anulado) throw new Error('El pedido ya está anulado.');

        await client.query(
            `UPDATE pedidos SET estado = 'ANULADO', anulado = true, nota_anulacion = $2
             WHERE numero_pedido = $1`,
            [id, motivo || 'Anulado por usuario']
        );

        const { rows: mesasPed } = await client.query(
            'SELECT mesa_numero FROM pedido_mesas WHERE pedido_id = $1', [id]
        );
        if (mesasPed.length > 0) {
            await client.query(
                "UPDATE mesas SET estado = 'LIBRE' WHERE numero = ANY($1)",
                [mesasPed.map(m => m.mesa_numero)]
            );
        }

        await client.query('COMMIT');
        res.json({ ok: true });
    } catch (e) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: e.message });
    } finally {
        client.release();
    }
});

// Editar pedido: devuelve sus items/mesas al frontend y lo elimina
// (el mozo lo vuelve a enviar como un pedido nuevo desde el panel de Mozo)
app.post('/api/pedidos/:id/editar', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const pedido = await obtenerPedidoCompleto(client, id);
        if (!pedido) throw new Error('Pedido no encontrado.');
        if (pedido.estado !== 'EN_COCINA') throw new Error('Solo se pueden editar pedidos en estado EN_COCINA.');

        if (pedido.mesasArray.length > 0) {
            await client.query(
                "UPDATE mesas SET estado = 'LIBRE' WHERE numero = ANY($1)",
                [pedido.mesasArray.map(m => m.numero)]
            );
        }
        await client.query('DELETE FROM pedidos WHERE numero_pedido = $1', [id]);

        await client.query('COMMIT');
        res.json(pedido); // el frontend usa esto para rellenar el carrito del mozo
    } catch (e) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: e.message });
    } finally {
        client.release();
    }
});

// -------------------------------------------------------------
// REPORTES
// -------------------------------------------------------------

app.get('/api/reportes', async (req, res) => {
    const client = await pool.connect();
    try {
        const { mesa, estado } = req.query;
        let pedidos = await todosPedidosCompletos(client);

        if (mesa && mesa !== 'all') {
            if (mesa === 'DELIVERY') {
                pedidos = pedidos.filter(p => p.tipoServicio === 'DELIVERY');
            } else {
                const num = parseInt(mesa, 10);
                pedidos = pedidos.filter(p => p.mesasArray.some(m => m.numero === num));
            }
        }
        if (estado === 'PAGADO') pedidos = pedidos.filter(p => p.estado === 'PAGADO');
        if (estado === 'ANULADO') pedidos = pedidos.filter(p => p.anulado);

        pedidos.sort((a, b) => new Date(a.horaCreacion) - new Date(b.horaCreacion));
        res.json(pedidos);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Error al generar el reporte.' });
    } finally {
        client.release();
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`El Gustoso corriendo en http://localhost:${PORT}`);
});
