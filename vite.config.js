import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { prerender } from './scripts/prerender.mjs'
import { writeGamesCalendar } from './scripts/games-calendar.mjs'
import { resolve } from 'node:path'

// After every build, write one HTML file per page (own title and link
// preview), plus 404.html, sitemap.xml and robots.txt. See scripts/prerender.mjs.
const pagesPlugin = () => ({
  name: 'aces-prerender-pages',
  apply: 'build',
  closeBundle() {
    const r = prerender()
    console.log(`prerender: ${r.pages} page files, ${r.sitemap} sitemap entries`)
  },
})

// After every build, write the Varsity games calendar (games only) from the site schedule:
// dist/aces-varsity-games.ics, shared from /games-calendar. See scripts/games-calendar.mjs.
const gamesCalendarPlugin = () => {
  let root = process.cwd(), outDir = 'dist'
  return {
    name: 'aces-games-calendar',
    apply: 'build',
    configResolved(c) { root = c.root; outDir = resolve(c.root, c.build.outDir) },
    closeBundle() {
      const r = writeGamesCalendar(root, outDir)
      console.log(`games calendar: ${r.events} games`)
    },
  }
}

export default defineConfig({
  plugins: [react(), pagesPlugin(), gamesCalendarPlugin()],
})
