# FRONT_END_INVENTORY-UAEMex

Interfaz web del **sistema de inventario**: un panel completo en español,
hecho con HTML, CSS y JavaScript puros (sin frameworks ni dependencias).
Es la parte «front» del sistema; su contraparte de servidor es
**BACK_END_INVENTORY-UAEMex**.

## Qué incluye el panel

- **Estadísticas** en el encabezado: total de productos, unidades en stock,
  valor total del inventario y alertas de stock bajo (con conteo de agotados).
- **Tabla de productos** con búsqueda en vivo, filtro por categoría y
  ordenamiento (nombre, precio, stock, recientes).
- **Badges de estado** por producto: *En stock*, *Stock bajo* y *Agotado*
  (según el stock y el stock mínimo de cada producto).
- **Alta y edición** de productos con formulario (nombre, SKU, categoría,
  precio, stock, stock mínimo y descripción).
- **Eliminación** con confirmación.
- **Registro de movimientos** de entrada y salida de stock por producto,
  con nota, y **historial de movimientos** con el stock resultante.

## Cómo correrlo

### Opción recomendada: junto con el back (sistema completo)

El servidor del back sirve también esta interfaz. Con las dos carpetas
una junto a la otra:

```bash
cd BACK_END_INVENTORY-UAEMex
node Index.js
```

y abre **http://localhost:3000/** en el navegador. El front detecta la API
automáticamente (mismo origen) y trabaja con los datos reales del servidor.

### Opción 2: solo el front (modo demo)

Abre `public/Index.html` en el navegador, o publica la carpeta en un
hosting estático (por ejemplo Netlify). Si la API no responde en
`http://localhost:3000`, la aplicación cambia sola a **modo demo**:

- Muestra un aviso discreto «Modo demo · datos locales».
- Carga productos de ejemplo y guarda todos los cambios en
  `localStorage` del navegador.
- Altas, ediciones, eliminaciones, movimientos, búsqueda y estadísticas
  funcionan igual que con la API.

## Estructura

```
FRONT_END_INVENTORY-UAEMex/
├── public/
│   └── Index.html      Página principal del panel
├── src/
│   ├── app.js          Toda la lógica (API + modo demo)
│   └── css/
│       └── styles.css  Estilos del panel
├── package.json
└── README.md
```

> Nota: `Index.html` enlaza `../src/css/styles.css` y `../src/app.js`,
> igual que la estructura original del repositorio, por lo que las dos
> carpetas (`public/` y `src/`) deben mantenerse juntas.
