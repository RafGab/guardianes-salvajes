// Sustituye la imagen de una textura de un GLB del juego sin tocar nada más (malla, huesos, pesos, animaciones).
// Uso: node tools/set_texture.mjs ENTRADA.glb SALIDA.glb normal|base|mr IMAGEN(.webp/.png/.jpg) [MATERIAL=0]
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [, , IN, OUT, SLOT, IMG, MI] = process.argv;
const doc = await io.read(IN);
const mat = doc.getRoot().listMaterials()[Number(MI || 0)];
const tex = { normal: mat.getNormalTexture(), base: mat.getBaseColorTexture(), mr: mat.getMetallicRoughnessTexture() }[SLOT];
if (!tex) throw new Error(`el material no tiene textura ${SLOT}`);
const mime = IMG.endsWith('.webp') ? 'image/webp' : IMG.endsWith('.png') ? 'image/png' : 'image/jpeg';
tex.setImage(fs.readFileSync(IMG)).setMimeType(mime);
await io.write(OUT, doc);
console.log(`${SLOT} de "${mat.getName()}" sustituida → ${OUT}`);
