// The code sandbox's TypeScript: types stripped (Sucrase's `typescript` transform), not checked, so TypeScript runs in
// the sandbox's runner as the JavaScript it is. Sucrase keeps every line where it was, so an error's line is the
// line in what was typed. Bundled into js/typescript.js by `npm run editor`.
import { transform } from 'sucrase';
export const stripTypes = (code) => transform(code, { transforms: ['typescript'], disableESTransforms: true, keepUnusedImports: true }).code;
