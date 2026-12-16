import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  // Tailwind 只给喵星工坊主题用（src/pixel/pixel-room.css 里限定了扫描范围），其他主题的样式不经过它
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        map: 'map.html',
      },
    },
  },
  resolve: {
    alias: {
      // Ran 主题组件用 @/ 引用自身目录（原版 Komari 路径约定）
      '@': fileURLToPath(new URL('./src/ran', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
})
