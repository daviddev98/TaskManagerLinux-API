// Punto de entrada del servidor Express de aria

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import apiRoutes from './routes.js';

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';

app.use(cors());
app.use(express.json());

// Log simple de peticiones para depuración y demo en clase
app.use((req, _res, next) => {
  const hora = new Date().toISOString().split('T')[1].slice(0, 8);
  console.log(`[${hora}] ${req.method} ${req.originalUrl}`);
  next();
});

// Montar rutas tanto en /api/* (usado por Nginx/Frontend) como en raíz /* (cumple exactamente el PDF)
app.use('/api', apiRoutes);
app.use('/', apiRoutes);

// Manejo de rutas no encontradas
app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint no encontrado en aria API.' });
});

app.listen(PORT, HOST, () => {
  console.log(`aria Backend escuchando en http://${HOST}:${PORT}`);
  console.log('Endpoints disponibles: /procesos, /planificar, /memoria, /archivos, /alertas');
});
