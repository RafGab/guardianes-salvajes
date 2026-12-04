/* ======================================================================
   INTERRUPTOR GLOBAL DEL VIENTO AMBIENTAL (todos los mundos)
   k = intensidad del viento: 0 = apagado, 1 = como estaba diseñado.
   APAGADO TEMPORALMENTE (k = 0): sin empuje del viento sobre los personajes, sin balanceo de árboles y plantas, lluvia y
   nieve caen rectas, sin objetos voladores del huracán, sin matojos rodantes ni polvo/nieve arrastrados, y las nubes
   del fondo no se desplazan. El sistema y sus recursos siguen intactos: para reactivarlo basta con poner k = 1.
   (No afecta a los poderes de los héroes que usan aire o viento.)
   ====================================================================== */
export const WIND = { k: 0 };
export const windOn = () => WIND.k > 0;
