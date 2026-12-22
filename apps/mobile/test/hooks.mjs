// Lets node run the app's real store code: resolves "@/" and extensionless imports, stubs native modules.
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src = path.resolve(import.meta.dirname, '../src');
const stub = pathToFileURL(path.join(import.meta.dirname, 'native.mjs')).href;
const NATIVE = new Set(['expo-file-system', 'expo-image-picker', 'react-native-health-connect', 'expo-sqlite', 'react-native']);

registerHooks({
  resolve(spec, ctx, next) {
    if (NATIVE.has(spec)) return { url: stub, shortCircuit: true };
    let file;
    if (spec.startsWith('@/')) file = path.join(src, spec.slice(2));
    else if (spec.startsWith('.') && ctx.parentURL?.startsWith('file:') && fileURLToPath(ctx.parentURL).startsWith(src)) file = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
    if (file) for (const f of [`${file}.ts`, `${file}.tsx`]) if (existsSync(f)) return { url: pathToFileURL(f).href, shortCircuit: true };
    return next(spec, ctx);
  },
});
