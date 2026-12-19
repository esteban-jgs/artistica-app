import { type Href, router } from 'expo-router';

// Cambia de "mundo" (bienvenida, cuenta, suspendida): vacia la pila y deja
// solo el destino. Con un replace comun la bienvenida quedaba debajo de
// Inicio y el boton atras de Android volvia al login en vez de salir
export function irALaRaiz(destino: Href) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(destino);
}
