import type { MetadataRoute } from 'next'

// Lets people add the CRM to their Home Screen. iPhones only allow
// alerts from a site that was added that way.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CRM',
    short_name: 'CRM',
    start_url: '/follow-ups',
    display: 'standalone',
    background_color: '#020617',
    theme_color: '#020617',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
