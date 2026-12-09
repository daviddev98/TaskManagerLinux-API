// Punto de entrada del servidor Express de aria

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import apiRoutes from './routes.js';
import { state } from './state.js';
import { detectarAlertas } from './modules/alerts.js';
import { formatearHoraLocal, notificarNuevasAlertas } from './modules/mailer.js';

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';

app.use(cors());
app.use(express.json());

// Log simple de peticiones en hora local (America/Tegucigalpa)
app.use((req, _res, next) => {
  console.log(`[${formatearHoraLocal()}] ${req.method} ${req.originalUrl}`);
  next();
});

// Montar rutas tanto en /api/* (usado por Nginx/Frontend) como en raíz /*
app.use('/api', apiRoutes);
app.use('/', apiRoutes);

// Manejo de rutas no encontradas
app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint no encontrado en aria API.' });
});

// Vigilancia periódica para detectar procesos que superen el umbral de bloqueo y notificar por correo
setInterval(() => {
  notificarNuevasAlertas(state, detectarAlertas);
}, 5000);

app.listen(PORT, HOST, () => {
  console.log(`aria Backend escuchando en http://${HOST}:${PORT}`);
  console.log('Endpoints disponibles: /procesos, /planificar, /memoria, /archivos, /alertas');
});
