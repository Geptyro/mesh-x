/**
 * AtlasShape — atlas-mode MATERIAL SHOWCASE.
 *
 * One sphere ("material ball") per swatch in the atlas, laid out in a grid that
 * mirrors atlas_palette.json. Every ball samples its swatch's cell of the single
 * shared atlas texture, so the whole showcase is still ONE material / one draw
 * call — the point of atlas mode — while showing off every procedural finish
 * (brushed / cast / patina / hammered / painted / rubber / core).
 *
 * Keep SWATCHES in sync with atlas_palette.json (row-major order).
 *
 * Build with: node build.js   (generates atlas/ PNGs, then writes 03-atlas-mode.glb)
 */
import h from 'mesh-x/h.js'
import { Scene, Sphere } from 'mesh-x'

const COLS = 8
const ROWS = 4

// Row-major, matching the palette grid.
const SWATCHES = [
	'BrushedSteel', 'BrushedGold', 'BrushedCopper', 'BrushedTitanium', 'BrushedBronze', 'BrushedGunmetal', 'BrushedSilver', 'BrushedRose',
	'CastIron', 'RustedSteel', 'CastBronze', 'BlackIron', 'CastLead', 'WeatheredSteel', 'OxidizedIron', 'AgedNickel',
	'PatinaBrass', 'PatinaCopper', 'AgedBronze', 'TarnishedSilver', 'HammeredGold', 'HammeredCopper', 'HammeredSteel', 'HammeredBronze',
	'PaintedRed', 'PaintedBlue', 'PaintedGreen', 'RubberBlack', 'RubberGray', 'CoreCyan', 'CoreOrange', 'CorePurple',
]

export default function AtlasShape({ radius = 0.26, spacing = 0.7 }) {
	return (
		<Scene name="AtlasShape">
			{SWATCHES.map((name, i) => {
				const col = i % COLS
				const row = Math.floor(i / COLS)
				const x = (col - (COLS - 1) / 2) * spacing
				const y = ((ROWS - 1) / 2 - row) * spacing
				return (
					<Sphere
						name={name}
						swatch={name}
						radius={radius}
						segsLat={24}
						segsLon={32}
						position={[x, y, 0]}
					/>
				)
			})}
		</Scene>
	)
}
