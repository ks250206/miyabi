import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import shiki from './src/grammar.mjs'

export default defineConfig({
  site: 'https://ks250206.github.io',
  base: process.env.SHIKI_BASE || '/',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Miyabi',
      description: 'Shiki で Web 画面を組み立てるライブラリ Miyabi の公式ガイド',
      locales: { root: { label: '日本語', lang: 'ja' } },
      favicon: '/mark.svg',
      logo: { src: './public/mark.svg', alt: '' },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/ks250206/miyabi' }],
      customCss: ['./src/styles/theme.css'],
      expressiveCode: { shiki: { langs: [shiki] } },
      sidebar: [
        { label: 'はじめに', items: ['guide/start', 'guide/view', 'guide/events', 'guide/lists', 'guide/state'] },
        { label: 'アプリを作る', items: ['guide/data', 'guide/test', 'guide/ssr', 'guide/plugins', 'guide/performance'] },
        { label: 'リファレンス', items: ['reference/shiki', 'reference/host', { label: '予約サンプル', link: '/booking/' }] },
      ],
    }),
  ],
})
