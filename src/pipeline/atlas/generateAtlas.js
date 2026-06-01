/**
 * Procedural atlas texture generator.
 *
 * Paints three atlas PNGs (base_color, ORM, emission) from atlas_palette.json.
 * Each swatch gets subtle noise variation so UV-unwrapped meshes show per-pixel detail.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import sharp from 'sharp'

// ── Seedable PRNG (mulberry32) ──

function mulberry32(seed) {
	let s = seed | 0
	return {
		random() {
			s = (s + 0x6D2B79F5) | 0
			let t = Math.imul(s ^ (s >>> 15), 1 | s)
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296
		},
		randint(lo, hi) {
			return lo + Math.floor(this.random() * (hi - lo + 1))
		},
		uniform(lo, hi) {
			return lo + this.random() * (hi - lo)
		},
		choice(arr) {
			return arr[Math.floor(this.random() * arr.length)]
		}
	}
}

// ── Noise helpers ──

function _hash(ix, iy, seed) {
	let n = ix * 374761393 + iy * 668265263 + seed * 1274126177
	n = (n ^ (n >> 13)) * 1103515245
	return (n & 0x7fffffff) / 0x7fffffff
}

function valueNoise(x, y, seed, scale) {
	const sx = x / scale
	const sy = y / scale
	const ix = Math.floor(sx)
	const iy = Math.floor(sy)
	let fx = sx - ix
	let fy = sy - iy
	fx = fx * fx * (3 - 2 * fx)
	fy = fy * fy * (3 - 2 * fy)

	const v00 = _hash(ix, iy, seed)
	const v10 = _hash(ix + 1, iy, seed)
	const v01 = _hash(ix, iy + 1, seed)
	const v11 = _hash(ix + 1, iy + 1, seed)

	const top = v00 + (v10 - v00) * fx
	const bot = v01 + (v11 - v01) * fx
	return top + (bot - top) * fy
}

function fractalNoise(x, y, seed, octaves, scale) {
	let total = 0
	let amp = 1
	let freq = 1
	let maxAmp = 0
	for (let i = 0; i < octaves; i++) {
		total += valueNoise(x, y, seed + i * 71, scale / freq) * amp
		maxAmp += amp
		amp *= 0.5
		freq *= 2
	}
	return total / maxAmp
}

// ── Scratch generation ──

function generateScratches(rng, count, size) {
	const scratches = []
	for (let i = 0; i < count; i++) {
		const x0 = rng.randint(0, size - 1)
		const y0 = rng.randint(0, size - 1)
		const angle = rng.uniform(-0.3, 0.3) + rng.choice([0, Math.PI])
		const length = rng.uniform(size * 0.10, size * 0.55)
		const x1 = x0 + Math.cos(angle) * length
		const y1 = y0 + Math.sin(angle) * length
		let width, brightness
		if (i < 4) {
			width = rng.uniform(1.5, 3.0)
			brightness = rng.random() < 0.5
				? rng.uniform(1.18, 1.30)
				: rng.uniform(0.70, 0.82)
		} else {
			width = rng.uniform(0.4, 1.5)
			brightness = rng.random() < 0.7
				? rng.uniform(1.10, 1.20)
				: rng.uniform(0.80, 0.90)
		}
		scratches.push({ x0, y0, x1, y1, width, brightness })
	}
	return scratches
}

function scratchIntensity(px, py, scratches) {
	let result = 1.0
	for (const { x0, y0, x1, y1, width, brightness } of scratches) {
		const dx = x1 - x0
		const dy = y1 - y0
		const lenSq = dx * dx + dy * dy
		if (lenSq < 1e-6) continue
		let t = ((px - x0) * dx + (py - y0) * dy) / lenSq
		t = Math.max(0, Math.min(1, t))
		const projX = x0 + t * dx
		const projY = y0 + t * dy
		const dist = Math.sqrt((px - projX) ** 2 + (py - projY) ** 2)
		if (dist < width) {
			const falloff = 1.0 - dist / width
			result *= 1.0 + (brightness - 1.0) * falloff
		}
	}
	return result
}

// ── Swatch painting ──

function clamp(v) {
	return Math.max(0, Math.min(255, Math.round(v)))
}

function paintSwatchBaseColor(buf, atlasW, swatchSize, swatchName, swatch, rng, scratches) {
	if (!swatch.color) return

	const { col, row, color } = swatch
	const x0 = col * swatchSize
	const y0 = row * swatchSize
	const [r, g, bVal] = color
	const isMetal = (swatch.metallic || 0) > 0.3
	const isRubber = swatchName.includes('Rubber')
	const seed = rng.randint(0, 100000)

	for (let py = 0; py < swatchSize; py++) {
		for (let px = 0; px < swatchSize; px++) {
			const n = fractalNoise(px, py, seed, 3, 24.0)
			let variation = isMetal
				? 1.0 + (n - 0.5) * 0.24
				: 1.0 + (n - 0.5) * 0.08

			if (isMetal) {
				const patch = fractalNoise(px, py, seed + 300, 2, 80.0)
				variation *= 0.88 + patch * 0.24
			}

			let cr = r * variation
			let cg = g * variation
			let cb = bVal * variation

			if (isRubber) {
				const hatch = Math.sin(px * 0.8) * Math.sin(py * 0.8)
				cr += hatch * 0.015
				cg += hatch * 0.015
				cb += hatch * 0.015
			}

			const dx = Math.min(px, swatchSize - 1 - px) / (swatchSize * 0.5)
			const dy = Math.min(py, swatchSize - 1 - py) / (swatchSize * 0.5)
			const edge = Math.min(dx, dy)
			if (isMetal && edge < 0.2) {
				const darken = 0.82 + 0.18 * (edge / 0.2)
				cr *= darken
				cg *= darken
				cb *= darken
			} else if (edge < 0.1) {
				const darken = 0.95 + 0.05 * (edge / 0.1)
				cr *= darken
				cg *= darken
				cb *= darken
			}

			const offset = ((y0 + py) * atlasW + (x0 + px)) * 4
			buf[offset] = clamp(cr * 255)
			buf[offset + 1] = clamp(cg * 255)
			buf[offset + 2] = clamp(cb * 255)
			buf[offset + 3] = 255
		}
	}
}

function paintSwatchOrm(buf, atlasW, swatchSize, swatchName, swatch, rng, scratches) {
	if (!swatch.color) return

	const { col, row } = swatch
	const x0 = col * swatchSize
	const y0 = row * swatchSize
	const roughness = swatch.roughness || 0.5
	const metallic = swatch.metallic || 0.0
	const seed = rng.randint(0, 100000)

	for (let py = 0; py < swatchSize; py++) {
		for (let px = 0; px < swatchSize; px++) {
			const aoNoise = fractalNoise(px, py, seed, 2, 32.0)
			let ao = 1.0 - (1.0 - aoNoise) * 0.06

			const dx = Math.min(px, swatchSize - 1 - px) / (swatchSize * 0.5)
			const dy = Math.min(py, swatchSize - 1 - py) / (swatchSize * 0.5)
			const edge = Math.min(dx, dy)
			if (edge < 0.08) {
				ao *= 0.92 + 0.08 * (edge / 0.08)
			}

			const rNoise = fractalNoise(px, py, seed + 500, 2, 20.0)
			let rVal = roughness + (rNoise - 0.5) * 0.14

			if (scratches.length > 0) {
				const s = scratchIntensity(px, py, scratches)
				if (s !== 1.0) {
					rVal *= Math.max(0.5, 1.0 - Math.abs(s - 1.0) * 0.35)
					ao *= Math.max(0.75, 1.0 - Math.abs(s - 1.0) * 0.5)
				}
			}

			let mVal = metallic
			if (edge < 0.15) {
				const mNoise = fractalNoise(px, py, seed + 800, 1, 16.0)
				mVal = metallic + (mNoise - 0.5) * 0.04
			}

			const offset = ((y0 + py) * atlasW + (x0 + px)) * 4
			buf[offset] = clamp(ao * 255)
			buf[offset + 1] = clamp(rVal * 255)
			buf[offset + 2] = clamp(mVal * 255)
			buf[offset + 3] = 255
		}
	}
}

function paintSwatchEmission(buf, atlasW, swatchSize, swatchName, swatch, rng) {
	if (!swatch.color) return

	const emission = swatch.emission || 0
	if (emission <= 0) return

	const { col, row, color } = swatch
	const x0 = col * swatchSize
	const y0 = row * swatchSize
	const [r, g, bVal] = color
	const seed = rng.randint(0, 100000)

	for (let py = 0; py < swatchSize; py++) {
		for (let px = 0; px < swatchSize; px++) {
			const cx = (px - swatchSize / 2) / (swatchSize / 2)
			const cy = (py - swatchSize / 2) / (swatchSize / 2)
			const dist = Math.sqrt(cx * cx + cy * cy)
			const falloff = Math.max(0, 1.0 - dist * 0.15)

			const n = fractalNoise(px, py, seed, 2, 32.0)
			const variation = 0.92 + n * 0.16

			const intensity = falloff * variation

			const offset = ((y0 + py) * atlasW + (x0 + px)) * 4
			buf[offset] = clamp(r * intensity * 255)
			buf[offset + 1] = clamp(g * intensity * 255)
			buf[offset + 2] = clamp(bVal * intensity * 255)
			buf[offset + 3] = 255
		}
	}
}

// ── Main ──

/**
 * Generate atlas PNGs.
 *
 * @param {string} outputDir   directory to write atlas_*.png into
 * @param {string} [palettePath] path to atlas_palette.json (defaults to outputDir/atlas_palette.json)
 */
export default async function generate(outputDir, palettePath) {
	const resolvedPalette = palettePath || join(outputDir, 'atlas_palette.json')
	const palette = JSON.parse(readFileSync(resolvedPalette, 'utf8'))
	const { width: ATLAS_W, height: ATLAS_H, swatchSize: SWATCH_SIZE } = palette.atlas
	const rng = mulberry32(42)

	// Initialize buffers
	const baseColorBuf = Buffer.alloc(ATLAS_W * ATLAS_H * 4, 0)
	const ormBuf = Buffer.alloc(ATLAS_W * ATLAS_H * 4, 0)
	const emissionBuf = Buffer.alloc(ATLAS_W * ATLAS_H * 4, 0)

	// ORM default: R=255(ao=1), G=128(rough=0.5), B=0(metal=0), A=255
	for (let i = 0; i < ATLAS_W * ATLAS_H; i++) {
		ormBuf[i * 4] = 255
		ormBuf[i * 4 + 1] = 128
		ormBuf[i * 4 + 2] = 0
		ormBuf[i * 4 + 3] = 255
	}

	// Base color default: black opaque
	for (let i = 0; i < ATLAS_W * ATLAS_H; i++) {
		baseColorBuf[i * 4 + 3] = 255
	}

	// Emission default: black opaque
	for (let i = 0; i < ATLAS_W * ATLAS_H; i++) {
		emissionBuf[i * 4 + 3] = 255
	}

	for (const [swatchName, swatch] of Object.entries(palette.swatches)) {
		console.log(`  Painting ${swatchName}...`)
		const isMetal = (swatch.metallic || 0) > 0.3
		const scratches = isMetal ? generateScratches(rng, 12, SWATCH_SIZE) : []
		paintSwatchBaseColor(baseColorBuf, ATLAS_W, SWATCH_SIZE, swatchName, swatch, rng, scratches)
		paintSwatchOrm(ormBuf, ATLAS_W, SWATCH_SIZE, swatchName, swatch, rng, scratches)
		paintSwatchEmission(emissionBuf, ATLAS_W, SWATCH_SIZE, swatchName, swatch, rng)
	}

	const basePath = join(outputDir, palette.textures.baseColor)
	const ormPath = join(outputDir, palette.textures.orm)
	const emitPath = join(outputDir, palette.textures.emission)

	await sharp(baseColorBuf, { raw: { width: ATLAS_W, height: ATLAS_H, channels: 4 } })
		.png()
		.toFile(basePath)
	console.log(`Saved: ${basePath}`)

	await sharp(ormBuf, { raw: { width: ATLAS_W, height: ATLAS_H, channels: 4 } })
		.png()
		.toFile(ormPath)
	console.log(`Saved: ${ormPath}`)

	await sharp(emissionBuf, { raw: { width: ATLAS_W, height: ATLAS_H, channels: 4 } })
		.png()
		.toFile(emitPath)
	console.log(`Saved: ${emitPath}`)
}
