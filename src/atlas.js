import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * Load the atlas palette and provide swatch UV bound lookups.
 */
export default class Atlas {
	constructor(atlasDir) {
		const raw = JSON.parse(readFileSync(join(atlasDir, 'atlas_palette.json'), 'utf8'))
		this.cols = raw.atlas.cols
		this.rows = raw.atlas.rows
		this.width = raw.atlas.width
		this.height = raw.atlas.height
		this.swatches = raw.swatches
		this.textures = raw.textures
		this.atlasDir = atlasDir
	}

	/**
	 * Center UV of a swatch (for point projection).
	 */
	swatchUV(swatchName) {
		const s = this.swatches[swatchName]
		const u = (s.col + 0.5) / this.cols
		const v = 1.0 - (s.row + 0.5) / this.rows
		return [u, v]
	}

	/**
	 * UV bounds of a swatch with an inset margin. The margin must be wide because
	 * the atlas is mipmapped: a thin/minified face that samples near a cell edge
	 * pulls in the neighbouring swatch at higher mip levels (most visibly bright
	 * EMISSION bleeding from an adjacent glow cell). A ~14px inset (out of 256)
	 * keeps sampling well inside the cell through several mip levels — the swatch
	 * is statistically uniform so cropping the outer ring costs no detail.
	 * Returns [uMin, uMax, vMin, vMax].
	 */
	swatchBounds(swatchName) {
		const s = this.swatches[swatchName]
		const marginU = 14.0 / this.width
		const marginV = 14.0 / this.height

		const uMin = s.col / this.cols + marginU
		const uMax = (s.col + 1) / this.cols - marginU
		const vMin = 1.0 - (s.row + 1) / this.rows + marginV
		const vMax = 1.0 - s.row / this.rows - marginV
		return [uMin, uMax, vMin, vMax]
	}

	/**
	 * Load a texture file as a Buffer.
	 */
	loadTexture(key) {
		return readFileSync(join(this.atlasDir, this.textures[key]))
	}
}
