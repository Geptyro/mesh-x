/**
 * Generic asset discovery + GLB build helpers.
 *
 * Config-based discovery:
 *   {PascalName}.meshx.json  → component config (prop schema + defaults)
 *   {PascalName}.jsx          → component entry point
 *
 * The `default` field in each prop definition is the value used for builds.
 * Directories with *.meshx.json + matching .jsx are buildable targets.
 */
import { readdirSync, readFileSync, existsSync } from 'fs'
import { join, basename, relative, resolve, isAbsolute } from 'path'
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

	// Find *.meshx.json config file — derives component name from filename
	const configFile = entries.find(e => e.isFile() && e.name.endsWith('.meshx.json'))

	if (configFile) {
		const pascal = configFile.name.replace(/\.meshx\.json$/, '')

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
 * Read prop defaults from a .meshx.json config file.
 */
export function readConfigDefaults(configPath) {
	const config = JSON.parse(readFileSync(configPath, 'utf8'))
	return defaultsFromSchema(config.props || {})
}

function defaultsFromSchema(schema) {
	const props = {}
	for (const [key, def] of Object.entries(schema)) {
		if (def.default !== undefined) props[key] = def.default
	}
	return props
}

/**
 * Resolve the atlas directory for an asset.
 *
 * An asset uses ONE atlas (in atlas mode the whole asset collapses to a single
 * Atlas_Material — swatches are UV cells of one texture). So the atlas reference
 * lives at the ASSET level, declared as `"atlas": "<rel-or-abs path>"` in the
 * .meshx.json, pointing at the directory that holds atlas_palette.json.
 *
 *  - declared + exists        → use it
 *  - declared + missing       → throw (fail loud, no silent fallback)
 *  - not declared             → fall back to `defaultAtlasDir` (the project's
 *                               shared atlas, or null in color mode)
 */
export function resolveAtlasDir(config, assetDir, defaultAtlasDir) {
	const declared = config.atlas
	if (!declared) return defaultAtlasDir

	const dir = isAbsolute(declared) ? declared : resolve(assetDir, declared)
	if (!existsSync(join(dir, 'atlas_palette.json'))) {
		throw new Error(
			`Asset atlas not found: "${declared}" → ${dir} (no atlas_palette.json). ` +
			`Check the "atlas" path in the asset's .meshx.json.`
		)
	}
	return dir
}

/**
 * Build a single asset to GLB.
 *
 * `embedTextures` (default false): when an atlas is used, embed the atlas PNGs
 * into the GLB so it's self-contained for any viewer. The default is false
 * because games typically load one shared atlas at runtime (smaller GLBs); turn
 * it on for portable/standalone assets.
 */
export async function buildAsset(asset, atlasDir, embedTextures = false) {
	const modPath = join(asset.dir, asset.file)
	const mod = await import(`${modPath}?t=${Date.now()}`)

	const configPath = join(asset.dir, asset.configFile)
	const config = JSON.parse(readFileSync(configPath, 'utf8'))
	const props = defaultsFromSchema(config.props || {})

	// An asset may declare its own atlas; otherwise it uses the project default.
	const assetAtlasDir = resolveAtlasDir(config, asset.dir, atlasDir)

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
	const stats = writeGlb(scene, outPath, { atlasDir: assetAtlasDir, embedTextures })
	const culled = stats.culledFaces > 0
		? `, -${stats.culledFaces} hidden faces (${stats.coincidentFaces} seam + ${stats.occludedFaces} buried)`
		: ''
	console.log(`  ${asset.name}.glb (${stats.meshCount} mesh, ${stats.byteLength} bytes${culled})`)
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
