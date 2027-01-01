/**
 * Stub for optional jsPDF runtime dependencies (`html2canvas`, `dompurify`)
 * used only by `jsPDF.html()`, which elecanvs never calls. Keeping them out
 * of the build removes ~226 KB (+ sourcemaps) of dead assets from dist/.
 */
export default function unsupportedOptionalDep(): never {
  throw new Error('Optional jsPDF html() dependency is not bundled in elecanvs.')
}
export const sanitize = (value: string): string => value
