/**
 * Generic asset discovery + GLB build helpers.
 *
 * Config-based discovery:
 *   {PascalName}.falcra.json  → component config (prop schema + defaults)
 *   {PascalName}.jsx          → component entry point
 *
 * The `default` field in each prop definition is the value used for builds.
 * Directories with *.falcra.json + matching .jsx are buildable targets.
 */
import { readdirSync, readFileSync, existsSync } from 'fs'
import { join, basename, relative } from 'path'
import { Scene, writeGlb } from '../index.js'

/**
 * Recursively discover all buildable assets under srcDir.
 * Returns array of { name, dir, type, file, configFile }.
 */
export function discoverAssets(srcDir) {
	const assets = []
	walk(srcDir, assets)
	return assets
}

function walk(dir, assets) {
	const entries = readdirSync(dir, { withFileTypes: true })
	const name = basename(dir)

	// Find *.falcra.json config file — derives component name from filename
	const configFile = entries.find(e => e.isFile() && e.name.endsWith('.falcra.json'))

	if (configFile) {
		const pascal = configFile.name.replace(/\.falcra\.json$/, '')

		// Find the component JSX file matching the config name
		const jsxFile = existsSync(join(dir, pascal + 'Scene.jsx'))
			? pascal + 'Scene.jsx'
			: existsSync(join(dir, pascal + '.jsx'))
				? pascal + '.jsx'
				: null

		if (jsxFile) {
			assets.push({
				name,
				dir,
				type: 'preview',
				file: jsxFile,
				configFile: configFile.name,
			})
		}
	}

	for (const entry of entries) {
		if (entry.isDirectory() && entry.name !== 'previews') {
			walk(join(dir, entry.name), assets)
		}
	}
}

/**
 * Read prop defaults from a .falcra.json config file.
 */
export function readConfigDefaults(configPath) {
	const config = JSON.parse(readFileSync(configPath, 'utf8'))
	const schema = config.props || {}
	const props = {}
	for (const [key, def] of Object.entries(schema)) {
		if (def.default !== undefined) props[key] = def.default
	}
	return props
}

/**
 * Build a single asset to GLB.
 */
export async function buildAsset(asset, atlasDir) {
	const modPath = join(asset.dir, asset.file)
	const mod = await import(`${modPath}?t=${Date.now()}`)

	const configPath = join(asset.dir, asset.configFile)
	const props = readConfigDefaults(configPath)

	const result = mod.default(props)
	const mesh = result.mesh || result

	let scene
	if (mesh instanceof Scene) {
		scene = mesh
	} else {
		scene = new Scene({ name: asset.name })
		scene.add(mesh)
	}

	const outPath = join(asset.dir, `${asset.name}.glb`)
	const stats = writeGlb(scene, outPath, { atlasDir, embedTextures: false })
	console.log(`  ${asset.name}.glb (${stats.meshCount} mesh, ${stats.byteLength} bytes)`)
}

/**
 * Find the asset whose directory contains the given absolute file path.
 * Returns the most specific match (deepest dir), or null.
 */
export function findAssetForFile(assets, absFilePath) {
	let best = null
	for (const asset of assets) {
		if (absFilePath.startsWith(asset.dir + '/')) {
			if (!best || asset.dir.length > best.dir.length) {
				best = asset
			}
		}
	}
	return best
}

/**
 * Find an asset by name. Returns the asset object, or null.
 */
export function findAssetByName(assets, name) {
	return assets.find(a => a.name === name) || null
}

/**
 * Format assets for display. Groups by relative path from srcDir.
 */
export function formatAssetList(assets, srcDir) {
	const lines = []
	for (const a of assets) {
		const rel = relative(srcDir, a.dir)
		lines.push(`  ${a.name}  (${rel})`)
	}
	return lines.join('\n')
}
