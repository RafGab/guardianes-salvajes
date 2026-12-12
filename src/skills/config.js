// CONFIGURACIÓN DE HABILIDADES — todas las variables ajustables en un solo sitio (sin números mágicos).
// Unidades: metros y segundos. `cd` = recarga. Cada habilidad pasa por: prep (preparación) → exec (ejecución) → recover (recuperación).
// El daño de los héroes se mide sobre la vida de un jefe (100 = barra completa; el golpe básico del poder hace 12).

export const HERO_SKILLS = {
  // JAGLION — COLA ELÁSTICA: se engancha a un punto (balanceo/impulso) o alcanza enemigos (atraer ligeros / golpear pesados)
  jago: {
    // TRANSFORMACIÓN EN ROCA: se hace bola y rueda a gran velocidad (lo controla el jugador); arrolla enemigos
    rock: {
      id: 'rock', name: 'Transformación en Roca', icon: '🥌', cd: 10,
      transformT: 1.15, rollT: 4.4, recover: 0.7, // anticipación + petrificación + roca, rodar, volver a su forma (vuelve a pulsar para salir antes)
      accelT: 0.9,                                // aceleración progresiva al empezar a rodar (s)
      speedMul: 2.2, radius: 0.95,                // velocidad (× la normal) y radio de la bola (× media altura del héroe)
      hitDamage: 10, hitForce: 12, hitEvery: 0.6, // golpe al arrollar (por objetivo, cada hitEvery s)
      shake: 0.08,
      // 1 pulsación = transformación en roca · 2 pulsaciones rápidas = ROCA EMERGENTE (pillar)
      doubleTap: { window: 0.3, double: 'pillar' },
    },
    // ROCA EMERGENTE (doble pulsación del botón de la roca; antes era de Dona): una roca sale del suelo y lo eleva
    pillar: {
      id: 'rockpillar', name: 'Roca emergente', icon: '🪨',
      quakeT: 0.35, riseT: 0.65, settleT: 0.45, // temblor y grietas · la roca emerge progresivamente · se yergue encima
      height: 3, life: 20,            // altura sobre el suelo (m) y cuánto dura antes de hundirse
      rec: 8,                         // recarga tras usarla (s)
    },
    skill: {
      id: 'tail', name: 'Cola Elástica', icon: '🪢', cd: 7,
      prep: 0.16, recover: 0.25,
      delay: 0.22,                  // espera de activación (s): la cola responde casi al instante (antes 0,5 s)
      range: 16, coneDeg: 55,       // alcance y ángulo de puntería (grados a cada lado)
      hookSpeed: 38,                // velocidad a la que la cola sale disparada
      swingSpeed: 19,               // velocidad del balanceo hacia el anclaje
      arc: 0.22,                    // curvatura del balanceo (proporción de la distancia)
      releaseBoost: 10, releaseUp: 6.5, // impulso al soltar
      anchorMinRise: 1.2, anchorMaxRise: 18, anchorMinDist: 3,
      pullSpeed: 22, damage: 14, force: 6, // enemigos: atracción, daño a pesados, empuje
      trailTime: 0.7,               // estela de velocidad tras el impulso
      whiffCdFactor: 0.45,          // recarga reducida si no engancha nada
      segments: 30,                 // articulaciones de la cola elástica (más = más flexible)
      wobble: 0.55,                 // ondulación elástica al salir disparada
      climbT: 0.35,                 // trepar el último tramo tras el balanceo
    },
    // OBSIDIANA — AVALANCHA: oleada de fragmentos de obsidiana que avanza por el escenario
    obsidian: {
      id: 'obsidian', name: 'Obsidiana: Avalancha', icon: '🖤', cd: 18,
      prep: 1.0, exec: 2.4, recover: 0.45, // prep: postura de combate y armadura de roca en los brazos
      length: 22, width: 8,         // recorrido y anchura de la avalancha
      shards: 110,                  // fragmentos
      damage: 24, force: 16, rootT: 0.8,
      shake: 0.45,
    },
    // GIGANTE DE ROCA (escudo): Jaglion crece ×1,75 y su cuerpo se vuelve piedra (sin cambiar su diseño); 4 s de protección.
    // Pisadas que hacen temblar el suelo, empuja a los enemigos al chocar y termina con un golpe al suelo.
    giant: {
      id: 'giant', name: 'Gigante de Roca', icon: '🗿', cd: 12, ownShield: true,
      prep: 0.9, exec: 2.7, recover: 0.6,   // posición firme + roca + crecer · forma gigante · recuperar su tamaño
      scale: 1.75,                          // altura final (× la normal): imponente pero cabe en el escenario y en cámara
      speedMul: 0.82,                       // pasos pesados: algo más lento, pero zancadas largas
      stepShake: 0.12, bodyPush: 9, bodyDamage: 4,
      slamRadius: 5.5, slamDamage: 16, slamForce: 14,
      // PUÑETAZOS DE PIEDRA (solo en forma de gigante: botón ARMA o volver a pulsar el del Gigante)
      punchWind: 0.16, punchStrike: 0.12, punchBack: 0.24, // carga · golpe · vuelta a la guardia (s)
      punchReach: 1.7, punchDamage: 14, punchForce: 13,     // alcance (× su tamaño), daño y empuje
    },
    // ARMA — KATANA: tajo rápido en arco delante del héroe
    katana: { id: 'katana', name: 'Katana', icon: '🗡️', cd: 1.3, prep: 0.12, swing: 0.22, recover: 0.2, range: 3.4, arcDeg: 120, damage: 8, force: 5, color: 0xd8e8ff },
  },

  // FENECO — HABOOB AURICULAR: tormenta de arena que avanza empujando, cegando y desviando proyectiles ligeros
  halley: {
    skill: {
      id: 'haboob', name: 'Haboob Auricular', icon: '🌪️', cd: 12,
      prep: 0.4, exec: 3.4, recover: 0.4,
      rootT: 0.9,                   // segundos (tras la preparación) que controla la tormenta con las orejas
      speed: 7.5,                   // avance de la tormenta
      width: 6.5,                   // anchura (diámetro) de la tormenta
      push: 9, damage: 5,           // empuje (m/s) y daño por segundo a pesados
      blindT: 3.2,                  // cegado: el enemigo apunta mal
      deflectRadius: 3.4,           // proyectiles ligeros dentro de este radio se desvían
      earShake: 0.22,               // exageración del movimiento de las orejas (rad)
      clearsObstacles: true,        // despeja obstáculos ligeros como el viento
    },
    // ESPEJISMOS (escudo): tres CLONES de colores orbitan alrededor de Bada y absorben golpes (skills/fenecclones.js).
    // 2.ª pulsación: elegir clon (Tab / rueda / LB cambian; 3.ª pulsación confirma; «Cancelar» cierra sin gastar):
    // 🔵 azul = copia el próximo poder · 🔴 rojo = rescata solo a otra víctima · 🟡 amarillo = arena movediza. Un solo uso.
    mirage: {
      id: 'mirage', name: 'Espejismos', icon: '🪞', cd: 11,
      ownShield: true,
      prep: 0.3, copies: 3, radius: 2.3, life: 4, // clones, radio de la órbita y duración (escudo: 4 s)
      sandRange: 14, sandAhead: 5, sandRadius: 4.2, // ARENA MOVEDIZA: alcance para buscar enemigo, distancia si no hay ninguno, radio
      sandForm: 0.8, sandHold: 5, sandFade: 1.2,    // se forma, inmoviliza exactamente 5 s y se dispersa
      powerWait: 18,                // el clon azul espera hasta 18 s a que Bada lance un poder
      searchWait: 20,               // el clon rojo espera hasta 20 s si no queda nadie que rescatar
      rescueMax: 150,               // tiempo máximo del rescate del clon rojo
    },
    // VUELO DE OREJAS: despega con sus enormes orejas, vuela un tiempo limitado
    ears: {
      id: 'ears', name: 'Vuelo de Orejas', icon: '👂', cd: 14,
      chargeT: 0.8,                 // CARGA: 0,8 s en que las orejas se preparan y acumulan energía (antes 3 s: tardaba demasiado)
      takeoffT: 0.5, flyT: 13,      // despegue y tiempo de vuelo: 13 s (3 s más que antes; luego desciende suave hasta el suelo)
      speed: 11.5, climb: 5.5, sink: 1.1, ceil: 8.4, ceil2: 13, // velocidad de vuelo 11,5 m/s (más rápida que andar: 7,8) · nivel 1 (el de siempre) y NIVEL 2 (SALTAR otra vez arriba; V/Ctrl baja) // velocidad, subida (mantén SALTAR), descenso suave y altura máxima (algo más alta: 7,5 → 8,4 m; Ámbar llega a 24 m)
      flap: 26,                     // velocidad del aleteo de las orejas
    },
    // ARMA — LANZA MORADA: estocada (golpe cercano) y proyección de cristal violeta que atraviesa
    spear: { id: 'spear', name: 'Lanza morada', icon: '🔱', cd: 1.2, prep: 0.2, thrust: 0.16, recover: 0.25, reach: 2.4, range: 20, speed: 34, pierce: 2, coneDeg: 14, damage: 7, force: 4 },
  },

  // ZORRA ÁRTICA — COLAS DE LAS CUATRO ESTACIONES (una por uso, en orden) + RUEDA DE LAS ESTACIONES (especial)
  kyra: {
    skill: {
      id: 'seasons', name: 'Primavera', icon: '🌷', cd: 6.5,
      prep: 0.3, exec: 0.45, recover: 0.3,
      order: ['spring'],            // solo primavera (las cuatro estaciones siguen dentro de la Rueda ☸️)
      // BOTÓN PRIMAVERA: 1 pulsación = Escudo de Primavera (este) · 2 pulsaciones rápidas = Tobogán Arcoíris (slide)
      doubleTap: { window: 0.3, double: 'slide' }, // ventana (s) para la segunda pulsación
      wheelOrder: ['spring', 'summer', 'autumn', 'winter'],
      seasons: {
        spring: { label: '🌷 Primavera', color: 0xff8ac8, range: 9, radius: 3.6, rootT: 1.9, duration: 2.6, damage: 3, trees: 6, mounds: 4 },
        summer: { label: '☀️ Verano', color: 0xffb02a, radius: 7.2, damage: 9, force: 6, burnT: 1.2 },
        autumn: { label: '🍂 Otoño', color: 0xd8742a, range: 8, radius: 3.4, duration: 2.8, force: 8, damage: 2 },
        winter: { label: '❄️ Invierno', color: 0x8ad8ff, range: 9.5, coneDeg: 38, slowF: 0.45, slowT: 3.2, damage: 4, force: 2 },
      },
    },
    // TOBOGÁN ARCOÍRIS (botón Primavera, doble pulsación): duración y temporizador del botón VELOCIDAD (skills/rainbowslide.js)
    slide: {
      id: 'rainbowslide', name: 'Tobogán Arcoíris', icon: '🌈',
      boost: 1.65, ramp: 0.8,       // mismo impulso que la velocidad normal de Kyra (×1,65, acelera en 0,8 s)
      appear: 0.35, fadeOut: 1.4,   // formación de la superficie y desvanecimiento final de la pista
      width: 1.25, trailLife: 1.4,  // ancho de la pista (m) y cuánto brilla lo que queda detrás antes de apagarse
      rec: 5,                       // recarga tras terminar (la misma que la del botón VELOCIDAD)
    },
    special: {
      id: 'wheel', name: 'Rueda de las Estaciones', icon: '☸️', cd: 22,
      prep: 0.35, exec: 2.6, recover: 0.4,
      radius: 6.8, tick: 0.35,      // radio y cada cuánto aplica los cuatro efectos
      range: 10,                    // CARGA → DIRECCIÓN → LANZAMIENTO: distancia a la que llega la rueda lanzada
      spinSpeed: 7,                 // vueltas del héroe (rad/s)
      damage: 3, force: 5, rootT: 0.7, slowF: 0.6, slowT: 2.0,
    },
    // AURORA POLAR: cortinas de aurora en el cielo y una zona de energía polar que congela
    aurora: {
      id: 'aurora', name: 'Aurora Polar', icon: '🌌', cd: 20,
      prep: 0.5, exec: 3.2, recover: 0.5,    // la aurora responde antes (prep 0,7 → 0,5 s)
      radius: 8, tick: 0.5,         // zona y frecuencia de los pulsos
      slowF: 0.35, damage: 2.5, freezeEvery: 2.0, freezeT: 1.1, // ralentiza, daña y congela cada cierto tiempo
      cdHeal: 0.35,                 // dentro de la zona, las recargas del héroe avanzan un 35 % más rápido
      freezeHold: 5,                // CONGELACIÓN: exactamente 5 s completamente inmóviles…
      freezeIn: 0.45, freezeOut: 0.9, // …tras 0,45 s en que el hielo los envuelve y antes de 0,9 s de deshielo
      waveSpeed: 30,                // la onda de la aurora se expande desde la zorra (m/s)
    },
    // SOLSTICIO DE VERANO: aura solar dorada y expansión de luz cálida
    solstice: {
      id: 'solstice', name: 'Solsticio de Verano', icon: '🌞', cd: 20,
      ownShield: true,              // su protección es la del propio sol (sin la burbuja genérica de escudo, que parecía un segundo sol)
      prep: 0.75, exec: 1.1, recover: 0.5,
      range: 10, fly: 0.45,         // CARGA → DIRECCIÓN → LANZAMIENTO: alcance del lanzamiento (m) y vuelo del sol (s)
      radius: 10, damage: 20, force: 15, burnT: 3, burnDps: 3, // expansión (donde cae el sol): daño, empuje y quemadura
      rays: 10,
    },
    // ARMA — HACHA: hachazo de hielo hacia abajo; cristales que ralentizan
    axe: { id: 'axe', name: 'Hacha', icon: '🪓', cd: 1.5, prep: 0.22, chop: 0.16, recover: 0.25, range: 3.2, arcDeg: 80, damage: 9, slowF: 0.6, slowT: 1.5, force: 4 },
  },

  // ÁGUILA — botones: 1 Velocidad (Tornado Eléctrico, poder base) · 2 Tormenta Eléctrica · 3 Aegis del Trueno ·
  // 4 Dos Discos · 5 Picado de Garras del Trueno (fusión del Picado del Trueno y las Garras de Viento)
  ambar: {
    // ESPECIAL — PICADO DE GARRAS DEL TRUENO (skills/hero.js, FusionDiveSkill): FUSIÓN de los antiguos Picado del
    // Trueno y Garras de Viento en un solo ataque. Asciende con las garras de energía cargándose de electricidad,
    // desciende dirigida (se orienta con las teclas y se CONFIRMA volviendo a pulsar), cae en picado con las garras
    // por delante y al impactar encadena los tres zarpazos: las cuchillas de viento salen ELECTRIFICADAS (cada
    // enemigo que tocan recibe además un rayo) y el zarpazo doble final las lanza en círculo alrededor del impacto.
    fusion: {
      id: 'fusiondive', name: 'Picado de Garras del Trueno', icon: '🦅', cd: 14,
      prep: 0.4, charge: 0.55, recover: 0.45,
      ascendHeight: 9.5,            // altura a la que asciende
      range: 20,                    // distancia máxima del objetivo
      diveSpeed: 38,
      waveRadius: 6.8, damage: 22, force: 14,
      shake: 0.5,                   // sacudida de cámara al impactar
      descendSpeed: 1.6, hoverH: 2.4, steerSpeed: 9, waitMax: 9,
      // cuchillas de las garras (fusionadas con el rayo): alcance, velocidad, anchura, daño y empuje; rayo al tocar
      claws: { cuts: 3, speed: 22, range: 11, spreadDeg: 22, width: 1.4, damage: 6, force: 7, ring: 8, boltDamage: 4 },
    },
    // VUELO LIBRE (sin botón): DOBLE SALTO en el aire para despegar; aterriza al tocar el suelo
    flight: {
      id: 'flight', name: 'Vuelo Libre', icon: '🦅', cd: 4,
      takeoffT: 0.55, flyT: 40,     // despegue y tiempo máximo de vuelo
      speed: 11, climb: 7, sink: 1.6, ceil: 34, // velocidad (SPRINT = más rápido), subida (SALTAR), planeo y techo
      levels: [3.5, 9, 24],         // TRES NIVELES DE VUELO (m sobre el suelo): bajo, medio y alto
      camDists: [11, 15, 22], camPitches: [0.42, 0.6, 0.8], // la cámara se aleja y sube con cada nivel
      camDist: 15, camPitch: 0.62,  // cámara aérea
    },
    // ESCUDO — AEGIS DEL TRUENO (skills/powers3.js): abre las alas y la electricidad que recorre sus plumas forma un
    // ARCO SEMICIRCULAR de energía delante de ella (barrera frontal, no una esfera). Bloquea los proyectiles que
    // tocan su superficie (onda eléctrica desde el punto de impacto) y responde a los golpes con una descarga.
    overload: { id: 'overload', name: 'Aegis del Trueno', icon: '🛡️', cd: 15, ownShield: true, prep: 0.55, exec: 3.45, recover: 0.6, radius: 2.6, push: 7, damage: 2, arcR: 2.0, arcDeg: 160, arcH: 1.05 },
    // PODER (botón 2) — TORMENTA ELÉCTRICA (skills/powers3.js): nube negra que se carga y descarga lluvia y rayos
    // sobre la zona; la lluvia apaga el fuego (poder de Ámbar contra el fuego)
    storm: { id: 'estorm', name: 'Tormenta Eléctrica', icon: '⛈️', cd: 20, prep: 1.8, exec: 3.4, recover: 0.6, ahead: 4, radius: 8, height: 9, boltsPerSec: 5, boltDamage: 6, strikeR: 1.8 },
    // ARMA — DOS DISCOS: lanza uno de sus dos discos de fuego; rebota entre enemigos y vuelve a su mano
    disc: { id: 'disc', name: 'Dos Discos', icon: '🥏', cd: 1.6, prep: 0.15, recover: 0.2, range: 16, speed: 30, bounces: 2, bounceRange: 8, damage: 6 },
  },

  // DRAGÓN DE KOMODO — LENGUA CAMALEÓNICA: atrae enemigos ligeros, se impulsa hacia pesados y superficies o se balancea de un punto alto; remata con giro de cola
  kairo: {
    // GÉISER: grietas de magma en el suelo y columnas volcánicas que golpean a los enemigos cercanos
    geyser: {
      id: 'geyser', name: 'Géiser', icon: '🌋', cd: 11,
      prep: 0.4, crackT: 0.55, exec: 1.6, recover: 0.35,
      count: 7, ring: 5.5,          // géiseres y radio del anillo (más uno bajo cada enemigo cercano)
      radius: 1.7, height: 8, damage: 9, force: 7, burnT: 2, burnDps: 2.5,
      shake: 0.35,
    },
    // LAVA NEGRA: corriente de lava oscura que se extiende por el suelo y deja una zona ardiente
    lava: {
      id: 'blacklava', name: 'Lava Negra', icon: '🌑', cd: 12,
      prep: 0.38, spreadT: 1.7, recover: 0.35,
      length: 24, width: 8, zoneT: 8,     // recorrido, anchura y vida de la zona (río principal; salen dos brazos a los lados)
      damage: 10, dps: 4, slowF: 0.5, force: 5,
    },
    skill: {
      id: 'tongue', name: 'Lengua Camaleónica', icon: '👅', cd: 6.5,
      prep: 0.14, recover: 0.2,
      delay: 0.22,                  // espera de activación (s): igual que la cola de Jaglion (antes 0,5 s)
      range: 15, coneDeg: 40,
      shootT: 0.16, retractT: 0.3,  // extensión y retracción de la lengua
      pullSpeed: 24, propelSpeed: 26,
      spinT: 0.38, spinRadius: 3.4, spinDamage: 11, spinForce: 7,
      surfaceMinDist: 2.5,
      segments: 32,                 // articulaciones de la lengua
      overshoot: 0.12,              // la lengua se pasa un poco y rebota (elasticidad)
      wobble: 0.3,                  // ondulación lateral al salir y al recogerse
      // BALANCEO (skills/swing.js): sin enemigo delante, si hay un punto alto (edificio, roca, árbol) la lengua se
      // engancha a él y Kairo se balancea como un péndulo; se suelta en lo alto del arco, con SALTAR o con el botón
      swingRange: 22, swingConeDeg: 65, swingCdFactor: 0.35, // la recarga tras un balanceo es menor para encadenar
    },
    // ARMA — MARTILLO: salto corto y martillazo que hace temblar el suelo
    hammer: { id: 'hammer', name: 'Martillo', icon: '🔨', cd: 1.8, prep: 0.3, slam: 0.18, recover: 0.3, range: 2.2, radius: 3.4, damage: 10, force: 8 },
  },

  // NUTRIA — BLINK ACUÁTICO: se desvanece en una salpicadura y reaparece más allá, dejando una estela de agua
  nilo: {
    skill: {
      id: 'blink', name: 'Blink Acuático', icon: '💧', cd: 2.5, // hidroteletransporte: listo de nuevo en 2,5 s (antes 5,5)
      vanishT: 0.2, travelT: 0.12, appearT: 0.3, recover: 0.12, // fundirse en el agua, viajar por el arco, salir del géiser (el agua reconstruye su cuerpo)
      distance: 9.5,
      trailTime: 3.6, trailWidth: 2.0,
      trailSlowF: 0.5, trailSlowT: 1.6, trailForce: 4,
      minClear: 0.6,                // holgura al buscar un destino libre
    },
    // TSUNAMI: una ola enorme se forma detrás de la Nutria y arrasa hacia delante
    tsunami: {
      id: 'tsunami', name: 'Tsunami', icon: '🌊', cd: 16,
      gatherT: 0.7, formT: 0.45, travelT: 2.3, crashT: 0.6, recover: 0.35,
      length: 22, width: 12, height: 5,    // recorrido, anchura y altura de la ola (zona de impacto)
      visH: 6.5,                           // altura visual de la ola
      damage: 18, carry: 13,               // daño (una vez por enemigo) y arrastre (m/s)
    },
    // MAELSTROM: la Nutria flota dentro de una cúpula de agua (escudo: bloquea golpes y desvía proyectiles)
    // sobre un remolino gigante con núcleo oscuro que absorbe enemigos y objetos hacia su centro
    maelstrom: {
      id: 'maelstrom', name: 'Maelstrom', icon: '🌀', cd: 20,
      ownShield: true,
      prep: 0.5, exec: 3.5, recover: 0.5,          // formarse, proteger y romperse (escudo: 4 s)
      shieldR: 1.9, shieldH: 1.7,                  // radio de la cúpula y altura (× altura del héroe)
      hover: 1.3,                                  // la Nutria flota sobre el remolino (m)
      radius: 7.5, pull: 7, dps: 3.5, coreRadius: 1.4, // remolino de absorción: radio, succión, daño y núcleo (los esbirros desaparecen)
      collapseDamage: 8, collapseForce: 12,        // al colapsar
    },
    // ARMA — BUMERÁN: sale en arco, golpea a la ida y a la vuelta, y regresa a su mano
    boomerang: { id: 'boomerang', name: 'Bumerán', icon: '🪃', cd: 2.2, prep: 0.15, flightT: 1.3, recover: 0.15, dist: 11, width: 3.2, hitRadius: 1.4, damage: 6, force: 4 },
  },

  // VOYA — LEÓN BLANCO DEL ÉTER: los anillos de Saturno (skills/voya.js)
  voya: {
    // BRAZOS DE GOMA (VELOCIDAD, doble pulsación; skills/animesp.js): los brazos se alargan y se agarran a salientes (balanceo como la cola de Jaglion), traen enemigos o dan un puñetazo de goma
    fists: {
      id: 'telefists', name: 'Brazos de Goma', icon: '👊', cd: 6,
      prepT: 0.22, recover: 0.3, range: 18, coneDeg: 40, hookSpeed: 46, pullSpeed: 22,
      swingRange: 24, swingCone: 65, punchReach: 6, hitRadius: 1.8, damage: 6, force: 8, rec: 5,
    },
    // ANILLO ASTRAL (poder): invoca un anillo de energía que gira, sale disparado, golpea a todo lo que atraviesa y
    // vuelve a su mano golpeando otra vez (también parte los proyectiles enemigos que toca)
    ring: {
      id: 'astralring', name: 'Anillo Astral', icon: '🪐', cd: 9,
      prep: 0.45, flightT: 1.5, recover: 0.3, // invocar · ida y vuelta · recogerlo
      range: 14, radius: 1.15,                // alcance de la ida y radio del anillo (m)
      damage: 13, force: 7,                   // por enemigo, una vez a la ida y otra a la vuelta
    },
    // ÓRBITA DE SATURNO (escudo): tres anillos orbitales a su alrededor (4 s de protección, como todos los escudos)
    orbit: {
      id: 'saturnorbit', name: 'Órbita de Saturno', icon: '💫', cd: 12,
      ownShield: true,
      prep: 0.5, exec: 3.0, recover: 0.5,     // formarse, proteger y disolverse (escudo: 4 s)
      radius: 1.6,                            // radio de la órbita (m, para un héroe de 1,85 m)
      zapEvery: 0.45, damage: 4, push: 9,     // descarga y empuje a los enemigos que tocan los anillos
    },
    // DISTORSIÓN DIMENSIONAL (poder): dobla el espacio sobre el objetivo, eleva y hace girar a los enemigos y las
    // rocas cercanas con su gravedad, lo comprime todo y lo libera en una onda dimensional
    rift: {
      id: 'gravityrift', name: 'Distorsión Dimensional', icon: '🌀', cd: 9,
      prep: 0.55, exec: 1.6, compressT: 0.35, recover: 0.5, // extender la mano · gravedad · comprimir · onda
      range: 14, ahead: 7, lift: 1.3,         // alcance para buscar objetivo, distancia sin objetivo, altura de la distorsión
      radius: 5.5, liftMax: 1.6, rocks: 12,   // radio de la gravedad, altura a la que eleva, fragmentos de roca
      tickEvery: 0.4, tickDamage: 3,          // daño continuo mientras levitan
      damage: 18, force: 14,                  // onda dimensional final
    },
    // REGENERACIÓN LEGENDARIA (escudo): campo protector que absorbe energía del ambiente y la convierte en vida
    // hasta el 100 % (4 s de protección, como todos los escudos; el campo lo dibuja la propia habilidad)
    regen: {
      id: 'legendaryregen', name: 'Regeneración Legendaria', icon: '💠', cd: 12,
      ownShield: true,
      prep: 0.5, exec: 2.8, recover: 0.7,     // activar · regenerar (la vida sube hasta el 100 %) · destello final
      radius: 1.5,                            // tamaño del campo (m, para un héroe de 1,85 m)
    },
    // CETRO DE SATURNO (arma): barrido → giro completo → golpe al suelo con onda anular
    staff: { id: 'saturnstaff', name: 'Cetro de Saturno', icon: '🔱', cd: 1.3, prep: 0.16, swing: 0.22, recover: 0.22, reach: 3.2, arcDeg: 150, ringR: 4.2, damage: 8, force: 5 },
    // CORONA DE SATURNO (especial): levita, una gran estructura de anillos gira, se expande y estalla en Éter
    saturn: {
      id: 'saturncrown', name: 'Corona de Saturno', icon: '🌌', cd: 24,
      prep: 1.1, exec: 1.8, burstT: 0.45, recover: 0.7, // ascenso · expansión · descarga · descenso
      lift: 0.9,                              // altura a la que levita (m)
      radius: 12,                             // alcance de la expansión y de la descarga
      ringDamage: 6, ringForce: 9,            // golpe de cada frente de anillo (3 anillos)
      damage: 20, force: 16,                  // descarga final
    },
  },

  // LINCE — PODERES DEL ECLIPSE: equilibrio entre la luz y la oscuridad
  lira: {
    // COLA MUELLE (VELOCIDAD, doble pulsación; skills/animesp.js): la cola se enrolla, se comprime y la lanza en rebotes seguidos
    spring: {
      id: 'springtail', name: 'Cola Elástica', icon: '🌀', cd: 9,
      coilT: 0.55, squashT: 0.22, landT: 0.15, recover: 0.45,
      bounces: 4, jump: 1.45, fwd: 3.5, heightGain: 0.1, rec: 7,
    },
    // UMBRA — ECLIPSE SOLAR: el mundo se oscurece, la luna tapa el sol y libera energía oscura (ciega y marca)
    umbra: {
      id: 'umbra', name: 'Umbra · Eclipse Solar', icon: '🌘', cd: 15,
      ownShield: true,
      prep: 0.8, exec: 3.2, recover: 0.4, // 4 s de escudo solar
      radius: 9, pulses: 3, damage: 6, blindT: 3, markT: 6, // pulsos de oscuridad: daño, cegar y marcar (+50 % daño recibido)
    },
    // PENUMBRA — ECLIPSE LUNAR: esfera de luz lunar que protege y frena a los enemigos
    penumbra: {
      id: 'penumbra', name: 'Penumbra · Eclipse Lunar', icon: '🌑', cd: 16,
      ownShield: true,
      prep: 0.5, exec: 3.5, recover: 0.4, // 4 s de escudo lunar
      radius: 5.5, wave: 0.9,       // radio de la esfera y cada cuánto sale una onda plateada
      slowF: 0.4, damage: 2, force: 6, speedMul: 1.2, // dentro: el héroe es intocable y más rápido; los enemigos se frenan
    },
    // LUNA DE SANGRE: luna roja gigante, el cielo se tiñe de rojo y una onda carmesí devastadora
    blood: {
      id: 'bloodmoon', name: 'Luna de Sangre', icon: '🔴', cd: 26,
      prep: 1.3, exec: 1.4, recover: 0.5, // carga en 1,3 s y queda esperando la orden de lanzar
      radius: 13, damage: 22, force: 18, bolts: 6, boltDamage: 4, markT: 5,
    },
    // ARMA — GUADAÑA DE RAYO: barrido amplio y onda de rayo en media luna que atraviesa
    scythe: { id: 'scythe', name: 'Guadaña', icon: '⚡', cd: 1.4, prep: 0.22, swing: 0.24, recover: 0.25, reach: 3.4, arcDeg: 170, range: 16, speed: 26, damage: 8, waveDamage: 5, force: 5 },
    // VISIÓN ESPECIAL: ve enemigos, trampas, personas ocultas y puntos débiles a través de las paredes
    // + DETENCIÓN DEL TIEMPO: el entorno y el cronómetro de la misión se paran timeStop s (fijo, no se alarga ni se acumula)
    vision: { id: 'vision', name: 'Visión Especial', icon: '👁️', cd: 16, prep: 0.25, exec: 4.5, recover: 0.15, range: 130, weakMul: 1.5, timeStop: 5 }, // 5 s EXACTOS: se detiene el entorno y el CRONÓMETRO REAL de la misión
  },
};

// TIEMPOS DE LOS BOTONES (temporizadores independientes; nunca pausan el juego ni bloquean el movimiento).
// act = segundos que dura activa · rec = recarga que empieza al terminar. ARMA y ESPECIAL conservan su propia recarga.
/* ======================================================================
   VENTAJA DEL ENTORNO NATURAL (escalable): cada héroe tiene uno o varios mundos que son su hábitat.
   Allí su habilidad de VELOCIDAD dura el DOBLE (misma velocidad máxima y mismos efectos); en cualquier otro
   mundo funciona igual con su duración normal. Es una BONIFICACIÓN, nunca una restricción.
   Para un héroe o mundo nuevo basta con añadir aquí su entrada (los ids son los de levels.js / escenarios).
   ====================================================================== */
export const NATURAL_ENV = {
  jago: ['rockslide'],   // Jaglión: roca
  kairo: ['fire'],       // Komodo: volcán
  kyra: ['ice'],         // Zorro ártico: nieve y hielo
  halley: ['sandstorm'], // Fénec: desierto
  lira: ['quake'],       // Lince: tierra (terremoto)
  ambar: ['hurricane'],  // Águila: viento (huracán)
  nilo: ['flood'],       // Nutria: agua (tsunami)
  voya: ['extreme'],     // León blanco del Éter: Apocalia (el mundo del desequilibrio cósmico)
};
export const ENV_SPEED_MUL = 2;
// multiplicador de DURACIÓN de la velocidad del héroe en el mundo indicado (1 fuera de su hábitat)
export function envSpeedMul(heroId, worldId) {
  return worldId && (NATURAL_ENV[heroId] || []).includes(worldId) ? ENV_SPEED_MUL : 1;
}

export const BUTTON_TIMES = {
  velocidad: { act: 5, rec: 5 },
  poder: { act: 6, rec: 7 },   // PODER: además de su ataque, 6 s de poder aumentado (+25 % de daño)
  escudo: { act: 4, rec: 8 },  // ESCUDO: 4 s de protección total (golpes, peligros y aplastamiento)
};
export const POWER_BUFF = 1.25;
// DOBLE PULSACIÓN DEL BOTÓN VELOCIDAD (poder base del héroe): 1 pulsación = su poder de siempre (tras la ventana) ·
// 2 rápidas = habilidad extra. Dona: cola muelle · Voya: puños telescópicos (claves de HERO_SKILLS).
export const SPEED_DOUBLE = { lira: { window: 0.3, double: 'spring' }, voya: { window: 0.3, double: 'fists' } };

// ORDEN DE LOS BOTONES de cada héroe (el botón 1, VELOCIDAD, es el poder base de heroes.js, salvo que el héroe
// tenga una habilidad con papel 'velocidad': Jaglion usa su Transformación en Roca).
// 1 Velocidad · 2 Poder principal · 3 Escudo · 4 Arma · 5 Especial. Kyra tiene dos ataques y Lira dos escudos (6 botones).
export const HERO_BUTTONS = {
  jago: [['rock', 'velocidad'], ['obsidian', 'poder'], ['giant', 'escudo'], ['katana', 'arma'], ['skill', 'especial']],
  kairo: [['lava', 'poder'], ['geyser', 'escudo'], ['hammer', 'arma'], ['skill', 'especial']],
  halley: [['skill', 'poder'], ['mirage', 'escudo'], ['spear', 'arma'], ['ears', 'especial']],
  nilo: [['tsunami', 'poder'], ['maelstrom', 'escudo'], ['boomerang', 'arma'], ['skill', 'especial']],
  kyra: [['special', 'poder'], ['solstice', 'escudo'], ['skill', 'poder'], ['axe', 'arma'], ['aurora', 'especial']],
  lira: [['blood', 'poder'], ['umbra', 'escudo'], ['penumbra', 'escudo'], ['scythe', 'arma'], ['vision', 'especial']],
  ambar: [['storm', 'poder'], ['overload', 'escudo'], ['disc', 'arma'], ['fusion', 'especial']],
  voya: [['rift', 'poder'], ['regen', 'escudo'], ['staff', 'arma'], ['saturn', 'especial']], // el Anillo Astral y la Órbita de Saturno siguen definidos arriba
};
export const ROLE_LABEL = { velocidad: 'VEL', poder: 'PODER', escudo: 'ESCUDO', arma: 'ARMA', especial: 'ESPECIAL' };

// Ataques de jefe. Estructura común: telegraph (aviso) → attack → impacto (VFX) → recover.
export const BOSS_ATTACKS = {
  // Cuántas veces más probable es la habilidad de firma según la fase (1..3) y recarga entre firmas
  common: { sigChance: [0.28, 0.4, 0.5], sigCd: [9, 7, 5.5] },

  minotauro: {
    name: 'Laberinto Sísmico',
    telegraph: 1.5,                 // grietas (marcan dónde saldrán los muros) + vibración del suelo
    slamRadius: 5.5,                // radio del golpe inicial
    walls: 6, wallLen: 12, wallThick: 1.6, wallH: 2.6, wallGap: 4.8, // pasillos paralelos (muros alineados con los ejes)
    cross: 2,                       // muros bajos DENTRO del pasillo: la embestida los destruye
    riseT: 0.55, wallLife: 10,
    chargeSpeed: 19, chargeMax: 1.8, stunT: 1.4, // si choca con el muro del fondo (indestructible) queda aturdido
    recover: 1.0,
  },
  kraken: {
    name: 'Abismo Tentacular',
    telegraph: 1.25, zones: [3, 4, 5], zoneRadius: 2.3, strikeT: 0.4, riseH: 4.2, hold: 0.5,
    recover: 0.9,
    whirl: { telegraph: 1.6, duration: 4.6, radius: 11.5, pullMin: 0.8, pullMax: 3.6, coreRadius: 2.6, cd: 20 },
  },
  cerbero: {
    name: 'Triple Aliento',
    telegraph: 1.15,
    fire: { range: 10, coneDeg: 32, color: 0xff6a1a },
    ice: { range: 11, coneDeg: 26, color: 0x8ae0ff, slowF: 0.45, slowT: 3.0 },
    ghost: { speed: 9.5, radius: 0.7, color: 0xb070ff, life: 5, homing: 0.9 },
    triple: { telegraph: 1.9, spread: 36, cd: 22 },
    attackT: 0.7, recover: 0.9,
  },
  basilisco: {
    name: 'Mirada Petrificante',
    telegraph: 1.4, duration: 2.6, range: 15, coneDeg: 30, track: 0.55,
    exposure: 0.85,                 // segundos dentro del cono para quedar petrificado
    petrifyT: 2.4, fade: 1.2,       // duración y desvanecimiento progresivo de la piedra
    recover: 1.1,
  },
  long: {
    name: 'Danza de la Tormenta',
    danceT: 4.2, clouds: 5, cloudH: 6.5, cloudR: 2.6,
    strikeTelegraph: 0.9, strikeRadius: 2.6, gust: 7,
    sweepTelegraph: 1.9, sweepSpeed: 23, sweepAmp: 6, sweepWaves: 2.2, sweepHit: 2.4,
    recover: 1.0,
  },
  medusa: {
    name: 'Corona de Serpientes',
    snakes: 5, aimT: 1.0, volleyGap: 0.16,
    shot: { speed: 12.5, radius: 0.6, life: 4.5, color: 0x6aff7a },
    gaze: { telegraph: 1.6, duration: 1.5, range: 12.5, coneDeg: 28, exposure: 0.7, petrifyT: 2.0, fade: 1.0 },
    statues: 3, statueLife: 9, statueR: 0.9, statueH: 2.6,
    recover: 1.0,
  },
  // FÉNIX OSCURO — se eleva y lanza una lluvia de bolas de fuego oscuro sobre las zonas marcadas; después cae en
  // picado envuelto en llamas a lo largo de una franja; al final de la caída, explosión de fuego y cenizas
  fenix: {
    name: 'Lluvia de Llamas Oscuras',
    riseT: 0.9, riseH: 5,           // se eleva antes de atacar
    zones: [4, 5, 6], zoneRadius: 2.3, zoneGap: 0.32, fallT: 0.75, // bolas por fase, radio, ritmo y caída de cada bola
    diveTelegraph: 1.3, diveSpeed: 26, diveWidth: 2.6, blastRadius: 4.2,
    recover: 1.0,
  },
  fenrir: {
    name: 'Devorador del Eclipse',
    solar: { swipeTelegraph: 0.55, swipeArc: 110, swipeRange: 6.5, chargeSpeedMul: 1.35 },
    lunar: { copies: 2, delays: [1.1, 2.1], alpha: 0.38, lunarAt: 0.66 },
    eclipse: { at: 0.33, sunDim: 0.45 },
    recover: 0.8,
  },
};

// Esbirros ligeros que aparecen en los combates de jefe (dan sentido a atraer / desviar / ralentizar)
export const MINIONS = { max: 3, speed: 2.7, radius: 0.55, contact: 0.95, spawnEvery: 14, firstAt: 8, hp: 12, score: 10, dropChance: 0.25 };
// Categorías de NPC hostiles: cada una con su vida, tamaño, velocidad y fuerza de golpe (unidades de golpe de TEAM)
export const NPC_KINDS = {
  esbirro: { name: 'Esbirro', hp: 12, scale: 1, speed: 2.7, hit: 0.5, score: 10 },
  bruto: { name: 'Bruto', hp: 34, scale: 1.55, speed: 1.9, hit: 0.9, score: 30 },
  // orcos de los tableros (orcs.js): el modelo 3D del soldado
  orco: { name: 'Orco', hp: 30, scale: 1, speed: 2.5, hit: 0.5, score: 20 },
  orcoJefe: { name: 'Orco jefe', hp: 55, scale: 1.25, speed: 2.1, hit: 0.8, score: 40 },
};

// Equipo y vida en los combates de jefe. Cada héroe tiene su propia barra; los golpes del jefe se miden en "golpes" (1 = golpe normal).
export const TEAM = {
  size: 3,              // héroes por equipo
  hp: 100,              // vida máxima de cada héroe
  hitDamage: 14,        // vida que quita un golpe normal (1 unidad) de un jefe
  phaseScale: 0.15,     // +15 % de daño por cada fase del jefe
  minionHit: 0.5,       // golpe de esbirro (en unidades)
  projectileHit: 0.7,   // golpe de proyectil (en unidades)
  benchRegen: 1.5,      // vida/s que recuperan los héroes en reserva
  switchCd: 1.6,        // espera entre cambios de héroe
  switchGrace: 1.0,     // invulnerabilidad breve tras entrar en combate
  introT: 4.8,          // duración de la presentación del jefe y la aparición del equipo
};

// VIDA DEL HÉROE fuera de los jefes (exploración): daño de los peligros del escenario en puntos de vida
export const HEALTH = {
  max: TEAM.hp,          // vida máxima (la misma que en el combate de jefe)
  hitGrace: 0.9,         // invulnerabilidad breve tras un golpe
  debris: 12,            // escombro que cae en una réplica
  flying: 10,            // objeto que vuela con el viento
  bomb: 14,              // roca volcánica
  weed: 4,               // planta rodadora / objeto ligero
  fireDps: 7,            // fuego (por segundo, dentro de las llamas)
  lavaDps: 9,            // lava (por segundo)
  crush: 18,             // objeto pesado que cae y aplasta (el escudo lo anula)
};

// BOTIQUINES Y BEBIDAS: recuperación, capacidad de la mochila y aspecto. `flat` = puntos; `pct` = % de la vida máxima.
export const HEAL_ITEMS = {
  pot_fire: { id: 'pot_fire', name: 'Poción de fuego', short: '20 %', pct: 0.2, cap: 3, color: '#ff7a2a', icon: '🧪', potion: true, model: 'pocion_fire' },
  pot_hurricane: { id: 'pot_hurricane', name: 'Poción de huracán', short: '20 %', pct: 0.2, cap: 3, color: '#5ac8ff', icon: '🧪', potion: true, model: 'pocion_hurricane' },
  pot_plant: { id: 'pot_plant', name: 'Poción de naturaleza', short: '20 %', pct: 0.2, cap: 3, color: '#7be04a', icon: '🧪', potion: true, model: 'pocion_plant' },
  kit25: { id: 'kit25', name: 'Botiquín verde', short: '25 %', pct: 0.25, cap: 3, color: '#2ee06a', icon: '✚' },
  kit50: { id: 'kit50', name: 'Botiquín azul', short: '50 %', pct: 0.5, cap: 3, color: '#3a8cff', icon: '✚' },
  kit75: { id: 'kit75', name: 'Botiquín dorado', short: '75 %', pct: 0.75, cap: 3, color: '#ffc21a', icon: '✚' },
  kit100: { id: 'kit100', name: 'Botiquín rojo', short: '100 %', pct: 1, cap: 3, color: '#ff2a2a', icon: '✚' },
};
export const HEAL_ORDER = ['pot_fire', 'pot_hurricane', 'pot_plant', 'kit25', 'kit50', 'kit75', 'kit100'];
// Poción temática de cada mundo ('potion' en el reparto)
export const POTION_BY_LEVEL = { campfire: 'pot_fire', fire: 'pot_fire', sandstorm: 'pot_fire', hurricane: 'pot_hurricane', flood: 'pot_hurricane', ice: 'pot_hurricane', extreme: 'pot_hurricane', quake: 'pot_plant', rockslide: 'pot_plant' };
// Reparto por nivel (cuántos de cada tipo aparecen en el mapa) y objetos extra dentro de la arena del jefe
export const PICKUP_SPAWN = {
  perLevel: { potion: 4, kit25: 4, kit50: 2, kit75: 1, kit100: 1 },
  arena: ['potion', 'kit25'],
  radius: 1.7,           // distancia de recogida
};
// Escombros y obstáculos que los poderes pueden destruir (vida de cada uno)
export const DESTRUCTIBLE = { rubble: 14, debris: 6, obstacle: 9 };
