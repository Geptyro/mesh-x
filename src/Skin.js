import Node from './Node.js'

/**
 * Skin node — ties a skeleton (Bone hierarchy) to child meshes.
 *
 * Children of Skin are the meshes that use this skeleton.
 * The `skeleton` property references the root Bone of the joint hierarchy.
 *
 * Usage in JSX:
 *   <Skin skeleton={rootBone}>
 *     <Mesh geometry={bodyGeo} swatch="Armor_Dark" />
 *   </Skin>
 */
export default class Skin extends Node {
	constructor({ name, skeleton } = {}) {
		super({ name })
		this.skeleton = skeleton // root Bone node
	}
}
