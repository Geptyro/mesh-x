import Node from './Node.js'

/**
 * Cutout marker node — declares a rectangular hole in the parent mesh's face.
 *
 * Must be a descendant (direct child or nested in Groups) of the mesh to cut.
 * h.js extracts Cutout nodes from children before calling the part function,
 * and injects them as `cutouts` props with accumulated position offsets.
 *
 * Generic: all props (except position) are forwarded as-is to the part function.
 *
 * Box cutouts:    { face, hx, hy, hz, depth }
 * Extrude cutouts: { edge, cu, cv, hu, hv, depth, dir }
 */
export default class Cutout extends Node {
	constructor(props = {}) {
		super({ position: props.position })
		const { position, ...rest } = props || {}
		Object.assign(this, rest)
	}
}
