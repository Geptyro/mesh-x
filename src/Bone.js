import Node from './Node.js'

/**
 * Skeleton joint node.
 * Bones form a parent-child hierarchy representing a skeleton.
 * In glTF output, bones become nodes with `children` arrays (not flattened).
 */
export default class Bone extends Node {
	constructor({ name, position, rotation } = {}) {
		super({ name, position, rotation })
	}
}
