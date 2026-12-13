import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
 root:'.',
 publicDir:'./client/public',
 plugins:[react()],
 server:{fs:{deny:['**/data/**','**/.env*','**/.git/**','**/*.{crt,pem}','**/.aws/**','**/.codex/**']},host:'127.0.0.1',port:5173,proxy:{'/api':{target:'http://127.0.0.1:3012',changeOrigin:false}}},
 build:{outDir:'./client/dist',emptyOutDir:true,rollupOptions:{input:'./index.html'}}
})
