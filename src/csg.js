import GeometryBuilder from './GeometryBuilder.js'

const EPS = 1e-5

const COPLANAR = 0
const FRONT = 1
const BACK = 2
const SPANNING = 3

function planeFromPoints(a, b, c) {
	const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2]
	const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2]
	let nx = aby * acz - abz * acy
	let ny = abz * acx - abx * acz
	let nz = abx * acy - aby * acx
	const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
	nx /= len; ny /= len; nz /= len
	return { nx, ny, nz, w: nx * a[0] + ny * a[1] + nz * a[2] }
}

function classifyVertex(plane, point) {
	const d = plane.nx * point[0] + plane.ny * point[1] + plane.nz * point[2] - plane.w
	if (d > EPS) return FRONT
	if (d < -EPS) return BACK
	return COPLANAR
}

function splitPolygon(plane, polygon, coFront, coBack, front, back) {
	const types = []
	let polyType = 0
	for (let i = 0; i < polygon.vertices.length; i++) {
		const t = classifyVertex(plane, polygon.vertices[i])
		polyType |= t
		types.push(t)
	}

	switch (polyType) {
		case COPLANAR: {
			const dot = polygon.plane.nx * plane.nx +
				polygon.plane.ny * plane.ny +
				polygon.plane.nz * plane.nz
			if (dot > 0) coFront.push(polygon)
			else coBack.push(polygon)
			break
		}
		case FRONT:
			front.push(polygon)
			break
		case BACK:
			back.push(polygon)
			break
		case SPANNING: {
			const f = [], b = []
			const verts = polygon.vertices
			for (let i = 0; i < verts.length; i++) {
				const j = (i + 1) % verts.length
				const ti = types[i], tj = types[j]
				const vi = verts[i], vj = verts[j]

				if (ti !== BACK) f.push(vi)
				if (ti !== FRONT) b.push(vi)

				if ((ti | tj) === SPANNING) {
					const di = plane.nx * vi[0] + plane.ny * vi[1] + plane.nz * vi[2] - plane.w
					const dj = plane.nx * vj[0] + plane.ny * vj[1] + plane.nz * vj[2] - plane.w
					const t = di / (di - dj)
					const mid = [
						vi[0] + (vj[0] - vi[0]) * t,
						vi[1] + (vj[1] - vi[1]) * t,
						vi[2] + (vj[2] - vi[2]) * t,
					]
					f.push(mid)
					b.push(mid)
				}
			}
			if (f.length >= 3) front.push({ vertices: f, plane: polygon.plane })
			if (b.length >= 3) back.push({ vertices: b, plane: polygon.plane })
			break
		}
	}
}

function buildBSP(polygons) {
	if (polygons.length === 0) return null
	const node = {
		plane: polygons[0].plane,
		front: null,
		back: null,
		polygons: [],
	}
	const front = [], back = []
	for (let i = 0; i < polygons.length; i++) {
		splitPolygon(node.plane, polygons[i], node.polygons, node.polygons, front, back)
	}
	if (front.length > 0) node.front = buildBSP(front)
	if (back.length > 0) node.back = buildBSP(back)
	return node
}

function allPolygons(node) {
	if (!node) return []
	let polys = node.polygons.slice()
	if (node.front) polys = polys.concat(allPolygons(node.front))
	if (node.back) polys = polys.concat(allPolygons(node.back))
	return polys
}

function clipPolygons(node, polygons) {
	if (!node) return polygons.slice()
	let front = [], back = []
	for (let i = 0; i < polygons.length; i++) {
		splitPolygon(node.plane, polygons[i], front, back, front, back)
	}
	front = clipPolygons(node.front, front)
	back = node.back ? clipPolygons(node.back, back) : []
	return front.concat(back)
}

function clipTo(a, b) {
	a.polygons = clipPolygons(b, a.polygons)
	if (a.front) clipTo(a.front, b)
	if (a.back) clipTo(a.back, b)
}

function invert(node) {
	if (!node) return
	for (let i = 0; i < node.polygons.length; i++) {
		const p = node.polygons[i]
		p.vertices = p.vertices.slice().reverse()
		p.plane = { nx: -p.plane.nx, ny: -p.plane.ny, nz: -p.plane.nz, w: -p.plane.w }
	}
	node.plane = { nx: -node.plane.nx, ny: -node.plane.ny, nz: -node.plane.nz, w: -node.plane.w }
	if (node.front) invert(node.front)
	if (node.back) invert(node.back)
	const tmp = node.front
	node.front = node.back
	node.back = tmp
}

function geoToPolygons(geo) {
	const polys = []
	for (const face of geo._faces) {
		const verts = face.map(idx => geo.getVertex(idx))
		const plane = planeFromPoints(verts[0], verts[1], verts[2])
		polys.push({ vertices: verts, plane })
	}
	return polys
}

function polygonsToGeo(polygons) {
	const geo = new GeometryBuilder()
	const vertMap = new Map()

	function key(v) {
		return v[0].toFixed(8) + ',' + v[1].toFixed(8) + ',' + v[2].toFixed(8)
	}

	function getIndex(v) {
		const k = key(v)
		let idx = vertMap.get(k)
		if (idx === undefined) {
			idx = geo.addVertex(v[0], v[1], v[2])
			vertMap.set(k, idx)
		}
		return idx
	}

	for (const poly of polygons) {
		const verts = poly.vertices
		if (verts.length < 3) continue
		// Fan-triangulate polygons with more than 3 vertices
		const i0 = getIndex(verts[0])
		for (let i = 1; i < verts.length - 1; i++) {
			const i1 = getIndex(verts[i])
			const i2 = getIndex(verts[i + 1])
			if (i0 !== i1 && i1 !== i2 && i2 !== i0) {
				geo.addFace([i0, i1, i2])
			}
		}
	}

	return geo
}

/**
 * CSG subtract: A - B.
 * Returns a new GeometryBuilder containing the result.
 *
 * @param {GeometryBuilder} geoA
 * @param {GeometryBuilder} geoB
 * @returns {GeometryBuilder}
 */
export default function subtract(geoA, geoB) {
	const a = buildBSP(geoToPolygons(geoA))
	const b = buildBSP(geoToPolygons(geoB))

	invert(a)
	clipTo(a, b)
	clipTo(b, a)
	invert(b)
	clipTo(b, a)
	invert(b)
	invert(a)

	// B's cavity walls must face inward — Evan Wallace's algorithm
	// merges B into A's tree before the final invert(a), so B gets
	// inverted too. We merge after, so invert B explicitly.
	invert(b)

	const merged = allPolygons(a).concat(allPolygons(b))
	return polygonsToGeo(merged)
}
