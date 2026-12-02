/**
 * Permite importar os módulos TypeScript do produto, que usam caminhos sem extensão.
 * Não transforma o código: o Node remove os tipos com --experimental-strip-types.
 */
export async function resolve(specifier, context, nextResolve) {
  const relative = specifier.startsWith("./") || specifier.startsWith("../");
  const hasExtension = /\.[cm]?[jt]s$/.test(specifier);
  if (relative && !hasExtension) {
    return nextResolve(`${specifier}.ts`, context);
  }
  return nextResolve(specifier, context);
}
