// «Abrir en el Mac» y «Mostrar en el Finder»: enlaces jarvis://… que atiende la mini app
// «Jarvis Abrir» (scripts/instalar-abrir-en-mac.sh). Abre el original que Jarvis guarda en
// tu vault (Adjuntos/…) con su app de siempre: Vista Previa, Pages, Excel…

// Solo en un Mac de verdad: el iPad también dice «Macintosh», pero tiene pantalla táctil.
export const onMac =
  typeof navigator !== "undefined" && /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2;

export const macLink = (action: "abrir" | "finder", filedTo: string) =>
  `jarvis://${action}/${filedTo.split("/").map(encodeURIComponent).join("/")}`;

export const MAC_HELP =
  "Necesita la mini app «Jarvis Abrir» en este Mac: ejecuta una vez ./scripts/instalar-abrir-en-mac.sh";
