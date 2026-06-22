/**
 * Material "finishes" — per-pixel procedural shading recipes that make each
 * swatch read as a real material (brushed steel, cast iron, tarnished brass,
 * glowing energy core) instead of a flat color + generic noise.
 *
 * A finish samples ONE pixel and returns every PBR channel at once:
 *   { color:[r,g,b], ao, roughness, metallic, emission:[r,g,b] }   (all 0..1)
 *
 * ctx provides:
 *   px, py        pixel within the swatch
 *   size          swatch size in px
 *   edge          0 at the swatch border … 1 at the center
 *   base          [r,g,b] swatch color
 *   metallic, roughness, emission   the swatch's PBR scalars
 *   emissionColor [r,g,b] glow color (defaults to base)
 *   emissionStrength  glow multiplier
 *   seed          per-swatch random seed
 *   noise(x,y,seed,octaves,scale)   fractal value noise → 0..1
 *
 * Finishes are OPT-IN: a swatch with no `finish` uses the legacy generic path,
 * so existing palettes render byte-identically.
 *
 * Quality comes from LAYERING SCALES: large structure + medium features + fine
 * grain + micro detail, plus cellular (worley) noise for pits/cells/blotches and
 * domain warping for organic shapes — not a single soft fractal.
 */

function clamp01(x) { return Math.max(0, Math.min(1, x)) }
function smoothstep(a, b, x) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t) }
function mix(a, b, t) { return a + (b - a) * t }
function mixRgb(a, b, t) { return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)] }
function scaleRgb(c, s) { return [c[0] * s, c[1] * s, c[2] * s] }

// Integer hash → 0..1 (for cellular noise + per-feature random choices).
function hash2(ix, iy, seed) {
	let n = (ix * 374761393 + iy * 668265263 + (seed | 0) * 1274126177) | 0
	n = Math.imul(n ^ (n >> 13), 1103515245)
	return ((n ^ (n >> 16)) >>> 0) / 4294967296
}

// Worley / cellular noise. Returns the distance to the nearest feature point
// (f1) and second-nearest (f2), both normalized by cellSize, plus a stable
// per-cell hash so a recipe can make only SOME cells active (pits, plates).
function worley(px, py, seed, cellSize) {
	const gx = Math.floor(px / cellSize)
	const gy = Math.floor(py / cellSize)
	let f1 = Infinity, f2 = Infinity, cellHash = 0
	for (let oy = -1; oy <= 1; oy++) {
		for (let ox = -1; ox <= 1; ox++) {
			const cx = gx + ox, cy = gy + oy
			const fx = (cx + hash2(cx, cy, seed)) * cellSize
			const fy = (cy + hash2(cx, cy, seed + 9173)) * cellSize
			const d = Math.hypot(px - fx, py - fy)
			if (d < f1) { f2 = f1; f1 = d; cellHash = hash2(cx, cy, seed + 4441) }
			else if (d < f2) { f2 = d }
		}
	}
	return { f1: f1 / cellSize, f2: f2 / cellSize, cellHash }
}

// ── Brushed metal (steel/aluminum): the house anisotropic look. Fine noise
//    stretched hard along Y reads as a dense brushed tooth, not as bands. All
//    detail is subtle and lives mostly in roughness; base color barely moves.
//    No edge baking (a tiled vignette would frame every swatch), no bright
//    nicks — at most one whisper-faint polish hairline (roughness only).
function brushed(ctx) {
	const { px, py, base, metallic, roughness, noise, seed, size } = ctx

	// Fine anisotropic grain: stretched ~16x along Y at a tight scale so it reads
	// as a uniform brushed tooth at part scale, never as visible lines/bands.
	const grain = noise(px, py * 16, seed, 2, size * 0.35)
	// Slower large-scale mottle (also Y-stretched) for gentle tonal life.
	const mottle = noise(px * 0.7, py * 4, seed + 11, 2, size * 0.8)

	// Base color: essentially the swatch. Tiny low-amplitude variation only
	// (grain ±2.5%, mottle ±1.5%) — well inside the ±6% metal budget.
	let color = scaleRgb(base, 1 + (grain - 0.5) * 0.05 + (mottle - 0.5) * 0.03)

	// Roughness carries the story: small mottle + fine grain, brighter grain
	// reads slightly smoother (polished high spots of the tooth).
	let rough = roughness + (mottle - 0.5) * 0.05 + (grain - 0.5) * 0.04

	// At most one extremely faint polish hairline. A heavily Y-stretched line
	// noise spikes on rare rows → a small roughness drop only (a buffed streak).
	// No base-color nick, no bright fleck.
	const line = noise(px * 0.5, py * 24, seed + 41, 1, size * 0.5)
	if (line > 0.985) {
		const s = (line - 0.985) / 0.015
		rough -= 0.06 * s
		color = scaleRgb(color, 1 + 0.015 * s)   // <=1.5% — imperceptible
	}

	return { color, ao: 1, roughness: clamp01(rough), metallic, emission: [0, 0, 0] }
}

// ── Cast / worn iron: the worn look lives entirely in ROUGHNESS. Base color is
//    a smooth low-frequency tonal mottle (worn-iron patches) plus a thin sandy
//    grain, both kept inside +/-6%. No worley pit field, no edge-wear frame, no
//    dark holes or bright rims — across the whole dark→light cast range (Cast_Iron,
//    Vent_Dark, Rail_Metal → Iron_Barrel) the swatch tiles as one clean material.
function cast(ctx) {
	const { px, py, base, metallic, roughness, noise, seed, size } = ctx

	// Two layers only: a large worn-iron tonal mottle and a tight sandy grain.
	const mottle = noise(px, py, seed, 2, size * 0.6)       // worn patches
	const grain = noise(px, py, seed + 3, 1, size * 0.03)   // fine sandy tooth

	// Base color: smooth mottle (capped at +/-6%) + a whisper of grain (+/-3%).
	// No isolated spots — every term is continuous and low-amplitude.
	const tone = (mottle - 0.5) * 0.06 + (grain - 0.5) * 0.03
	let color = scaleRgb(base, 1 + tone)

	// Roughness carries the cast/worn story: the same mottle + grain push the
	// micro-surface a little rougher in the worn patches (never beyond ~+/-0.06).
	let rough = roughness + (mottle - 0.5) * 0.06 + (grain - 0.5) * 0.05

	// Optional VERY sparse pitting HINT — not a worley field. A coarse integer
	// grid (~6px cells); only ~2% of cells get a tiny, soft, low-contrast pit that
	// darkens by <=6% and adds <=0.05 roughness. Smooth-falloff within the cell so
	// it never reads as a hard hole, and almost none exist per tile.
	const cell = 6
	const gx = Math.floor(px / cell)
	const gy = Math.floor(py / cell)
	if (hash2(gx, gy, seed + 91) < 0.02) {
		const lx = (px - (gx + 0.5) * cell) / cell  // -0.5..0.5 within the cell
		const ly = (py - (gy + 0.5) * cell) / cell
		const d = Math.sqrt(lx * lx + ly * ly)
		const pit = smoothstep(0.5, 0.1, d)         // soft, fades out before the cell edge
		color = scaleRgb(color, 1 - pit * 0.06)
		rough = rough + pit * 0.05
	}

	// Flat AO — a tiled cast field has no real cavities, so no baked occlusion.
	return { color, ao: 1, roughness: clamp01(rough), metallic, emission: [0, 0, 0] }
}

// ── Patina (warm metals: bronze/brass/copper): a clean warm metal with a
//    faint, confined tarnish that lives only in the low-frequency mottle — a
//    touch duller and darker in soft patches, with just a whisper of cool/green,
//    never a green repaint. Detail is fine and lives in roughness.
function patina(ctx) {
	const { px, py, base, metallic, roughness, noise, seed, size } = ctx

	// House anisotropic micro-grain: noise stretched ~12x along Y → thin warm
	// tooth. Low contrast so base color stays essentially the swatch color.
	const aniso = noise(px, py * 12, seed + 71, 2, size * 0.45) // ±value brushed tooth
	const grain = noise(px, py, seed + 5, 2, size * 0.03)       // fine surface grain

	// Single broad tarnish scale, soft threshold → large gentle patches, no blotch
	// grid, no domain warp, no second sharp scale.
	const t = noise(px, py, seed, 2, size * 0.7)
	const tarnish = smoothstep(0.5, 0.85, t)

	// Tint toward a DESATURATED, slightly cooler/greener-than-base version of the
	// base — never a saturated verdigris. Mix at most 0.35 strength.
	const dull = scaleRgb(base, 0.82)
	const tarnishColor = mixRgb(dull, [0.32, 0.40, 0.34], 0.25)
	let color = mixRgb(base, tarnishColor, tarnish * 0.35)

	// Low-frequency tonal mottle (within budget) + ±3% fine grain. No spots.
	color = scaleRgb(color, 1 + (aniso - 0.5) * 0.05 + (grain - 0.5) * 0.03)

	// Roughness carries the story: tarnished patches only slightly duller, plus a
	// faint anisotropic tooth. No polished-vs-matte extremes.
	let rough = roughness + tarnish * 0.08 + (grain - 0.5) * 0.04 + (aniso - 0.5) * 0.04

	return { color, ao: 1, roughness: clamp01(rough), metallic, emission: [0, 0, 0] }
}

// ── Energy core: a clean radial energy emitter. A soft hot center that whitens
//    smoothly toward the middle, gently animated by slow low-frequency turbulence
//    and a faint flicker. The glow is driven by emissionColor/emissionStrength so a
//    near-black body still emits a bright color. No worley cell walls, no per-cell
//    banding — just a smooth gradient with organic intensity.
function core(ctx) {
	const { px, py, size, base, roughness, noise, seed, emissionColor, emissionStrength } = ctx
	const cx = (px - size / 2) / (size / 2)
	const cy = (py - size / 2) / (size / 2)
	const dist = Math.sqrt(cx * cx + cy * cy)

	// Soft radial falloff: 1 at center, fading smoothly to 0 past the rim.
	const hot = smoothstep(1.1, 0.0, dist)

	// Slow organic turbulence + a faint slow flicker for a living-energy feel.
	// Both are low-frequency so the disc reads as one smooth volume, never cells.
	const flow = noise(px, py, seed, 3, size * 0.45)
	const flicker = noise(px, py, seed + 13, 2, size * 0.7)

	const str = (emissionStrength === undefined ? 1 : emissionStrength)
	const intensity = hot * (0.6 + flow * 0.5) * (0.92 + flicker * 0.16) * str

	// Center whitens smoothly toward the hot middle; rim keeps the pure glow color.
	const glow = emissionColor || base
	const tint = mixRgb(glow, [1, 1, 1], smoothstep(0.6, 0.0, dist) * 0.7)
	const emission = scaleRgb(tint, intensity)

	// Body stays dark and near-flat — only a whisper of the turbulence shows.
	const color = scaleRgb(base, 0.9 + flow * 0.15)

	return { color, ao: 1, roughness, metallic: 0, emission }
}

// ── Painted: smooth matte coat. Detail lives in roughness as a faint
//    orange-peel micro-wobble; base color stays essentially flat (<=4%);
//    metalness is the constant swatch value (paint chipping is geometry AO,
//    NOT a tiled-texture effect — so no chips, no bare-metal, no worley).
function painted(ctx) {
	const { px, py, base, roughness, metallic, noise, seed, size } = ctx

	// Two smooth low-frequency layers only. Orange-peel cells + a finer ripple.
	const peel = noise(px, py, seed, 2, size * 0.05)
	const fine = noise(px, py, seed + 5, 1, size * 0.02)

	// Base color barely moves: peel +/-2%, fine +/-1% → well within the 4% cap,
	// no isolated spots because both layers are smooth and low-contrast.
	const color = scaleRgb(base, 1 + (peel - 0.5) * 0.04 + (fine - 0.5) * 0.02)

	// Orange-peel reads in roughness (the matte tooth), about +/-0.025 from the
	// peel layer plus a whisper of fine grain — never beyond +/-0.05.
	let rough = roughness + (peel - 0.5) * 0.05 + (fine - 0.5) * 0.02

	// One extremely faint hairline: a slightly smoother streak, no color change,
	// no bright nick. Stretched hard along Y so it reads as a single thin line,
	// gated very high so at most a hair or two crosses the tile.
	const hair = noise(px * 0.5, py * 60, seed + 23, 1, size * 0.5)
	if (hair > 0.97) rough -= (hair - 0.97) / 0.03 * 0.04

	// Flat AO — paint has no cavities in the tiled field.
	const ao = 0.99
	return { color, ao, roughness: clamp01(rough), metallic, emission: [0, 0, 0] }
}

// ── Rubber/plastic: dark matte, non-metal. The detail lives almost entirely in
//    roughness as a fine pebbled tooth (tire/molded-plastic micro-grain), with
//    only a whisper of low-frequency tonal mottle in base color. No dimples, no
//    AO speckle — just a uniform fine matte surface at part scale.
function rubber(ctx) {
	const { px, py, base, roughness, noise, seed, size } = ctx
	const rough0 = roughness === undefined ? 0.9 : roughness

	// Fine pebbled tooth (high frequency → reads as uniform grain, not spots).
	const pebble = noise(px, py, seed, 2, size * 0.025)
	// Very fine secondary grain for sub-pixel break-up.
	const fine = noise(px, py, seed + 5, 1, size * 0.012)

	// Base color stays ~within +/-4% of the swatch: a touch of pebble + grain only.
	const color = scaleRgb(base, 0.97 + pebble * 0.06 + (fine - 0.5) * 0.02)

	// Roughness carries the story: a small matte wobble from the pebble field.
	const rough = clamp01(rough0 - (pebble - 0.5) * 0.05)

	// Near-flat AO: trim the swing to ~3% so the grain never reads as dimpling.
	const ao = mix(0.97, 1, pebble)

	return { color, ao, roughness: rough, metallic: 0, emission: [0, 0, 0] }
}

// ── Hammered / planished metal: a clean fine metal whose "hammering" reads as a
//    very gentle, broad faceted undulation — NOT visible dimples. Two low-frequency
//    value-noise layers fake the planishing facets (no worley, so no bubble-wrap
//    grid). A faint anisotropic micro-grain gives it the house metal tooth. All
//    variation is tiny and lives mostly in roughness; base stays near the swatch.
function hammered(ctx) {
	const { px, py, base, metallic, roughness, noise, seed, size } = ctx

	// Broad planishing facets: low frequency, low amplitude smooth undulation.
	const facet = noise(px, py, seed, 2, size * 0.45)
	// Fine surface micro-variation on top of the facets.
	const micro = noise(px, py, seed + 5, 2, size * 0.06)
	// House anisotropic metal tooth: noise stretched ~14x along Y, fine + dense.
	const grain = noise(px * 0.5, py * 14, seed + 17, 1, size * 0.4)

	// Base color: essentially the swatch, only smooth low-frequency mottle within
	// roughly ±4–6%. No spots, no rims, no measles.
	const colorMul = 1
		+ (facet - 0.5) * 0.06
		+ (micro - 0.5) * 0.03
		+ (grain - 0.5) * 0.03
	const color = scaleRgb(base, colorMul)

	// Roughness carries the material story: gentle large-scale mottle from the
	// facets + fine grain, well within ±0.10.
	const rough = clamp01(roughness
		+ (facet - 0.5) * 0.05
		+ (micro - 0.5) * 0.04
		+ (grain - 0.5) * 0.04)

	// Flat AO — a planished surface has no cavities.
	return { color, ao: 0.99, roughness: rough, metallic, emission: [0, 0, 0] }
}

// ── Optic lens: a coated glass disc. A dark glass body, an anti-reflective
//    coating tint that brightens toward the rim (Fresnel), a bright off-center
//    window reflection, glassy-low roughness, and a faint colored coating glow so
//    the lens reads as real glass even against a dark environment. Coating tint
//    comes from emissionColor (NOT base), like `core`.
function lens(ctx) {
	const { px, py, size, base, roughness, emissionColor, emissionStrength } = ctx
	const cx = (px - size / 2) / (size / 2)
	const cy = (py - size / 2) / (size / 2)
	const dist = Math.min(1, Math.sqrt(cx * cx + cy * cy))
	const coat = emissionColor || base
	const str = emissionStrength === undefined ? 1 : emissionStrength

	// AR coating: the glass body sits dark at center and the coating tint creeps
	// in toward the rim. Wide Fresnel ramp (0.15→1.0) so there is no hard ring,
	// and the coat-tint mix caps well under full so the colored rim stays gentle.
	const fres = smoothstep(0.15, 1.0, dist)
	const rimTint = mixRgb(base, coat, 0.55)               // capped coat tint
	const color = mixRgb(scaleRgb(base, 0.65), rimTint, fres)

	// Coating glow follows the smooth Fresnel ramp; the rim emission fades in
	// gradually. (No white window-glint spot — removed per request.)
	const emiss = scaleRgb(coat, fres * 0.35 * str)
	const rough = clamp01(roughness || 0.08)
	return { color, ao: 1, roughness: rough, metallic: 0.1, emission: emiss }
}

// ── Brick masonry: a running-bond course of fired-clay bricks with recessed
//    lime-mortar joints. Each brick gets its own warm tonal variation (some redder,
//    some darker/over-fired), a fine clay grain, and a low-frequency soot wash so
//    the wall never tiles flat. Joints read as paler, rougher, slightly occluded
//    grooves. Coursing runs horizontally in cell-V (= world height under box UV).
//    NOTE: box UV maps the whole mesh bbox into one cell, so authoring brick on its
//    OWN mesh keeps the course scale consistent.
function brick(ctx) {
	const { px, py, size, base, roughness, noise, seed } = ctx
	const sw = ctx.swatch || {}

	// Tunable per swatch (all optional):
	//   courses   blocks-per-column count vertically (density; bigger = smaller blocks)
	//   blocks    blocks-per-row count horizontally
	//   joint     joint thickness as a fraction of the cell
	//   blockVar  0..1 strength of per-block colour variation (0 = uniform stone)
	//   tone      0..1 strength of the recessed-joint colour darkening (depth still comes from the normal map)
	//   mortar    explicit joint colour [r,g,b]; defaults to a subtle shade of the base
	const courses = sw.courses || 15
	const blocks = sw.blocks || 6
	const courseH = size / courses
	const brickW = size / blocks
	const mortarT = size * (sw.joint || 0.022)
	const blockVar = sw.blockVar === undefined ? 1 : sw.blockVar
	const tone = sw.tone === undefined ? 1 : sw.tone
	const mortar = sw.mortar || [base[0] * 0.74, base[1] * 0.74, base[2] * 0.74]

	const cy = Math.floor(py / courseH)
	const off = (cy % 2) * (brickW * 0.5)            // running bond: alternate rows half-shift
	const ly = py - cy * courseH
	const lx = (px + off) - Math.floor((px + off) / brickW) * brickW
	const bx = Math.floor((px + off) / brickW)

	const isMortar = lx < mortarT || ly < mortarT

	// Soot / weathering wash drifting across the whole wall.
	const soot = 0.90 + noise(px, py, seed + 3, 2, size * 0.6) * 0.10

	// Relief: joints sit recessed, block faces stand proud with a soft chamfer at
	// their edges. The generator turns this height field into the normal map.
	const bevel = mortarT * 1.4
	const eEdge = Math.min(lx, ly)                    // distance into the block from its joint
	const height = isMortar
		? 0.16 + noise(px, py, seed + 7, 1, size * 0.02) * 0.05
		: 0.55 + smoothstep(mortarT, mortarT + bevel, eEdge) * 0.32 + (noise(px, py, seed + 9, 2, size * 0.03) - 0.5) * 0.06

	if (isMortar) {
		const mg = noise(px, py, seed + 1, 2, size * 0.05)
		const m = (0.9 + mg * 0.16) * soot
		// Blend toward the joint colour by `tone`; at tone 0 the joint keeps the base
		// colour (uniform wall) and only the normal map carves the groove.
		const color = [
			clamp01((base[0] * (1 - tone) + mortar[0] * tone) * m),
			clamp01((base[1] * (1 - tone) + mortar[1] * tone) * m),
			clamp01((base[2] * (1 - tone) + mortar[2] * tone) * m),
		]
		return { color, ao: clamp01(1 - 0.45 * tone), roughness: 0.95, metallic: 0, emission: [0, 0, 0], height }
	}

	// Per-block tone: brightness + warm/cool shift, occasional darker block — all
	// scaled by blockVar (0 = uniform stone colour).
	const r1 = hash2(bx, cy, seed)
	const r2 = hash2(bx + 31, cy + 17, seed + 5)
	let bri = 1 + (r1 - 0.5) * 0.50 * blockVar
	if (blockVar > 0 && hash2(bx + 7, cy + 3, seed + 11) < 0.14 * blockVar) bri *= 0.80   // weathered darker block
	const warm = (r2 - 0.5) * 0.16 * blockVar
	const grain = 1 + (noise(px, py, seed + 9, 3, size * 0.03) - 0.5) * 0.10
	const f = bri * grain * soot
	const color = [
		clamp01(base[0] * f + warm),
		clamp01(base[1] * f + warm * 0.3),
		clamp01(base[2] * f - warm * 0.5),
	]
	const rough = clamp01(roughness + (r1 - 0.5) * 0.06 * blockVar)
	return { color, ao: 0.97, roughness: rough, metallic: 0, emission: [0, 0, 0], height }
}

// ── Terracotta tiled roof (Mediterranean / Roman): rows of individual rounded
//    clay tiles, offset course-to-course (running bond), each course OVERLAPPING the
//    one below so the exposed tile butt forms a ridge with a shadow line under it.
//    Tiles barrel across their width (down-slope channels) with grooves between, get
//    per-tile colour variation, and the row edges are warped so it reads hand-laid,
//    not a machine grid. Relief (height) → normal map. Fully matte.
//    Tunable swatch fields: rows, cols (density), tileVar (per-tile colour spread).
function tile(ctx) {
	const { px, py, size, base, roughness, noise, seed } = ctx
	const sw = ctx.swatch || {}
	const rows = sw.rows || 10            // courses down-slope
	const cols = sw.cols || 10            // channels across
	const tileVar = sw.tileVar === undefined ? 0.5 : sw.tileVar
	const courseW = sw.courseStrength === undefined ? 1 : sw.courseStrength   // 0 = no course rings (lanes only)
	// `horizontal:true` runs the channels along U (px) instead of V (py) — pick the
	// swatch whose channel direction matches a face's down-slope under box UV
	// (V-aligned slopes use the default; Z-dominant faces tilting in X need this).
	const horizontal = !!sw.horizontal
	const chSp = size / cols, coSp = size / rows

	// across-channels axis (a) and down-slope axis (d), with a faint waver.
	const aRaw = horizontal ? py : px
	const dRaw = horizontal ? px : py
	const a = aRaw + (noise(px, py, seed + 41, 2, size * 0.10) - 0.5) * chSp * 0.05
	const d = dRaw + (noise(px, py, seed + 47, 2, size * 0.06) - 0.5) * coSp * 0.06

	const cf = a / chSp                              // NO running-bond offset → continuous channels
	const cx = Math.floor(cf)
	const u = cf - cx                               // 0..1 across one channel
	const ry = Math.floor(d / coSp)
	const v = (d - ry * coSp) / coSp                // 0 top .. 1 bottom of the course

	// Across the slope: a WIDE FLAT pan, then a NARROW RAISED ROUNDED cover ridge
	// over the seam (Roman tegula + imbrex). `panFrac` = pan share of one lane.
	const panFrac = sw.panFrac === undefined ? 0.66 : sw.panFrac
	let across, sh, isCover = false, dome = 0
	if (u < panFrac) {
		across = 0.16                                                         // wide FLAT pan, low
		sh = 0.72 * (1 - smoothstep(panFrac - 0.18, panFrac, u) * 0.18)       // shadowed where the cover laps it
	} else {
		isCover = true
		const cu = (u - panFrac) / (1 - panFrac)
		dome = Math.sin(cu * Math.PI)
		across = 0.42 + dome * 0.56                                           // narrow RAISED ROUNDED cover ridge
		sh = 0.74 + dome * 0.40                                               // bright crown
	}

	// Down-slope courses: a gentler step + shadow line (lanes are the main relief).
	let cStep, inShadow = false
	if (v < 0.82) cStep = (v / 0.82) * 0.10
	else { cStep = 0.10 - smoothstep(0.82, 1.0, v) * 0.24; inShadow = v > 0.90 }

	const soot = 0.90 + noise(px, py, seed + 3, 2, size * 0.6) * 0.10
	const grain = 1 + (noise(px, py, seed + 9, 2, size * 0.03) - 0.5) * 0.08

	const height = clamp01(across + cStep * courseW + (noise(px, py, seed + 9, 2, size * 0.03) - 0.5) * 0.04)

	// Per-tile colour variation keyed per lane×course.
	const r1 = hash2(cx, ry, seed + 5)
	let bri = 1 + (r1 - 0.5) * 0.26 * tileVar
	if (tileVar > 0 && hash2(cx + 7, ry + 3, seed + 11) < 0.10 * tileVar) bri *= 0.85
	const dark = inShadow ? (1 - 0.42 * courseW) : 1
	const f = bri * sh * dark * soot * grain
	const color = [clamp01(base[0] * f), clamp01(base[1] * f), clamp01(base[2] * f)]
	const ao = clamp01(0.92 - (inShadow ? 0.22 * courseW : 0) - (isCover ? 0 : 0.05))
	return { color, ao, roughness: clamp01(roughness), metallic: 0, emission: [0, 0, 0], height }
}

// ── Organic coursed-ashlar stone masonry: rough horizontal courses of RECTANGULAR
//    stones whose WIDTHS vary irregularly, each course offset (running bond) so
//    vertical joints never line up, and the joints themselves warped so they aren't
//    ruler-straight. Stone faces are FLAT; joints are recessed grooves (height →
//    normal map). Much less "cheap grid" than a uniform brick bond, without going to
//    cobblestone Voronoi.
//    Tunable swatch fields: courses (rows), blocks (avg stones/row), joint (groove
//    width frac), jitterX (width variation 0..1), jitterY (course-height variation),
//    blockVar (per-stone colour spread), tone (joint darkening), mortar ([r,g,b]).
function stone(ctx) {
	const { px, py, size, base, roughness, noise, seed } = ctx
	const sw = ctx.swatch || {}
	const courses = sw.courses || 20
	const avgBlocks = sw.blocks || 10
	const widthVar = sw.jitterX === undefined ? 0.85 : sw.jitterX
	const courseVar = sw.jitterY === undefined ? 0.35 : sw.jitterY
	const blockVar = sw.blockVar === undefined ? 0.4 : sw.blockVar
	const tone = sw.tone === undefined ? 0.5 : sw.tone
	const jpx = Math.max(1.5, size * (sw.joint === undefined ? 0.016 : sw.joint))

	const chBase = size / courses
	const baseW = size / avgBlocks

	// Warp the sample point a touch so joints read as hand-laid, not machine-straight.
	const wpx = px + (noise(px, py, seed + 41, 2, size * 0.04) - 0.5) * jpx * 2.0
	const wpy = py + (noise(px, py, seed + 47, 2, size * 0.05) - 0.5) * jpx * 1.4

	// Walk courses downward with per-course height variation to find the row.
	let yTop = 0, cy = 0, ch = chBase
	for (let i = 0; i < 512; i++) {
		ch = chBase * (1 - courseVar * 0.5 + hash2(cy, 1234, seed + 17) * courseVar)
		if (yTop + ch > wpy) break
		yTop += ch; cy++
	}
	const ly = wpy - yTop

	// Walk stones across the row to find the one containing wpx (per-course offset).
	let x = -hash2(cy, 0, seed + 3) * baseW * 1.4, k = 0, bx0 = x, bw = baseW
	for (let i = 0; i < 512; i++) {
		bw = baseW * (1 - widthVar * 0.5 + hash2(cy, k, seed + 7) * widthVar)
		if (x + bw > wpx) { bx0 = x; break }
		x += bw; k++
	}
	const lx = wpx - bx0

	const isJoint = lx < jpx || ly < jpx
	const soot = 0.90 + noise(px, py, seed + 3, 2, size * 0.6) * 0.10
	const eEdge = Math.min(lx, ly, bw - lx, ch - ly)        // distance to nearest stone edge
	const height = isJoint
		? 0.16 + noise(px, py, seed + 9, 1, size * 0.02) * 0.05
		: 0.30 + smoothstep(jpx, jpx * 2.4, eEdge) * 0.60 + (noise(px, py, seed + 9, 2, size * 0.03) - 0.5) * 0.05

	if (isJoint) {
		const mortar = sw.mortar || [base[0] * 0.70, base[1] * 0.70, base[2] * 0.70]
		const m = soot * (0.92 + noise(px, py, seed + 1, 2, size * 0.05) * 0.12)
		const color = [
			clamp01((base[0] * (1 - tone) + mortar[0] * tone) * m),
			clamp01((base[1] * (1 - tone) + mortar[1] * tone) * m),
			clamp01((base[2] * (1 - tone) + mortar[2] * tone) * m),
		]
		return { color, ao: clamp01(1 - 0.5 * tone), roughness: 0.95, metallic: 0, emission: [0, 0, 0], height }
	}

	const r1 = hash2(cy, k, seed + 21)
	const r2 = hash2(cy + 13, k + 5, seed + 5)
	let bri = 1 + (r1 - 0.5) * 0.5 * blockVar
	if (blockVar > 0 && hash2(cy + 7, k + 3, seed + 11) < 0.14 * blockVar) bri *= 0.80
	const warm = (r2 - 0.5) * 0.14 * blockVar
	const grain = 1 + (noise(px, py, seed + 9, 3, size * 0.03) - 0.5) * 0.10
	const f = bri * grain * soot
	const color = [clamp01(base[0] * f + warm), clamp01(base[1] * f + warm * 0.3), clamp01(base[2] * f - warm * 0.5)]
	const rough = clamp01(roughness + (r1 - 0.5) * 0.06 * blockVar)
	return { color, ao: 0.97, roughness: rough, metallic: 0, emission: [0, 0, 0], height }
}

// ── Timber planks (floor/deck): long parallel boards running along U, with thin
//    recessed gaps between them and only the occasional (rare, staggered) butt-joint
//    along their length — NOT a brick bond. Each board carries a strong anisotropic
//    wood GRAIN (long streaks down the board), growth-ring figure, per-board tone, and
//    a few knots. Gaps/joints → recessed grooves in the normal map.
//    Tunable: `boards` (count across — more = thinner), `joint` (gap frac).
function plank(ctx) {
	const { px, py, size, base, roughness, noise, seed } = ctx
	const sw = ctx.swatch || {}
	const boards = sw.boards || 14
	const bw = size / boards
	const gap = size * (sw.joint === undefined ? 0.006 : sw.joint)
	const buttPitch = size * 1.5                    // boards are long: ~0-1 butt joint per cell

	const bi = Math.floor(py / bw)
	const ly = py - bi * bw                          // across the board
	const bseed = seed + bi * 131                    // each board differs
	const off = (bi % 2) * buttPitch * 0.5           // stagger the rare butt joints
	const lx = (px + off) - Math.floor((px + off) / buttPitch) * buttPitch
	const isGroove = ly < gap || lx < gap * 0.9

	// anisotropic grain: varies slowly along the board (px), fast across (py) → streaks.
	const g1 = noise(px * 0.2, py * 2.8, bseed, 4, size * 0.5)
	const g2 = noise(px * 0.55, py * 7, bseed + 9, 2, size * 0.5)
	const figure = Math.abs(Math.sin((ly / bw * 2.4 + g1 * 3.2) * Math.PI))   // growth-ring bands
	const r1 = hash2(bi, 7, seed)                    // per-board tone

	// knots: a couple of dark ovals per board with the grain darkening around them.
	let knot = 1
	for (let k = 0; k < 2; k++) {
		const kx = (0.18 + hash2(bi, k * 17, seed + 41) * 0.64) * size
		const ky = bw * (0.34 + hash2(bi, k * 17 + 5, seed + 41) * 0.32)
		const dx = (px - kx) / (size * 0.05), dy = (ly - ky) / (bw * 0.34)
		const d = Math.sqrt(dx * dx + dy * dy)
		if (d < 1.3) knot *= 0.5 + Math.min(1, d / 1.3) * 0.5
	}

	if (isGroove) {
		return { color: [base[0] * 0.42, base[1] * 0.42, base[2] * 0.42], ao: 0.5, roughness: 0.92, metallic: 0, emission: [0, 0, 0], height: 0.12 }
	}
	const f = (0.80 + r1 * 0.32) * (0.82 + g1 * 0.34) * (0.95 + (g2 - 0.5) * 0.12) * (0.94 + figure * 0.10) * knot
	const color = [clamp01(base[0] * f), clamp01(base[1] * f), clamp01(base[2] * f)]
	const height = clamp01(0.6 + (g1 - 0.5) * 0.08 - (1 - knot) * 0.18)
	const rough = clamp01(roughness + (g1 - 0.5) * 0.12 + (1 - knot) * 0.1)
	return { color, ao: 0.97, roughness: rough, metallic: 0, emission: [0, 0, 0], height }
}

// ── Paved flagstones / cobbles (road surface): an irregular Voronoi cellular pattern
//    — each cell is a flagstone with its own tone, the cell BORDERS are recessed mortar
//    joints (→ grooves in the normal map), and stones dome slightly toward their centre.
//    Worley F1/F2: nearest jittered site = the stone; (F2−F1) small = near a border = joint.
//    Tunable: `cells` (stones across the swatch — fewer = bigger setts), `joint` (joint width).
function paved(ctx) {
	const { px, py, size, base, roughness, noise, seed } = ctx
	const sw = ctx.swatch || {}
	const cells = sw.cells || 7
	const cs = size / cells
	const gx = Math.floor(px / cs), gy = Math.floor(py / cs)

	let f1 = 1e9, f2 = 1e9, ix = 0, iy = 0
	for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
		const cx = gx + ox, cy = gy + oy
		const jx = (cx + 0.5 + (hash2(cx, cy, seed) - 0.5) * 0.85) * cs
		const jy = (cy + 0.5 + (hash2(cx, cy, seed + 7) - 0.5) * 0.85) * cs
		const d = Math.sqrt((px - jx) ** 2 + (py - jy) ** 2)
		if (d < f1) { f2 = f1; f1 = d; ix = cx; iy = cy }
		else if (d < f2) f2 = d
	}
	const joint = sw.joint === undefined ? 0.07 : sw.joint
	const border = (f2 - f1) / cs                    // ~0 at a stone edge, large at its centre
	const grain = noise(px, py, seed + 3, 2, size * 0.04)

	if (border < joint) {
		const m = 0.42 + grain * 0.08
		return { color: [base[0] * m, base[1] * m, base[2] * m], ao: 0.5, roughness: 0.95, metallic: 0, emission: [0, 0, 0], height: 0.12 }
	}
	const r1 = hash2(ix, iy, seed + 11)              // per-stone tone
	const f = (0.80 + r1 * 0.34) * (0.92 + grain * 0.16)
	const color = [clamp01(base[0] * f), clamp01(base[1] * f), clamp01(base[2] * f)]
	const height = clamp01(0.5 + Math.min(0.35, border) * 0.9 + (grain - 0.5) * 0.06)  // domed setts
	return { color, ao: 0.97, roughness: clamp01(roughness + (grain - 0.5) * 0.12), metallic: 0, emission: [0, 0, 0], height }
}

const FINISHES = { brushed, cast, patina, core, painted, rubber, hammered, lens, brick, tile, stone, plank, paved }

/** Canonical list of material finishes (the swatch "material type" values). */
export const FINISH_NAMES = Object.keys(FINISHES)

export function hasFinish(name) { return !!(name && FINISHES[name]) }

/** Throws on an unknown finish — a typo'd `finish` must fail loud, not silently
 *  fall back to the generic path. */
export function assertFinish(name) {
	if (name && !FINISHES[name]) {
		throw new Error(`Unknown swatch finish "${name}". Known finishes: ${FINISH_NAMES.join(', ')}`)
	}
}

export function sampleFinish(name, ctx) { return FINISHES[name](ctx) }
