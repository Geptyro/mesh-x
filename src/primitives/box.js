import applyCutouts from './cutout.js'

/**
 * Box primitive with optional cutouts.
 *
 * @param {GeometryBuilder} geo
 * @param {object} opts
 * @param {number} opts.yBack
 * @param {number} opts.yFront
 * @param {number} opts.hx - half-extent in X (box spans -hx to +hx)
 * @param {number} opts.zTop
 * @param {number} opts.zBot
 * @param {object[]} [opts.cutouts=[]] - array of { face, cy, cz, hy, hz, depth }
 * @returns {{ left: number[], right: number[] }} vertex indices per side
 */
export default function box(geo, {
	yBack, yFront, hx, zTop, zBot,
	cutouts = [],
}) {
	const leftCutouts = cutouts.filter(c => c.face === 'left')
	const bottomCutouts = cutouts.filter(c => c.face === 'bottom')

	const v = [
		geo.addVertex(-hx, yBack, zBot),   // 0
		geo.addVertex(hx, yBack, zBot),     // 1
		geo.addVertex(hx, yBack, zTop),     // 2
		geo.addVertex(-hx, yBack, zTop),    // 3
		geo.addVertex(-hx, yFront, zBot),   // 4
		geo.addVertex(hx, yFront, zBot),    // 5
		geo.addVertex(hx, yFront, zTop),    // 6
		geo.addVertex(-hx, yFront, zTop),   // 7
	]

	geo.addFace([v[1], v[2], v[3], v[0]])  // back
	geo.addFace([v[7], v[6], v[5], v[4]])  // front
	geo.addFace([v[6], v[7], v[3], v[2]])  // top

	if (bottomCutouts.length > 0) {
		applyCutouts(geo,
			[[yFront, -hx], [yFront, hx], [yBack, hx], [yBack, -hx]],
			bottomCutouts.map(c => ({ cu: c.cy, cv: c.cx, hu: c.hy, hv: c.hx, depth: c.depth })),
			(y, x) => [x, y, zBot],
			[0, 0, 1]
		)
	} else {
		geo.addFace([v[4], v[5], v[1], v[0]])  // bottom
	}

	if (leftCutouts.length > 0) {
		applyCutouts(geo,
			[[yBack, zTop], [yFront, zTop], [yFront, zBot], [yBack, zBot]],
			leftCutouts.map(c => ({ cu: c.cy, cv: c.cz, hu: c.hy, hv: c.hz, depth: c.depth })),
			(y, z) => [-hx, y, z],
			[1, 0, 0]
		)
	} else {
		geo.addFace([v[3], v[7], v[4], v[0]])  // left
	}

	geo.addFace([v[5], v[6], v[2], v[1]])  // right

	return {
		left: [v[0], v[4], v[7], v[3]],
		right: [v[1], v[5], v[6], v[2]]
	}
}
