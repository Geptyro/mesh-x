import Node from './Node.js'

/**
 * Empty node — mount point / locator (no geometry).
 *
 * `accepts` (optional) names the component type this socket can hold (e.g. a
 * Mount_Rocket_* empty sets accepts="Rocket"). It's editor-only metadata: the
 * mesh-x-vscode mounts panel reads it to filter the per-socket component list.
 * It never enters the GLB.
 */
export default class Empty extends Node {
	constructor({ name, position, rotation, accepts } = {}) {
		super({ name, position, rotation })
		this.accepts = accepts || null
	}
}
