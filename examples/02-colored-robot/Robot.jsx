/**
 * Robot — a parametric multi-part shape, built via the mesh-x pipeline.
 *
 * Pipeline form: default-export component taking props (schema in Robot.meshx.json),
 * imports `h` for JSX, no writeGlb (the pipeline writes the GLB). Parts sharing a
 * material merge into one primitive on export → one draw call per distinct material,
 * no atlas. Z-up authoring (x=left/right, y=front/back, z=up).
 *
 * Build with: node build.js
 */
import h from 'mesh-x/h.js'
import { Scene, Box } from 'mesh-x'

// <Box> centered at X=0 with extents (hx, ±hy, ±hz), shifted to cx via position.
const Part = ({ material, cx, cy, cz, hx, hy, hz }) => (
	<Box
		material={material}
		position={[cx, 0, 0]}
		hx={hx}
		yBack={cy - hy} yFront={cy + hy}
		zBot={cz - hz} zTop={cz + hz}
	/>
)

export default function Robot({ eyeGlow = '#ff3030', metalness = 0.8 }) {
	const STEEL = { color: '#9aa3ad', metalness, roughness: 0.35 }
	const DARK = { color: '#22262b', metalness: 0.2, roughness: 0.7 }
	const EYE = { color: '#0a0a0a', emissive: eyeGlow }
	return (
		<Scene name="Robot">
			<Part material={STEEL} cx={0} cy={0} cz={0.9} hx={0.4} hy={0.25} hz={0.5} />
			<Part material={STEEL} cx={0} cy={0} cz={1.55} hx={0.25} hy={0.22} hz={0.22} />
			<Part material={DARK} cx={-0.5} cy={0} cz={0.9} hx={0.09} hy={0.09} hz={0.35} />
			<Part material={DARK} cx={0.5} cy={0} cz={0.9} hx={0.09} hy={0.09} hz={0.35} />
			<Part material={DARK} cx={-0.18} cy={0} cz={0.3} hx={0.11} hy={0.11} hz={0.45} />
			<Part material={DARK} cx={0.18} cy={0} cz={0.3} hx={0.11} hy={0.11} hz={0.45} />
			<Part material={EYE} cx={-0.1} cy={-0.22} cz={1.58} hx={0.05} hy={0.02} hz={0.05} />
			<Part material={EYE} cx={0.1} cy={-0.22} cz={1.58} hx={0.05} hy={0.02} hz={0.05} />
		</Scene>
	)
}
