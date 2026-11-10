// Respuesta tactil. Se carga con require para que un build de desarrollo
// viejo, compilado sin expo-haptics, siga andando sin vibrar en vez de caerse
type HapticsModule = typeof import('expo-haptics');

let module: HapticsModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  module = require('expo-haptics') as HapticsModule;
} catch {
  module = null;
}

function run(action: (haptics: HapticsModule) => Promise<void>) {
  if (module) action(module).catch(() => {});
}

export const haptics = {
  // Toque liviano: me gusta, guardar, seguir
  tap: () => run((h) => h.impactAsync(h.ImpactFeedbackStyle.Light)),
  // Cambio de seleccion: pestanas, filtros
  select: () => run((h) => h.selectionAsync()),
  // Algo importante salio bien: pago, publicacion
  success: () => run((h) => h.notificationAsync(h.NotificationFeedbackType.Success)),
  error: () => run((h) => h.notificationAsync(h.NotificationFeedbackType.Error)),
};
