/**
 * Animation channel descriptors.
 *
 * Each class describes a single animation channel on a node.
 * `name` and `duration` are optional — when the mesh is inside a
 * Group with `duration`, the group provides those values.
 */

export class TranslationAnimation {
	constructor({ name, duration, delta }) {
		this.name = name || null
		this.duration = duration || null
		this.delta = delta
	}
}

export class MorphAnimation {
	constructor({ name, duration } = {}) {
		this.name = name || null
		this.duration = duration || null
	}
}

export class RotationAnimation {
	constructor({ name, duration, axis, angle, pingpong }) {
		this.name = name || null
		this.duration = duration || null
		this.axis = axis
		this.angle = angle
		// pingpong: bake a 3-keyframe pendulum (-angle → +angle → -angle) so a plain
		// looping clip swings BOTH ways (a bell, a pendulum). Default = one-way 0→angle.
		this.pingpong = pingpong || false
	}
}
