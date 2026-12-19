# Aplicación móvil (React Native y Expo)

Aplicación móvil de ArtísTica para clientes y artistas.

## Stack

- Expo (SDK 57) + Expo Router (file-based routing en `src/app`)
- TypeScript
- NativeWind (Tailwind para RN)
- Zustand (estado de sesión/auth)
- TanStack Query (cache/sync de llamadas a FastAPI)
- Supabase JS Client (auth + signed upload URLs)
- React Hook Form + Zod (validación de formularios)
- FlashList (feed con scroll performante)
- Expo Notifications

## Estructura

```
mobile/
├── src/
│   ├── app/          # rutas (Expo Router)
│   ├── components/
│   ├── lib/
│   ├── stores/       # estado (Zustand)
│   └── theme/
├── assets/
└── e2e/              # pruebas de punta a punta
```

Pestañas: Inicio / Explorar / Mensajes / Perfil.

## Desarrollo

```bash
npm install
npm run start
```
