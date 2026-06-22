/**
 * Material normalization for the atlas-free (color) export path.
 *
 * A mesh's `material` may be:
 *   - a color string: '#ff8800', '#f80', 'rgb(255,136,0)'  (shorthand for { color })
 *   - an array [r,g,b] or [r,g,b,a] in 0..1
 *   - an object { color, metalness, roughness, emissive, opacity }
 *
 * This module turns any of those into a canonical PBR descriptor and a stable
 * string key so writeGlb can emit one glTF material per distinct material and
 * group primitives by it.
 */

const DEFAULT_COLOR = [0.8, 0.8, 0.8, 1] // glTF-ish neutral grey

// Parse a CSS-ish color string to linear-ish [r,g,b,a] in 0..1.
// (We treat hex as already in the factor space glTF baseColorFactor expects;
// authors pick the numbers they want — no sRGB conversion surprises.)
function parseColorString(str) {
	const s = str.trim().toLowerCase()

	// #rgb / #rgba / #rrggbb / #rrggbbaa
	if (s[0] === '#') {
		let hex = s.slice(1)
		if (hex.length === 3 || hex.length === 4) {
			hex = hex.split('').map(c => c + c).join('')
		}
		if (hex.length === 6 || hex.length === 8) {
			const r = parseInt(hex.slice(0, 2), 16) / 255
			const g = parseInt(hex.slice(2, 4), 16) / 255
			const b = parseInt(hex.slice(4, 6), 16) / 255
			const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
			return [r, g, b, a]
		}
	}

	// rgb(r,g,b) / rgba(r,g,b,a) with 0..255 channels (a is 0..1)
	const m = s.match(/^rgba?\(([^)]+)\)$/)
	if (m) {
		const parts = m[1].split(',').map(p => parseFloat(p.trim()))
		if (parts.length >= 3) {
			return [parts[0] / 255, parts[1] / 255, parts[2] / 255, parts.length >= 4 ? parts[3] : 1]
		}
	}

	throw new Error(`[mesh-x] Unrecognized color string: '${str}'`)
}

function toRGBA(color) {
	if (color == null) return DEFAULT_COLOR.slice()
	if (typeof color === 'string') return parseColorString(color)
	if (Array.isArray(color)) {
		const [r = 0, g = 0, b = 0, a = 1] = color
		return [r, g, b, a]
	}
	throw new Error(`[mesh-x] Unsupported color value: ${JSON.stringify(color)}`)
}

/**
 * Normalize a mesh.material spec into a canonical PBR descriptor:
 *   { baseColorFactor:[r,g,b,a], metallic, roughness, emissive:[r,g,b] }
 */
export function normalizeMaterial(spec) {
	// Bare color (string or array) → just a base color.
	if (spec == null || typeof spec === 'string' || Array.isArray(spec)) {
		return {
			baseColorFactor: toRGBA(spec),
			metallic: 0,
			roughness: 1,
			emissive: [0, 0, 0],
		}
	}

	// Object form { color, metalness, roughness, emissive, opacity }
	const baseColorFactor = toRGBA(spec.color)
	if (typeof spec.opacity === 'number') baseColorFactor[3] = spec.opacity
	const emissive = spec.emissive != null ? toRGBA(spec.emissive).slice(0, 3) : [0, 0, 0]
	return {
		baseColorFactor,
		metallic: typeof spec.metalness === 'number' ? spec.metalness : 0,
		roughness: typeof spec.roughness === 'number' ? spec.roughness : 1,
		emissive,
	}
}

/** Stable key for grouping meshes/faces that share a material. */
export function materialKey(normalized) {
	const c = normalized.baseColorFactor.map(n => +n.toFixed(4)).join(',')
	const e = normalized.emissive.map(n => +n.toFixed(4)).join(',')
	return `${c}|${normalized.metallic}|${normalized.roughness}|${e}`
}

/** Build the glTF material object for a normalized descriptor. */
export function toGltfMaterial(normalized, name) {
	const mat = {
		name,
		pbrMetallicRoughness: {
			baseColorFactor: normalized.baseColorFactor,
			metallicFactor: normalized.metallic,
			roughnessFactor: normalized.roughness,
		},
	}
	const [er, eg, eb] = normalized.emissive
	if (er || eg || eb) mat.emissiveFactor = [er, eg, eb]
	// Alpha < 1 → blend mode so transparency actually shows in viewers.
	if (normalized.baseColorFactor[3] < 1) mat.alphaMode = 'BLEND'
	return mat
}
