// ESM loader：给相对无扩展名的 import 补 .js（仅测试用，模拟 Vite 的解析行为）
export async function resolve(specifier, context, nextResolve) {
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[a-z]+$/i.test(specifier)) {
    try { return await nextResolve(specifier + '.js', context) } catch (_) {}
  }
  return nextResolve(specifier, context)
}
