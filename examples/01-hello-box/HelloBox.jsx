/**
 * HelloBox — a parametric box, built via the mesh-x pipeline.
 *
 * This is the PIPELINE form: a default-export component taking props (whose
 * defaults + schema live in HelloBox.meshx.json), with NO `h` import and NO
 * writeGlb call — the pipeline injects the JSX factory and writes the GLB.
 * The VS Code extension reads the schema to give you sliders for `size`.
 *
 * Authoring is Z-up. Build with: node build.js
 */
import h from 'mesh-x/h.js'
import { Scene, Box } from 'mesh-x'

export default function HelloBox({ size = 0.5, material = '#ff8800' }) {
	return (
		<Scene name="HelloBox">
			<Box name="Box" hx={size} yBack={-size} yFront={size} zBot={-size} zTop={size} material={material} />
		</Scene>
	)
}
