/**
 * Build shim — color mode (no atlasDir), so the `material` prop drives the look.
 *   node build.js
 */
import { register } from 'node:module'
register('mesh-x/pipeline/jsx-hooks.js', import.meta.url)
import runBuild from 'mesh-x/pipeline/build.js'
import { dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

runBuild({
	srcDir: __dirname,
	command: process.argv[2] || 'all',
}).catch(e => { console.error(e); process.exit(1) })
