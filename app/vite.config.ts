import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // React, the router and d3 change far less often than the site: in their own files they stay cached
        // across deploys, so a visitor only re-downloads the site's own code after an update.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/.test(id)) return 'react'
          if (/[\\/]d3-/.test(id)) return 'd3'
          return undefined
        },
      },
    },
  },
})
