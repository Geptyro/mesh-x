/**
 * Build orchestrator for falcra asset projects.
 *
 * Consumer projects ship a thin shim that calls runBuild with their paths:
 *
 *   import runBuild from 'mesh-x/pipeline/build.js'
 *   import { join, dirname } from 'path'
 *   import { fileURLToPath } from 'url'
 *   const __dirname = dirname(fileURLToPath(import.meta.url))
 *   await runBuild({
 *     srcDir: join(__dirname, 'src'),
 *     atlasDir: join(__dirname, 'src', 'atlas'),
 *     command: process.argv[2] || 'all',
 *   })
 *
 * Commands:
 *   atlas   — generate atlas PNGs from the palette
 *   <name>  — build a single asset by name
 *   all     — atlas + all discovered assets
 *   watch   — build all, then rebuild on change
 *   list    — print all discovered buildable assets
 *
 * Assets are discovered automatically by convention:
 *   {Name}.meshx.json + {Name}.jsx → buildable target (default export is a Scene)
 */
import { join } from 'path'
import { watch as fsWatch } from 'fs'
import generateAtlas from './atlas/generateAtlas.js'
import {
	discoverAssets, buildAsset, findAssetByName,
	findAssetForFile, formatAssetList,
} from './buildUtils.js'

async function buildAtlas(atlasDir) {
	console.log('Generating atlas textures...')
	await generateAtlas(atlasDir)
	console.log('Atlas done!')
}

async function buildAll(srcDir, atlasDir, embedTextures) {
	// Atlas is optional — color-mode projects (no atlasDir) skip atlas generation.
	if (atlasDir) await buildAtlas(atlasDir)

	const assets = discoverAssets(srcDir)
	console.log(`Discovered ${assets.length} assets`)
	let done = 0
	const errors = []
	await Promise.all(assets.map(async (asset) => {
		try {
			await buildAsset(asset, atlasDir, embedTextures)
		} catch (err) {
			errors.push({ asset: asset.name, err })
		}
		done++
		console.log(`  [${done}/${assets.length}] built ${asset.name}`)
	}))
	if (errors.length > 0) {
		for (const { asset, err } of errors) {
			console.error(`\nFailed: ${asset} — ${err.message}`)
			console.error(err.stack)
		}
		throw new Error(`${errors.length} asset(s) failed to build`)
	}
}

function startWatch(srcDir, atlasDir) {
	console.log('Watching src/ for changes...')
	let debounce = null

	fsWatch(srcDir, { recursive: true }, (event, filename) => {
		if (!filename || (!filename.endsWith('.js') && !filename.endsWith('.jsx') && !filename.endsWith('.json'))) return

		clearTimeout(debounce)
		debounce = setTimeout(async () => {
			console.log(`\n--- ${filename} changed ---`)
			try {
				const assets = discoverAssets(srcDir)
				const absPath = join(srcDir, filename)

				if (filename.startsWith('atlas/')) {
					await buildAtlas(atlasDir)
				} else {
					const asset = findAssetForFile(assets, absPath)
					if (asset) {
						await buildAsset(asset, atlasDir)
					}
				}
			} catch (err) {
				console.error('Build error:', err.message)
				console.error(err.stack)
			}
		}, 100)
	})
}

export default async function runBuild({ srcDir, atlasDir, command = 'all', embedTextures = false }) {
	if (command === 'list') {
		const assets = discoverAssets(srcDir)
		console.log(formatAssetList(assets, srcDir))
		return
	}

	if (command === 'watch') {
		await buildAll(srcDir, atlasDir, embedTextures)
		startWatch(srcDir, atlasDir)
		return
	}

	if (command === 'atlas') {
		await buildAtlas(atlasDir)
		return
	}

	if (command === 'all') {
		await buildAll(srcDir, atlasDir, embedTextures)
		return
	}

	const assets = discoverAssets(srcDir)
	const asset = findAssetByName(assets, command)
	if (!asset) {
		console.error(`Unknown asset: ${command}`)
		console.error(`Usage: build [atlas|<name>|all|watch|list]\n`)
		console.error(formatAssetList(assets, srcDir))
		process.exit(1)
	}

	await buildAsset(asset, atlasDir, embedTextures)
}
