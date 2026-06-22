/**
 * BarrelCluster — N hollow barrels around a central shaft, with a ROTATION
 * animation that spins them around the barrel axis. The gatling gun's barrels,
 * as a standalone mesh-x example.
 *
 * Animation: RotationAnimation around Y by exactly 2π/barrelCount, so when the
 * loop completes, barrel B sits where barrel B+1 was → seamless continuous spin.
 *
 * Z-up convention: barrels run along the Y axis (y=0 back, y=length muzzle).
 *
 * Build with: node build.js   (writes 05-gatling.glb)
 */
import h from 'mesh-x/h.js'
import { Scene, GeometryBuilder, Mesh, RotationAnimation } from 'mesh-x'

export default function BarrelCluster({
	barrelCount = 6,
	length = 1.6,
	barrelRadius = 0.12,
	clusterRadius = 0.28,
	segs = 16,
	supportY = 0.5,
	spinDuration = 0.15,
	material = { color: '#6a6f78', metalness: 0.85, roughness: 0.35 },
}) {
	const geo = new GeometryBuilder()
	const innerRatio = 0.70
	const rInner = barrelRadius * innerRatio
	const shaftRadius = barrelRadius * 0.8
	const discRadius = clusterRadius + barrelRadius * 1.1

	buildShaft(geo, shaftRadius, length, segs)

	for (let b = 0; b < barrelCount; b++) {
		const theta = 2 * Math.PI * b / barrelCount
		const ox = clusterRadius * Math.cos(theta)
		const oz = clusterRadius * Math.sin(theta)
		buildHollowBarrel(geo, ox, oz, barrelRadius, rInner, length, segs)
	}

	buildEndDisc(geo, shaftRadius, discRadius, 0, segs * 2, false)
	buildSupportRing(geo, clusterRadius, barrelRadius, shaftRadius, length * supportY, segs)

	return (
		<Scene name="BarrelCluster">
			<Mesh
				name="BarrelCluster"
				geometry={geo}
				material={material}
				uvMode="box"
				animation={new RotationAnimation({
					name: 'BarrelSpin',
					duration: spinDuration,
					axis: [0, 1, 0],
					angle: 2 * Math.PI / barrelCount,
				})}
			/>
		</Scene>
	)
}

function buildShaft(geo, radius, length, segs) {
	const backRing = []
	const frontRing = []
	for (let i = 0; i < segs; i++) {
		const a = 2 * Math.PI * i / segs
		const cx = Math.cos(a) * radius
		const cz = Math.sin(a) * radius
		backRing.push(geo.addVertex(cx, 0, cz))
		frontRing.push(geo.addVertex(cx, length, cz))
	}
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([frontRing[i], frontRing[j], backRing[j], backRing[i]])
	}
	const backCenter = geo.addVertex(0, 0, 0)
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([backCenter, backRing[i], backRing[j]])
	}
	const frontCenter = geo.addVertex(0, length, 0)
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([frontCenter, frontRing[j], frontRing[i]])
	}
}

function buildHollowBarrel(geo, ox, oz, outerR, innerR, length, segs) {
	const outerBack = [], innerBack = [], outerFront = [], innerFront = []
	for (let i = 0; i < segs; i++) {
		const a = 2 * Math.PI * i / segs
		const cx = Math.cos(a), cz = Math.sin(a)
		outerBack.push(geo.addVertex(ox + cx * outerR, 0, oz + cz * outerR))
		innerBack.push(geo.addVertex(ox + cx * innerR, 0, oz + cz * innerR))
		outerFront.push(geo.addVertex(ox + cx * outerR, length, oz + cz * outerR))
		innerFront.push(geo.addVertex(ox + cx * innerR, length, oz + cz * innerR))
	}
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([outerFront[i], outerFront[j], outerBack[j], outerBack[i]])
		geo.addFace([innerBack[i], innerBack[j], innerFront[j], innerFront[i]])
	}
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([innerBack[j], innerBack[i], outerBack[i], outerBack[j]])
	}
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([innerFront[i], innerFront[j], outerFront[j], outerFront[i]])
	}
}

function buildEndDisc(geo, innerR, outerR, y, segs, frontFacing) {
	const innerRing = [], outerRing = []
	for (let i = 0; i < segs; i++) {
		const a = 2 * Math.PI * i / segs
		const cx = Math.cos(a), cz = Math.sin(a)
		innerRing.push(geo.addVertex(cx * innerR, y, cz * innerR))
		outerRing.push(geo.addVertex(cx * outerR, y, cz * outerR))
	}
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		if (frontFacing) geo.addFace([innerRing[i], innerRing[j], outerRing[j], outerRing[i]])
		else geo.addFace([innerRing[j], innerRing[i], outerRing[i], outerRing[j]])
	}
}

function buildSupportRing(geo, clusterRadius, barrelRadius, shaftRadius, y, segs) {
	const outerR = clusterRadius + barrelRadius * 1.1
	const thickness = barrelRadius * 0.4
	const yBack = y - thickness / 2
	const yFront = y + thickness / 2
	const ringSegs = segs * 2
	const innerBack = [], outerBack = [], innerFront = [], outerFront = []
	for (let i = 0; i < ringSegs; i++) {
		const a = 2 * Math.PI * i / ringSegs
		const cx = Math.cos(a), cz = Math.sin(a)
		innerBack.push(geo.addVertex(cx * shaftRadius, yBack, cz * shaftRadius))
		outerBack.push(geo.addVertex(cx * outerR, yBack, cz * outerR))
		innerFront.push(geo.addVertex(cx * shaftRadius, yFront, cz * shaftRadius))
		outerFront.push(geo.addVertex(cx * outerR, yFront, cz * outerR))
	}
	for (let i = 0; i < ringSegs; i++) {
		const j = (i + 1) % ringSegs
		geo.addFace([outerFront[i], outerFront[j], outerBack[j], outerBack[i]])
		geo.addFace([innerBack[i], innerBack[j], innerFront[j], innerFront[i]])
		geo.addFace([innerBack[j], innerBack[i], outerBack[i], outerBack[j]])
		geo.addFace([innerFront[i], innerFront[j], outerFront[j], outerFront[i]])
	}
}
