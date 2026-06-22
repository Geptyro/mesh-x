/**
 * MaterialDemo — color-mode asset whose look is driven by a `material` PROP.
 *
 * The material is passed as a parameter (not a swatch into an atlas), so it can
 * be edited live in the VS Code preview's Material control (color + metalness +
 * roughness + glow). No atlas → color mode → the material is used directly.
 *
 * Build with: node build.js   (writes 07-material-prop.glb)
 */
import h from 'mesh-x/h.js'
import { Scene, Box, Sphere } from 'mesh-x'

export default function MaterialDemo({
	size = 0.4,
	material = { color: '#7a8a9a', metalness: 0.6, roughness: 0.35 },
}) {
	return (
		<Scene name="MaterialDemo">
			<Box name="Block" material={material} uvMode="box"
				hx={size} yBack={-size} yFront={size} zBot={-size} zTop={size} />
			<Sphere name="Ball" material={material} radius={size * 0.6}
				segsLat={20} segsLon={28} position={[size * 2.2, 0, 0]} />
		</Scene>
	)
}
