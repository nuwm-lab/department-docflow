// Збірка content scripts в окремі IIFE-файли (Chrome не підтримує ES-модулі в content scripts):
//   vite build --config vite.content.config.ts              → dist/content.js (Gmail)
//   vite build --config vite.content.config.ts --mode idoc  → dist/idoc.js (iDoc)
// Запускається після основної збірки й не очищає dist.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const ENTRIES: Record<string, { entry: string; file: string; name: string }> = {
  gmail: { entry: './src/content/gmail.ts', file: 'content.js', name: 'DocflowContent' },
  idoc: { entry: './src/content/idoc.ts', file: 'idoc.js', name: 'DocflowIdoc' },
};

export default defineConfig(({ mode }) => {
  const target = ENTRIES[mode] ?? ENTRIES.gmail;
  return {
    publicDir: false,
    build: {
      outDir: r('./dist'),
      emptyOutDir: false,
      target: 'es2022',
      sourcemap: true,
      lib: {
        entry: r(target.entry),
        formats: ['iife'],
        name: target.name,
        fileName: () => target.file,
      },
    },
  };
});
