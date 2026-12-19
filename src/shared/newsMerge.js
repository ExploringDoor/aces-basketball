// Merging the built in News stories with the recaps Adam has posted. Plain JavaScript, no
// React and no JSX: the tests import this file.

/** Both lists, newest first. The newest posted recap becomes the big story at the top. */
export function mergeNews(staticNews, posted) {
  const recaps = (Array.isArray(posted) ? posted : []).filter((p) => p && p.id && p.title && Array.isArray(p.body));
  if (!recaps.length) return [...staticNews].sort((a, b) => (b.sortKey || 0) - (a.sortKey || 0));
  const newest = recaps.reduce((a, b) => ((b.sortKey || 0) > (a.sortKey || 0) ? b : a));
  const seen = new Set(staticNews.map((p) => p.id));
  return [
    ...recaps.filter((p) => !seen.has(p.id)).map((p) => ({ ...p, featured: p.id === newest.id })),
    ...staticNews.map((p) => ({ ...p, featured: false })),
  ].sort((a, b) => (b.sortKey || 0) - (a.sortKey || 0));
}
