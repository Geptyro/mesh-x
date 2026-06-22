import { coincidentDead, filterGeometries } from './cullCoincident.js'
import { occludedDead } from './cullOccluded.js'

// A mesh opts out of all hidden-face culling — neither candidate nor occluder —
// with `cullHidden: false`. Use it for parts whose interior can be revealed at
// runtime by gameplay the build can't see (destructible walls, removable panels,
// openable hatches that aren't modelled as a separate animated node).
function isCullable(entry) {
	return entry.node.cullHidden !== false
}

function mergeDead(into, from) {
	for (const [ei, set] of from) {
		let s = into.get(ei)
		if (!s) { s = new Set(); into.set(ei, s) }
		for (const fi of set) s.add(fi)
	}
}

/**
 * Remove static faces that no exterior camera can ever see, in two passes:
 *
 *   1. coincident — exact internal seams between abutting solids (cheap, exact).
 *   2. occluded   — faces fully enclosed by other static geometry (raycast).
 *
 * Static-only: animated / morphed / skinned / `separate` meshes are excluded by
 * the caller (they may move to reveal geometry), so a face that an animation
 * could expose is never a candidate, and a moving part never occludes. Meshes
 * flagged `cullHidden: false` are likewise left untouched on both counts.
 *
 * @param {Array} entries static mesh entries (writeGlb's staticEntries)
 * @param {object} [opts]
 * @param {boolean} [opts.coincident=true]
 * @param {boolean} [opts.occluded=true]
 * @param {number}  [opts.rays] occlusion ray-fan size
 * @param {number}  [opts.sampleInset] occlusion sample inset
 * @returns {{ geoByEntry: Map, culledFaces: number, coincidentFaces: number, occludedFaces: number }}
 */
export function cullStaticHidden(entries, opts = {}) {
	const doCoincident = opts.coincident !== false
	const doOccluded = opts.occluded !== false

	const dead = new Map()
	let coincidentFaces = 0
	let occludedFaces = 0

	if (doCoincident) {
		const r = coincidentDead(entries, isCullable)
		mergeDead(dead, r.deadByEntry)
		coincidentFaces = r.culledFaces
	}
	if (doOccluded) {
		const r = occludedDead(entries, {
			skip: dead,
			isCullable,
			rays: opts.rays,
			sampleInset: opts.sampleInset,
		})
		mergeDead(dead, r.deadByEntry)
		occludedFaces = r.occludedFaces
	}

	return {
		geoByEntry: filterGeometries(entries, dead),
		culledFaces: coincidentFaces + occludedFaces,
		coincidentFaces,
		occludedFaces,
	}
}
