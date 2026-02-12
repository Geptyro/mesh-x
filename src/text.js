/**
 * Text component — renders a string as geometry on a flat surface.
 * Text is centered horizontally around the origin.
 *
 * Supports two font types:
 * - Pixel font: object with { charWidth, charHeight, glyphs } — rendered as tiny quads
 * - TTF/OTF font: loaded via loadFont(path) — rendered as triangulated glyph outlines
 *
 * Surface orientation:
 * - normal: [x,y,z] — face outward normal (default [0,0,1] = +Z up)
 * - direction: [x,y,z] — optional reading direction override
 *
 * When only `normal` is given, reading direction and "up" are auto-derived:
 * vertical text on walls reads left-to-right with Z-up, top-face text reads in +X.
 *
 * @param {Object} props
 * @param {string} props.text
 * @param {Object} props.font — pixel font object OR opentype Font from loadFont()
 * @param {number} props.fontSize — world-space height of the text
 * @param {number[]} [props.normal]    — surface outward normal [x,y,z]
 * @param {number[]} [props.direction] — text reading direction override [x,y,z]
 * @param {string} [props.name]
 * @param {string} [props.swatch]
 * @param {string} [props.uvMode]
 */
import { readFileSync } from 'fs'
import opentype from 'opentype.js'
import earcut from 'earcut'
import GeometryBuilder from './GeometryBuilder.js'
import Mesh from './Mesh.js'

const CURVE_STEPS = 8

/**
 * Load a TTF/OTF font file. Returns an opentype Font object
 * that can be passed as the `font` prop to <Text>.
 */
export function loadFont(path) {
	const buffer = readFileSync(path)
	return opentype.parse(buffer.buffer)
}

function isPixelFont(font) {
	return font && font.glyphs && font.charWidth !== undefined
}

/**
 * Build orthonormal basis {u, v, n} from surface normal.
 * u = reading direction (left-to-right when looking at the surface from outside)
 * v = "up" on the surface (close to world +Z for walls, +Y for floors)
 * n = outward normal
 *
 * Convention: CW winding in (u,v) space → face normal along n.
 */
function buildBasis(normal, direction) {
	// Normalize normal
	const nl = Math.sqrt(normal[0] ** 2 + normal[1] ** 2 + normal[2] ** 2)
	const nx = normal[0] / nl, ny = normal[1] / nl, nz = normal[2] / nl

	// Choose "up" reference for projecting onto surface
	let refX, refY, refZ
	if (Math.abs(nz) > 0.9) {
		refX = 0; refY = 1; refZ = 0
	} else {
		refX = 0; refY = 0; refZ = 1
	}

	// v = project ref onto surface plane → "up" on the surface
	const dot = refX * nx + refY * ny + refZ * nz
	let vx = refX - dot * nx, vy = refY - dot * ny, vz = refZ - dot * nz
	const vl = Math.sqrt(vx * vx + vy * vy + vz * vz)
	vx /= vl; vy /= vl; vz /= vl

	// u = (-n) × v = viewer's right when looking at the face from outside
	// This gives u × v = n (right-handed: CCW in uv → outward normal)
	let ux = -(ny * vz - nz * vy)
	let uy = -(nz * vx - nx * vz)
	let uz = -(nx * vy - ny * vx)

	// If direction hint given, flip u (and v) to align with it
	if (direction) {
		const align = ux * direction[0] + uy * direction[1] + uz * direction[2]
		if (align < 0) {
			ux = -ux; uy = -uy; uz = -uz
			vx = -vx; vy = -vy; vz = -vz
		}
	}

	return { ux, uy, uz, vx, vy, vz, nx, ny, nz }
}

// ── Pixel font rendering ──────────────────────────────────────────────

function pixelTextWidth(str, font, fontSize) {
	const pixelSize = fontSize / font.charHeight
	const charGap = 1
	return (str.length * (font.charWidth + charGap) - charGap) * pixelSize
}

function addPixelText(geo, text, font, fontSize, startU, basis) {
	const pixelSize = fontSize / font.charHeight
	const charGap = 1
	const { charWidth, charHeight, glyphs } = font
	const { ux, uy, uz, vx, vy, vz, nx, ny, nz } = basis
	const off = 0.001
	let cu = startU
	for (const ch of text) {
		const bitmap = glyphs[ch]
		if (!bitmap) { cu += (charWidth + charGap) * pixelSize; continue }
		for (let row = 0; row < charHeight; row++) {
			const bits = bitmap[row]
			for (let col = 0; col < charWidth; col++) {
				if (bits & (1 << (charWidth - 1 - col))) {
					const u0 = cu + col * pixelSize
					const u1 = u0 + pixelSize
					const v0 = -row * pixelSize
					const v1 = v0 - pixelSize
					const i0 = geo.addVertex(u0 * ux + v0 * vx + off * nx, u0 * uy + v0 * vy + off * ny, u0 * uz + v0 * vz + off * nz)
					const i1 = geo.addVertex(u1 * ux + v0 * vx + off * nx, u1 * uy + v0 * vy + off * ny, u1 * uz + v0 * vz + off * nz)
					const i2 = geo.addVertex(u1 * ux + v1 * vx + off * nx, u1 * uy + v1 * vy + off * ny, u1 * uz + v1 * vz + off * nz)
					const i3 = geo.addVertex(u0 * ux + v1 * vx + off * nx, u0 * uy + v1 * vy + off * ny, u0 * uz + v1 * vz + off * nz)
					// CCW in (u,v) → normal along u×v = n
					geo.addFace([i0, i3, i2, i1])
				}
			}
		}
		cu += (charWidth + charGap) * pixelSize
	}
}

// ── TTF/OTF font rendering ───────────────────────────────────────────

function flattenPath(path) {
	const contours = []
	let current = []

	for (const cmd of path.commands) {
		switch (cmd.type) {
			case 'M':
				if (current.length > 0) contours.push(current)
				current = [cmd.x, cmd.y]
				break
			case 'L':
				current.push(cmd.x, cmd.y)
				break
			case 'Q': {
				const px = current[current.length - 2]
				const py = current[current.length - 1]
				for (let i = 1; i <= CURVE_STEPS; i++) {
					const t = i / CURVE_STEPS
					const t1 = 1 - t
					current.push(
						t1 * t1 * px + 2 * t1 * t * cmd.x1 + t * t * cmd.x,
						t1 * t1 * py + 2 * t1 * t * cmd.y1 + t * t * cmd.y,
					)
				}
				break
			}
			case 'C': {
				const px = current[current.length - 2]
				const py = current[current.length - 1]
				for (let i = 1; i <= CURVE_STEPS; i++) {
					const t = i / CURVE_STEPS
					const t1 = 1 - t
					current.push(
						t1 * t1 * t1 * px + 3 * t1 * t1 * t * cmd.x1 +
						3 * t1 * t * t * cmd.x2 + t * t * t * cmd.x,
						t1 * t1 * t1 * py + 3 * t1 * t1 * t * cmd.y1 +
						3 * t1 * t * t * cmd.y2 + t * t * t * cmd.y,
					)
				}
				break
			}
			case 'Z':
				if (current.length > 0) contours.push(current)
				current = []
				break
		}
	}
	if (current.length > 0) contours.push(current)
	return contours
}

function contourArea(coords) {
	let area = 0
	const n = coords.length / 2
	for (let i = 0; i < n; i++) {
		const j = (i + 1) % n
		area += coords[i * 2] * coords[j * 2 + 1]
		area -= coords[j * 2] * coords[i * 2 + 1]
	}
	return area / 2
}

function triangulateContours(contours) {
	if (contours.length === 0) return { vertices: [], indices: [] }

	const outers = []
	const holes = []
	for (const c of contours) {
		if (contourArea(c) > 0) outers.push(c)
		else holes.push(c)
	}

	if (outers.length === 0) {
		for (const c of holes) outers.push(c)
		holes.length = 0
	}

	const coords = []
	const holeIndices = []

	for (const outer of outers) {
		for (let i = 0; i < outer.length; i++) coords.push(outer[i])
	}
	for (const hole of holes) {
		holeIndices.push(coords.length / 2)
		for (let i = 0; i < hole.length; i++) coords.push(hole[i])
	}

	const indices = earcut(coords, holeIndices.length > 0 ? holeIndices : null)
	return { vertices: coords, indices }
}

function addVectorText(geo, text, font, fontSize, startU, basis) {
	const scale = fontSize / font.unitsPerEm
	const { ux, uy, uz, vx, vy, vz, nx, ny, nz } = basis
	const off = 0.001
	let cu = startU

	for (const ch of text) {
		const glyph = font.charToGlyph(ch)
		if (!glyph || glyph.index === 0) {
			cu += (font.charToGlyph(' ')?.advanceWidth || font.unitsPerEm * 0.3) * scale
			continue
		}

		const path = glyph.getPath(0, 0, font.unitsPerEm)
		const contours = flattenPath(path)
		const { vertices, indices } = triangulateContours(contours)

		for (let i = 0; i < indices.length; i += 3) {
			const a = indices[i], b = indices[i + 1], c = indices[i + 2]
			// u = along reading direction, v = up (negate font Y which is screen-down)
			const u0 = cu + vertices[a * 2] * scale, v0 = -vertices[a * 2 + 1] * scale
			const u1 = cu + vertices[b * 2] * scale, v1 = -vertices[b * 2 + 1] * scale
			const u2 = cu + vertices[c * 2] * scale, v2 = -vertices[c * 2 + 1] * scale
			const i0 = geo.addVertex(
				u0 * ux + v0 * vx + off * nx,
				u0 * uy + v0 * vy + off * ny,
				u0 * uz + v0 * vz + off * nz,
			)
			const i1 = geo.addVertex(
				u1 * ux + v1 * vx + off * nx,
				u1 * uy + v1 * vy + off * ny,
				u1 * uz + v1 * vz + off * nz,
			)
			const i2 = geo.addVertex(
				u2 * ux + v2 * vx + off * nx,
				u2 * uy + v2 * vy + off * ny,
				u2 * uz + v2 * vz + off * nz,
			)
			// Earcut CCW → Y-flip makes CW → swap to CCW → normal along u×v = n
			geo.addFace([i0, i2, i1])
		}

		cu += glyph.advanceWidth * scale
	}
}

function vectorTextWidth(text, font, fontSize) {
	const scale = fontSize / font.unitsPerEm
	let w = 0
	for (const ch of text) {
		const glyph = font.charToGlyph(ch)
		w += (glyph?.advanceWidth || font.unitsPerEm * 0.3) * scale
	}
	return w
}

// ── Public API ────────────────────────────────────────────────────────

export function Text({ text, font, fontSize, normal, direction, name, swatch, uvMode }) {
	const n = normal || [0, 0, 1]
	const basis = buildBasis(n, direction)
	const geo = new GeometryBuilder()

	if (isPixelFont(font)) {
		const w = pixelTextWidth(text.toUpperCase(), font, fontSize)
		addPixelText(geo, text.toUpperCase(), font, fontSize, -w / 2, basis)
	} else {
		const w = vectorTextWidth(text, font, fontSize)
		addVectorText(geo, text, font, fontSize, -w / 2, basis)
	}

	return new Mesh({
		name: name || text + '_text',
		geometry: geo,
		swatch,
		uvMode: uvMode || 'box',
		autoSmoothAngle: null,
	})
}
