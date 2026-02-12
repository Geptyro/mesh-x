import { createHash } from 'crypto'

export function quantize(v) {
	return Math.round(v * 1e6)
}

export function deduplicateVertices(positions, normals, uvs, triCount, morphTargets, joints, weights) {
	const map = new Map()
	const uniquePos = []
	const uniqueNorm = []
	const uniqueUv = []
	const indices = new Array(triCount)
	const uniqueMorphDeltas = morphTargets ? morphTargets.map(() => []) : []
	const uniqueJoints = joints ? [] : null
	const uniqueWeights = weights ? [] : null
	let uniqueCount = 0

	for (let i = 0; i < triCount; i++) {
		const pi = i * 3, ui = i * 2, ji = i * 4
		let key = quantize(positions[pi]) + ',' + quantize(positions[pi + 1]) + ',' +
			quantize(positions[pi + 2]) + ',' + quantize(normals[pi]) + ',' +
			quantize(normals[pi + 1]) + ',' + quantize(normals[pi + 2]) + ',' +
			quantize(uvs[ui]) + ',' + quantize(uvs[ui + 1])

		if (joints) {
			key += ',' + joints[ji] + ',' + joints[ji + 1] + ',' + joints[ji + 2] + ',' + joints[ji + 3] +
				',' + quantize(weights[ji]) + ',' + quantize(weights[ji + 1]) + ',' +
				quantize(weights[ji + 2]) + ',' + quantize(weights[ji + 3])
		}

		let idx = map.get(key)
		if (idx === undefined) {
			idx = uniqueCount++
			map.set(key, idx)
			uniquePos.push(positions[pi], positions[pi + 1], positions[pi + 2])
			uniqueNorm.push(normals[pi], normals[pi + 1], normals[pi + 2])
			uniqueUv.push(uvs[ui], uvs[ui + 1])
			for (let m = 0; m < uniqueMorphDeltas.length; m++) {
				uniqueMorphDeltas[m].push(morphTargets[m][pi], morphTargets[m][pi + 1], morphTargets[m][pi + 2])
			}
			if (joints) {
				uniqueJoints.push(joints[ji], joints[ji + 1], joints[ji + 2], joints[ji + 3])
				uniqueWeights.push(weights[ji], weights[ji + 1], weights[ji + 2], weights[ji + 3])
			}
		}
		indices[i] = idx
	}

	return {
		positions: new Float32Array(uniquePos),
		normals: new Float32Array(uniqueNorm),
		uvs: new Float32Array(uniqueUv),
		indices,
		vertexCount: uniqueCount,
		morphTargets: uniqueMorphDeltas.map(d => new Float32Array(d)),
		joints: uniqueJoints ? new Uint8Array(uniqueJoints) : null,
		weights: uniqueWeights ? new Float32Array(uniqueWeights) : null,
	}
}

export function hashGeometry(positions, normals, uvs, morphTargets) {
	const hash = createHash('md5')
	hash.update(new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength))
	hash.update(new Uint8Array(normals.buffer, normals.byteOffset, normals.byteLength))
	hash.update(new Uint8Array(uvs.buffer, uvs.byteOffset, uvs.byteLength))
	for (const mt of morphTargets) {
		hash.update(new Uint8Array(mt.buffer, mt.byteOffset, mt.byteLength))
	}
	return hash.digest('hex')
}
