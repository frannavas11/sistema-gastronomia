## Directivas de Frontend y UI (Anti-Slop & Microinteracciones)
- Colores y Tokens: Prohibido usar valores hex hardcodeados (#FFFCF8, #211B19, etc.). Usar únicamente tokens CSS existentes (bg-surface, border-border, text-text-primary, --store-primary).
- Brand / Header: El color primario va al 10-15% de opacidad en fondos grandes; reservar el tono saturado para botones activos, badges y el carrito flotante.
- Catálogo: Si product.image_url es null, no renderizar contenedor placeholder; mostrar tarjeta compacta horizontal de solo texto. Fotos existentes en mínimo w-28 h-28.
- Modales: Si un grupo de opciones o variantes está vacío, no renderizar su título ni su contenedor.
- Microinteracciones: whileTap={{ scale: 0.97 }}, animaciones entre 150ms y 220ms con easeOut. Prohibido transition-all. Respetar prefers-reduced-motion.
- Output: Respuestas concisas, solo el diff o el componente solicitado.