/**
 * Build shim for the atlas example — the FULL atlas flow.
 *
 *   node build.js
 *
 * `command: 'all'` (the default here) does two things in order:
 *   1. generate the atlas textures (atlas/atlas_*.png) from atlas/atlas_palette.json
 *   2. build every discovered asset, embedding those textures into the GLB
 *
 * `embedTextures: true` makes the GLB self-contained (textured in any viewer).
 * A game would usually leave that false and load the shared atlas at runtime.
 */
import { register } from 'node:module'
register('mesh-x/pipeline/jsx-hooks.js', import.meta.url)
import runBuild from 'mesh-x/pipeline/build.js'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

runBuild({
	srcDir: __dirname,
	atlasDir: join(__dirname, 'atlas'),
	embedTextures: true,
	command: process.argv[2] || 'all',
}).catch(e => { console.error(e); process.exit(1) })
