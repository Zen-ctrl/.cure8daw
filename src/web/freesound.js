// Read public CC0 search cards and the published share URL on a sound's
// own page. Never request authenticated originals, login links or arbitrary URLs.
import { cleanTitle } from './policy.js'

export function sourcePage(raw) {
  let u
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.origin !== 'https://freesound.org' || u.username || u.password) return null
  if (u.pathname === '/search/') return { search: true }
  const match = /^\/people\/([\w.-]{1,64})\/sounds\/(\d{1,10})\/$/.exec(u.pathname)
  return match ? { author: match[1], id: match[2] } : null
}

export function sampleLinks(raw, items) {
  const page = sourcePage(raw)
  if (!page || !Array.isArray(items)) return []
  return items.slice(0, 20).flatMap((item) => {
    const name = cleanTitle(item.title, 72)
      .replace(/\.(wav|ogg|flac|aiff?|mp3)$/i, '')
      .trim()
    if (!name || !item.cc0) return []
    const { url } = item
    if (page.search) {
      const song = sourcePage(url)
      if (
        !song?.id ||
        song.id !== item.id ||
        url !== 'https://freesound.org/people/' + song.author + '/sounds/' + song.id + '/'
      )
        return []
      const duration = Number(item.duration)
      if (!(duration > 0 && duration < 3600)) return []
      return [
        { url, text: name + ' · ' + duration.toFixed(2) + ' s · CC0', host: 'freesound.org', kind: 'result' },
      ]
    }
    const preview =
      /^https:\/\/cdn\.freesound\.org\/previews\/(\d{1,8})\/(\d{1,10})_(\d{1,12})-hq\.mp3$/.exec(url)
    if (
      !preview ||
      preview[2] !== page.id ||
      +preview[1] !== Math.floor(+page.id / 1000) ||
      preview[3] !== item.userId ||
      item.id !== page.id
    )
      return []
    return [
      {
        url,
        text: name + ' · CC0 MP3',
        host: 'cdn.freesound.org',
        kind: 'sample',
        title: name,
        author: page.author,
        soundId: page.id,
      },
    ]
  })
}

export const readFreesound = `(()=>{
 const player=el=>el.querySelector('.bw-player[data-sound-id]')?.dataset
 if(location.pathname==='/search/'){
  return [...document.querySelectorAll('main .bw-search__result')].slice(0,20).flatMap(r=>{
   const a=r.querySelector('h5 a[href]'),p=player(r)
   if(!p||!a||!a.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return []
   return [{title:p.title?.slice(0,100),url:a.href.slice(0,300),duration:p.duration,id:p.soundId,cc0:!!r.querySelector('[title="License: Creative Commons 0"]')}]
  })
 }
 const p=player(document)
 const license=document.querySelector('.bw-sound__sidebar a[title="Go to the full license text"]')?.href
 const cc0=license==='https://creativecommons.org/publicdomain/zero/1.0/'||license==='http://creativecommons.org/publicdomain/zero/1.0/'
 const link=document.querySelector('.bw-sound__sidebar #share-link[data-static-file-url]')
 if(!cc0||!p||!link)return []
 return [{cc0,url:link.dataset.staticFileUrl?.slice(0,300),title:p.title?.slice(0,100),id:p.soundId,userId:p.userId}]
})()`
