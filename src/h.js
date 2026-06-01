import Scene from './Scene.js'
import Empty from './Empty.js'
import Group from './Group.js'
import Cutout from './Cutout.js'
import Mesh from './Mesh.js'
import Bone from './Bone.js'
import Skin from './Skin.js'
import Node from './Node.js'
import { TranslationAnimation, MorphAnimation, RotationAnimation } from './animations.js'
import { FrameAnimation, RigGroup } from './frameAnimation.js'

const ANIMATION_TYPES = [TranslationAnimation, MorphAnimation, RotationAnimation]

/** Node base fields to exclude when forwarding Cutout props. */
const NODE_KEYS = new Set(['name', 'position', 'rotation', 'scale', 'children', 'parent', 'animation'])

/**
 * Recursively extract Cutout nodes from a node tree,
 * accumulating position offsets through Groups.
 */
function extractCutouts(node, out, offset) {
	if (node instanceof Cutout) {
		const [px, py, pz] = node.position || [0, 0, 0]
		const entry = { cx: offset[0] + px, cy: offset[1] + py, cz: offset[2] + pz }
		for (const key of Object.keys(node)) {
			if (!NODE_KEYS.has(key)) entry[key] = node[key]
		}
		out.push(entry)
		return true // consumed — don't add to tree
	}
	if (node instanceof Group) {
		const [px, py, pz] = node.position || [0, 0, 0]
		const childOffset = [offset[0] + px, offset[1] + py, offset[2] + pz]
		const remaining = []
		for (const child of node.children) {
			if (!extractCutouts(child, out, childOffset)) {
				remaining.push(child)
			}
		}
		node.children = remaining
	}
	return false
}

export default function h(type, props, ...children) {
	const flat = children.flat(Infinity).filter(Boolean)

	if (type === Scene) {
		const scene = new Scene({ name: props?.name })
		for (const c of flat) scene.add(c)
		return scene
	}
	if (type === Empty) return new Empty(props)
	if (type === Cutout) return new Cutout(props)
	if (ANIMATION_TYPES.includes(type)) return new type(props || {})
	if (type === FrameAnimation) return new FrameAnimation(props || {})
	if (type === RigGroup) {
		const rg = new RigGroup(props || {})
		for (const c of flat) rg.add(c)
		return rg
	}
	if (type === Mesh) {
		const mesh = new Mesh(props || {})
		for (const c of flat) mesh.add(c)
		return mesh
	}
	if (type === Group) {
		const group = new Group(props || {})
		for (const c of flat) group.add(c)
		return group
	}
	if (type === Bone) {
		const bone = new Bone(props || {})
		for (const c of flat) bone.add(c)
		return bone
	}
	if (type === Skin) {
		const p = props || {}
		const skin = new Skin(p)

		// New mode: Bone children with nested Meshes (auto-skinning)
		// Old mode: explicit skeleton prop with flat Mesh children
		const rootBone = !p.skeleton && flat.find(c => c instanceof Bone)
		if (rootBone) {
			skin.skeleton = rootBone
			let boneIndex = 0
			const meshes = []
			const mountEmpties = []

			function walkBone(bone, accPos) {
				const idx = boneIndex++
				const [bx, by, bz] = bone.position || [0, 0, 0]
				const pos = [accPos[0] + bx, accPos[1] + by, accPos[2] + bz]
				const remaining = []
				for (const child of bone.children) {
					if (child instanceof Mesh) {
						if (child.geometry && !child.geometry.hasSkinning) {
							child.geometry.assignBone(0, child.geometry.vertexCount, idx)
						}
						// Bake mesh position into geometry for skinned meshes
						// (mesh node position doesn't work correctly with glTF skinning)
						if (child.position && child.geometry) {
							const [px, py, pz] = child.position
							if (px || py || pz) {
								child.geometry.translate(px, py, pz)
								child.position = null
							}
						}
						meshes.push(child)
					} else if (child instanceof Empty && child.name?.startsWith('Mount_')) {
						// Extract mount empties from bone tree with accumulated position
						const [ex, ey, ez] = child.position || [0, 0, 0]
						child.position = [pos[0] + ex, pos[1] + ey, pos[2] + ez]
						mountEmpties.push(child)
					} else {
						remaining.push(child)
					}
				}
				bone.children = remaining
				for (const child of remaining) {
					if (child instanceof Bone) walkBone(child, pos)
				}
			}

			walkBone(rootBone, [0, 0, 0])
			for (const m of meshes) skin.add(m)
			for (const m of mountEmpties) skin.add(m)
			// Also add non-Bone children directly to skin (e.g. mount empties)
			for (const c of flat) {
				if (c !== rootBone) skin.add(c)
			}
		} else {
			for (const c of flat) skin.add(c)
		}

		return skin
	}

	const { position, rotation, scale, ...partProps } = props || {}

	// Extract Cutout and Animation nodes from children before calling the part function
	const cutouts = []
	const kept = []
	let animation = null
	for (const child of flat) {
		if (ANIMATION_TYPES.some(T => child instanceof T)) {
			animation = child
		} else if (!extractCutouts(child, cutouts, [0, 0, 0])) {
			kept.push(child)
		}
	}
	if (cutouts.length > 0) partProps.cutouts = cutouts
	if (kept.length > 0) partProps.children = kept

	const result = type(partProps)
	const node = result instanceof Node ? result : result.mesh
	if (position) node.position = position
	if (rotation) node.rotation = rotation
	if (scale) node.scale = scale
	if (animation) node.animation = animation
	for (const c of kept) {
		if (!(c instanceof FrameAnimation)) node.add(c)
	}
	return node
}
