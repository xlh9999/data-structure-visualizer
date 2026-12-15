import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const singleFile = mode === 'single';

  return {
    base: './',
    plugins: [
      react(),
      ...(singleFile
        ? [
            viteSingleFile({
              useRecommendedBuildConfig: true,
              removeViteModuleLoader: true,
              outputFileName: 'ds-visualizer.html',
            }),
          ]
        : []),
    ],
    build: singleFile
      ? {
          outDir: 'standalone',
          emptyOutDir: true,
          cssCodeSplit: false,
          assetsInlineLimit: 100_000_000,
          reportCompressedSize: false,
        }
      : {
          outDir: 'dist',
          emptyOutDir: true,
        },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
  };
});
