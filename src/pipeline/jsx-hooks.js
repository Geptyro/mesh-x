import { transform } from 'esbuild'

export async function resolve(specifier, context, nextResolve) {
	const result = await nextResolve(specifier, context)
	if (result.url.endsWith('.jsx')) {
		return { ...result, format: 'module', shortCircuit: true }
	}
	return result
}

export async function load(url, context, nextLoad) {
	const pathname = new URL(url).pathname
	if (!pathname.endsWith('.jsx')) return nextLoad(url, context)
	const { source } = await nextLoad(url, { ...context, format: 'module' })
	const code = typeof source === 'string' ? source : new TextDecoder().decode(source)
	const { code: js } = await transform(code, { loader: 'jsx', jsxFactory: 'h' })
	return { format: 'module', source: js, shortCircuit: true }
}
